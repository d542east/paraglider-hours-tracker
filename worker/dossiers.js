/**
 * Shareable Read-Only Wing Maintenance & Resale Dossiers (/api/dossiers & /dossier/<token>).
 *
 * Allows any pilot (signed in or local-only) to publish a sanitized, read-only resale snapshot
 * of a wing to Cloudflare D1 and get a clean, pasteable link for ParaglidingForum, Telegram,
 * or Reddit classified ads — complete with OpenGraph preview meta tags.
 */

import {
  bytesToBase64Url,
  checkRateLimit,
  ensureSchema,
  getClientIpHash,
  jsonResponse,
} from './cloudSync.js';

const MAX_DOSSIER_BODY_BYTES = 64 * 1024; // 64 KB
const DOSSIER_RATE_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 }; // 10 links / IP / hour
const TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampStr(val, max = 160) {
  return String(val ?? '').trim().slice(0, max);
}

function clampNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeDossierPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    throw Object.assign(new Error('Invalid dossier payload.'), { status: 400 });
  }

  const manufacturer = clampStr(raw.manufacturer, 80);
  const model = clampStr(raw.model, 100);
  if (!model) {
    throw Object.assign(new Error('Wing model is required to create a shareable dossier.'), {
      status: 400,
    });
  }

  const size = clampStr(raw.size, 24);
  const faiClass = clampStr(raw.faiClass, 24);
  const serialNumber = clampStr(raw.serialNumber, 64);
  const purchaseDate = clampStr(raw.purchaseDate, 24);
  const status = ['active', 'backup', 'sold', 'retired', 'demo'].includes(raw.status)
    ? raw.status
    : 'active';
  const notes = clampStr(raw.notes, 1000);
  const pilotLabel = clampStr(raw.pilotLabel, 80);

  const s = raw.summary && typeof raw.summary === 'object' ? raw.summary : {};
  const summary = {
    totalHours: Math.max(0, Math.round(clampNum(s.totalHours, 0) * 10) / 10),
    loggedHours: Math.max(0, Math.round(clampNum(s.loggedHours, 0) * 10) / 10),
    baselineHours: Math.max(0, Math.round(clampNum(s.baselineHours, 0) * 10) / 10),
    groundHandlingHours: Math.max(0, Math.round(clampNum(s.groundHandlingHours, 0) * 10) / 10),
    flightCount: Math.max(0, Math.round(clampNum(s.flightCount, 0))),
    totalDistanceKm: Math.max(0, Math.round(clampNum(s.totalDistanceKm, 0))),
    longestFlightHours: Math.max(0, Math.round(clampNum(s.longestFlightHours, 0) * 10) / 10),
    longestDistanceKm: Math.max(0, Math.round(clampNum(s.longestDistanceKm, 0) * 10) / 10),
    firstFlightDate: clampStr(s.firstFlightDate, 24),
    lastFlightDate: clampStr(s.lastFlightDate, 24),
    trimStatus: clampStr(s.trimStatus, 24),
    trimStatusLabel: clampStr(s.trimStatusLabel, 48),
    hoursSinceTrim: Math.max(0, Math.round(clampNum(s.hoursSinceTrim, 0) * 10) / 10),
    trimIntervalHours: Math.max(0, Math.round(clampNum(s.trimIntervalHours, 0))),
    lastTrimDate: clampStr(s.lastTrimDate, 24),
    fullCheckStatus: clampStr(s.fullCheckStatus, 24),
    fullCheckStatusLabel: clampStr(s.fullCheckStatusLabel, 48),
    hoursSinceFullCheck: Math.max(0, Math.round(clampNum(s.hoursSinceFullCheck, 0) * 10) / 10),
    fullCheckIntervalHours: Math.max(0, Math.round(clampNum(s.fullCheckIntervalHours, 0))),
    lastFullCheckDate: clampStr(s.lastFullCheckDate, 24),
    porositySec: s.porositySec != null && Number.isFinite(Number(s.porositySec))
      ? Math.max(0, Math.round(Number(s.porositySec)))
      : null,
    porosityDate: clampStr(s.porosityDate, 24),
    porosityRating: clampStr(s.porosityRating, 32),
  };

  const events = Array.isArray(raw.events)
    ? raw.events.slice(0, 60).map((ev) => ({
        date: clampStr(ev?.date, 24),
        typeLabel: clampStr(ev?.typeLabel || ev?.type, 48),
        provider: clampStr(ev?.provider, 80),
        porositySec:
          ev?.porositySec != null && Number.isFinite(Number(ev.porositySec))
            ? Math.max(0, Math.round(Number(ev.porositySec)))
            : null,
        cost: clampStr(ev?.cost, 32),
        notes: clampStr(ev?.notes, 280),
      }))
    : [];

  const bySeason = Array.isArray(raw.bySeason)
    ? raw.bySeason.slice(0, 20).map((row) => ({
        season: clampStr(row?.season, 16),
        flights: Math.max(0, Math.round(clampNum(row?.flights, 0))),
        hours: Math.max(0, Math.round(clampNum(row?.hours, 0) * 10) / 10),
        distanceKm: Math.max(0, Math.round(clampNum(row?.distanceKm, 0))),
      }))
    : [];

  const sites = Array.isArray(raw.sites)
    ? raw.sites.slice(0, 20).map((site) => ({
        name: clampStr(site?.name, 80),
        flights: Math.max(0, Math.round(clampNum(site?.flights, 0))),
        hours: Math.max(0, Math.round(clampNum(site?.hours, 0) * 10) / 10),
      }))
    : [];

  const title = `${manufacturer ? `${manufacturer} ` : ''}${model}${size ? ` (${size})` : ''}`.trim();

  return {
    title,
    payload: {
      version: 1,
      manufacturer,
      model,
      size,
      faiClass,
      serialNumber,
      purchaseDate,
      status,
      notes,
      pilotLabel,
      summary,
      events,
      bySeason,
      sites,
    },
  };
}

