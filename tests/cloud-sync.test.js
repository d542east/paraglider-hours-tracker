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

test('Guardrails enforce registration rate limits, honeypot, password cap, and MAX_USERS', async () => {
  const db = createLocalD1();
  const env = { DB: db, MAX_USERS: 2 };

  // Honeypot blocks bot registrations
  const botRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({
        email: 'bot@example.com',
        password: 'password123',
        website: 'https://spam.example',
      }),
    }),
    env
  );
  assert.equal(botRes.status, 400);

  // Oversized password rejected before PBKDF2
  const longPwRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.11' },
      body: JSON.stringify({
        email: 'longpw@example.com',
        password: 'a'.repeat(129),
      }),
    }),
    env
  );
  assert.equal(longPwRes.status, 400);

  // Register 2 users up to MAX_USERS cap
  for (let i = 1; i <= 2; i += 1) {
    const res = await handleCloudApiRequest(
      new Request('https://app.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${20 + i}` },
        body: JSON.stringify({ email: `pilot${i}@example.com`, password: 'password123' }),
      }),
      env
    );
    assert.equal(res.status, 201);
  }

  // 3rd user hits MAX_USERS cap
  const capRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.29' },
      body: JSON.stringify({ email: 'pilot3@example.com', password: 'password123' }),
    }),
    env
  );
  assert.equal(capRes.status, 503);
  const capData = await capRes.json();
  assert.equal(capData.code, 'SIGNUP_CAPACITY_REACHED');

  // IP registration rate limit (5 attempts allowed, 6th returns 429)
  const db2 = createLocalD1();
  const env2 = { DB: db2 };
  for (let i = 1; i <= 5; i += 1) {
    const res = await handleCloudApiRequest(
      new Request('https://app.test/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.42' },
        body: JSON.stringify({ email: `u${i}@example.com`, password: 'password123' }),
      }),
      env2
    );
    assert.equal(res.status, 201);
  }
  const rlRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.42' },
      body: JSON.stringify({ email: 'u6@example.com', password: 'password123' }),
    }),
    env2
  );
  assert.equal(rlRes.status, 429);
  assert.ok(Number(rlRes.headers.get('Retry-After')) >= 1);
});

test('Guardrails throttle repeated failed logins, cap state entities, and allow account deletion', async () => {
  const db = createLocalD1();
  const env = { DB: db };

  const regRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1' },
      body: JSON.stringify({ email: 'target@example.com', password: 'correct-password' }),
    }),
    env
  );
  assert.equal(regRes.status, 201);
  const { token } = await regRes.json();

  // 10 failed logins from rotating IPs trigger per-email lockout on 11th attempt
  for (let i = 1; i <= 10; i += 1) {
    const failRes = await handleCloudApiRequest(
      new Request('https://app.test/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${10 + i}` },
        body: JSON.stringify({ email: 'target@example.com', password: 'wrong-password' }),
      }),
      env
    );
    assert.equal(failRes.status, 401);
  }
  const lockedRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.99' },
      body: JSON.stringify({ email: 'target@example.com', password: 'correct-password' }),
    }),
    env
  );
  assert.equal(lockedRes.status, 429);

  // Oversized gliders list rejected with 413
  const tooManyGliders = Array.from({ length: 201 }, (_, i) => ({
    id: `g-${i}`,
    manufacturer: 'TEST',
    model: `Wing ${i}`,
  }));
  const capSync = await handleCloudApiRequest(
    new Request('https://app.test/api/cloud/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ state: { gliders: tooManyGliders } }),
    }),
    env
  );
  assert.equal(capSync.status, 413);

  // Self-service account deletion removes user + session + snapshot
  const delRes = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/delete-account', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }),
    env
  );
  assert.equal(delRes.status, 200);

  const meAfterDel = await handleCloudApiRequest(
    new Request('https://app.test/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    }),
    env
  );
  assert.equal(meAfterDel.status, 401);
});

