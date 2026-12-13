/**
 * Core wear, airtime, seasonal rollup, and dual-trigger maintenance evaluation.
 */

export const MAINTENANCE_TYPES = {
  TRIM_CHECK: 'trim_check',
  FULL_INSPECTION: 'full_inspection',
  LINE_REPLACEMENT: 'line_replacement',
  POROSITY_TEST: 'porosity_test',
  REPAIR: 'repair',
};

export const MAINTENANCE_LABELS = {
  trim_check: 'Line Trim Check',
  full_inspection: 'Full 2-Year / J-Check',
  line_replacement: 'Line Set Replacement',
  porosity_test: 'Porosity & Tear Test',
  repair: 'Canopy / Line Repair',
};

export const GLIDER_STATUS = {
  ACTIVE: 'active',
  BACKUP: 'backup',
  DEMO: 'demo',
  SOLD: 'sold',
  RETIRED: 'retired',
};

export const ALERT_LEVEL = {
  OK: 'ok',
  DUE_SOON: 'due_soon',
  OVERDUE: 'overdue',
  NONE: 'none',
};

export const DEFAULT_INTERVALS_BY_CLASS = {
  'EN-A': { trimHours: 100, trimMonths: 24, checkHours: 150, checkMonths: 24 },
  'EN-B': { trimHours: 80, trimMonths: 18, checkHours: 150, checkMonths: 24 },
  'EN-C': { trimHours: 50, trimMonths: 12, checkHours: 100, checkMonths: 24 },
  'EN-D': { trimHours: 35, trimMonths: 12, checkHours: 80, checkMonths: 18 },
  CCC: { trimHours: 25, trimMonths: 6, checkHours: 60, checkMonths: 12 },
  TANDEM: { trimHours: 80, trimMonths: 12, checkHours: 120, checkMonths: 12 },
  DEFAULT: { trimHours: 60, trimMonths: 12, checkHours: 120, checkMonths: 24 },
};

export function getDefaultIntervals(faiClass = '') {
  const norm = String(faiClass || '').toUpperCase().trim();
  if (DEFAULT_INTERVALS_BY_CLASS[norm]) return { ...DEFAULT_INTERVALS_BY_CLASS[norm] };
  if (norm.includes('CCC')) return { ...DEFAULT_INTERVALS_BY_CLASS.CCC };
  if (norm.includes('D')) return { ...DEFAULT_INTERVALS_BY_CLASS['EN-D'] };
  if (norm.includes('C')) return { ...DEFAULT_INTERVALS_BY_CLASS['EN-C'] };
  if (norm.includes('B')) return { ...DEFAULT_INTERVALS_BY_CLASS['EN-B'] };
  if (norm.includes('A')) return { ...DEFAULT_INTERVALS_BY_CLASS['EN-A'] };
  if (norm.includes('BI') || norm.includes('TANDEM')) return { ...DEFAULT_INTERVALS_BY_CLASS.TANDEM };
  return { ...DEFAULT_INTERVALS_BY_CLASS.DEFAULT };
}

export function secondsToHours(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.round((seconds / 3600) * 100) / 100;
}

