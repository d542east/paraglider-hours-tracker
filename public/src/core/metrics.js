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
    const bucket = { key, label, year: d.getUTCFullYear(), seconds: 0, hours: 0, flights: 0 };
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

  const isTracked = glider.status !== GLIDER_STATUS.RETIRED && glider.status !== GLIDER_STATUS.DEMO;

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
    const entry = seasonMap.get(season) || { season, flights: 0, seconds: 0, distanceKm: 0 };
    entry.flights += 1;
    entry.seconds += f.durationSec || 0;
    entry.distanceKm += f.distanceKm || 0;
    seasonMap.set(season, entry);
  }
  const bySeason = Array.from(seasonMap.values())
    .sort((a, b) => b.season - a.season)
    .map((s) => ({
      season: s.season,
      flights: s.flights,
      hours: secondsToHours(s.seconds),
      distanceKm: Math.round(s.distanceKm * 10) / 10,
    }));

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
    monthlySeries: buildMonthlySeries(flights, now, 12),
    flights,
    events,
  };
}

export function computeFleetSummary(gliders, metricsByGliderId, now = new Date()) {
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

  return {
    currentSeason,
    totalGliders: gliders.length,
    activeCount,
    totalHours: Math.round(totalHours * 10) / 10,
    seasonHours: Math.round(seasonHours * 10) / 10,
    totalFlights,
    overdueCount,
    dueSoonCount,
  };
}
