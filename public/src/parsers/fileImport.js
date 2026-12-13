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

function normalizeFaiClass(raw = '') {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'A') return 'EN-A';
  if (s === 'B') return 'EN-B';
  if (s === 'C') return 'EN-C';
  if (s === 'D') return 'EN-D';
  if (s === 'T' || s === 'BI') return 'Tandem';
  if (s === 'CCC' || s.startsWith('EN-') || s === 'TANDEM') return s === 'TANDEM' ? 'Tandem' : s;
  return String(raw || '').trim();
}

function normalizeRouteType(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return 'Free flight';
  const upper = s.toUpperCase();
  if (upper === 'FREE_FLIGHT') return 'Free flight';
  if (upper === 'FREE_TRIANGLE' || upper === 'FLAT_TRIANGLE') return 'Free triangle';
  if (upper === 'FAI_TRIANGLE') return 'FAI triangle';
  if (upper === 'CLOSED_FAI_TRIANGLE') return 'Closed FAI triangle';
  return s;
}

function canonicalFlightId(url, fallbackId) {
  if (url && /\/flights\/detail:/i.test(String(url))) {
    return `xc:${String(url).replace(/^https?:\/\/[^/]+/, '')}`;
  }
  return String(fallbackId);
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
        rec.stats?.duration ??
          rec.durationSec ??
          rec.duration ??
          rec.airtime ??
          rec.flightTime ??
          rec.league?.route?.duration ??
          rec.route?.duration
      );
      if (!durationSec && endRaw) {
        durationSec = durationFromTimestamps(date, normalizeDate(endRaw));
      }

      const gliderObj = typeof rec.glider === 'object' && rec.glider !== null ? rec.glider : null;
      const gliderName = (
        gliderObj?.nameCompact ||
        gliderObj?.name ||
        [gliderObj?.manufacturer, gliderObj?.model].filter(Boolean).join(' ') ||
        (typeof rec.glider === 'string' ? rec.glider : '') ||
        rec.gliderName ||
        [rec.gliderManufacturer, rec.gliderModel].filter(Boolean).join(' ') ||
        'Unknown Glider'
      ).trim();

      const faiClass = normalizeFaiClass(
        gliderObj?.subclass ||
          gliderObj?.faiClass ||
          gliderObj?.category ||
          rec.faiClass ||
          rec.gliderClass ||
          rec.class ||
          ''
      );

      const takeoff =
        rec.takeoff?.name ||
        rec.site?.name ||
        (typeof rec.takeoff === 'string' ? rec.takeoff : '') ||
        rec.site ||
        rec.launch ||
        'Unknown Launch';

      const distanceKm =
        Number(rec.league?.route?.distance ?? rec.route?.distance ?? rec.distanceKm ?? rec.distance ?? 0) || 0;
      const points =
        Number(rec.league?.route?.points ?? rec.route?.points ?? rec.points ?? rec.score ?? 0) || 0;
      const flightUrl = rec.league?.flight?.link || rec.url || rec.detailUrl || null;
      const rawLat = rec.pointStart?.latitude ?? rec.takeoff?.latitude ?? rec.lat;
      const rawLon = rec.pointStart?.longitude ?? rec.takeoff?.longitude ?? rec.lon;
      const lat = Number.isFinite(Number(rawLat)) && Number(rawLat) !== 0 ? Math.round(Number(rawLat) * 100000) / 100000 : null;
      const lon = Number.isFinite(Number(rawLon)) && Number(rawLon) !== 0 ? Math.round(Number(rawLon) * 100000) / 100000 : null;

      return {
        id: canonicalFlightId(
          flightUrl,
          rec.id ||
            rec.flightId ||
            `xcjson-${date.slice(0, 16)}-${gliderName.toLowerCase().replace(/\s+/g, '_')}-${durationSec}-${index}`
        ),
        date,
        season: rec.season ? Number(rec.season) : getXContestSeason(date),
        gliderName,
        faiClass,
        durationSec,
        durationMissing: durationSec === 0,
        distanceKm: Math.round(distanceKm * 100) / 100,
        points: Math.round(points * 100) / 100,
        routeType: normalizeRouteType(rec.league?.route?.type || rec.route?.type || rec.routeType || 'Free flight'),
        takeoff,
        country: rec.takeoff?.countryIso || rec.country || '',
        lat,
        lon,
        url: flightUrl,
        source: 'xcontest_json',
      };
    });

  return { kind: 'flights', flights };
}

function parseIgcCoordsFromBRecord(line) {
  // Standard IGC B-record: B HHMMSS DDMMmmmN DDDMMmmmE ...
  const m = /^B\d{6}(\d{2})(\d{2})(\d{3})([NS])(\d{3})(\d{2})(\d{3})([EW])/i.exec(line);
  if (!m) return null;
  let lat = Number(m[1]) + (Number(m[2]) + Number(m[3]) / 1000) / 60;
  if (m[4].toUpperCase() === 'S') lat = -lat;
  let lon = Number(m[5]) + (Number(m[6]) + Number(m[7]) / 1000) / 60;
  if (m[8].toUpperCase() === 'W') lon = -lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return null;
  return {
    lat: Math.round(lat * 100000) / 100000,
    lon: Math.round(lon * 100000) / 100000,
  };
}

