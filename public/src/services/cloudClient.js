/**
 * Browser & Android WebView client for Cloudflare Workers + D1 Cloud Sync.
 * Uses Bearer token auth (no third-party cookies) so it works identically from
 * desktop browsers, mobile web, and the sideloaded Android WebView app.
 */

const CLOUD_KEY = 'paraglider_cloud_session_v1';

export function normalizeServerUrl(raw = '') {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

export function getDefaultServerUrl() {
  if (typeof window === 'undefined') return '';
  const proto = window.location?.protocol || '';
  if (proto === 'http:' || proto === 'https:') {
    if (window.location.hostname !== 'appassets.androidplatform.net') {
      return window.location.origin;
    }
  }
  return '';
}

export class CloudSyncClient {
  constructor(storageKey = CLOUD_KEY) {
    this.storageKey = storageKey;
  }

  loadSession() {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            serverUrl: parsed.serverUrl || getDefaultServerUrl(),
            token: parsed.token || '',
            email: parsed.email || '',
            userId: parsed.userId || '',
            revision: parsed.revision || 0,
            lastCloudSyncAt: parsed.lastCloudSyncAt || null,
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return {
      serverUrl: getDefaultServerUrl(),
      token: '',
      email: '',
      userId: '',
      revision: 0,
      lastCloudSyncAt: null,
    };
  }

  saveSession(session) {
    const clean = {
      serverUrl: normalizeServerUrl(session.serverUrl || getDefaultServerUrl()),
      token: session.token || '',
      email: session.email || '',
      userId: session.userId || '',
      revision: Number(session.revision) || 0,
      lastCloudSyncAt: session.lastCloudSyncAt || null,
    };
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(clean));
    } catch {
      // Ignore storage errors
    }
    return clean;
  }

  clearAuth(session) {
    return this.saveSession({
      serverUrl: session?.serverUrl || getDefaultServerUrl(),
      token: '',
      email: '',
      userId: '',
      revision: 0,
      lastCloudSyncAt: null,
    });
  }

  async request(serverUrl, path, { method = 'GET', token = '', body = null } = {}) {
    const base = normalizeServerUrl(serverUrl || getDefaultServerUrl());
    if (!base) {
      throw new Error('Enter your Cloudflare Worker Sync Server URL first.');
    }
    const headers = { Accept: 'application/json' };
    if (body !== null) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Sync server error (HTTP ${res.status})`);
      err.status = res.status;
      err.code = data.code || null;
      throw err;
    }
    return data;
  }

  async checkHealth(serverUrl) {
    return this.request(serverUrl, '/api/health');
  }

  async register({ serverUrl, email, password, deviceLabel, website = '' }) {
    const data = await this.request(serverUrl, '/api/auth/register', {
      method: 'POST',
      body: { email, password, deviceLabel, website },
    });
    return this.saveSession({
      serverUrl,
      token: data.token,
      email: data.user?.email || email,
      userId: data.user?.id || '',
      revision: 1,
      lastCloudSyncAt: null,
    });
  }

  async login({ serverUrl, email, password, deviceLabel }) {
    const data = await this.request(serverUrl, '/api/auth/login', {
      method: 'POST',
      body: { email, password, deviceLabel },
    });
    return this.saveSession({
      serverUrl,
      token: data.token,
      email: data.user?.email || email,
      userId: data.user?.id || '',
      revision: 0,
      lastCloudSyncAt: null,
    });
  }

  async logout(session) {
    if (session?.token) {
      try {
        await this.request(session.serverUrl, '/api/auth/logout', {
          method: 'POST',
          token: session.token,
        });
      } catch {
        // Clear local session even if server is offline
      }
    }
    return this.clearAuth(session);
  }

  async deleteAccount(session) {
    if (!session?.token) return this.clearAuth(session);
    await this.request(session.serverUrl, '/api/auth/delete-account', {
      method: 'POST',
      token: session.token,
    });
    return this.clearAuth(session);
  }

  async syncState(session, localState) {
    const payload = {
      state: {
        pilot: localState.pilot || { username: '', displayName: '', country: '' },
        gliders: localState.isSampleData ? [] : localState.gliders || [],
        reserves: localState.isSampleData ? [] : localState.reserves || [],
        maintenanceEvents: localState.isSampleData ? [] : localState.maintenanceEvents || [],
        flights: localState.isSampleData ? [] : localState.flights || [],
        flightOverrides: localState.isSampleData ? {} : localState.flightOverrides || {},
        tombstones: localState.tombstones || { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
      },
    };
    const data = await this.request(session.serverUrl, '/api/cloud/sync', {
      method: 'POST',
      token: session.token,
      body: payload,
    });
    const nextSession = this.saveSession({
      ...session,
      revision: data.revision || session.revision,
      lastCloudSyncAt: data.updatedAt || new Date().toISOString(),
    });
    return { session: nextSession, ...data };
  }

  async replaceState(session, localState) {
    const payload = {
      state: {
        pilot: localState.pilot || { username: '', displayName: '', country: '' },
        gliders: localState.gliders || [],
        reserves: localState.reserves || [],
        maintenanceEvents: localState.maintenanceEvents || [],
        flights: localState.flights || [],
        flightOverrides: localState.flightOverrides || {},
        tombstones: localState.tombstones || { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
      },
    };
    const data = await this.request(session.serverUrl, '/api/cloud/replace', {
      method: 'POST',
      token: session.token,
      body: payload,
    });
    const nextSession = this.saveSession({
      ...session,
      revision: data.revision || session.revision,
      lastCloudSyncAt: data.updatedAt || new Date().toISOString(),
    });
    return { session: nextSession, ...data };
  }

  async createSharedDossier(serverUrl, snapshot) {
    return this.request(serverUrl || getDefaultServerUrl(), '/api/dossiers', {
      method: 'POST',
      body: { dossier: snapshot },
    });
  }
}
