package com.paragliderhours.tracker;

import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.time.Instant;
import java.util.Locale;

/**
 * Traverses a user-granted SAF tree URI (e.g. XCTrack -> Tracklogs via XCTrack's DocumentsProvider),
 * parses new or modified .igc files with IgcParser, and caches parsed metadata in SharedPreferences
 * so repeat scans finish in milliseconds.
 */
public final class TracklogScanner {
    public static final String PREFS_NAME = "wing_hours_prefs";
    public static final String KEY_TREE_URI = "xctrack_tree_uri";
    public static final String KEY_TREE_LABEL = "xctrack_tree_label";
    public static final String KEY_LAST_SCAN_AT = "xctrack_last_scan_at";
    public static final String KEY_CACHED_COUNT = "xctrack_cached_count";
    public static final String KEY_FLIGHT_CACHE = "xctrack_igc_cache_v1";
    public static final String KEY_CLOUD_URL = "cloud_server_url";
    public static final String KEY_CLOUD_TOKEN = "cloud_auth_token";
    public static final String KEY_BG_SYNC_ENABLED = "cloud_bg_sync_enabled";

    private static final int MAX_DEPTH = 3;

    private TracklogScanner() {}

    public static final class ScanResult {
        public final JSONArray flights;
        public final int scannedFiles;
        public final int newlyParsed;
        public final String error;

        public ScanResult(JSONArray flights, int scannedFiles, int newlyParsed, String error) {
            this.flights = flights;
            this.scannedFiles = scannedFiles;
            this.newlyParsed = newlyParsed;
            this.error = error;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("flights", flights);
                obj.put("scannedFiles", scannedFiles);
                obj.put("newlyParsed", newlyParsed);
                if (error != null) obj.put("error", error);
            } catch (Exception ignored) {}
            return obj;
        }
    }

    public static ScanResult scanPersistedFolder(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uriStr = prefs.getString(KEY_TREE_URI, null);
        if (uriStr == null || uriStr.isEmpty()) {
            return new ScanResult(new JSONArray(), 0, 0, "No XCTrack Tracklogs folder connected.");
        }

        Uri treeUri = Uri.parse(uriStr);
        JSONObject cache;
        try {
            cache = new JSONObject(prefs.getString(KEY_FLIGHT_CACHE, "{}"));
        } catch (Exception e) {
            cache = new JSONObject();
        }

        JSONArray flights = new JSONArray();
        int[] counters = new int[]{0, 0}; // [scannedFiles, newlyParsed]

        try {
            String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            walkDirectory(context.getContentResolver(), treeUri, rootDocId, 0, cache, flights, counters);

            prefs.edit()
                    .putString(KEY_FLIGHT_CACHE, cache.toString())
                    .putString(KEY_LAST_SCAN_AT, Instant.now().toString())
                    .putInt(KEY_CACHED_COUNT, counters[0])
                    .apply();

            return new ScanResult(flights, counters[0], counters[1], null);
        } catch (SecurityException se) {
            return new ScanResult(
                    flights,
                    counters[0],
                    counters[1],
                    "Folder permission expired. Tap 'Change Folder' to reconnect XCTrack -> Tracklogs."
            );
        } catch (Exception ex) {
            return new ScanResult(
                    flights,
                    counters[0],
                    counters[1],
                    "Failed to scan folder: " + ex.getMessage()
            );
        }
    }

    private static void walkDirectory(
            ContentResolver resolver,
            Uri treeUri,
            String parentDocId,
            int depth,
            JSONObject cache,
            JSONArray outFlights,
            int[] counters
    ) {
        if (depth > MAX_DEPTH) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                DocumentsContract.Document.COLUMN_SIZE
        };

        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return;
            while (cursor.moveToNext()) {
                String docId = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                long lastMod = cursor.isNull(3) ? 0L : cursor.getLong(3);
                long size = cursor.isNull(4) ? 0L : cursor.getLong(4);

                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    walkDirectory(resolver, treeUri, docId, depth + 1, cache, outFlights, counters);
                    continue;
                }

                if (name == null || !name.toLowerCase(Locale.US).endsWith(".igc")) {
                    continue;
                }

                counters[0]++;
                String cacheKey = docId + "|" + lastMod + "|" + size;
                JSONObject cached = cache.optJSONObject(cacheKey);
                if (cached != null) {
                    outFlights.put(cached);
                    continue;
                }

                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                try (InputStream in = resolver.openInputStream(docUri)) {
                    if (in != null) {
                        JSONObject parsed = IgcParser.parse(in, name);
                        if (parsed != null) {
                            cache.put(cacheKey, parsed);
                            outFlights.put(parsed);
                            counters[1]++;
                        }
                    }
                } catch (Exception ignored) {
                    // Skip unreadable/corrupt individual file without aborting entire scan
                }
            }
        }
    }
}