export async function handleDossierApiRequest(request, env = {}) {
  const url = new URL(request.url);
  const db = env?.DB || null;
  const respond = (payload, status = 200, extraHeaders = {}) =>
    jsonResponse(payload, status, extraHeaders, request, env);

  if (url.pathname !== '/api/dossiers' || request.method !== 'POST') {
    return respond({ error: 'Not found' }, 404);
  }

  if (!db) {
    return respond(
      {
        error:
          'Shareable links require Cloudflare D1 (DB binding) on this deployment. You can still use Print / Save PDF locally.',
        code: 'CLOUD_DB_NOT_CONFIGURED',
      },
      503
    );
  }

  try {
    await ensureSchema(db);

    const ipHash = await getClientIpHash(request);
    const rl = await checkRateLimit(
      db,
      `dossier:ip:${ipHash}`,
      DOSSIER_RATE_LIMIT.max,
      DOSSIER_RATE_LIMIT.windowMs
    );
    if (!rl.allowed) {
      return respond(
        { error: 'Too many share links created from this network. Please wait and try again.' },
        429,
        { 'Retry-After': String(rl.retryAfterSec) }
      );
    }

    const contentLen = Number(request.headers.get('content-length') || 0);
    if (contentLen > MAX_DOSSIER_BODY_BYTES) {
      return respond({ error: 'Dossier payload too large (limit 64 KB).' }, 413);
    }
    const text = await request.text();
    if (text.length > MAX_DOSSIER_BODY_BYTES) {
      return respond({ error: 'Dossier payload too large (limit 64 KB).' }, 413);
    }

    let raw;
    try {
      raw = text ? JSON.parse(text) : {};
    } catch {
      return respond({ error: 'Invalid JSON payload.' }, 400);
    }

    const { title, payload } = sanitizeDossierPayload(raw.dossier || raw.snapshot || raw);
    const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const createdAt = new Date().toISOString();

    await db
      .prepare(
        'INSERT INTO shared_dossiers (token, title, payload_json, created_at) VALUES (?, ?, ?, ?)'
      )
      .bind(token, title, JSON.stringify(payload), createdAt)
      .run();

    const shareUrl = `${url.origin}/dossier/${token}`;
    return respond(
      {
        token,
        url: shareUrl,
        title,
        createdAt,
      },
      201
    );
  } catch (err) {
    const status = Number(err?.status) || 500;
    return respond({ error: err?.message || 'Could not create shareable dossier.' }, status);
  }
}

function statusBadgeClass(status) {
  if (status === 'overdue') return 'badge-overdue';
  if (status === 'due_soon') return 'badge-warn';
  if (status === 'ok') return 'badge-ok';
  return 'badge-neutral';
}

function formatIsoDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function renderNotFoundHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Dossier Not Found — Paraglider Hours Tracker</title>
  <style>
    body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0b0e14; color: #f0f4f8; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 460px; background: #141923; border: 1px solid #263042; border-radius: 14px; padding: 28px; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0 0 18px; color: #9aa7b8; font-size: 14px; line-height: 1.5; }
    a { display: inline-block; background: #ff7901; color: #0b0e14; font-weight: 600; text-decoration: none; padding: 9px 16px; border-radius: 8px; font-size: 13px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Wing Dossier Not Found</h1>
    <p>This resale dossier link does not exist or may have been removed.</p>
    <a href="/">Open Paraglider Hours Tracker</a>
  </div>
</body>
</html>`;
}

function renderPublicDossierHtml(dossier, createdAt, pageUrl) {
  const s = dossier.summary || {};
  const wingTitle = `${dossier.manufacturer ? `${dossier.manufacturer} ` : ''}${dossier.model}`.trim();
  const fullTitle = `${wingTitle}${dossier.size ? ` (${dossier.size})` : ''}`;
  const ogDesc = [
    `${s.totalHours ?? 0} h total airtime`,
    s.flightCount ? `${s.flightCount} flights` : null,
    s.porositySec != null ? `Porosity ${s.porositySec}s` : null,
    s.lastTrimDate ? `Last trim ${s.lastTrimDate}` : null,
    s.lastFullCheckDate ? `Full check ${s.lastFullCheckDate}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const statusLabels = {
    active: 'Active',
    backup: 'Backup',
    sold: 'Sold',
    retired: 'Retired',
    demo: 'Demo',
  };

  const eventsRows = (dossier.events || [])
    .map(
      (ev) => `<tr>
        <td>${escHtml(ev.date || '—')}</td>
        <td><strong>${escHtml(ev.typeLabel || 'Maintenance')}</strong></td>
        <td>${escHtml(ev.provider || '—')}</td>
        <td>${ev.porositySec != null ? `${escHtml(ev.porositySec)}s` : '—'}</td>
        <td>${escHtml(ev.notes || '—')}</td>
      </tr>`
    )
    .join('');

  const seasonRows = (dossier.bySeason || [])
    .map(
      (row) => `<tr>
        <td><strong>${escHtml(row.season)}</strong></td>
        <td class="num">${escHtml(row.flights)}</td>
        <td class="num">${escHtml(row.hours)} h</td>
        <td class="num">${escHtml(row.distanceKm)} km</td>
      </tr>`
    )
    .join('');

  const siteChips = (dossier.sites || [])
    .map(
      (site) => `<span class="site-chip">${escHtml(site.name)} <span>${escHtml(site.flights)} fl · ${escHtml(site.hours)}h</span></span>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(fullTitle)} — Wing Maintenance &amp; Resale Dossier</title>
  <meta name="description" content="${escHtml(ogDesc)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escHtml(fullTitle)} — Verified Wing Hours &amp; Service Dossier" />
  <meta property="og:description" content="${escHtml(ogDesc)}" />
  <meta property="og:url" content="${escHtml(pageUrl)}" />
  <style>
    :root {
      --bg: #0b0e14;
      --surface: #141923;
      --surface-2: #1b2230;
      --border: #263042;
      --text: #f0f4f8;
      --muted: #9aa7b8;
      --accent: #ff7901;
      --ok: #34d399;
      --warn: #fbbf24;
      --overdue: #f87171;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 18px 48px;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .wrap { max-width: 860px; margin: 0 auto; }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 18px;
      flex-wrap: wrap;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--muted);
      text-decoration: none;
      font-size: 13px;
      font-weight: 600;
    }
    .brand strong { color: var(--text); }
    .brand-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); display: inline-block; }
    .top-actions { display: flex; gap: 8px; }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-primary { background: var(--accent); border-color: var(--accent); color: #0b0e14; }
    .hero {
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 3px solid var(--accent);
      border-radius: 14px;
      padding: 22px 24px;
      margin-bottom: 18px;
    }
    .hero-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
    }
    .kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--accent);
      margin-bottom: 4px;
    }
    h1 { margin: 0; font-size: 26px; letter-spacing: -0.02em; }
    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 16px;
      margin-top: 10px;
      font-size: 13px;
      color: var(--muted);
    }
    .meta-row strong { color: var(--text); font-weight: 600; }
    .pill {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .kpi {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }
    .kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
    .kpi-val { font-size: 22px; font-weight: 700; margin-top: 4px; }
    .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .section {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px 20px;
      margin-bottom: 16px;
    }
    .section h2 {
      margin: 0 0 12px;
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }
    .health-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }
    .health-item {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
    }
    .health-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
    }
    .badge-ok { background: rgba(52, 211, 153, 0.14); color: var(--ok); border: 1px solid rgba(52, 211, 153, 0.35); }
    .badge-warn { background: rgba(251, 191, 36, 0.14); color: var(--warn); border: 1px solid rgba(251, 191, 36, 0.35); }
    .badge-overdue { background: rgba(248, 113, 113, 0.14); color: var(--overdue); border: 1px solid rgba(248, 113, 113, 0.35); }
    .badge-neutral { background: rgba(154, 167, 184, 0.14); color: var(--muted); border: 1px solid var(--border); }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); text-align: left; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 600; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    tr:last-child td { border-bottom: none; }
    .site-list { display: flex; flex-wrap: wrap; gap: 8px; }
    .site-chip {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 5px 11px;
      font-size: 12px;
      color: var(--text);
    }
    .site-chip span { color: var(--muted); margin-left: 4px; }
    .notes-box { font-size: 13px; color: var(--text); white-space: pre-wrap; margin: 0; }
    .footer {
      margin-top: 22px;
      font-size: 12px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .footer a { color: var(--accent); text-decoration: none; }
    @media print {
      body { background: #ffffff; color: #111827; padding: 0; }
      .topbar { display: none; }
      .hero, .kpi, .section, .health-item, .site-chip { background: #ffffff; border-color: #d1d5db; color: #111827; }
      .kpi-label, .kpi-sub, .meta-row, .section h2, th, .footer { color: #4b5563; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <a class="brand" href="/"><span class="brand-dot"></span> <strong>Paraglider Hours Tracker</strong> · Verified Resale Dossier</a>
      <div class="top-actions">
        <button id="btn-print-dossier" type="button" class="btn btn-primary">Print / Save PDF</button>
        <a class="btn" href="/">Track Your Own Wings</a>
      </div>
    </div>

    <div class="hero">
      <div class="hero-row">
        <div>
          <div class="kicker">Wing Maintenance &amp; Hours Dossier</div>
          <h1>${escHtml(fullTitle)}</h1>
        </div>
        <span class="pill">${escHtml(statusLabels[dossier.status] || dossier.status)}</span>
      </div>
      <div class="meta-row">
        ${dossier.faiClass ? `<span>Class: <strong>${escHtml(dossier.faiClass)}</strong></span>` : ''}
        ${dossier.serialNumber ? `<span>Serial: <strong>${escHtml(dossier.serialNumber)}</strong></span>` : ''}
        ${dossier.purchaseDate ? `<span>Purchased: <strong>${escHtml(dossier.purchaseDate)}</strong></span>` : ''}
        ${dossier.pilotLabel ? `<span>Pilot: <strong>${escHtml(dossier.pilotLabel)}</strong></span>` : ''}
        <span>Snapshot generated: <strong>${escHtml(formatIsoDate(createdAt))}</strong></span>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Total Wing Wear</div>
        <div class="kpi-val">${escHtml(s.totalHours ?? 0)} h</div>
        <div class="kpi-sub">${escHtml(s.loggedHours ?? 0)}h logged · ${escHtml(s.baselineHours ?? 0)}h prior · ${escHtml(s.groundHandlingHours ?? 0)}h GH</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Logged Flights</div>
        <div class="kpi-val">${escHtml(s.flightCount ?? 0)}</div>
        <div class="kpi-sub">${s.firstFlightDate && s.lastFlightDate ? `${escHtml(s.firstFlightDate)} → ${escHtml(s.lastFlightDate)}` : 'No flight dates recorded'}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Total XC Distance</div>
        <div class="kpi-val">${escHtml(s.totalDistanceKm ?? 0)} km</div>
        <div class="kpi-sub">Longest: ${escHtml(s.longestDistanceKm ?? 0)} km (${escHtml(s.longestFlightHours ?? 0)} h)</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Latest Porosity</div>
        <div class="kpi-val">${s.porositySec != null ? `${escHtml(s.porositySec)}s` : 'Not recorded'}</div>
        <div class="kpi-sub">${s.porosityDate ? `${escHtml(s.porosityRating || 'Recorded')} · ${escHtml(s.porosityDate)}` : 'No porosity test logged'}</div>
      </div>
    </div>

    <div class="section">
      <h2>Inspection &amp; Trim Status</h2>
      <div class="health-grid">
        <div class="health-item">
          <div class="health-top">
            <strong>Line Trim Check</strong>
            <span class="badge ${statusBadgeClass(s.trimStatus)}">${escHtml(s.trimStatusLabel || 'Tracked')}</span>
          </div>
          <div class="kpi-sub">${escHtml(s.hoursSinceTrim ?? 0)} h / ${escHtml(s.trimIntervalHours ?? 0)} h interval${s.lastTrimDate ? ` · Last: ${escHtml(s.lastTrimDate)}` : ''}</div>
        </div>
        <div class="health-item">
          <div class="health-top">
            <strong>Full Inspection / Porosity</strong>
            <span class="badge ${statusBadgeClass(s.fullCheckStatus)}">${escHtml(s.fullCheckStatusLabel || 'Tracked')}</span>
          </div>
          <div class="kpi-sub">${escHtml(s.hoursSinceFullCheck ?? 0)} h / ${escHtml(s.fullCheckIntervalHours ?? 0)} h interval${s.lastFullCheckDate ? ` · Last: ${escHtml(s.lastFullCheckDate)}` : ''}</div>
        </div>
      </div>
    </div>

    ${
      dossier.notes
        ? `<div class="section">
      <h2>Owner Notes</h2>
      <p class="notes-box">${escHtml(dossier.notes)}</p>
    </div>`
        : ''
    }

    <div class="section">
      <h2>Maintenance &amp; Check History (${(dossier.events || []).length})</h2>
      ${
        eventsRows
          ? `<table>
        <thead>
          <tr><th>Date</th><th>Service</th><th>Loft / Provider</th><th>Porosity</th><th>Notes</th></tr>
        </thead>
        <tbody>${eventsRows}</tbody>
      </table>`
          : `<div class="kpi-sub">No maintenance events logged for this wing.</div>`
      }
    </div>

    ${
      seasonRows
        ? `<div class="section">
      <h2>Airtime by Season</h2>
      <table>
        <thead>
          <tr><th>Season</th><th class="num">Flights</th><th class="num">Hours</th><th class="num">Distance</th></tr>
        </thead>
        <tbody>${seasonRows}</tbody>
      </table>
    </div>`
        : ''
    }

    ${
      siteChips
        ? `<div class="section">
      <h2>Top Launch Sites</h2>
      <div class="site-list">${siteChips}</div>
    </div>`
        : ''
    }

    <div class="footer">
      <span>Read-only snapshot published via <a href="/">Paraglider Hours Tracker</a></span>
      <span>Published ${escHtml(formatIsoDate(createdAt))}</span>
    </div>
  </div>
  <script src="/src/dossier-print.js" defer></script>
</body>
</html>`;
}

export async function handlePublicDossierPage(request, env = {}, token = '', securityHeaders = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: securityHeaders });
  }

  const db = env?.DB || null;
  const htmlHeaders = {
    ...securityHeaders,
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
  };

  if (!db || !TOKEN_RE.test(token)) {
    return new Response(renderNotFoundHtml(), {
      status: 404,
      headers: { ...htmlHeaders, 'Cache-Control': 'no-store' },
    });
  }

  try {
    await ensureSchema(db);
    const row = await db
      .prepare('SELECT title, payload_json, created_at FROM shared_dossiers WHERE token = ?')
      .bind(token)
      .first();

    if (!row) {
      return new Response(renderNotFoundHtml(), {
        status: 404,
        headers: { ...htmlHeaders, 'Cache-Control': 'no-store' },
      });
    }

    const dossier = JSON.parse(row.payload_json);
    const html = renderPublicDossierHtml(dossier, row.created_at, request.url);
    return new Response(html, { status: 200, headers: htmlHeaders });
  } catch {
    return new Response(renderNotFoundHtml(), {
      status: 500,
      headers: { ...htmlHeaders, 'Cache-Control': 'no-store' },
    });
  }
}
