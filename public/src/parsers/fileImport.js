/**
 * Multi-format file importer & deduplicator:
 *   - XContest "My Flights -> Export: JSON" (ideal fallback for private flights)
 *   - Raw .igc tracklogs (XCTrack, FlySkyHy, Oudie, Skytraxx)
 *   - Generic .csv logbooks
 *   - Full Paraglider Hours Tracker Backup/Restore JSON
 */

import { getXContestSeason } from '../core/metrics.js';

export function parseDurationToSeconds(raw) {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  const str = String(raw).trim();
  if (/^\d+(\.\d+)?$/.test(str)) return Math.max(0, Math.round(Number(str)));

  const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(str);
  if (iso) {
    return Math.round(Number(iso[1] || 0) * 3600 + Number(iso[2] || 0) * 60 + Number(iso[3] || 0));
  }

  const parts = str.split(':').map(Number);
  if (parts.every((n) => Number.isFinite(n))) {
    if (parts.length === 3) return Math.max(0, Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]));
    if (parts.length === 2) return Math.max(0, Math.round(parts[0] * 3600 + parts[1] * 60));
  }
  return 0;
}

function normalizeDate(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return raw.toISOString();
  const str = String(raw).trim();

  const dot = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(str);
  if (dot) {
    const day = Number(dot[1]);
    const month = Number(dot[2]);
    let year = Number(dot[3]);
    if (year < 100) year += 2000;
    return new Date(
      Date.UTC(year, month - 1, day, Number(dot[4] || 12), Number(dot[5] || 0), Number(dot[6] || 0))
    ).toISOString();
  }

  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function durationFromTimestamps(startIso, endIso) {
  if (!startIso || !endIso) return 0;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  return !Number.isNaN(s) && !Number.isNaN(e) && e > s ? Math.round((e - s) / 1000) : 0;
}

export function isFullBackupJson(parsed) {
  return Boolean(
    parsed &&
      typeof parsed === 'object' &&
      parsed.backupFormat === 'paraglider-hours-tracker-v1' &&
      Array.isArray(parsed.gliders) &&
      Array.isArray(parsed.flights)
  );
}

export function parseXContestJson(jsonText) {
  let parsed;
  try {
    parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  } catch (err) {
    throw new Error(`Invalid JSON: ${err.message}`);
  }

  if (isFullBackupJson(parsed)) {
    return { kind: 'backup', backup: parsed };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed?.items || parsed?.flights || parsed?.data || parsed?.results || null;

  if (!Array.isArray(list)) {
    throw new Error('Unrecognized JSON structure. Expected an XContest export or a tracker backup file.');
  }

  const flights = list
    .filter((rec) => rec && typeof rec === 'object')
    .map((rec, index) => {
      const startRaw =
        rec.pointStart?.time || rec.startTime || rec.start?.time || rec.timeStart || rec.date || rec.takeoffTime;
      const endRaw = rec.pointEnd?.time || rec.endTime || rec.end?.time || rec.timeEnd || rec.landingTime;
      const date = normalizeDate(startRaw) || new Date().toISOString();

      let durationSec = parseDurationToSeconds(
        rec.stats?.duration ?? rec.durationSec ?? rec.duration ?? rec.airtime ?? rec.flightTime ?? rec.route?.duration
      );
      if (!durationSec && endRaw) {
        durationSec = durationFromTimestamps(date, normalizeDate(endRaw));
      }

      const gliderObj = typeof rec.glider === 'object' && rec.glider !== null ? rec.glider : null;
      const gliderName = (
        gliderObj?.name ||
        [gliderObj?.manufacturer, gliderObj?.model].filter(Boolean).join(' ') ||
        (typeof rec.glider === 'string' ? rec.glider : '') ||
        rec.gliderName ||
        [rec.gliderManufacturer, rec.gliderModel].filter(Boolean).join(' ') ||
        'Unknown Glider'
      ).trim();

      const faiClass = String(
        gliderObj?.faiClass || gliderObj?.category || rec.faiClass || rec.gliderClass || rec.class || ''
      ).trim();

      const takeoff =
        rec.takeoff?.name ||
        (typeof rec.takeoff === 'string' ? rec.takeoff : '') ||
        rec.site ||
        rec.launch ||
        'Unknown Launch';

      const distanceKm = Number(rec.route?.distance ?? rec.league?.route?.distance ?? rec.distanceKm ?? rec.distance ?? 0) || 0;
      const points = Number(rec.route?.points ?? rec.league?.route?.points ?? rec.points ?? rec.score ?? 0) || 0;

      return {
        id: String(
          rec.id ||
            rec.flightId ||
            rec.url ||
            `xcjson-${date.slice(0, 16)}-${gliderName.toLowerCase().replace(/\s+/g, '_')}-${durationSec}-${index}`
        ),
        date,
        season: rec.season ? Number(rec.season) : getXContestSeason(date),
        gliderName,
        faiClass,
        durationSec,
        distanceKm: Math.round(distanceKm * 100) / 100,
        points: Math.round(points * 100) / 100,
        routeType: rec.route?.type || rec.league?.route?.type || rec.routeType || 'Free flight',
        takeoff,
        country: rec.takeoff?.countryIso || rec.country || '',
        url: rec.url || rec.detailUrl || null,
        source: 'xcontest_json',
      };
    });

  return { kind: 'flights', flights };
}

export function parseIgcFile(igcText, fileName = 'flight.igc') {
  const lines = String(igcText || '').split(/\r?\n/);
  let dateStr = null;
  let gliderName = '';
  let takeoff = '';
  let firstB = null;
  let lastB = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.length >= 5 && line[0] === 'H') {
      const code = line.slice(2, 5).toUpperCase();
      if (code === 'DTE') {
        const m = /(\d{2})(\d{2})(\d{2})/.exec(line.slice(5));
        if (m) {
          const yy = Number(m[3]);
          dateStr = `${yy >= 70 ? 1900 + yy : 2000 + yy}-${m[2]}-${m[1]}`;
        }
        continue;
      }
      if (code === 'GTY') {
        const idx = line.indexOf(':');
        if (idx !== -1) {
          const val = line.slice(idx + 1).trim();
          if (val && val !== '?') gliderName = val;
        }
        continue;
      }
      if (code === 'SIT') {
        const idx = line.indexOf(':');
        if (idx !== -1) {
          const val = line.slice(idx + 1).trim();
          if (val && val !== '?') takeoff = val;
        }
        continue;
      }
    }
    if (line[0] === 'B' && line.length >= 7) {
      const hh = Number(line.slice(1, 3));
      const mm = Number(line.slice(3, 5));
      const ss = Number(line.slice(5, 7));
      if (Number.isFinite(hh) && Number.isFinite(mm) && Number.isFinite(ss)) {
        const sec = hh * 3600 + mm * 60 + ss;
        if (firstB === null) firstB = sec;
        lastB = sec;
      }
    }
  }

  if (!dateStr && firstB === null) {
    throw new Error(`No valid IGC date or B-records found in ${fileName}`);
  }

  const baseDate = dateStr || new Date().toISOString().slice(0, 10);
  let durationSec = 0;
  let startIso = `${baseDate}T12:00:00.000Z`;

  if (firstB !== null && lastB !== null) {
    if (lastB >= firstB) {
      durationSec = lastB - firstB;
    } else {
      const wrapped = lastB + 86400 - firstB;
      durationSec = wrapped <= 57600 ? wrapped : 0;
    }
    const h = String(Math.floor(firstB / 3600) % 24).padStart(2, '0');
    const m = String(Math.floor((firstB % 3600) / 60)).padStart(2, '0');
    const s = String(firstB % 60).padStart(2, '0');
    startIso = `${baseDate}T${h}:${m}:${s}.000Z`;
  }

  return {
    id: `igc-${baseDate}-${firstB || 0}-${durationSec}-${fileName}`,
    date: startIso,
    season: getXContestSeason(startIso),
    gliderName: gliderName || 'Unknown Glider',
    faiClass: '',
    durationSec,
    distanceKm: 0,
    points: 0,
    routeType: 'IGC Track',
    takeoff: takeoff || fileName.replace(/\.igc$/i, ''),
    country: '',
    url: null,
    source: 'igc_upload',
  };
}

