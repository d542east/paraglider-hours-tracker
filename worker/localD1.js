/**
 * Lightweight in-memory / JSON-backed Cloudflare D1 shim for local dev & Node.js tests.
 * Supports the exact subset of SQL statements used by worker/cloudSync.js so
 * local development and unit tests exercise the real Worker API end-to-end.
 */

import fs from 'node:fs';

export function createLocalD1(persistPath = null) {
  let data = {
    users: {}, // id -> { id, email, password_hash, created_at }
    sessions: {}, // token_hash -> { token_hash, user_id, device_label, created_at, expires_at }
    pilot_snapshots: {}, // user_id -> { user_id, state_json, revision, updated_at }
    rate_limits: {}, // key -> { key, count, reset_at }
    shared_dossiers: {}, // token -> { token, title, payload_json, created_at }
  };

  if (persistPath && fs.existsSync(persistPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(persistPath, 'utf8'));
      if (parsed && parsed.users && parsed.sessions && parsed.pilot_snapshots) {
        data = {
          rate_limits: {},
          shared_dossiers: {},
          ...parsed,
        };
      }
    } catch {
      // Ignore corrupt local dev cache
    }
  }

  function flush() {
    if (!persistPath) return;
    try {
      fs.writeFileSync(persistPath, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // Ignore write errors
    }
  }

  function execute(sql, params = []) {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (/^CREATE TABLE IF NOT EXISTS/i.test(norm)) {
      return { first: null, results: [] };
    }

    if (/^SELECT COUNT\(\*\) AS count FROM users$/i.test(norm)) {
      return { first: { count: Object.keys(data.users).length } };
    }

    if (/^SELECT id FROM users WHERE email = \?$/i.test(norm)) {
      const email = params[0];
      const u = Object.values(data.users).find((x) => x.email === email) || null;
      return { first: u ? { id: u.id } : null };
    }

    if (/^SELECT id, email, password_hash FROM users WHERE email = \?$/i.test(norm)) {
      const email = params[0];
      const u = Object.values(data.users).find((x) => x.email === email) || null;
      return { first: u ? { id: u.id, email: u.email, password_hash: u.password_hash } : null };
    }

    if (/^INSERT INTO users \(id, email, password_hash, created_at\) VALUES \(\?, \?, \?, \?\)$/i.test(norm)) {
      const [id, email, password_hash, created_at] = params;
      data.users[id] = { id, email, password_hash, created_at };
      flush();
      return { first: null };
    }

    if (/^DELETE FROM users WHERE id = \?$/i.test(norm)) {
      delete data.users[params[0]];
      flush();
      return { first: null };
    }

    if (/^INSERT INTO sessions \(token_hash, user_id, device_label, created_at, expires_at\) VALUES \(\?, \?, \?, \?, \?\)$/i.test(norm)) {
      const [token_hash, user_id, device_label, created_at, expires_at] = params;
      data.sessions[token_hash] = { token_hash, user_id, device_label, created_at, expires_at };
      flush();
      return { first: null };
    }

    if (/^SELECT s\.token_hash, s\.user_id, s\.expires_at, u\.email FROM sessions s JOIN users u ON u\.id = s\.user_id WHERE s\.token_hash = \?$/i.test(norm)) {
      const s = data.sessions[params[0]];
      if (!s) return { first: null };
      const u = data.users[s.user_id];
      if (!u) return { first: null };
      return {
        first: {
          token_hash: s.token_hash,
          user_id: s.user_id,
          expires_at: s.expires_at,
          email: u.email,
        },
      };
    }

    if (/^DELETE FROM sessions WHERE token_hash = \?$/i.test(norm)) {
      delete data.sessions[params[0]];
      flush();
      return { first: null };
    }

    if (/^DELETE FROM sessions WHERE user_id = \?$/i.test(norm)) {
      const uid = params[0];
      for (const [k, s] of Object.entries(data.sessions)) {
        if (s.user_id === uid) delete data.sessions[k];
      }
      flush();
      return { first: null };
    }

    if (/^DELETE FROM sessions WHERE user_id = \? AND expires_at <= \?$/i.test(norm)) {
      const [uid, cutoff] = params;
      for (const [k, s] of Object.entries(data.sessions)) {
        if (s.user_id === uid && String(s.expires_at) <= String(cutoff)) {
          delete data.sessions[k];
        }
      }
      flush();
      return { first: null };
    }

    if (/^DELETE FROM sessions WHERE user_id = \? AND token_hash NOT IN/i.test(norm)) {
      const [uid, , keepLimit] = params;
      const userSessions = Object.values(data.sessions)
        .filter((s) => s.user_id === uid)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const keepSet = new Set(userSessions.slice(0, Number(keepLimit) || 0).map((s) => s.token_hash));
      for (const s of userSessions) {
        if (!keepSet.has(s.token_hash)) delete data.sessions[s.token_hash];
      }
      flush();
      return { first: null };
    }

    if (/^SELECT state_json, revision, updated_at FROM pilot_snapshots WHERE user_id = \?$/i.test(norm)) {
      const snap = data.pilot_snapshots[params[0]] || null;
      return { first: snap ? { ...snap } : null };
    }

    if (/^SELECT state_json, revision FROM pilot_snapshots WHERE user_id = \?$/i.test(norm)) {
      const snap = data.pilot_snapshots[params[0]] || null;
      return { first: snap ? { state_json: snap.state_json, revision: snap.revision } : null };
    }

    if (/^SELECT revision FROM pilot_snapshots WHERE user_id = \?$/i.test(norm)) {
      const snap = data.pilot_snapshots[params[0]] || null;
      return { first: snap ? { revision: snap.revision } : null };
    }

    if (/^INSERT INTO pilot_snapshots \(user_id, state_json, revision, updated_at\) VALUES \(\?, \?, 1, \?\)$/i.test(norm)) {
      const [user_id, state_json, updated_at] = params;
      data.pilot_snapshots[user_id] = { user_id, state_json, revision: 1, updated_at };
      flush();
      return { first: null };
    }

    if (/^INSERT INTO pilot_snapshots \(user_id, state_json, revision, updated_at\) VALUES \(\?, \?, \?, \?\) ON CONFLICT\(user_id\)/i.test(norm)) {
      const [user_id, state_json, revision, updated_at] = params;
      data.pilot_snapshots[user_id] = { user_id, state_json, revision, updated_at };
      flush();
      return { first: null };
    }

    if (/^DELETE FROM pilot_snapshots WHERE user_id = \?$/i.test(norm)) {
      delete data.pilot_snapshots[params[0]];
      flush();
      return { first: null };
    }

    if (/^SELECT count, reset_at FROM rate_limits WHERE key = \?$/i.test(norm)) {
      const row = data.rate_limits[params[0]] || null;
      return { first: row ? { count: row.count, reset_at: row.reset_at } : null };
    }

    if (/^UPDATE rate_limits SET count = count \+ 1 WHERE key = \?$/i.test(norm)) {
      const row = data.rate_limits[params[0]];
      if (row) row.count += 1;
      flush();
      return { first: null };
    }

    if (/^INSERT INTO rate_limits \(key, count, reset_at\) VALUES \(\?, 1, \?\) ON CONFLICT\(key\)/i.test(norm)) {
      const [key, reset_at] = params;
      data.rate_limits[key] = { key, count: 1, reset_at };
      flush();
      return { first: null };
    }

    if (/^DELETE FROM rate_limits WHERE key = \?$/i.test(norm)) {
      delete data.rate_limits[params[0]];
      flush();
      return { first: null };
    }

    if (/^DELETE FROM rate_limits WHERE reset_at <= \?$/i.test(norm)) {
      const cutoff = Number(params[0]) || 0;
      for (const [k, row] of Object.entries(data.rate_limits)) {
        if (Number(row.reset_at) <= cutoff) delete data.rate_limits[k];
      }
      flush();
      return { first: null };
    }

    if (/^INSERT INTO shared_dossiers \(token, title, payload_json, created_at\) VALUES \(\?, \?, \?, \?\)$/i.test(norm)) {
      const [token, title, payload_json, created_at] = params;
      data.shared_dossiers[token] = { token, title, payload_json, created_at };
      flush();
      return { first: null };
    }

    if (/^SELECT title, payload_json, created_at FROM shared_dossiers WHERE token = \?$/i.test(norm)) {
      const row = data.shared_dossiers[params[0]] || null;
      return {
        first: row
          ? { title: row.title, payload_json: row.payload_json, created_at: row.created_at }
          : null,
      };
    }

    throw new Error(`LocalD1 unsupported SQL: ${norm}`);
  }

  return {
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          return execute(sql, bound).first;
        },
        async run() {
          execute(sql, bound);
          return { success: true };
        },
        async all() {
          return { results: execute(sql, bound).results || [] };
        },
      };
      return stmt;
    },
  };
}
