/**
 * Cloudflare Workers + D1 Cloud Auth & Multi-Device State Sync.
 *
 * Uses built-in Web Crypto APIs only (PBKDF2-SHA256 password hashing +
 * SHA-256 hashed 32-byte random bearer tokens) so there are zero runtime
 * npm dependencies and zero third-party auth or Google Drive requirements.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const PBKDF2_ITERATIONS = 100000;
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

export function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  let b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256Base64Url(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return bytesToBase64Url(new Uint8Array(digest));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10000) return false;
  const salt = base64UrlToBytes(parts[2]);
  const expected = base64UrlToBytes(parts[3]);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    expected.length * 8
  );
  return timingSafeEqual(new Uint8Array(derived), expected);
}

function emptyCloudState() {
  return {
    pilot: { username: '', displayName: '', country: '' },
    gliders: [],
    maintenanceEvents: [],
    flights: [],
    flightOverrides: {},
    tombstones: { gliders: {}, flights: {}, maintenanceEvents: {} },
  };
}

function flightFingerprint(f) {
  const minute = String(f?.date || '').slice(0, 16);
  const wing = String(f?.gliderName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${minute}|${wing}`;
}

/**
 * Deterministic multi-device merge for pilot fleet, flights, and maintenance logs.
 * Ensures flights recorded on Android XCTrack and edits made on desktop merge cleanly
 * without overwriting each other, while respecting explicit deletion tombstones.
 */
export function mergePilotStates(serverRaw, clientRaw) {
  const base = { ...emptyCloudState(), ...(serverRaw || {}) };
  const inc = { ...emptyCloudState(), ...(clientRaw || {}) };

  const mergeTombstones = (a = {}, b = {}) => {
    const out = { ...(a || {}) };
    for (const [k, ts] of Object.entries(b || {})) {
      if (!out[k] || String(ts) > String(out[k])) out[k] = String(ts);
    }
    return out;
  };

  const tombstones = {
    gliders: mergeTombstones(base.tombstones?.gliders, inc.tombstones?.gliders),
    flights: mergeTombstones(base.tombstones?.flights, inc.tombstones?.flights),
    maintenanceEvents: mergeTombstones(
      base.tombstones?.maintenanceEvents,
      inc.tombstones?.maintenanceEvents
    ),
  };

  // Merge gliders by id (newest updatedAt wins unless tombstoned newer)
  const gliderMap = new Map();
  for (const g of base.gliders || []) {
    if (g && g.id) gliderMap.set(g.id, { ...g });
  }
  for (const g of inc.gliders || []) {
    if (!g || !g.id) continue;
    const existing = gliderMap.get(g.id);
    if (!existing || String(g.updatedAt || '') >= String(existing.updatedAt || '')) {
      gliderMap.set(g.id, { ...existing, ...g });
    }
  }
  const gliders = [];
  for (const [id, g] of gliderMap.entries()) {
    const delTs = tombstones.gliders[id];
    if (delTs && String(delTs) >= String(g.updatedAt || '')) continue;
    gliders.push(g);
  }

  // Merge maintenance events by id
  const eventMap = new Map();
  for (const ev of base.maintenanceEvents || []) {
    if (ev && ev.id) eventMap.set(ev.id, { ...ev });
  }
  for (const ev of inc.maintenanceEvents || []) {
    if (!ev || !ev.id) continue;
    const existing = eventMap.get(ev.id);
    if (!existing || String(ev.updatedAt || '') >= String(existing.updatedAt || '')) {
      eventMap.set(ev.id, { ...existing, ...ev });
    }
  }
  const maintenanceEvents = [];
  for (const [id, ev] of eventMap.entries()) {
    const delTs = tombstones.maintenanceEvents[id];
    if (delTs && String(delTs) >= String(ev.updatedAt || '')) continue;
    maintenanceEvents.push(ev);
  }
  maintenanceEvents.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  // Merge flights with ID + fingerprint deduplication and duration upgrade
  const flightById = new Map();
  const flightByFp = new Map();
  const flights = [];
  let addedFlights = 0;

  const insertFlight = (fl, countAsAdded) => {
    if (!fl || !fl.id || !fl.date) return;
    const delTs = tombstones.flights[fl.id];
    if (delTs && String(delTs) >= String(fl.updatedAt || '')) return;

    const fp = flightFingerprint(fl);
    const byExactId = flightById.get(fl.id);
    const existing = byExactId || flightByFp.get(fp);
    if (existing) {
      const incDur = Number(fl.durationSec) || 0;
      const curDur = Number(existing.durationSec) || 0;
      if ((curDur === 0 && incDur > 0) || (byExactId && incDur > 0 && incDur !== curDur)) {
        existing.durationSec = incDur;
        existing.durationMissing = false;
      }
      if (
        (!existing.gliderName || existing.gliderName === 'Unknown Glider') &&
        fl.gliderName &&
        fl.gliderName !== 'Unknown Glider'
      ) {
        existing.gliderName = fl.gliderName;
      }
      if (!existing.faiClass && fl.faiClass) {
        existing.faiClass = fl.faiClass;
      }
      if (!existing.takeoff || existing.takeoff === 'Unknown Launch' || existing.takeoff.endsWith('...')) {
        if (fl.takeoff && fl.takeoff !== 'Unknown Launch') existing.takeoff = fl.takeoff;
      }
      if ((existing.distanceKm || 0) === 0 && (fl.distanceKm || 0) > 0) {
        existing.distanceKm = fl.distanceKm;
      }
      return;
    }

    const copy = { ...fl };
    flights.push(copy);
    flightById.set(copy.id, copy);
    flightByFp.set(fp, copy);
    if (countAsAdded) addedFlights += 1;
  };

  for (const f of base.flights || []) insertFlight(f, false);
  for (const f of inc.flights || []) insertFlight(f, true);
  flights.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const flightOverrides = {
    ...(base.flightOverrides || {}),
    ...(inc.flightOverrides || {}),
  };

  const pilot = {
    username: inc.pilot?.username || base.pilot?.username || '',
    displayName: inc.pilot?.displayName || base.pilot?.displayName || '',
    country: inc.pilot?.country || base.pilot?.country || '',
  };

  return {
    state: {
      pilot,
      gliders,
      maintenanceEvents,
      flights,
      flightOverrides,
      tombstones,
    },
    stats: {
      addedFlights,
      totalFlights: flights.length,
      totalGliders: gliders.length,
    },
  };
}