export function parseIgcFile(igcText, fileName = 'flight.igc') {
  const lines = String(igcText || '').split(/\r?\n/);
  let dateStr = null;
  let gliderName = '';
  let takeoff = '';
  let firstB = null;
  let lastB = null;
  let firstCoords = null;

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
      if (!firstCoords && line.length >= 24) {
        firstCoords = parseIgcCoordsFromBRecord(line);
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
    lat: firstCoords ? firstCoords.lat : null,
    lon: firstCoords ? firstCoords.lon : null,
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
  const findExact = (names) => {
    for (const n of names) {
      const idx = headers.indexOf(n);
      if (idx !== -1) return idx;
    }
    return -1;
  };
  const findCol = (exactNames, fallbackParts = []) => {
    const exact = findExact(exactNames);
    if (exact !== -1) return exact;
    return headers.findIndex((h) => fallbackParts.some((p) => h.includes(p)));
  };

  const dateCol = findCol(['pointstart_time', 'start_time', 'date', 'takeoff_time'], ['start', 'date']);
  const endCol = findExact(['pointend_time', 'end_time']);
  const gliderCol = findCol(['glider_namecompact', 'glider_name', 'glider', 'wing'], ['glider', 'wing']);
  const durCol = findCol(
    ['stats_duration', 'duration', 'airtime', 'flight_time', 'league_route_duration', 'hours'],
    ['duration', 'airtime', 'hours']
  );
  const distCol = findCol(['league_route_distance', 'distance_km', 'distance', 'km'], ['distance', 'km']);
  const ptsCol = findCol(['league_route_points', 'points', 'score'], ['points', 'score']);
  const routeCol = findExact(['league_route_type', 'route_type', 'route']);
  const takeoffCol = findCol(['takeoff_name', 'site_name', 'takeoff', 'launch', 'site'], ['takeoff', 'launch', 'site']);
  const countryCol = findExact(['takeoff_countryiso', 'country_iso', 'country']);
  const classCol = findCol(['glider_subclass', 'fai_class', 'glider_class', 'class'], ['subclass', 'class', 'fai']);
  const linkCol = findExact(['league_flight_link', 'url', 'detail_url']);
  const idCol = findExact(['id', 'flight_id']);
  const latCol = findCol(['pointstart_latitude', 'takeoff_latitude', 'latitude', 'lat']);
  const lonCol = findCol(['pointstart_longitude', 'takeoff_longitude', 'longitude', 'lon']);

  if (dateCol === -1 || gliderCol === -1) {
    throw new Error('CSV must include "date" (or "pointStart_time") and "glider" (or "glider_nameCompact") columns.');
  }

  const flights = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitRow(lines[i]);
    const date = normalizeDate(cols[dateCol]);
    if (!date) continue;
    const gliderName = cols[gliderCol] || 'Unknown Glider';
    const rawDur = durCol !== -1 ? cols[durCol] : '';
    let durationSec =
      durCol !== -1 && headers[durCol].includes('hour') && /^\d+(\.\d+)?$/.test(rawDur)
        ? Math.round(Number(rawDur) * 3600)
        : parseDurationToSeconds(rawDur);
    if (!durationSec && endCol !== -1 && cols[endCol]) {
      durationSec = durationFromTimestamps(date, normalizeDate(cols[endCol]));
    }
    const flightUrl = linkCol !== -1 && cols[linkCol] ? cols[linkCol] : null;
    const fallbackId =
      idCol !== -1 && cols[idCol]
        ? `xccsv-${cols[idCol]}`
        : `csv-${date.slice(0, 16)}-${gliderName.toLowerCase().replace(/\s+/g, '_')}-${durationSec}-${i}`;
    const rawLat = latCol !== -1 && cols[latCol] !== '' ? Number(cols[latCol]) : NaN;
    const rawLon = lonCol !== -1 && cols[lonCol] !== '' ? Number(cols[lonCol]) : NaN;
    const hasCoords = Number.isFinite(rawLat) && Number.isFinite(rawLon) && (rawLat !== 0 || rawLon !== 0);

    flights.push({
      id: canonicalFlightId(flightUrl, fallbackId),
      date,
      season: getXContestSeason(date),
      gliderName,
      faiClass: classCol !== -1 ? normalizeFaiClass(cols[classCol] || '') : '',
      durationSec,
      durationMissing: durationSec === 0,
      distanceKm: distCol !== -1 ? Math.round((Number(cols[distCol]) || 0) * 100) / 100 : 0,
      points: ptsCol !== -1 ? Math.round((Number(cols[ptsCol]) || 0) * 100) / 100 : 0,
      routeType: routeCol !== -1 && cols[routeCol] ? normalizeRouteType(cols[routeCol]) : 'CSV Import',
      takeoff: takeoffCol !== -1 && cols[takeoffCol] ? cols[takeoffCol] : 'Unknown Launch',
      country: countryCol !== -1 && cols[countryCol] ? cols[countryCol] : '',
      lat: hasCoords ? Math.round(rawLat * 100000) / 100000 : null,
      lon: hasCoords ? Math.round(rawLon * 100000) / 100000 : null,
      url: flightUrl,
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
      if (
        (existing.lat == null || existing.lon == null) &&
        Number.isFinite(Number(inc.lat)) &&
        Number.isFinite(Number(inc.lon)) &&
        (Number(inc.lat) !== 0 || Number(inc.lon) !== 0)
      ) {
        existing.lat = Number(inc.lat);
        existing.lon = Number(inc.lon);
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