export function formatHours(hours, mode = 'decimal') {
  const safe = Number.isFinite(hours) && hours > 0 ? hours : 0;
  if (mode === 'hm') {
    const totalMinutes = Math.round(safe * 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return m > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
  }
  return `${safe.toFixed(1)} h`;
}

export function monthsBetween(fromIso, toDate = new Date()) {
  if (!fromIso) return 0;
  const start = new Date(fromIso);
  if (Number.isNaN(start.getTime())) return 0;
  const end = toDate instanceof Date ? toDate : new Date(toDate);
  const diffMs = end.getTime() - start.getTime();
  if (diffMs <= 0) return 0;
  return Math.round((diffMs / (1000 * 60 * 60 * 24 * 30.4375)) * 10) / 10;
}

/**
 * World XContest season runs Oct 1 -> Sep 30 (Oct 1, 2026 starts season 2027).
 */
export function getXContestSeason(dateIso) {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return new Date().getUTCFullYear();
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  return month >= 10 ? year + 1 : year;
}

export function evaluateMaintenanceSchedule({
  hoursSince,
  monthsSince,
  hourLimit,
  monthLimit,
  warningRatio = 0.8,
}) {
  const hasHourLimit = Number.isFinite(hourLimit) && hourLimit > 0;
  const hasMonthLimit = Number.isFinite(monthLimit) && monthLimit > 0;

  if (!hasHourLimit && !hasMonthLimit) {
    return {
      level: ALERT_LEVEL.NONE,
      hoursSince: Math.round(hoursSince * 10) / 10,
      monthsSince: Math.round(monthsSince * 10) / 10,
      hourLimit: null,
      monthLimit: null,
      hourRatio: 0,
      monthRatio: 0,
      dominantTrigger: null,
      dominantRatio: 0,
      hoursRemaining: null,
      monthsRemaining: null,
    };
  }

  const hourRatio = hasHourLimit ? hoursSince / hourLimit : 0;
  const monthRatio = hasMonthLimit ? monthsSince / monthLimit : 0;
  const dominantTrigger = hourRatio >= monthRatio ? 'hours' : 'months';
  const dominantRatio = Math.max(hourRatio, monthRatio);

  let level = ALERT_LEVEL.OK;
  if (dominantRatio >= 1) level = ALERT_LEVEL.OVERDUE;
  else if (dominantRatio >= warningRatio) level = ALERT_LEVEL.DUE_SOON;

  return {
    level,
    hoursSince: Math.round(hoursSince * 10) / 10,
    monthsSince: Math.round(monthsSince * 10) / 10,
    hourLimit: hasHourLimit ? hourLimit : null,
    monthLimit: hasMonthLimit ? monthLimit : null,
    hourRatio: Math.round(hourRatio * 1000) / 1000,
    monthRatio: Math.round(monthRatio * 1000) / 1000,
    dominantTrigger,
    dominantRatio: Math.round(dominantRatio * 1000) / 1000,
    hoursRemaining: hasHourLimit ? Math.round((hourLimit - hoursSince) * 10) / 10 : null,
    monthsRemaining: hasMonthLimit ? Math.round((monthLimit - monthsSince) * 10) / 10 : null,
  };
}

function findLatestEvent(events, allowedTypes) {
  return (
    events
      .filter((e) => allowedTypes.includes(e.type) && e.date)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0] || null
  );
}

function sumFlightHoursAfter(flights, afterDateIso) {
  if (!afterDateIso) {
    return secondsToHours(flights.reduce((acc, f) => acc + (f.durationSec || 0), 0));
  }
  const cutoff = new Date(afterDateIso).getTime();
  const totalSec = flights.reduce((acc, f) => {
    const t = new Date(f.date).getTime();
    return t > cutoff ? acc + (f.durationSec || 0) : acc;
  }, 0);
  return secondsToHours(totalSec);
}

export function buildMonthlySeries(flights, now = new Date(), monthsCount = 12) {
  const end = now instanceof Date ? now : new Date(now);
  const buckets = [];
  const lookup = new Map();

  for (let i = monthsCount - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const bucket = {
      key,
      label,
      fullLabel: `${label} ${d.getUTCFullYear()}`,
      year: d.getUTCFullYear(),
      seconds: 0,
      hours: 0,
      flights: 0,
    };
    buckets.push(bucket);
    lookup.set(key, bucket);
  }

  for (const f of flights) {
    if (!f.date) continue;
    const d = new Date(f.date);
    if (Number.isNaN(d.getTime())) continue;
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const bucket = lookup.get(key);
    if (bucket) {
      bucket.seconds += f.durationSec || 0;
      bucket.flights += 1;
    }
  }

  for (const b of buckets) {
    b.hours = Math.round((b.seconds / 3600) * 10) / 10;
  }

  return buckets;
}

function startOfUtcWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay(); // 0=Sun..6=Sat -> Monday start
  const diff = (day + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

function fmtShortMonthDay(date) {
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function fmtMonthYear(date) {
  return date.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Shift an airtime chart anchor earlier (dir = -1) or later (dir = +1).
 */
export function shiftAirtimeAnchor(anchorDate, granularity = 'month', dir = -1) {
  const base = anchorDate instanceof Date ? new Date(anchorDate.getTime()) : new Date(anchorDate || Date.now());
  if (Number.isNaN(base.getTime())) return new Date();
  const sign = dir < 0 ? -1 : 1;
  if (granularity === 'day') {
    base.setUTCDate(base.getUTCDate() + sign * 15);
    return base;
  }
  if (granularity === 'week') {
    base.setUTCDate(base.getUTCDate() + sign * 42); // 6 weeks
    return base;
  }
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + sign * 6, 15));
}

/**
 * Build a scrollable airtime series at 'month' (12 mo), 'week' (12 wk), or 'day' (30 d) granularity.
 * Auto-anchors to the wing's most recent flight when anchorDate is omitted so older/sold wings
 * immediately display their active flying period instead of an empty chart.
 */
export function buildAirtimeSeries(
  flights = [],
  { granularity = 'month', anchorDate = null, now = new Date() } = {}
) {
  const validDates = (flights || [])
    .map((f) => new Date(f.date))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  const earliestFlight = validDates[0] || null;
  const latestFlight = validDates[validDates.length - 1] || null;
  const fallbackNow = now instanceof Date ? now : new Date(now);
  const rawAnchor = anchorDate ? new Date(anchorDate) : latestFlight || fallbackNow;
  const anchor = Number.isNaN(rawAnchor.getTime()) ? fallbackNow : rawAnchor;

  const buckets = [];
  const lookup = new Map();
  let windowStart;
  let windowEnd;
  let rangeLabel = '';

  if (granularity === 'day') {
    const count = 30;
    const endDay = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate()));
    windowStart = new Date(endDay.getTime());
    windowStart.setUTCDate(endDay.getUTCDate() - (count - 1));
    windowEnd = new Date(Date.UTC(endDay.getUTCFullYear(), endDay.getUTCMonth(), endDay.getUTCDate(), 23, 59, 59, 999));

    for (let i = count - 1; i >= 0; i -= 1) {
      const d = new Date(endDay.getTime());
      d.setUTCDate(endDay.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      const showTick = i === 0 || i === count - 1 || (i % 5 === 0 && i >= 4 && i <= count - 5);
      const label = showTick ? fmtShortMonthDay(d) : '';
      const bucket = {
        key,
        label,
        fullLabel: `${fmtShortMonthDay(d)}, ${d.getUTCFullYear()}`,
        seconds: 0,
        hours: 0,
        flights: 0,
      };
      buckets.push(bucket);
      lookup.set(key, bucket);
    }
    rangeLabel = `${fmtShortMonthDay(windowStart)} – ${fmtShortMonthDay(endDay)}, ${endDay.getUTCFullYear()}`;
  } else if (granularity === 'week') {
    const count = 12;
    const endWeekStart = startOfUtcWeek(anchor);
    windowStart = new Date(endWeekStart.getTime());
    windowStart.setUTCDate(endWeekStart.getUTCDate() - (count - 1) * 7);
    windowEnd = new Date(endWeekStart.getTime());
    windowEnd.setUTCDate(endWeekStart.getUTCDate() + 6);
    windowEnd.setUTCHours(23, 59, 59, 999);

    for (let i = count - 1; i >= 0; i -= 1) {
      const ws = new Date(endWeekStart.getTime());
      ws.setUTCDate(endWeekStart.getUTCDate() - i * 7);
      const we = new Date(ws.getTime());
      we.setUTCDate(ws.getUTCDate() + 6);
      const key = ws.toISOString().slice(0, 10);
      const bucket = {
        key,
        label: fmtShortMonthDay(ws),
        fullLabel: `Wk of ${fmtShortMonthDay(ws)} – ${fmtShortMonthDay(we)}, ${ws.getUTCFullYear()}`,
        seconds: 0,
        hours: 0,
        flights: 0,
      };
      buckets.push(bucket);
      lookup.set(key, bucket);
    }
    rangeLabel = `${fmtShortMonthDay(windowStart)} – ${fmtShortMonthDay(windowEnd)}, ${windowEnd.getUTCFullYear()}`;
  } else {
    const count = 12;
    const endMonth = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    windowStart = new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth() - (count - 1), 1));
    windowEnd = new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth() + 1, 0, 23, 59, 59, 999));

    for (let i = count - 1; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const shortYr = String(d.getUTCFullYear()).slice(-2);
      const label = d.getUTCMonth() === 0 || i === count - 1 ? `${mon} '${shortYr}` : mon;
      const bucket = {
        key,
        label,
        fullLabel: `${mon} ${d.getUTCFullYear()}`,
        year: d.getUTCFullYear(),
        seconds: 0,
        hours: 0,
        flights: 0,
      };
      buckets.push(bucket);
      lookup.set(key, bucket);
    }
    rangeLabel = `${fmtMonthYear(windowStart)} – ${fmtMonthYear(endMonth)}`;
  }

  let totalSecondsInWindow = 0;
  let totalFlightsInWindow = 0;

  for (const f of flights || []) {
    if (!f.date) continue;
    const d = new Date(f.date);
    if (Number.isNaN(d.getTime())) continue;
    let key;
    if (granularity === 'day') {
      key = d.toISOString().slice(0, 10);
    } else if (granularity === 'week') {
      key = startOfUtcWeek(d).toISOString().slice(0, 10);
    } else {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    }
    const bucket = lookup.get(key);
    if (bucket) {
      bucket.seconds += f.durationSec || 0;
      bucket.flights += 1;
      totalSecondsInWindow += f.durationSec || 0;
      totalFlightsInWindow += 1;
    }
  }

  for (const b of buckets) {
    b.hours = Math.round((b.seconds / 3600) * 10) / 10;
  }

  const latestCeiling = latestFlight && latestFlight.getTime() > fallbackNow.getTime() ? latestFlight : fallbackNow;
  const hasEarlier = Boolean(earliestFlight && earliestFlight.getTime() < windowStart.getTime());
  const hasLater = windowEnd.getTime() < latestCeiling.getTime() - 24 * 3600 * 1000;

  return {
    granularity,
    anchorIso: anchor.toISOString(),
    rangeLabel,
    windowStartIso: windowStart.toISOString(),
    windowEndIso: windowEnd.toISOString(),
    hasEarlier,
    hasLater,
    totalHoursInWindow: Math.round((totalSecondsInWindow / 3600) * 10) / 10,
    totalFlightsInWindow,
    buckets,
  };
}