async function readJsonBody(request) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Payload too large (limit 2 MB).'), { status: 413 });
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Payload too large (limit 2 MB).'), { status: 413 });
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw Object.assign(new Error('Invalid JSON request body.'), { status: 400 });
  }
}

async function createSession(db, userId, deviceLabel = 'Web Browser') {
  const rawToken = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Base64Url(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);

  await db
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, device_label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
    )
    .bind(tokenHash, userId, String(deviceLabel || 'Web Browser').slice(0, 80), now.toISOString(), expires.toISOString())
    .run();

  return { token: rawToken, expiresAt: expires.toISOString() };
}

async function authenticateRequest(request, db) {
  const authHeader = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i.exec(authHeader.trim());
  if (!match) return null;

  const tokenHash = await sha256Base64Url(match[1]);
  const row = await db
    .prepare(
      `SELECT s.token_hash, s.user_id, s.expires_at, u.email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first();

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return { userId: row.user_id, email: row.email, tokenHash: row.token_hash };
}

let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      device_label TEXT NOT NULL DEFAULT 'Web Browser',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS pilot_snapshots (
      user_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    )`,
  ];
  for (const sql of statements) {
    await db.prepare(sql).run();
  }
  schemaReady = true;
}

export async function handleCloudApiRequest(request, env = {}) {
  const url = new URL(request.url);
  const db = env?.DB || null;

  if (url.pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      service: 'paraglider-hours-tracker',
      cloudSyncEnabled: Boolean(db),
    });
  }

  if (!db) {
    return jsonResponse(
      {
        error:
          'Cloud Sync database (Cloudflare D1) is not bound on this deployment yet. Create a D1 database and bind it as DB in Cloudflare Workers Settings -> Bindings.',
        code: 'CLOUD_DB_NOT_CONFIGURED',
      },
      503
    );
  }

  try {
    await ensureSchema(db);
    // POST /api/auth/register
    if (url.pathname === '/api/auth/register' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const deviceLabel = String(body.deviceLabel || 'Web Browser').trim();

      if (!EMAIL_RE.test(email)) {
        return jsonResponse({ error: 'Enter a valid email address.' }, 400);
      }
      if (password.length < 8) {
        return jsonResponse({ error: 'Password must be at least 8 characters.' }, 400);
      }

      const existing = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
      if (existing) {
        return jsonResponse({ error: 'An account with this email already exists. Sign in instead.' }, 409);
      }

      const userId = crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      const nowIso = new Date().toISOString();

      await db
        .prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .bind(userId, email, passwordHash, nowIso)
        .run();

      await db
        .prepare(
          'INSERT INTO pilot_snapshots (user_id, state_json, revision, updated_at) VALUES (?, ?, 1, ?)'
        )
        .bind(userId, JSON.stringify(emptyCloudState()), nowIso)
        .run();

      const session = await createSession(db, userId, deviceLabel);
      return jsonResponse(
        {
          token: session.token,
          expiresAt: session.expiresAt,
          user: { id: userId, email },
        },
        201
      );
    }

    // POST /api/auth/login
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const deviceLabel = String(body.deviceLabel || 'Web Browser').trim();

      if (!email || !password) {
        return jsonResponse({ error: 'Email and password are required.' }, 400);
      }

      const user = await db
        .prepare('SELECT id, email, password_hash FROM users WHERE email = ?')
        .bind(email)
        .first();

      if (!user || !(await verifyPassword(password, user.password_hash))) {
        return jsonResponse({ error: 'Invalid email or password.' }, 401);
      }

      const session = await createSession(db, user.id, deviceLabel);
      return jsonResponse({
        token: session.token,
        expiresAt: session.expiresAt,
        user: { id: user.id, email: user.email },
      });
    }

    // Authenticated endpoints
    const auth = await authenticateRequest(request, db);
    if (!auth) {
      return jsonResponse({ error: 'Authentication required. Please sign in again.' }, 401);
    }

    // POST /api/auth/logout
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(auth.tokenHash).run();
      return jsonResponse({ ok: true });
    }

    // GET /api/auth/me
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      return jsonResponse({ user: { id: auth.userId, email: auth.email } });
    }

    // GET /api/cloud/state
    if (url.pathname === '/api/cloud/state' && request.method === 'GET') {
      const snap = await db
        .prepare('SELECT state_json, revision, updated_at FROM pilot_snapshots WHERE user_id = ?')
        .bind(auth.userId)
        .first();

      const state = snap ? JSON.parse(snap.state_json) : emptyCloudState();
      return jsonResponse({
        revision: snap?.revision || 1,
        updatedAt: snap?.updated_at || new Date().toISOString(),
        state,
      });
    }

    // POST /api/cloud/sync — deterministic merge (safe for Android + Desktop concurrent use)
    if (url.pathname === '/api/cloud/sync' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const clientState = body.state || body;

      const snap = await db
        .prepare('SELECT state_json, revision FROM pilot_snapshots WHERE user_id = ?')
        .bind(auth.userId)
        .first();

      const serverState = snap ? JSON.parse(snap.state_json) : emptyCloudState();
      const { state: mergedState, stats } = mergePilotStates(serverState, clientState);
      const nextRevision = (snap?.revision || 0) + 1;
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO pilot_snapshots (user_id, state_json, revision, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             state_json = excluded.state_json,
             revision = excluded.revision,
             updated_at = excluded.updated_at`
        )
        .bind(auth.userId, JSON.stringify(mergedState), nextRevision, nowIso)
        .run();

      return jsonResponse({
        revision: nextRevision,
        updatedAt: nowIso,
        stats,
        state: mergedState,
      });
    }

    // POST /api/cloud/replace — explicit overwrite (backup restore or clear all)
    if (url.pathname === '/api/cloud/replace' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const incoming = { ...emptyCloudState(), ...(body.state || {}) };
      const snap = await db
        .prepare('SELECT revision FROM pilot_snapshots WHERE user_id = ?')
        .bind(auth.userId)
        .first();

      const nextRevision = (snap?.revision || 0) + 1;
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO pilot_snapshots (user_id, state_json, revision, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             state_json = excluded.state_json,
             revision = excluded.revision,
             updated_at = excluded.updated_at`
        )
        .bind(auth.userId, JSON.stringify(incoming), nextRevision, nowIso)
        .run();

      return jsonResponse({
        revision: nextRevision,
        updatedAt: nowIso,
        state: incoming,
      });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  } catch (err) {
    const status = Number(err?.status) || 500;
    return jsonResponse({ error: err?.message || 'Internal server error' }, status);
  }
}