export function parseCsvFlights(csvText) {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) throw new Error('CSV needs a header row and at least one flight row.');

  const splitRow = (row) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const findCol = (names) => headers.findIndex((h) => names.some((n) => h.includes(n)));
  const dateCol = findCol(['date', 'start', 'time']);
  const gliderCol = findCol(['glider', 'wing']);
  const durCol = findCol(['duration', 'airtime', 'hours', 'length']);
  const distCol = findCol(['distance', 'km']);
  const takeoffCol = findCol(['takeoff', 'launch', 'site']);
  const classCol = findCol(['class', 'fai', 'en']);

  if (dateCol === -1 || gliderCol === -1) {
    throw new Error('CSV must include "date" and "glider" (or "wing") columns.');
  }

  const flights = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitRow(lines[i]);
    const date = normalizeDate(cols[dateCol]);
    if (!date) continue;
    const gliderName = cols[gliderCol] || 'Unknown Glider';
    const rawDur = durCol !== -1 ? cols[durCol] : '';
    const durationSec =
      durCol !== -1 && headers[durCol].includes('hour') && /^\d+(\.\d+)?$/.test(rawDur)
        ? Math.round(Number(rawDur) * 3600)
        : parseDurationToSeconds(rawDur);

    flights.push({
      id: `csv-${date.slice(0, 16)}-${gliderName.toLowerCase().replace(/\s+/g, '_')}-${durationSec}-${i}`,
      date,
      season: getXContestSeason(date),
      gliderName,
      faiClass: classCol !== -1 ? cols[classCol] || '' : '',
      durationSec,
      distanceKm: distCol !== -1 ? Number(cols[distCol]) || 0 : 0,
      points: 0,
      routeType: 'CSV Import',
      takeoff: takeoffCol !== -1 && cols[takeoffCol] ? cols[takeoffCol] : 'Unknown Launch',
      country: '',
      url: null,
      source: 'csv_import',
    });
  }
  return flights;
}

