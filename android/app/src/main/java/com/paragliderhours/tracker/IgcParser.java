package com.paragliderhours.tracker;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java IGC tracklog parser matching public/src/parsers/fileImport.js.
 * Reads HFDTE, HFGTY/HOGTY (glider type), HFSIT/HOSIT (launch site), and
 * first/last B-record UTC timestamps (including UTC midnight rollover).
 */
public final class IgcParser {
    private static final Pattern DATE_PATTERN = Pattern.compile("(\\d{2})(\\d{2})(\\d{2})");

    private IgcParser() {}

    public static JSONObject parse(InputStream in, String fileName) throws IOException, JSONException {
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        String dateStr = null;
        String gliderName = "";
        String takeoff = "";
        int firstB = -1;
        int lastB = -1;

        String rawLine;
        while ((rawLine = reader.readLine()) != null) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;

            if (line.length() >= 5 && line.charAt(0) == 'H') {
                String code = line.substring(2, 5).toUpperCase(Locale.US);
                if ("DTE".equals(code)) {
                    Matcher m = DATE_PATTERN.matcher(line.substring(5));
                    if (m.find()) {
                        int dd = Integer.parseInt(m.group(1));
                        int mm = Integer.parseInt(m.group(2));
                        int yy = Integer.parseInt(m.group(3));
                        int yyyy = yy >= 70 ? 1900 + yy : 2000 + yy;
                        dateStr = String.format(Locale.US, "%04d-%02d-%02d", yyyy, mm, dd);
                    }
                    continue;
                }
                if ("GTY".equals(code)) {
                    int idx = line.indexOf(':');
                    if (idx != -1) {
                        String val = line.substring(idx + 1).trim();
                        if (!val.isEmpty() && !"?".equals(val)) gliderName = val;
                    }
                    continue;
                }
                if ("SIT".equals(code)) {
                    int idx = line.indexOf(':');
                    if (idx != -1) {
                        String val = line.substring(idx + 1).trim();
                        if (!val.isEmpty() && !"?".equals(val)) takeoff = val;
                    }
                    continue;
                }
            }

            if (line.charAt(0) == 'B' && line.length() >= 7) {
                int hh = parseTwoDigits(line, 1);
                int mm = parseTwoDigits(line, 3);
                int ss = parseTwoDigits(line, 5);
                if (hh >= 0 && hh < 24 && mm >= 0 && mm < 60 && ss >= 0 && ss < 60) {
                    int sec = hh * 3600 + mm * 60 + ss;
                    if (firstB == -1) firstB = sec;
                    lastB = sec;
                }
            }
        }

        if (dateStr == null && firstB == -1) {
            return null;
        }

        String baseDate = dateStr != null ? dateStr : "1970-01-01";
        int durationSec = 0;
        String startIso = baseDate + "T12:00:00.000Z";

        if (firstB != -1 && lastB != -1) {
            if (lastB >= firstB) {
                durationSec = lastB - firstB;
            } else {
                int wrapped = lastB + 86400 - firstB;
                // Only treat as genuine UTC midnight crossing if total duration <= 16 hours
                durationSec = wrapped <= 57600 ? wrapped : 0;
            }
            int h = (firstB / 3600) % 24;
            int m = (firstB % 3600) / 60;
            int s = firstB % 60;
            startIso = String.format(Locale.US, "%sT%02d:%02d:%02d.000Z", baseDate, h, m, s);
        }

        int year = Integer.parseInt(baseDate.substring(0, 4));
        int month = Integer.parseInt(baseDate.substring(5, 7));
        int season = month >= 10 ? year + 1 : year;

        String safeName = fileName != null ? fileName : "flight.igc";
        String cleanTakeoff = !takeoff.isEmpty()
                ? takeoff
                : safeName.replaceAll("(?i)\\.igc$", "");

        JSONObject flight = new JSONObject();
        flight.put("id", "igc-" + baseDate + "-" + Math.max(0, firstB) + "-" + durationSec + "-" + safeName);
        flight.put("date", startIso);
        flight.put("season", season);
        flight.put("gliderName", gliderName.isEmpty() ? "Unknown Glider" : gliderName);
        flight.put("faiClass", "");
        flight.put("durationSec", durationSec);
        flight.put("distanceKm", 0);
        flight.put("points", 0);
        flight.put("routeType", "XCTrack IGC");
        flight.put("takeoff", cleanTakeoff);
        flight.put("country", "");
        flight.put("url", JSONObject.NULL);
        flight.put("source", "android_xctrack");
        return flight;
    }

    private static int parseTwoDigits(String s, int offset) {
        char c1 = s.charAt(offset);
        char c2 = s.charAt(offset + 1);
        if (c1 < '0' || c1 > '9' || c2 < '0' || c2 > '9') return -1;
        return (c1 - '0') * 10 + (c2 - '0');
    }
}