/**
 * Aggregate launch locations (name, country, averaged GPS coordinates, hours, flights, best XC)
 * for a wing's flights.
 */
export function computeSiteBreakdown(flights = []) {
  const siteMap = new Map();

  for (const f of flights || []) {
    const rawName = String(f.takeoff || '').trim() || 'Unknown Launch';
    const hasCoords = Number.isFinite(Number(f.lat)) && Number.isFinite(Number(f.lon)) && (Number(f.lat) !== 0 || Number(f.lon) !== 0);
    const lat = hasCoords ? Number(f.lat) : null;
    const lon = hasCoords ? Number(f.lon) : null;

    const key =
      rawName !== 'Unknown Launch'
        ? `${rawName.toLowerCase()}|${String(f.country || '').toUpperCase()}`
        : hasCoords
          ? `coord:${lat.toFixed(2)},${lon.toFixed(2)}`
          : 'unknown';

    let entry = siteMap.get(key);
    if (!entry) {
      entry = {
        key,
        name: rawName,
        country: String(f.country || '').toUpperCase(),
        flights: 0,
        seconds: 0,
        maxDistanceKm: 0,
        latSum: 0,
        lonSum: 0,
        coordCount: 0,
        lastFlightDate: f.date || null,
      };
      siteMap.set(key, entry);
    }

    entry.flights += 1;
    entry.seconds += f.durationSec || 0;
    entry.maxDistanceKm = Math.max(entry.maxDistanceKm, Number(f.distanceKm) || 0);
    if (f.date && (!entry.lastFlightDate || f.date > entry.lastFlightDate)) {
      entry.lastFlightDate = f.date;
    }
    if (hasCoords) {
      entry.latSum += lat;
      entry.lonSum += lon;
      entry.coordCount += 1;
    }
  }

  const sites = Array.from(siteMap.values())
    .map((s) => ({
      key: s.key,
      name: s.name,
      country: s.country,
      flights: s.flights,
      hours: Math.round((s.seconds / 3600) * 10) / 10,
      maxDistanceKm: Math.round(s.maxDistanceKm * 10) / 10,
      lat: s.coordCount > 0 ? Math.round((s.latSum / s.coordCount) * 100000) / 100000 : null,
      lon: s.coordCount > 0 ? Math.round((s.lonSum / s.coordCount) * 100000) / 100000 : null,
      lastFlightDate: s.lastFlightDate,
    }))
    .sort((a, b) => b.hours - a.hours || b.flights - a.flights);

  return {
    sites,
    mappedCount: sites.filter((s) => s.lat !== null && s.lon !== null).length,
    totalCount: sites.length,
  };
}

