import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleCloudApiRequest,
  hashPassword,
  mergePilotStates,
  verifyPassword,
} from '../worker/cloudSync.js';
import { createLocalD1 } from '../worker/localD1.js';

test('hashPassword and verifyPassword round-trip securely using PBKDF2-SHA256', async () => {
  const hash = await hashPassword('thermal-climb-42');
  assert.ok(hash.startsWith('pbkdf2_sha256$100000$'));
  assert.equal(await verifyPassword('thermal-climb-42', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('mergePilotStates unions Android flights and desktop edits while honoring tombstones', () => {
  const serverState = {
    pilot: { username: 'd542east', displayName: 'Jason', country: 'US' },
    gliders: [
      { id: 'g1', manufacturer: 'OZONE', model: 'Photon', kitingHours: 2, updatedAt: '2026-12-01T10:00:00Z' },
      { id: 'g-del', manufacturer: 'OLD', model: 'Wing', updatedAt: '2026-11-01T10:00:00Z' },
    ],
    maintenanceEvents: [
      { id: 'm1', gliderId: 'g1', type: 'trim_check', date: '2026-10-01', updatedAt: '2026-10-01T10:00:00Z' },
    ],
    flights: [
      { id: 'f1', date: '2026-11-18T11:20:00Z', gliderName: 'OZONE Photon', durationSec: 0 },
    ],
    flightOverrides: {},
    tombstones: { gliders: {}, flights: {}, maintenanceEvents: {} },
  };

  const androidPayload = {
    gliders: [
      { id: 'g1', manufacturer: 'OZONE', model: 'Photon', kitingHours: 4.5, updatedAt: '2026-12-10T10:00:00Z' },
    ],
    flights: [
      // Upgrades duration of existing f1 via fingerprint match
      { id: 'igc-f1', date: '2026-11-18T11:20:00Z', gliderName: 'OZONE Photon', durationSec: 7200 },
      // Brand new flight from XCTrack Tracklogs
      { id: 'igc-f2', date: '2026-12-12T18:00:00Z', gliderName: 'ADVANCE PI 3', durationSec: 3600 },
    ],
    tombstones: {
      gliders: { 'g-del': '2026-12-11T10:00:00Z' },
      flights: {},
      maintenanceEvents: {},
    },
  };

  const { state, stats } = mergePilotStates(serverState, androidPayload);
  assert.equal(state.gliders.length, 1);
  assert.equal(state.gliders[0].kitingHours, 4.5);
  assert.equal(state.maintenanceEvents.length, 1);
  assert.equal(state.flights.length, 2);
  assert.equal(stats.addedFlights, 1);
  const upgraded = state.flights.find((f) => f.date.startsWith('2026-11-18'));
  assert.equal(upgraded.durationSec, 7200);
});

test('Cloud Sync API handles register, login, sync across devices, logout, and unconfigured D1', async () => {
  // Without DB binding -> health shows cloudSyncEnabled: false and auth returns 503
  const healthNoDb = await handleCloudApiRequest(new Request('https://app.test/api/health'), {});
  const healthData = await healthNoDb.json();
  assert.equal(healthData.cloudSyncEnabled, false);

  const noDbRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pilot@example.com', password: 'password123' }),
    }),
    {}
  );
  assert.equal(noDbRes.status, 503);

  // With local D1 shim -> full end-to-end lifecycle
  const db = createLocalD1();
  const env = { DB: db };

  const regRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pilot@example.com', password: 'password123', deviceLabel: 'Web' }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const regData = await regRes.json();
  assert.ok(regData.token);
  assert.equal(regData.user.email, 'pilot@example.com');

  // Duplicate email -> 409
  const dupRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pilot@example.com', password: 'password123' }),
    }),
    env
  );
  assert.equal(dupRes.status, 409);

  // Android device logs in
  const loginRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pilot@example.com', password: 'password123', deviceLabel: 'Android' }),
    }),
    env
  );
  assert.equal(loginRes.status, 200);
  const { token: androidToken } = await loginRes.json();

  // Android pushes an XCTrack flight
  const sync1 = await handleCloudApiRequest(
    new Request('https://app.test/api/cloud/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${androidToken}`,
      },
      body: JSON.stringify({
        state: {
          flights: [
            {
              id: 'igc-2026-12-10',
              date: '2026-12-10T18:00:00.000Z',
              gliderName: 'OZONE Photon',
              durationSec: 5400,
              takeoff: 'Tiger Mountain',
              source: 'android_xctrack',
            },
          ],
        },
      }),
    }),
    env
  );
  assert.equal(sync1.status, 200);
  const sync1Data = await sync1.json();
  assert.equal(sync1Data.revision, 2);
  assert.equal(sync1Data.state.flights.length, 1);

  // Web browser reads the synced state
  const stateRes = await handleCloudApiRequest(
    new Request('https://app.test/api/cloud/state', {
      headers: { Authorization: `Bearer ${regData.token}` },
    }),
    env
  );
  assert.equal(stateRes.status, 200);
  const pulled = await stateRes.json();
  assert.equal(pulled.state.flights[0].gliderName, 'OZONE Photon');

  // Logout revokes token
  await handleCloudApiRequest(
    new Request('https://app.test/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${androidToken}` },
    }),
    env
  );
  const afterLogout = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/me', {
      headers: { Authorization: `Bearer ${androidToken}` },
    }),
    env
  );
  assert.equal(afterLogout.status, 401);
});
