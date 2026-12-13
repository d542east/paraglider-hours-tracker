import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_LEVEL,
  GLIDER_STATUS,
  MAINTENANCE_TYPES,
  computeFleetSummary,
  computeGliderMetrics,
  evaluateMaintenanceSchedule,
  getDefaultIntervals,
  getXContestSeason,
} from '../public/src/core/metrics.js';

const NOW = new Date('2026-12-13T12:00:00Z');

test('getDefaultIntervals returns EN-class specific trim and inspection limits', () => {
  assert.equal(getDefaultIntervals('EN-C').trimHours, 50);
  assert.equal(getDefaultIntervals('CCC').trimHours, 25);
  assert.equal(getDefaultIntervals('Tandem').checkMonths, 12);
  assert.equal(getDefaultIntervals('').trimHours, 60);
});

test('getXContestSeason matches Oct 1 -> Sep 30 calendar', () => {
  assert.equal(getXContestSeason('2026-09-30T18:00:00Z'), 2026);
  assert.equal(getXContestSeason('2026-10-01T08:00:00Z'), 2027);
});

test('evaluateMaintenanceSchedule triggers on whichever threshold (hours or months) hits first', () => {
  const byHours = evaluateMaintenanceSchedule({
    hoursSince: 52,
    monthsSince: 4,
    hourLimit: 50,
    monthLimit: 12,
  });
  assert.equal(byHours.level, ALERT_LEVEL.OVERDUE);
  assert.equal(byHours.dominantTrigger, 'hours');

  const byMonths = evaluateMaintenanceSchedule({
    hoursSince: 10,
    monthsSince: 10.5,
    hourLimit: 50,
    monthLimit: 12,
  });
  assert.equal(byMonths.level, ALERT_LEVEL.DUE_SOON);
  assert.equal(byMonths.dominantTrigger, 'months');
});

test('computeGliderMetrics calculates prior + logged + weighted kiting hours and resets after trim', () => {
  const glider = {
    id: 'g1',
    manufacturer: 'OZONE',
    model: 'Photon',
    faiClass: 'EN-C',
    status: GLIDER_STATUS.ACTIVE,
    purchaseDate: '2025-01-01',
    initialHours: 10,
    kitingHours: 6,
    kitingWearWeight: 0.5,
    trimIntervalHours: 50,
    trimIntervalMonths: 12,
    inspectionIntervalHours: 100,
    inspectionIntervalMonths: 24,
  };

  const flights = [
    { id: 'f1', date: '2025-05-01T12:00:00Z', durationSec: 3600 * 30, distanceKm: 120 },
    { id: 'f2', date: '2026-09-15T12:00:00Z', durationSec: 3600 * 12, distanceKm: 60 },
  ];

  const events = [
    { id: 'm1', gliderId: 'g1', type: MAINTENANCE_TYPES.TRIM_CHECK, date: '2026-06-01' },
  ];

  const m = computeGliderMetrics(glider, flights, events, NOW);
  assert.equal(m.loggedHours, 42);
  assert.equal(m.totalFlightHours, 52);
  assert.equal(m.totalWearHours, 55); // 42 + 10 + (6 * 0.5)
  assert.equal(m.trimStatus.hoursSince, 12); // only f2 after 2026-06-01 trim
  assert.equal(m.trimStatus.level, ALERT_LEVEL.OK);
  assert.equal(m.inspectionStatus.hoursSince, 55); // no full inspection yet
  assert.equal(m.inspectionStatus.level, ALERT_LEVEL.DUE_SOON); // ~23.4 / 24 months
  assert.equal(m.overallAlert, ALERT_LEVEL.DUE_SOON);
  assert.equal(m.monthlySeries.length, 12);
});

test('retired wings suppress active maintenance alerts and fleet summary counts correctly', () => {
  const retired = {
    id: 'g-ret',
    manufacturer: 'ADVANCE',
    model: 'Sigma 11',
    faiClass: 'EN-C',
    status: GLIDER_STATUS.RETIRED,
    purchaseDate: '2021-01-01',
    retiredDate: '2024-06-01',
    initialHours: 0,
    kitingHours: 0,
  };
  const m = computeGliderMetrics(
    retired,
    [{ id: 'f1', date: '2023-07-01T12:00:00Z', durationSec: 3600 * 90, distanceKm: 200 }],
    [],
    NOW
  );
  assert.equal(m.overallAlert, ALERT_LEVEL.NONE);

  const summary = computeFleetSummary([retired], new Map([['g-ret', m]]), NOW);
  assert.equal(summary.activeCount, 0);
  assert.equal(summary.overdueCount, 0);
  assert.equal(summary.totalHours, 90);
});