test('Worker enforces origin-aware CORS and static security headers', async () => {
  const { default: worker } = await import('../worker/index.js');

  // Same-origin API request gets ACAO
  const sameOriginRes = await worker.fetch(
    new Request('https://wingtracker.example/api/health', {
      headers: { Origin: 'https://wingtracker.example' },
    }),
    {}
  );
  assert.equal(sameOriginRes.headers.get('Access-Control-Allow-Origin'), 'https://wingtracker.example');

  // Untrusted third-party origin does NOT receive ACAO
  const evilOriginRes = await worker.fetch(
    new Request('https://wingtracker.example/api/health', {
      headers: { Origin: 'https://evil.example' },
    }),
    {}
  );
  assert.equal(evilOriginRes.headers.get('Access-Control-Allow-Origin'), null);

  // Static asset response receives CSP and security headers
  const assetRes = await worker.fetch(new Request('https://wingtracker.example/'), {
    ASSETS: {
      async fetch() {
        return new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } });
      },
    },
  });
  assert.equal(assetRes.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(assetRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(assetRes.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.ok((assetRes.headers.get('Content-Security-Policy') || '').includes("script-src 'self'"));
});

test('mergePilotStates merges reserves and respects reserve tombstones', () => {
  const serverState = {
    reserves: [
      { id: 'r1', manufacturer: 'SKYWALK', model: 'TAPA', lastRepackDate: '2025-10-01', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'r-old', manufacturer: 'OLD', model: 'Round', lastRepackDate: '2020-01-01', updatedAt: '2025-01-01T00:00:00Z' },
    ],
    tombstones: { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
  };
  const clientState = {
    reserves: [
      { id: 'r1', manufacturer: 'SKYWALK', model: 'TAPA', lastRepackDate: '2026-12-01', updatedAt: '2026-12-02T00:00:00Z' },
      { id: 'r2', manufacturer: 'OZONE', model: 'Angel SQ', lastRepackDate: '2026-11-01', updatedAt: '2026-11-01T00:00:00Z' },
    ],
    tombstones: {
      gliders: {},
      reserves: { 'r-old': '2026-06-01T00:00:00Z' },
      flights: {},
      maintenanceEvents: {},
    },
  };

  const { state, stats } = mergePilotStates(serverState, clientState);
  assert.equal(state.reserves.length, 2);
  assert.equal(stats.totalReserves, 2);
  assert.equal(state.reserves.find((r) => r.id === 'r1').lastRepackDate, '2026-12-01');
  assert.equal(state.reserves.find((r) => r.id === 'r-old'), undefined);
});

test('Shareable resale dossier API creates public read-only page with OG tags, rate limits, and handles 404', async () => {
  const { default: worker } = await import('../worker/index.js');
  const db = createLocalD1();
  const env = { DB: db };

  // Create a dossier
  const createRes = await worker.fetch(
    new Request('https://wingtracker.example/api/dossiers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.77',
      },
      body: JSON.stringify({
        dossier: {
          manufacturer: 'AirDesign',
          model: 'Volt 5',
          size: 'SM',
          faiClass: 'EN-C',
          serialNumber: 'AD-V5-1234',
          status: 'active',
          pilotLabel: 'd542east',
          summary: {
            totalHours: 84.5,
            loggedHours: 80.5,
            baselineHours: 0,
            groundHandlingHours: 4,
            flightCount: 42,
            totalDistanceKm: 1850,
            porositySec: 265,
            porosityDate: '2026-09-10',
            porosityRating: 'Good',
            trimStatus: 'ok',
            trimStatusLabel: 'Current',
            hoursSinceTrim: 12.5,
            trimIntervalHours: 40,
            lastTrimDate: '2026-09-10',
          },
          events: [
            { date: '2026-09-10', typeLabel: 'Line Trim Check', provider: 'Cloud 9 Loft', porositySec: 265, notes: 'All within 5mm' },
          ],
          bySeason: [{ season: '2026', flights: 42, hours: 80.5, distanceKm: 1850 }],
          sites: [{ name: 'Tiger Mountain (US)', flights: 20, hours: 38.2 }],
        },
      }),
    }),
    env
  );
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.ok(created.token && created.url.startsWith('https://wingtracker.example/dossier/'));

  // Fetch the public read-only HTML page
  const pageRes = await worker.fetch(new Request(created.url), env);
  assert.equal(pageRes.status, 200);
  assert.ok((pageRes.headers.get('Content-Type') || '').includes('text/html'));
  assert.ok((pageRes.headers.get('Content-Security-Policy') || '').includes("script-src 'self'"));
  const html = await pageRes.text();
  assert.ok(html.includes('AirDesign Volt 5 (SM)'));
  assert.ok(html.includes('84.5 h'));
  assert.ok(html.includes('265s'));
  assert.ok(html.includes('og:title'));
  assert.ok(html.includes('/src/dossier-print.js'));

  // Missing token -> 404 HTML
  const missingRes = await worker.fetch(
    new Request('https://wingtracker.example/dossier/nonexistentToken12345'),
    env
  );
  assert.equal(missingRes.status, 404);

  // Oversized payload -> 413
  const hugeRes = await worker.fetch(
    new Request('https://wingtracker.example/api/dossiers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.78',
      },
      body: JSON.stringify({ model: 'Huge', notes: 'x'.repeat(70 * 1024) }),
    }),
    env
  );
  assert.equal(hugeRes.status, 413);
});

