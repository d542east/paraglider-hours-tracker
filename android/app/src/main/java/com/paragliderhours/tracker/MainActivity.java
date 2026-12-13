package com.paragliderhours.tracker;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.InputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Main Android activity hosting the shared Paraglider Hours Tracker web UI inside a
 * local HTTPS asset origin (https://appassets.androidplatform.net/) with a native
 * JavaScript bridge for XCTrack Tracklogs SAF access and background cloud sync.
 */
public class MainActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/index.html";
    private static final int REQ_OPEN_TREE = 1001;
    private static final int REQ_FILE_CHOOSER = 1002;

    private WebView webView;
    private ValueCallback<Uri[]> fileUploadCallback;
    private final ExecutorService bgExecutor = Executors.newSingleThreadExecutor();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout container = new FrameLayout(this);
        container.setBackgroundColor(0xFFFFFFFF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            container.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setBuiltInZoomControls(false);

        webView.addJavascriptInterface(new AndroidWingBridge(), "AndroidWingBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                    return serveLocalAsset(uri.getPath());
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                    return false;
                }
                if (uri != null) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intent, REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    fileUploadCallback = null;
                    return false;
                }
            }
        });

        container.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(container);

        webView.loadUrl(START_URL);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_FILE_CHOOSER) {
            if (fileUploadCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            fileUploadCallback.onReceiveValue(results);
            fileUploadCallback = null;
            return;
        }

        if (requestCode == REQ_OPEN_TREE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                int takeFlags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
                if (takeFlags == 0) takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
                try {
                    getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
                } catch (Exception ignored) {}

                String label = extractFriendlyLabel(treeUri);
                SharedPreferences prefs = getSharedPreferences(TracklogScanner.PREFS_NAME, MODE_PRIVATE);
                prefs.edit()
                        .putString(TracklogScanner.KEY_TREE_URI, treeUri.toString())
                        .putString(TracklogScanner.KEY_TREE_LABEL, label)
                        .apply();

                runTracklogScanAndNotifyWeb();
            } else {
                notifyWebSyncResult("{\"error\":\"Folder selection cancelled.\"}");
            }
        }
    }

    private String extractFriendlyLabel(Uri uri) {
        String last = uri.getLastPathSegment();
        if (last == null || last.isEmpty()) return "Tracklogs";
        int colon = last.lastIndexOf(':');
        if (colon != -1 && colon + 1 < last.length()) {
            last = last.substring(colon + 1);
        }
        int slash = last.lastIndexOf('/');
        if (slash != -1 && slash + 1 < last.length()) {
            return last.substring(slash + 1);
        }
        return last;
    }

    private void runTracklogScanAndNotifyWeb() {
        bgExecutor.execute(() -> {
            TracklogScanner.ScanResult result = TracklogScanner.scanPersistedFolder(getApplicationContext());
            notifyWebSyncResult(result.toJson().toString());
        });
    }

    private void notifyWebSyncResult(String jsonString) {
        String jsArg = JSONObject.quote(jsonString);
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.__onAndroidTracklogsSynced && window.__onAndroidTracklogsSynced(" + jsArg + ");",
                        null
                );
            }
        });
    }

    private WebResourceResponse serveLocalAsset(String rawPath) {
        String path = (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) ? "/index.html" : rawPath;
        if (path.contains("..")) {
            return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", null, null);
        }
        String assetPath = "www" + (path.startsWith("/") ? path : "/" + path);
        try {
            InputStream stream = getAssets().open(assetPath);
            String mime = guessMimeType(assetPath);
            return new WebResourceResponse(mime, "utf-8", stream);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
        }
    }

    private static String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        return "application/octet-stream";
    }

    private final class AndroidWingBridge {
        @JavascriptInterface
        public boolean isAndroidApp() {
            return true;
        }

        @JavascriptInterface
        public String getConnectedFolderJson() {
            SharedPreferences prefs = getSharedPreferences(TracklogScanner.PREFS_NAME, MODE_PRIVATE);
            String uri = prefs.getString(TracklogScanner.KEY_TREE_URI, null);
            JSONObject obj = new JSONObject();
            try {
                obj.put("connected", uri != null && !uri.isEmpty());
                obj.put("label", prefs.getString(TracklogScanner.KEY_TREE_LABEL, "Tracklogs"));
                obj.put("lastScanAt", prefs.getString(TracklogScanner.KEY_LAST_SCAN_AT, null));
                obj.put("cachedFileCount", prefs.getInt(TracklogScanner.KEY_CACHED_COUNT, 0));
                obj.put("backgroundSyncEnabled", prefs.getBoolean(TracklogScanner.KEY_BG_SYNC_ENABLED, false));
            } catch (Exception ignored) {}
            return obj.toString();
        }

        @JavascriptInterface
        public void pickXCTrackFolder() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                try {
                    startActivityForResult(intent, REQ_OPEN_TREE);
                } catch (Exception e) {
                    notifyWebSyncResult("{\"error\":\"Could not open Android folder picker.\"}");
                }
            });
        }

        @JavascriptInterface
        public void scanTracklogsNow() {
            runTracklogScanAndNotifyWeb();
        }

        @JavascriptInterface
        public void disconnectFolder() {
            SharedPreferences prefs = getSharedPreferences(TracklogScanner.PREFS_NAME, MODE_PRIVATE);
            String uriStr = prefs.getString(TracklogScanner.KEY_TREE_URI, null);
            if (uriStr != null) {
                try {
                    getContentResolver().releasePersistableUriPermission(
                            Uri.parse(uriStr),
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                } catch (Exception ignored) {}
            }
            prefs.edit()
                    .remove(TracklogScanner.KEY_TREE_URI)
                    .remove(TracklogScanner.KEY_TREE_LABEL)
                    .remove(TracklogScanner.KEY_LAST_SCAN_AT)
                    .remove(TracklogScanner.KEY_CACHED_COUNT)
                    .apply();
            TracklogSyncJobService.cancel(getApplicationContext());
        }

        @JavascriptInterface
        public void setBackgroundSyncConfig(String serverUrl, String token, boolean enabled) {
            SharedPreferences prefs = getSharedPreferences(TracklogScanner.PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                    .putString(TracklogScanner.KEY_CLOUD_URL, serverUrl != null ? serverUrl : "")
                    .putString(TracklogScanner.KEY_CLOUD_TOKEN, token != null ? token : "")
                    .putBoolean(TracklogScanner.KEY_BG_SYNC_ENABLED, enabled)
                    .apply();
            if (enabled && serverUrl != null && !serverUrl.isEmpty() && token != null && !token.isEmpty()) {
                TracklogSyncJobService.schedule(getApplicationContext());
            } else {
                TracklogSyncJobService.cancel(getApplicationContext());
            }
        }
    }
}
