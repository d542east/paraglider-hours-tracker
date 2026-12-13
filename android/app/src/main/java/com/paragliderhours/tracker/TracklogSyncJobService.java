package com.paragliderhours.tracker;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Periodic Android JobService that scans the persisted XCTrack Tracklogs folder
 * in the background and merges newly recorded .igc flights into the pilot's
 * Cloudflare Workers + D1 Cloud Sync account.
 */
public class TracklogSyncJobService extends JobService {
    private static final int JOB_ID = 4201;
    private static final long PERIOD_MS = 6L * 60L * 60L * 1000L; // every 6 hours
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    public static void schedule(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return;
        ComponentName component = new ComponentName(context, TracklogSyncJobService.class);
        JobInfo job = new JobInfo.Builder(JOB_ID, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(PERIOD_MS)
                .setPersisted(true)
                .build();
        scheduler.schedule(job);
    }

    public static void cancel(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler != null) {
            scheduler.cancel(JOB_ID);
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        executor.execute(() -> {
            try {
                SharedPreferences prefs = getSharedPreferences(TracklogScanner.PREFS_NAME, MODE_PRIVATE);
                boolean enabled = prefs.getBoolean(TracklogScanner.KEY_BG_SYNC_ENABLED, false);
                String serverUrl = prefs.getString(TracklogScanner.KEY_CLOUD_URL, "");
                String token = prefs.getString(TracklogScanner.KEY_CLOUD_TOKEN, "");

                if (!enabled || serverUrl == null || serverUrl.isEmpty() || token == null || token.isEmpty()) {
                    jobFinished(params, false);
                    return;
                }

                TracklogScanner.ScanResult scan = TracklogScanner.scanPersistedFolder(getApplicationContext());
                if (scan.error == null && scan.flights.length() > 0) {
                    pushFlightsToCloud(serverUrl, token, scan);
                }
                jobFinished(params, false);
            } catch (Exception e) {
                jobFinished(params, true);
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    private static void pushFlightsToCloud(String serverUrl, String token, TracklogScanner.ScanResult scan) throws Exception {
        String base = serverUrl.replaceAll("/+$", "");
        URL url = new URL(base + "/api/cloud/sync");
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(15000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        conn.setRequestProperty("Authorization", "Bearer " + token);

        JSONObject stateObj = new JSONObject();
        stateObj.put("flights", scan.flights);
        JSONObject payload = new JSONObject();
        payload.put("state", stateObj);

        byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream out = conn.getOutputStream()) {
            out.write(bytes);
        }
        conn.getResponseCode();
        conn.disconnect();
    }
}