test('sold wings suppress alerts and buildAirtimeSeries auto-anchors to latest flight with Month/Week/Day granularity', async () => {
  const { buildAirtimeSeries, shiftAirtimeAnchor, computeSiteBreakdown } = await import(
    '../public/src/core/metrics.js'
  );
  const { lookupManufacturerSpec } = await import('../public/src/core/manufacturerCatalog.js');
  const { getGliderEmblem } = await import('../public/src/core/brandLogos.js');

  const soldWing = {
    id: 'g-sold',
    manufacturer: 'SKYWALK',
    model: 'Arak Air',
    faiClass: 'EN-B',
    status: GLIDER_STATUS.SOLD,
    purchaseDate: '2023-03-01',
    retiredDate: '2025-01-15',
  };
  const flights = [
    { id: 'f1', date: '2023-09-10T18:00:00Z', durationSec: 7200, distanceKm: 40, takeoff: 'Raptor Ridge', country: 'US', lat: 47.6676, lon: -120.5612 },
    { id: 'f2', date: '2024-06-15T18:00:00Z', durationSec: 10800, distanceKm: 95, takeoff: 'Chelan Butte', country: 'US', lat: 47.8074, lon: -120.0253 },
    { id: 'f3', date: '2024-09-07T18:00:00Z', durationSec: 5400, distanceKm: 32, takeoff: 'Raptor Ridge', country: 'US', lat: 47.6678, lon: -120.5610 },
  ];

  const m = computeGliderMetrics(soldWing, flights, [], NOW);
  assert.equal(m.overallAlert, ALERT_LEVEL.NONE);
  assert.equal(m.mappedSitesCount, 2);
  assert.equal(m.sites[0].name, 'Raptor Ridge');

  // Auto-anchors to Sep 2024 instead of empty 2026
  const monthSeries = buildAirtimeSeries(flights, { granularity: 'month', now: NOW });
  assert.equal(monthSeries.buckets.length, 12);
  assert.equal(monthSeries.totalFlightsInWindow, 2);
  assert.equal(monthSeries.hasEarlier, true);

  // Scroll earlier to reach Sep 2023 flight
  const earlierAnchor = shiftAirtimeAnchor(monthSeries.anchorIso, 'month', -2);
  const earlierSeries = buildAirtimeSeries(flights, { granularity: 'month', anchorDate: earlierAnchor, now: NOW });
  assert.ok(earlierSeries.buckets.some((b) => b.key === '2023-09' && b.hours === 2));

  // Week and Day granularities
  const weekSeries = buildAirtimeSeries(flights, { granularity: 'week', now: NOW });
  assert.equal(weekSeries.buckets.length, 12);
  assert.ok(weekSeries.totalHoursInWindow >= 1.5);

  const daySeries = buildAirtimeSeries(flights, { granularity: 'day', now: NOW });
  assert.equal(daySeries.buckets.length, 30);
  assert.ok(daySeries.buckets.some((b) => b.key === '2024-09-07' && b.hours === 1.5));

  // Manufacturer catalog matches published recommendations
  const voltSpec = lookupManufacturerSpec('AirDesign', 'Volt 5', 'EN-C');
  assert.equal(voltSpec.matched, true);
  assert.equal(voltSpec.brandKey, 'airdesign');
  assert.equal(voltSpec.trimHours, 40);

  const piSpec = lookupManufacturerSpec('ADVANCE', 'PI 3', 'EN-B');
  assert.equal(piSpec.matched, true);
  assert.equal(piSpec.checkHours, 100);

  // Official manufacturer logos + monogram fallback
  const voltEmblem = getGliderEmblem('AirDesign', 'Volt 5');
  assert.equal(voltEmblem.brandName, 'AirDesign');
  assert.ok(voltEmblem.logoUrl && voltEmblem.logoUrl.includes('ad-gliders.com'));
  assert.ok(voltEmblem.fallbackUrl && voltEmblem.fallbackUrl.includes('xcontest.app'));
  assert.ok(voltEmblem.fallbackSvg.includes('<svg'));

  const siteSummary = computeSiteBreakdown(flights);
  assert.equal(siteSummary.mappedCount, 2);
});

test('computeReserveMetrics tracks strictly time-based repack status and feeds fleet summary', async () => {
  const { computeReserveMetrics } = await import('../public/src/core/metrics.js');

  const overdueReserve = {
    id: 'res-1',
    manufacturer: 'SKYWALK',
    model: 'TAPA X-ALPS',
    status: GLIDER_STATUS.ACTIVE,
    manufactureDate: '2023-05-01',
    lastRepackDate: '2025-10-01',
    repackIntervalMonths: 12,
    repackHistory: [{ date: '2025-10-01', packer: 'Loft A', notes: '' }],
  };
  const m1 = computeReserveMetrics(overdueReserve, NOW);
  assert.equal(m1.overallAlert, ALERT_LEVEL.OVERDUE);
  assert.equal(m1.nextDueDate, '2026-10-01');
  assert.equal(m1.repackCount, 1);
  assert.ok(m1.ageYears >= 3.5);

  const dueSoonReserve = {
    id: 'res-2',
    manufacturer: 'OZONE',
    model: 'Angel SQ Pro',
    status: GLIDER_STATUS.ACTIVE,
    manufactureDate: '2024-01-01',
    lastRepackDate: '2026-07-01',
    repackIntervalMonths: 6,
    repackHistory: [{ date: '2026-07-01', packer: 'Self', notes: '' }],
  };
  const m2 = computeReserveMetrics(dueSoonReserve, NOW);
  assert.equal(m2.overallAlert, ALERT_LEVEL.DUE_SOON);
  assert.equal(m2.nextDueDate, '2027-01-01');

  const okReserve = {
    id: 'res-3',
    manufacturer: 'Companion',
    model: 'SQR Light',
    status: GLIDER_STATUS.ACTIVE,
    lastRepackDate: '2026-11-15',
    repackIntervalMonths: 12,
    repackHistory: [],
  };
  const m3 = computeReserveMetrics(okReserve, NOW);
  assert.equal(m3.overallAlert, ALERT_LEVEL.OK);
  assert.equal(m3.nextDueDate, '2027-11-15');

  const soldReserve = {
    ...overdueReserve,
    id: 'res-4',
    status: GLIDER_STATUS.SOLD,
  };
  const m4 = computeReserveMetrics(soldReserve, NOW);
  assert.equal(m4.overallAlert, ALERT_LEVEL.NONE);

  const summary = computeFleetSummary([], new Map(), NOW, [m1, m2, m3, m4]);
  assert.equal(summary.reserveOverdueCount, 1);
  assert.equal(summary.reserveDueSoonCount, 1);
});