/**
 * Deduplicate incoming flights against existing flights.
 * Upgrades missing or corrected durations and metadata in place when re-synced.
 */
export function mergeFlightsDeduplicated(existingFlights, incomingFlights) {
  const byId = new Map();
  const byFingerprint = new Map();

  const fpOf = (f) => {
    const minute = (f.date || '').slice(0, 16);
    const wing = (f.gliderName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return `${minute}|${wing}`;
  };

  const result = existingFlights.map((f) => ({ ...f }));
  for (const f of result) {
    byId.set(f.id, f);
    byFingerprint.set(fpOf(f), f);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const inc of incomingFlights) {
    const byExactId = byId.get(inc.id);
    const existing = byExactId || byFingerprint.get(fpOf(inc));
    if (existing) {
      let changed = false;
      const incomingDur = Number(inc.durationSec) || 0;
      const existingDur = Number(existing.durationSec) || 0;

      if (
        (existingDur === 0 && incomingDur > 0) ||
        (byExactId && incomingDur > 0 && incomingDur !== existingDur)
      ) {
        existing.durationSec = incomingDur;
        existing.durationMissing = false;
        changed = true;
      }
      if (
        (!existing.gliderName || existing.gliderName === 'Unknown Glider') &&
        inc.gliderName &&
        inc.gliderName !== 'Unknown Glider'
      ) {
        existing.gliderName = inc.gliderName;
        changed = true;
      }
      if (!existing.faiClass && inc.faiClass) {
        existing.faiClass = inc.faiClass;
        changed = true;
      }
      if (
        (!existing.takeoff || existing.takeoff === 'Unknown Launch' || existing.takeoff.endsWith('...')) &&
        inc.takeoff &&
        inc.takeoff !== 'Unknown Launch'
      ) {
        existing.takeoff = inc.takeoff;
        changed = true;
      }

      if (changed) updatedCount += 1;
      else skippedCount += 1;
      continue;
    }
    const copy = { ...inc };
    result.push(copy);
    byId.set(copy.id, copy);
    byFingerprint.set(fpOf(copy), copy);
    addedCount += 1;
  }

  result.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return { merged: result, addedCount, updatedCount, skippedCount };
}
