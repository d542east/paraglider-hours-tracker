import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeFlightsDeduplicated,
  parseCsvFlights,
  parseIgcFile,
  parseXContestJson,
} from '../public/src/parsers/fileImport.js';

test('parseXContestJson parses XContest flight exports and detects full tracker backups', () => {
  const xcExport = JSON.stringify({
    items: [
      {
        id: 'xc-999',
        pointStart: { time: '2026-10-15T11:00:00Z' },
        pointEnd: { time: '2026-10-15T13:30:00Z' },
        glider: { name: 'OZONE Photon', faiClass: 'EN-C' },
        takeoff: { name: 'Tiger Mountain', countryIso: 'US' },
        route: { distance: 64.2, points: 92.4, type: 'FAI triangle' },
      },
    ],
  });

  const parsed = parseXContestJson(xcExport);
  assert.equal(parsed.kind, 'flights');
  assert.equal(parsed.flights.length, 1);
  assert.equal(parsed.flights[0].durationSec, 9000);
  assert.equal(parsed.flights[0].season, 2027);
  assert.equal(parsed.flights[0].gliderName, 'OZONE Photon');

  const backup = JSON.stringify({
    backupFormat: 'paraglider-hours-tracker-v1',
    gliders: [],
    flights: [],
    maintenance: [],
  });
  const backupParsed = parseXContestJson(backup);
  assert.equal(backupParsed.kind, 'backup');
});

test('parseIgcFile computes flight duration including UTC midnight rollover', () => {
  const igc = [
    'AXCT001',
    'HFDTE151026',
    'HFGTYGLIDERTYPE:ADVANCE Pi 3',
    'HFSITSITE:Chelan Butte',
    'B2330004749123N12000123WA0050000510',
    'B0045004749123N12000123WA0060000610',
  ].join('\n');

  const flight = parseIgcFile(igc, 'chelan.igc');
  assert.equal(flight.gliderName, 'ADVANCE Pi 3');
  assert.equal(flight.takeoff, 'Chelan Butte');
  assert.equal(flight.durationSec, 75 * 60);
  assert.equal(flight.season, 2027);
});

test('parseCsvFlights supports decimal hours and HH:MM durations', () => {
  const csv = [
    'date,glider,hours,distance_km,takeoff,class',
    '2026-11-05,OZONE Photon,2.5,58.4,Woodrat,EN-C',
  ].join('\n');

  const flights = parseCsvFlights(csv);
  assert.equal(flights.length, 1);
  assert.equal(flights[0].durationSec, 9000);
  assert.equal(flights[0].takeoff, 'Woodrat');
});

test('mergeFlightsDeduplicated skips duplicates and upgrades missing duration in place', () => {
  const existing = [
    {
      id: 'xc:/world/en/flights/detail:d542east/18.11.2026/11:20',
      date: '2026-11-18T11:20:00.000Z',
      gliderName: 'OZONE Photon',
      durationSec: 0,
      durationMissing: true,
    },
  ];
  const incoming = [
    {
      id: 'xcjson-1',
      date: '2026-11-18T11:20:00.000Z',
      gliderName: 'OZONE Photon',
      durationSec: 7200,
    },
    {
      id: 'xcjson-2',
      date: '2026-11-20T12:00:00.000Z',
      gliderName: 'OZONE Photon',
      durationSec: 3600,
    },
  ];

  const { merged, addedCount, updatedCount, skippedCount } = mergeFlightsDeduplicated(
    existing,
    incoming
  );
  assert.equal(merged.length, 2);
  assert.equal(addedCount, 1);
  assert.equal(updatedCount, 1);
  assert.equal(skippedCount, 0);
  const upgraded = merged.find((f) => f.id.includes('18.11.2026'));
  assert.equal(upgraded.durationSec, 7200);
  assert.equal(upgraded.durationMissing, false);

  // Re-syncing the same flight ID with a corrected duration overwrites inflated value
  const healed = mergeFlightsDeduplicated(
    [{ id: 'xc:/2023/f1', date: '2023-08-27T18:10:00.000Z', gliderName: 'UP Dena', durationSec: 49 * 3600 }],
    [{ id: 'xc:/2023/f1', date: '2023-08-27T18:10:00.000Z', gliderName: 'UP Dena', durationSec: 49 * 60 }]
  );
  assert.equal(healed.updatedCount, 1);
  assert.equal(healed.merged[0].durationSec, 49 * 60);
});

test('parseIgcFile reads HPGTYGLIDERTYPE (XCTrack) and ignores tiny backwards GPS clock glitches', () => {
  const igc = [
    'AXCT XCTrack 0.6.0',
    'HFDTE060817',
    'HPGTYGLIDERTYPE:NOVA Prion 3',
    'HOSITSite:Monte Baldo',
    'B1200054749123N12000123WA0050000510',
    'B1200024749123N12000123WA0050000510',
  ].join('\n');

  const flight = parseIgcFile(igc, 'glitch.igc');
  assert.equal(flight.gliderName, 'NOVA Prion 3');
  assert.equal(flight.takeoff, 'Monte Baldo');
  // A 3-second backwards timestamp glitch must NOT become 23h 59m 57s
  assert.equal(flight.durationSec, 0);
});
