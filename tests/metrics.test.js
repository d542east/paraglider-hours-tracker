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
