import test from 'node:test';
import assert from 'node:assert/strict';
import { matchFlightsToGliders, normalizeModelKey } from '../public/src/core/matcher.js';

test('normalizeModelKey collapses punctuation and case', () => {
  assert.equal(normalizeModelKey('OZONE', 'Rush-6'), 'ozone rush 6');
  assert.equal(normalizeModelKey('', '  OZONE   Rush 6  '), 'ozone rush 6');
});

test('matchFlightsToGliders respects override precedence, ownership windows, and unassigned discovery', () => {
  const gliders = [
    {
      id: 'photon-1',
      manufacturer: 'OZONE',
      model: 'Photon',
      xcontestModelName: 'OZONE Photon',
      purchaseDate: '2024-01-01',
      retiredDate: '2025-06-01',
    },
    {
      id: 'photon-2',
      manufacturer: 'OZONE',
      model: 'Photon',
      xcontestModelName: 'OZONE Photon',
      purchaseDate: '2025-07-01',
      retiredDate: '',
    },
  ];

  const flights = [
    { id: 'f-old', date: '2024-08-15T12:00:00Z', gliderName: 'OZONE Photon', durationSec: 3600 },
    { id: 'f-new', date: '2026-04-10T12:00:00Z', gliderName: 'OZONE Photon', durationSec: 7200 },
    { id: 'f-override', date: '2026-05-01T12:00:00Z', gliderName: 'OZONE Photon', durationSec: 1800 },
    { id: 'f-unknown', date: '2026-10-12T12:00:00Z', gliderName: 'NIVIUK Artik R', faiClass: 'EN-C', durationSec: 5400 },
  ];

  const { flightsByGlider, unassignedFlights, unassignedModels } = matchFlightsToGliders(
    flights,
    gliders,
    { 'f-override': 'photon-1' }
  );

  assert.deepEqual(
    flightsByGlider.get('photon-1').map((f) => f.id),
    ['f-old', 'f-override']
  );
  assert.deepEqual(
    flightsByGlider.get('photon-2').map((f) => f.id),
    ['f-new']
  );
  assert.equal(unassignedFlights.length, 1);
  assert.equal(unassignedModels[0].modelName, 'NIVIUK Artik R');
  assert.equal(unassignedModels[0].totalDurationSec, 5400);
});