export function computeGliderMetrics(glider, assignedFlights, maintenanceEvents, now = new Date()) {
  const flights = [...(assignedFlights || [])].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  const events = [...(maintenanceEvents || [])].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const loggedSeconds = flights.reduce((acc, f) => acc + (f.durationSec || 0), 0);
  const loggedHours = secondsToHours(loggedSeconds);
  const priorHours = Number(glider.initialHours) || 0;
  const kitingHours = Number(glider.kitingHours) || 0;
  const kitingWeight = Number.isFinite(glider.kitingWearWeight) ? glider.kitingWearWeight : 1.0;

  const totalFlightHours = Math.round((loggedHours + priorHours) * 10) / 10;
  const totalWearHours = Math.round((loggedHours + priorHours + kitingHours * kitingWeight) * 10) / 10;
  const totalDistanceKm = Math.round(flights.reduce((acc, f) => acc + (f.distanceKm || 0), 0) * 10) / 10;
  const longestFlightSec = flights.reduce((max, f) => Math.max(max, f.durationSec || 0), 0);

  const lastFlightDate = flights[0]?.date || null;
  const firstFlightDate = flights[flights.length - 1]?.date || null;
  const baselineDate = glider.purchaseDate || firstFlightDate || null;

  const lastTrimEvent = findLatestEvent(events, [
    MAINTENANCE_TYPES.TRIM_CHECK,
    MAINTENANCE_TYPES.FULL_INSPECTION,
  ]);
  const lastInspectionEvent = findLatestEvent(events, [MAINTENANCE_TYPES.FULL_INSPECTION]);
  const latestPorosityEvent = events.find((e) => Number.isFinite(e.porositySec));

  const hoursSinceTrim = lastTrimEvent ? sumFlightHoursAfter(flights, lastTrimEvent.date) : totalWearHours;
  const monthsSinceTrim = monthsBetween(lastTrimEvent ? lastTrimEvent.date : baselineDate, now);

  const hoursSinceInspection = lastInspectionEvent
    ? sumFlightHoursAfter(flights, lastInspectionEvent.date)
    : totalWearHours;
  const monthsSinceInspection = monthsBetween(
    lastInspectionEvent ? lastInspectionEvent.date : baselineDate,
    now
  );

  const defaults = getDefaultIntervals(glider.faiClass);
  const trimHourLimit = glider.trimIntervalHours ?? defaults.trimHours;
  const trimMonthLimit = glider.trimIntervalMonths ?? defaults.trimMonths;
  const checkHourLimit = glider.inspectionIntervalHours ?? defaults.checkHours;
  const checkMonthLimit = glider.inspectionIntervalMonths ?? defaults.checkMonths;

  const isTracked =
    glider.status !== GLIDER_STATUS.RETIRED &&
    glider.status !== GLIDER_STATUS.SOLD &&
    glider.status !== GLIDER_STATUS.DEMO;

  const inactiveSchedule = (hoursSince, monthsSince, hourLimit, monthLimit) => ({
    level: ALERT_LEVEL.NONE,
    hoursSince: Math.round(hoursSince * 10) / 10,
    monthsSince: Math.round(monthsSince * 10) / 10,
    hourLimit,
    monthLimit,
    hourRatio: 0,
    monthRatio: 0,
    dominantTrigger: null,
    dominantRatio: 0,
    hoursRemaining: null,
    monthsRemaining: null,
  });

  const trimStatus = isTracked
    ? evaluateMaintenanceSchedule({
        hoursSince: hoursSinceTrim,
        monthsSince: monthsSinceTrim,
        hourLimit: trimHourLimit,
        monthLimit: trimMonthLimit,
      })
    : inactiveSchedule(hoursSinceTrim, monthsSinceTrim, trimHourLimit, trimMonthLimit);

  const inspectionStatus = isTracked
    ? evaluateMaintenanceSchedule({
        hoursSince: hoursSinceInspection,
        monthsSince: monthsSinceInspection,
        hourLimit: checkHourLimit,
        monthLimit: checkMonthLimit,
      })
    : inactiveSchedule(hoursSinceInspection, monthsSinceInspection, checkHourLimit, checkMonthLimit);

  const severityOrder = {
    [ALERT_LEVEL.OVERDUE]: 3,
    [ALERT_LEVEL.DUE_SOON]: 2,
    [ALERT_LEVEL.OK]: 1,
    [ALERT_LEVEL.NONE]: 0,
  };
  const overallAlert =
    severityOrder[trimStatus.level] >= severityOrder[inspectionStatus.level]
      ? trimStatus.level
      : inspectionStatus.level;

  const seasonMap = new Map();
  for (const f of flights) {
    const season = f.season || getXContestSeason(f.date);
    const entry = seasonMap.get(season) || { season, flights: 0, seconds: 0, distanceKm: 0, lastDate: f.date };
    entry.flights += 1;
    entry.seconds += f.durationSec || 0;
    entry.distanceKm += f.distanceKm || 0;
    if (f.date && (!entry.lastDate || f.date > entry.lastDate)) entry.lastDate = f.date;
    seasonMap.set(season, entry);
  }
  const bySeason = Array.from(seasonMap.values())
    .sort((a, b) => b.season - a.season)
    .map((s) => ({
      season: s.season,
      flights: s.flights,
      hours: secondsToHours(s.seconds),
      distanceKm: Math.round(s.distanceKm * 10) / 10,
      lastDate: s.lastDate,
    }));

  const siteSummary = computeSiteBreakdown(flights);
  const anchorForDefaultSeries = lastFlightDate ? new Date(lastFlightDate) : now;

  return {
    gliderId: glider.id,
    flightCount: flights.length,
    loggedHours: Math.round(loggedHours * 10) / 10,
    priorHours: Math.round(priorHours * 10) / 10,
    kitingHours: Math.round(kitingHours * 10) / 10,
    totalFlightHours,
    totalWearHours,
    totalDistanceKm,
    avgFlightHours: flights.length > 0 ? Math.round((loggedHours / flights.length) * 100) / 100 : 0,
    longestFlightHours: secondsToHours(longestFlightSec),
    firstFlightDate,
    lastFlightDate,
    lastTrimEvent,
    lastInspectionEvent,
    latestPorositySec: latestPorosityEvent ? latestPorosityEvent.porositySec : null,
    trimStatus,
    inspectionStatus,
    overallAlert,
    bySeason,
    sites: siteSummary.sites,
    mappedSitesCount: siteSummary.mappedCount,
    monthlySeries: buildMonthlySeries(flights, anchorForDefaultSeries, 12),
    flights,
    events,
  };
}

