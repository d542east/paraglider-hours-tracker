import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCurrentXContestSeason,
  parseDurationText,
  parseFlightDetailDuration,
  parsePilotHeader,
  parseXContestDateTime,
  parseXContestFlightsHtml,
} from '../worker/xcontestParser.js';
import { handleSyncRequest } from '../worker/index.js';

const SAMPLE_PILOT_HTML = `
<html>
  <body>
    <div id="content">
      <h1>Pilot: Jason Davis [US]</h1>
      <table class="flights">
        <thead>
          <tr>
            <th>#</th>
            <th>Start time</th>
            <th>Launch</th>
            <th>Route</th>
            <th>Length</th>
            <th>Points</th>
            <th>Glider</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>18.11.2026 11:20</td>
            <td class="launch"><a href="/world/en/flights-search/?filter[point]=1" title="US">Tiger Mountain [US]</a></td>
            <td class="fl-fai">FAI triangle</td>
            <td>74.3 km</td>
            <td>118.88 p.</td>
            <td class="cat-B"><div class="single" title="OZONE Photon">OZONE Photon</div></td>
            <td class="dur">3:25</td>
            <td><a href="/world/en/flights/detail:d542east/18.11.2026/11:20">detail</a></td>
          </tr>
          <tr>
            <td>2</td>
            <td>04.10.2026 13:05</td>
            <td class="launch"><a href="/world/en/flights-search/?filter[point]=2">Chelan Butte [US]</a></td>
            <td class="fl-free">Free flight</td>
            <td>41.2 km</td>
            <td>41.20 p.</td>
            <td class="cat-A"><div class="single" title="ADVANCE Pi 3">ADVANCE Pi 3</div></td>
            <td></td>
            <td><a href="/world/en/flights/detail:d542east/04.10.2026/13:05">detail</a></td>
          </tr>
        </tbody>
      </table>
      <div class="pager"><a href="?flights[start]=100">Next</a></div>
    </div>
  </body>
</html>
`;

test('getCurrentXContestSeason rolls over on October 1 UTC', () => {
  assert.equal(getCurrentXContestSeason(new Date('2026-09-30T23:59:00Z')), 2026);
  assert.equal(getCurrentXContestSeason(new Date('2026-10-01T00:00:00Z')), 2027);
  assert.equal(getCurrentXContestSeason(new Date('2026-12-13T12:00:00Z')), 2027);
});

test('parseDurationText handles HH:MM, HH:MM:SS, verbose text, and ISO-8601', () => {
  assert.equal(parseDurationText('3:25'), 3 * 3600 + 25 * 60);
  assert.equal(parseDurationText('11:39:30 h'), 11 * 3600 + 39 * 60 + 30);
  assert.equal(parseDurationText('3 h 46 min'), 3 * 3600 + 46 * 60);
  assert.equal(parseDurationText('PT2H15M30S'), 2 * 3600 + 15 * 60 + 30);
  assert.equal(parseDurationText(''), 0);
});

test('parseXContestDateTime parses DD.MM.YYYY and 2-digit years', () => {
  assert.equal(parseXContestDateTime('18.11.2026', '11:20'), '2026-11-18T11:20:00.000Z');
  assert.equal(parseXContestDateTime('5.10.26', '09:05'), '2026-10-05T09:05:00.000Z');
});

test('parsePilotHeader extracts clean display name and country code', () => {
  const meta = parsePilotHeader(SAMPLE_PILOT_HTML, 'd542east');
  assert.deepEqual(meta, {
    username: 'd542east',
    displayName: 'Jason Davis',
    country: 'US',
  });
});

test('parseXContestFlightsHtml parses glider classes, durations, missing airtime, and detail links', () => {
  const result = parseXContestFlightsHtml(SAMPLE_PILOT_HTML, {
    username: 'd542east',
    season: 2027,
  });

  assert.equal(result.flights.length, 2);
  assert.equal(result.nextStartOffset, 100);
  assert.equal(result.hasNextPage, false); // fewer than 100 rows on this page

  const [f1, f2] = result.flights;
  assert.equal(f1.gliderName, 'OZONE Photon');
  assert.equal(f1.faiClass, 'EN-C');
  assert.equal(f1.durationSec, 3 * 3600 + 25 * 60);
  assert.equal(f1.durationMissing, false);
  assert.equal(f1.distanceKm, 74.3);
  assert.equal(f1.points, 118.88);
  assert.equal(f1.routeType, 'FAI triangle');
  assert.equal(f1.takeoff, 'Tiger Mountain');
  assert.equal(f1.country, 'US');
  assert.equal(f1.url, 'https://www.xcontest.org/world/en/flights/detail:d542east/18.11.2026/11:20');

  assert.equal(f2.gliderName, 'ADVANCE Pi 3');
  assert.equal(f2.faiClass, 'EN-B');
  assert.equal(f2.durationSec, 0);
  assert.equal(f2.durationMissing, true);
});

test('parseFlightDetailDuration extracts airtime from labeled rows and hourglass summary', () => {
  const html1 = '<table><tr><th>Airtime:</th><td><strong>4:55 h</strong></td></tr></table>';
  const html2 = '<div>PARAGLIDING ⛳ Antholz [IT] ∷ ⌛ 11:39:30 h ∷ ø 25.13 km/h</div>';
  assert.equal(parseFlightDetailDuration(html1), 4 * 3600 + 55 * 60);
  assert.equal(parseFlightDetailDuration(html2), 11 * 3600 + 39 * 60 + 30);
});

test('handleSyncRequest rejects invalid usernames and invalid seasons with HTTP 400', async () => {
  const badUserReq = new Request('https://example.workers.dev/api/sync?pilot=../../etc/passwd');
  const badUserRes = await handleSyncRequest(badUserReq);
  assert.equal(badUserRes.status, 400);

  const emptyUserReq = new Request('https://example.workers.dev/api/sync?pilot=');
  const emptyUserRes = await handleSyncRequest(emptyUserReq);
  assert.equal(emptyUserRes.status, 400);

  const badSeasonsReq = new Request('https://example.workers.dev/api/sync?pilot=d542east&seasons=1999,2099');
  const badSeasonsRes = await handleSyncRequest(badSeasonsReq);
  assert.equal(badSeasonsRes.status, 400);
});