/**
 * Strictly time-based reserve parachute repack evaluation.
 * Standard intervals are 6 or 12 months from last repack date (or manufacture date if never repacked).
 */
export function computeReserveMetrics(reserve, now = new Date()) {
  const history = [...(reserve.repackHistory || [])].sort(
    (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
  );
  const lastRepackDate = reserve.lastRepackDate || history[0]?.date || null;
  const baselineDate = lastRepackDate || reserve.manufactureDate || null;
  const intervalMonths = Number(reserve.repackIntervalMonths) > 0 ? Number(reserve.repackIntervalMonths) : 12;
  const monthsSince = monthsBetween(baselineDate, now);

  let nextDueDate = null;
  if (baselineDate) {
    const d = new Date(baselineDate);
    if (!Number.isNaN(d.getTime())) {
      d.setUTCMonth(d.getUTCMonth() + Math.round(intervalMonths));
      nextDueDate = d.toISOString().slice(0, 10);
    }
  }

  let ageYears = null;
  if (reserve.manufactureDate) {
    const m = monthsBetween(reserve.manufactureDate, now);
    ageYears = Math.round((m / 12) * 10) / 10;
  }

  const isTracked =
    reserve.status !== GLIDER_STATUS.RETIRED &&
    reserve.status !== GLIDER_STATUS.SOLD &&
    reserve.status !== GLIDER_STATUS.DEMO;

  const schedule = isTracked
    ? evaluateMaintenanceSchedule({
        hoursSince: 0,
        monthsSince,
        hourLimit: null,
        monthLimit: intervalMonths,
        warningRatio: 0.8,
      })
    : {
        level: ALERT_LEVEL.NONE,
        hoursSince: 0,
        monthsSince: Math.round(monthsSince * 10) / 10,
        hourLimit: null,
        monthLimit: intervalMonths,
        hourRatio: 0,
        monthRatio: 0,
        dominantTrigger: null,
        dominantRatio: 0,
        hoursRemaining: null,
        monthsRemaining: null,
      };

  return {
    reserveId: reserve.id,
    lastRepackDate,
    nextDueDate,
    intervalMonths,
    monthsSince: schedule.monthsSince,
    monthsRemaining: schedule.monthsRemaining,
    ageYears,
    repackCount: history.length,
    history,
    repackStatus: schedule,
    overallAlert: schedule.level,
  };
}

export function computeFleetSummary(gliders, metricsByGliderId, now = new Date(), reserveMetricsList = []) {
  const currentSeason = getXContestSeason(now.toISOString());
  let activeCount = 0;
  let totalHours = 0;
  let seasonHours = 0;
  let totalFlights = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;

  for (const glider of gliders) {
    const m = metricsByGliderId.get(glider.id);
    if (!m) continue;
    if (glider.status === GLIDER_STATUS.ACTIVE || glider.status === GLIDER_STATUS.BACKUP) {
      activeCount += 1;
    }
    totalHours += m.totalWearHours;
    totalFlights += m.flightCount;
    const seasonEntry = m.bySeason.find((s) => s.season === currentSeason);
    if (seasonEntry) seasonHours += seasonEntry.hours;
    if (m.overallAlert === ALERT_LEVEL.OVERDUE) overdueCount += 1;
    else if (m.overallAlert === ALERT_LEVEL.DUE_SOON) dueSoonCount += 1;
  }

  let reserveOverdueCount = 0;
  let reserveDueSoonCount = 0;
  for (const rm of reserveMetricsList || []) {
    if (rm.overallAlert === ALERT_LEVEL.OVERDUE) reserveOverdueCount += 1;
    else if (rm.overallAlert === ALERT_LEVEL.DUE_SOON) reserveDueSoonCount += 1;
  }

  return {
    currentSeason,
    totalGliders: gliders.length,
    activeCount,
    totalHours: Math.round(totalHours * 10) / 10,
    seasonHours: Math.round(seasonHours * 10) / 10,
    totalFlights,
    overdueCount,
    dueSoonCount,
    reserveOverdueCount,
    reserveDueSoonCount,
  };
}
