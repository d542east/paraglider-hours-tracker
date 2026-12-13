/**
 * Pure HTML & SVG renderers for the Paraglider Hours Tracker dark dashboard.
 */

import {
  ALERT_LEVEL,
  GLIDER_STATUS,
  MAINTENANCE_LABELS,
  buildAirtimeSeries,
  formatHours,
  secondsToHours,
} from '../core/metrics.js';
import { getGliderEmblem } from '../core/brandLogos.js';
import { lookupManufacturerSpec } from '../core/manufacturerCatalog.js';

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? esc(iso) : d.toISOString().slice(0, 10);
}

function badgeHtml(level) {
  const map = {
    [ALERT_LEVEL.OK]: 'Airworthy',
    [ALERT_LEVEL.DUE_SOON]: 'Service Soon',
    [ALERT_LEVEL.OVERDUE]: 'Overdue',
    [ALERT_LEVEL.NONE]: 'Untracked',
  };
  return `<span class="badge badge-${esc(level)}">${esc(map[level] || 'Untracked')}</span>`;
}

function statusBadgeHtml(glider, metrics) {
  if (glider.status === GLIDER_STATUS.SOLD) {
    return `<span class="badge badge-sold">Sold</span>`;
  }
  if (glider.status === GLIDER_STATUS.RETIRED) {
    return `<span class="badge badge-neutral">Retired</span>`;
  }
  if (glider.status === GLIDER_STATUS.DEMO) {
    return `<span class="badge badge-neutral">Demo</span>`;
  }
  return badgeHtml(metrics.overallAlert);
}

function statusLabel(status) {
  return (
    {
      active: 'Active',
      backup: 'Backup',
      demo: 'Demo / Borrowed',
      sold: 'Sold',
      retired: 'Retired',
    }[status] || status
  );
}

function renderWingEmblemHtml(glider, size = 'card') {
  const emblem = getGliderEmblem(glider.manufacturer, glider.model);
  const baseClass = size === 'table' ? 'table-emblem' : 'wing-emblem';
  if (emblem.logoUrl) {
    return `
      <span class="${baseClass} is-logo-plate" title="${esc(emblem.brandName)}">
        <img
          class="brand-logo-img"
          src="${esc(emblem.logoUrl)}"
          ${emblem.fallbackUrl ? `data-fallback-src="${esc(emblem.fallbackUrl)}"` : ''}
          alt="${esc(emblem.brandName)} logo"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
        />
        <span class="brand-logo-fallback" hidden>${emblem.fallbackSvg}</span>
      </span>
    `;
  }
  return `
    <span class="${baseClass}" title="${esc(emblem.brandName)}">
      ${emblem.fallbackSvg}
    </span>
  `;
}

function meterHtml(label, schedule) {
  const pct = Math.min(100, Math.round((schedule.dominantRatio || 0) * 100));
  const hTxt = schedule.hourLimit
    ? `<strong>${schedule.hoursSince.toFixed(1)}</strong> / ${schedule.hourLimit} h`
    : `${schedule.hoursSince.toFixed(1)} h`;
  const mTxt = schedule.monthLimit ? ` · ${schedule.monthsSince.toFixed(0)} / ${schedule.monthLimit} mo` : '';
  const over =
    schedule.level === ALERT_LEVEL.OVERDUE
      ? schedule.dominantTrigger === 'hours' && schedule.hoursRemaining !== null
        ? ` (${Math.abs(schedule.hoursRemaining).toFixed(1)} h over)`
        : schedule.monthsRemaining !== null
        ? ` (${Math.abs(schedule.monthsRemaining).toFixed(0)} mo over)`
        : ''
      : '';

  return `
    <div class="meter">
      <div class="meter-header">
        <span class="meter-label">${esc(label)}</span>
        <span class="meter-reading num">${hTxt}${esc(mTxt)}${esc(over)}</span>
      </div>
      <div class="track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(label)}">
        <div class="fill fill-${esc(schedule.level)}" style="width:${pct}%"></div>
      </div>
    </div>
  `;
}

export function renderTopbar(cloudSession, cloudUi) {
  const signedIn = Boolean(cloudSession?.token && cloudSession?.email);
  const dotClass = cloudUi?.syncing ? 'is-syncing' : signedIn ? 'is-online' : 'is-offline';
  const cloudLabel = cloudUi?.syncing
    ? 'Syncing...'
    : signedIn
    ? cloudSession.email.split('@')[0]
    : 'Cloud Sync';

  return `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 32 32">
              <path d="M4 16 C10 8, 22 8, 28 16 C22 14, 10 14, 4 16 Z" fill="#f97316"/>
              <path d="M16 15 L16 25 M10 15 L16 23 L22 15" stroke="#f1f5f9" stroke-width="2" fill="none" stroke-linecap="round"/>
            </svg>
          </span>
          <div>
            <h1 class="brand-title">Paraglider Hours Tracker</h1>
            <div class="brand-sub">Wing wear, line trim &amp; 2-year check logbook</div>
          </div>
        </div>
        <div class="topbar-actions">
          <button type="button" id="btn-cloud-sync" class="btn cloud-btn" data-action="open-cloud" title="${signedIn ? esc(`Cloud Sync signed in as ${cloudSession.email}`) : 'Optional Cloud Sync across browsers and devices'}">
            <span class="cloud-dot ${dotClass}" aria-hidden="true"></span>
            ${esc(cloudLabel)}
          </button>
          <button type="button" id="btn-quick-log" class="btn" data-action="open-quick-log">
            <svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>
            Quick Log
          </button>
          <button type="button" id="btn-import" class="btn" data-action="open-import">
            <svg class="icon" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            Import / Backup
          </button>
          <button type="button" id="btn-add-glider" class="btn btn-primary" data-action="open-add-glider">
            + Add Wing
          </button>
        </div>
      </div>
    </header>
  `;
}

export function renderBookmarkletPanel(state, ui, bookmarkletHref) {
  const lastSynced = state.syncConfig?.lastSyncedAt
    ? new Date(state.syncConfig.lastSyncedAt).toLocaleString()
    : null;
  const pilotLabel =
    !state.isSampleData && state.pilot?.username
      ? `Pilot: <strong>${esc(state.pilot.username)}</strong> &middot; `
      : '';
  const hasRealFlights = !state.isSampleData && state.flights.length > 0;
  const showGuide = ui.syncGuideExpanded ?? !hasRealFlights;

  return `
    <section class="sync-panel ${showGuide ? '' : 'is-compact'}" aria-label="XContest bookmarklet sync">
      <div class="bm-header">
        <div class="bm-intro">
          <div class="bm-title">
            One-Click XContest Sync
            <span class="bm-pill">Bookmarklet</span>
            ${
              hasRealFlights
                ? `<button type="button" class="link-btn" style="font-size:12px;font-weight:500;" data-action="toggle-sync-guide">${showGuide ? 'Hide setup guide' : 'Setup guide'}</button>`
                : ''
            }
          </div>
          ${
            showGuide
              ? `<p class="bm-desc">
                  Reads flights and launch coordinates directly from your signed-in XContest <strong>My flights</strong> page — works for public and private flights with no server login.
                </p>`
              : ''
          }
        </div>

        <div class="bm-actions">
          <a
            id="btn-bookmarklet"
            class="btn btn-sync bm-drag-btn"
            href="${esc(bookmarkletHref)}"
            draggable="true"
            data-action="bookmarklet-click"
            title="Drag this button onto your browser bookmarks bar"
          >
            <svg class="icon" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.5" fill="currentColor" stroke="none"/></svg>
            Sync XContest &rarr; Wing Tracker
          </a>
          <button type="button" id="btn-copy-bookmarklet" class="btn" data-action="copy-bookmarklet">
            Copy Code
          </button>
          <a
            class="btn"
            href="https://www.xcontest.org/world/en/my-flights/"
            target="_blank"
            rel="noopener"
          >
            Open XContest &nearr;
          </a>
        </div>
      </div>

      ${
        showGuide
          ? `<ol class="bm-steps">
              <li><span class="bm-step-num">1</span><span><strong>Drag</strong> the orange button onto your bookmarks bar once (or click <em>Copy Code</em>).</span></li>
              <li><span class="bm-step-num">2</span><span>Open your XContest <strong>My flights</strong> page and select any season you want to sync.</span></li>
              <li><span class="bm-step-num">3</span><span><strong>Click</strong> the bookmark — flights, airtime, and launch coordinates import directly into this browser.</span></li>
            </ol>`
          : ''
      }

      ${
        ui.syncStatus
          ? `<div class="sync-status-msg is-${esc(ui.syncStatus.kind || 'info')}">
              ${esc(ui.syncStatus.message)}
              ${
                ui.syncStatus.showImportHint
                  ? ` <button type="button" class="link-btn" style="margin-left:6px;" data-action="open-import">Import IGC / JSON files</button>`
                  : ''
              }
            </div>`
          : ''
      }

      <div class="sync-meta-bar">
        <div class="num">
          ${pilotLabel}${lastSynced ? `Last synced: <strong>${esc(lastSynced)}</strong> &middot; ` : ''}<strong>${state.flights.length}</strong> flights stored locally
        </div>
        <div>
          Prefer files?
          <button type="button" class="link-btn" data-action="open-import">Import .igc / JSON / CSV</button>
        </div>
      </div>
    </section>

    ${
      state.isSampleData
        ? `<div class="sample-banner">
            <span><strong>Demo fleet loaded.</strong> Use the XContest bookmarklet above or import your .igc / JSON flight files to replace with your real wings.</span>
            <button type="button" class="btn btn-sm" data-action="clear-all">Start Empty</button>
          </div>`
        : ''
    }
  `;
}

export function renderSummaryStrip(summary) {
  const totalOverdue = (summary.overdueCount || 0) + (summary.reserveOverdueCount || 0);
  const totalDueSoon = (summary.dueSoonCount || 0) + (summary.reserveDueSoonCount || 0);

  let healthText = 'All gear current';
  let healthClass = 'badge-ok';
  if (totalOverdue > 0) {
    healthText = `${totalOverdue} overdue${totalDueSoon > 0 ? ` · ${totalDueSoon} due soon` : ''}`;
    healthClass = 'badge-overdue';
  } else if (totalDueSoon > 0) {
    healthText = `${totalDueSoon} service soon`;
    healthClass = 'badge-due_soon';
  } else if (summary.activeCount === 0) {
    healthText = 'No active wings';
    healthClass = 'badge-neutral';
  }

  const reserveNote =
    (summary.reserveOverdueCount || 0) > 0 || (summary.reserveDueSoonCount || 0) > 0
      ? `Includes ${summary.reserveOverdueCount || 0} reserve overdue, ${summary.reserveDueSoonCount || 0} due soon`
      : 'Wings (hrs/mo) & reserves (time)';

  return `
    <section class="summary-strip" aria-label="Fleet summary">
      <div class="stat-card">
        <span class="stat-label">Active Wings</span>
        <span class="stat-value num">${summary.activeCount}</span>
        <span class="stat-sub">${summary.totalGliders} total in logbook</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Total Fleet Wear</span>
        <span class="stat-value mono">${summary.totalHours.toFixed(1)} h</span>
        <span class="stat-sub">${summary.totalFlights} flights + prior &amp; kiting</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Season Airtime (${summary.currentSeason})</span>
        <span class="stat-value mono">${summary.seasonHours.toFixed(1)} h</span>
        <span class="stat-sub">World XContest season (Oct–Sep)</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Maintenance Health</span>
        <div style="margin-top:4px;"><span class="badge ${healthClass}">${esc(healthText)}</span></div>
        <span class="stat-sub">${esc(reserveNote)}</span>
      </div>
    </section>
  `;
}

export function renderDiscoveryBanner(unassignedModels) {
  if (!unassignedModels || unassignedModels.length === 0) return '';
  return `
    <section class="discovery-banner" aria-label="Untracked gliders found">
      <div>
        <div class="discovery-title">Untracked glider models found in your flights</div>
        <div class="discovery-desc">Add a wing in one click with manufacturer-matched trim and check intervals, or leave demo flights untracked.</div>
      </div>
      <div class="discovery-chips">
        ${unassignedModels
          .map(
            (m) => `
          <div class="discovery-chip">
            <span><strong>${esc(m.modelName)}</strong> &middot; ${m.flightCount} flt (${secondsToHours(m.totalDurationSec).toFixed(1)} h)</span>
            <button type="button" class="btn btn-sm btn-sync" data-action="quick-track-model" data-model="${esc(m.modelName)}" data-class="${esc(m.faiClass)}">
              Track Wing
            </button>
          </div>`
          )
          .join('')}
      </div>
    </section>
  `;
}

export function renderToolbar(ui, counts) {
  const filters = [
    { id: 'active', label: `Active (${counts.active})` },
    { id: 'all', label: `All (${counts.all})` },
    { id: 'attention', label: `Attention (${counts.attention})` },
    { id: 'sold', label: `Sold (${counts.sold})` },
    { id: 'retired', label: `Retired (${counts.retired})` },
    { id: 'reserves', label: `Reserves (${counts.reserves ?? 0})` },
  ];

  const isReserves = ui.filter === 'reserves';

  return `
    <div class="toolbar">
      <div class="tabs" role="tablist" aria-label="Filter gear">
        ${filters
          .map(
            (f) => `
          <button type="button" role="tab" aria-selected="${ui.filter === f.id}" class="tab ${ui.filter === f.id ? 'is-active' : ''}" data-action="set-filter" data-filter="${f.id}">
            ${esc(f.label)}
          </button>`
          )
          .join('')}
      </div>
      <div class="toolbar-right">
        ${
          isReserves
            ? `<button type="button" id="btn-add-reserve" class="btn btn-primary btn-sm" data-action="open-add-reserve">+ Add Reserve</button>`
            : `<select id="sort-select" class="select" data-action="set-sort" aria-label="Sort wings">
                <option value="attention" ${ui.sort === 'attention' ? 'selected' : ''}>Sort: Maintenance priority</option>
                <option value="hours" ${ui.sort === 'hours' ? 'selected' : ''}>Sort: Most wear hours</option>
                <option value="recent" ${ui.sort === 'recent' ? 'selected' : ''}>Sort: Most recently flown</option>
                <option value="name" ${ui.sort === 'name' ? 'selected' : ''}>Sort: Wing name</option>
              </select>
              <div class="tabs" role="group" aria-label="View mode">
                <button type="button" class="tab ${ui.viewMode === 'cards' ? 'is-active' : ''}" data-action="set-view" data-view="cards">Cards</button>
                <button type="button" class="tab ${ui.viewMode === 'table' ? 'is-active' : ''}" data-action="set-view" data-view="table">Table</button>
              </div>`
        }
      </div>
    </div>
  `;
}

export function renderWingCard(glider, metrics) {
  const isMuted = glider.status === GLIDER_STATUS.RETIRED || glider.status === GLIDER_STATUS.SOLD;
  const subParts = [glider.nickname, glider.size, glider.serialNumber ? `S/N ${glider.serialNumber}` : null].filter(Boolean);
  const siteCount = metrics.sites?.filter((s) => s.name !== 'Unknown Launch').length || 0;

  return `
    <article class="card ${isMuted ? 'is-muted-status' : ''}">
      <div class="card-head">
        <div class="card-identity">
          ${renderWingEmblemHtml(glider, 'card')}
          <div style="min-width:0;">
            <h2 class="card-model">
              ${esc(glider.manufacturer)} ${esc(glider.model)}
              ${glider.faiClass ? `<span class="class-tag">${esc(glider.faiClass)}</span>` : ''}
            </h2>
            <div class="card-meta">${esc(subParts.join(' · ') || statusLabel(glider.status))}</div>
          </div>
        </div>
        ${statusBadgeHtml(glider, metrics)}
      </div>

      <div class="hours-band">
        <div>
          <div class="hours-figure mono">${metrics.totalWearHours.toFixed(1)} h</div>
          <div class="hours-caption num">
            ${metrics.loggedHours.toFixed(1)}h flights${metrics.priorHours > 0 ? ` + ${metrics.priorHours.toFixed(1)}h prior` : ''}${metrics.kitingHours > 0 ? ` + ${metrics.kitingHours.toFixed(1)}h kiting` : ''}
          </div>
        </div>
        <div class="mini-stats">
          <div class="mini-stat">
            <span class="mini-stat-val num">${metrics.flightCount}</span>
            <span class="mini-stat-lbl">Flights</span>
          </div>
          <div class="mini-stat">
            <span class="mini-stat-val num">${Math.round(metrics.totalDistanceKm)} km</span>
            <span class="mini-stat-lbl">XC Dist</span>
          </div>
          <div class="mini-stat">
            <span class="mini-stat-val mono">${fmtDate(metrics.lastFlightDate)}</span>
            <span class="mini-stat-lbl">Last Flown</span>
          </div>
        </div>
      </div>

      <div class="schedules">
        ${meterHtml('Line Trim', metrics.trimStatus)}
        ${meterHtml('Full Check', metrics.inspectionStatus)}
      </div>

      <div class="card-footer">
        <div class="card-footer-meta num">
          ${
            metrics.latestPorositySec
              ? `<span>Porosity: <strong style="color:var(--ink);">${metrics.latestPorositySec} s</strong></span>`
              : `<span>${esc(statusLabel(glider.status))}</span>`
          }
          ${siteCount > 0 ? `<span>&middot; ${siteCount} site${siteCount === 1 ? '' : 's'}</span>` : ''}
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-sm" data-action="open-maintenance" data-glider-id="${esc(glider.id)}">Log Service</button>
          <button type="button" class="btn btn-sm btn-primary" data-action="open-detail" data-glider-id="${esc(glider.id)}">Details</button>
        </div>
      </div>
    </article>
  `;
}

export function renderWingTable(items) {
  return `
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Wing</th>
            <th>Status</th>
            <th>Total Wear</th>
            <th>Flights</th>
            <th>Since Trim</th>
            <th>Since Check</th>
            <th>Porosity</th>
            <th>Last Flown</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map(({ glider, metrics }) => {
              return `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:9px;">
                    ${renderWingEmblemHtml(glider, 'table')}
                    <div>
                      <div style="display:flex;align-items:center;gap:6px;">
                        <button type="button" class="link-btn" data-action="open-detail" data-glider-id="${esc(glider.id)}">
                          ${esc(glider.manufacturer)} ${esc(glider.model)}
                        </button>
                        ${glider.faiClass ? `<span class="class-tag">${esc(glider.faiClass)}</span>` : ''}
                      </div>
                      <div class="hint">${esc([glider.nickname, glider.size].filter(Boolean).join(' · '))}</div>
                    </div>
                  </div>
                </td>
                <td>${statusBadgeHtml(glider, metrics)}</td>
                <td class="mono"><strong>${metrics.totalWearHours.toFixed(1)} h</strong></td>
                <td class="num">${metrics.flightCount}</td>
                <td class="num">${metrics.trimStatus.hoursSince.toFixed(1)} / ${metrics.trimStatus.hourLimit || '—'} h</td>
                <td class="num">${metrics.inspectionStatus.hoursSince.toFixed(1)} / ${metrics.inspectionStatus.hourLimit || '—'} h</td>
                <td class="num">${metrics.latestPorositySec ? `${metrics.latestPorositySec} s` : '—'}</td>
                <td class="mono">${fmtDate(metrics.lastFlightDate)}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="btn btn-sm" data-action="open-maintenance" data-glider-id="${esc(glider.id)}">Service</button>
                  <button type="button" class="btn btn-sm" data-action="open-edit-glider" data-glider-id="${esc(glider.id)}">Edit</button>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderAirtimeChartSvg(seriesObj) {
  const buckets = Array.isArray(seriesObj) ? seriesObj : seriesObj?.buckets || [];
  const granularity = Array.isArray(seriesObj) ? 'month' : seriesObj?.granularity || 'month';
  const width = 580;
  const height = 160;
  const padLeft = 32;
  const padRight = 10;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const rawMax = Math.max(0, ...buckets.map((s) => s.hours));
  const maxVal = granularity === 'day' ? Math.max(2, Math.ceil(rawMax)) : Math.max(4, Math.ceil(rawMax));
  const step = plotW / Math.max(1, buckets.length);
  const barW =
    granularity === 'day'
      ? Math.max(8, Math.min(14, step - 4))
      : Math.max(14, Math.min(28, step - 10));

  const grids = [0, 0.5, 1].map((f) => {
    const y = padTop + plotH * (1 - f);
    const valLabel = maxVal <= 4 ? (maxVal * f).toFixed(1) : String(Math.round(maxVal * f));
    return `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
      <text x="${padLeft - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#64748b" font-family="JetBrains Mono,monospace">${valLabel}h</text>
    `;
  });

  const bars = buckets.map((s, idx) => {
    const h = (s.hours / maxVal) * plotH;
    const x = padLeft + idx * step + (step - barW) / 2;
    const y = padTop + plotH - h;
    const lx = padLeft + idx * step + step / 2;
    const showValue = s.hours > 0 && (granularity !== 'day' || s.hours >= maxVal * 0.25);
    return `
      <g class="chart-bar-group">
        <rect class="chart-bar-rect" x="${x.toFixed(1)}" y="${(s.hours > 0 ? y : padTop + plotH - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, h).toFixed(1)}" rx="3" fill="${s.hours > 0 ? '#f97316' : 'rgba(148,163,184,0.12)'}">
          <title>${esc(s.fullLabel || s.label)}: ${s.hours.toFixed(1)} h (${s.flights} flight${s.flights === 1 ? '' : 's'})</title>
        </rect>
        ${
          showValue
            ? `<text x="${lx.toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" font-size="9" fill="#e2e8f0" font-weight="600" font-family="JetBrains Mono,monospace">${s.hours.toFixed(1)}</text>`
            : ''
        }
        ${
          s.label
            ? `<text x="${lx.toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="9.5" fill="#94a3b8">${esc(s.label)}</text>`
            : ''
        }
      </g>
    `;
  });

  return `<svg style="width:100%;height:auto;display:block;" viewBox="0 0 ${width} ${height}" role="img" aria-label="Flight hours chart">${grids.join('')}${bars.join('')}</svg>`;
}

export function renderDetailDrawer(glider, metrics, allGliders, activeTab, detailChart = {}, selectedSiteKey = null) {
  const siteCount = metrics.sites?.filter((s) => s.name !== 'Unknown Launch').length || 0;
  const spec = lookupManufacturerSpec(glider.manufacturer, glider.model, glider.faiClass);

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'locations', label: `Locations (${siteCount || metrics.sites?.length || 0})` },
    { id: 'maintenance', label: `Maintenance (${metrics.events.length})` },
    { id: 'flights', label: `Flights (${metrics.flightCount})` },
  ];

  let bodyHtml = '';
  if (activeTab === 'overview') {
    const granularity = detailChart.granularity || 'month';
    const anchorDate = detailChart.anchorIso || metrics.lastFlightDate || null;
    const series = buildAirtimeSeries(metrics.flights, { granularity, anchorDate });

    bodyHtml = `
      <div class="breakdown-grid">
        <div class="breakdown-item">
          <div class="breakdown-label">Logged Airtime</div>
          <div class="breakdown-val mono">${metrics.loggedHours.toFixed(1)} h</div>
          <div class="hint">${metrics.flightCount} flights &middot; avg ${metrics.avgFlightHours.toFixed(1)} h</div>
        </div>
        <div class="breakdown-item">
          <div class="breakdown-label">Prior Hours</div>
          <div class="breakdown-val mono">${metrics.priorHours.toFixed(1)} h</div>
          <div class="hint">Bought used / pre-log</div>
        </div>
        <div class="breakdown-item">
          <div class="breakdown-label">Ground Handling</div>
          <div class="breakdown-val mono">${metrics.kitingHours.toFixed(1)} h</div>
          <div class="hint">Kiting &amp; parawaiting</div>
        </div>
      </div>

      <div class="schedules">
        ${meterHtml(`Line Trim (every ${metrics.trimStatus.hourLimit || '—'} h or ${metrics.trimStatus.monthLimit || '—'} mo)`, metrics.trimStatus)}
        ${meterHtml(`Full Check (every ${metrics.inspectionStatus.hourLimit || '—'} h or ${metrics.inspectionStatus.monthLimit || '—'} mo)`, metrics.inspectionStatus)}
      </div>

      ${
        spec.matched
          ? `<div class="spec-banner">
              <span><strong>${esc(spec.brandName)} guidance</strong> (${esc(spec.source)}): ${esc(spec.note)}</span>
            </div>`
          : ''
      }

      <div class="chart-box">
        <div class="chart-head">
          <h3 class="chart-title">Airtime Activity</h3>
          <div class="tabs" role="group" aria-label="Chart granularity">
            <button type="button" class="tab ${granularity === 'month' ? 'is-active' : ''}" data-action="chart-granularity" data-granularity="month">Month</button>
            <button type="button" class="tab ${granularity === 'week' ? 'is-active' : ''}" data-action="chart-granularity" data-granularity="week">Week</button>
            <button type="button" class="tab ${granularity === 'day' ? 'is-active' : ''}" data-action="chart-granularity" data-granularity="day">Day</button>
          </div>
        </div>
        <div class="chart-nav">
          <div class="chart-range num">
            <strong>${esc(series.rangeLabel)}</strong> &middot; ${series.totalHoursInWindow.toFixed(1)} h (${series.totalFlightsInWindow} flt${series.totalFlightsInWindow === 1 ? '' : 's'})
          </div>
          <div class="chart-nav-btns">
            <button type="button" id="btn-chart-prev" class="btn btn-sm" data-action="chart-prev" ${series.hasEarlier ? '' : 'disabled'} title="Scroll to earlier flights">&lsaquo; Earlier</button>
            <button type="button" id="btn-chart-next" class="btn btn-sm" data-action="chart-next" ${series.hasLater ? '' : 'disabled'} title="Scroll to later flights">Later &rsaquo;</button>
            <button type="button" id="btn-chart-latest" class="btn btn-sm btn-ghost" data-action="chart-latest" title="Jump to most recent flight">Latest</button>
          </div>
        </div>
        ${renderAirtimeChartSvg(series)}
      </div>

      <div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px;">
          <h3 class="chart-title">Season Breakdown</h3>
          <span class="hint">Click a season to view it in the chart</span>
        </div>
        <div class="table-wrap">
          <table class="table table-compact">
            <thead><tr><th>Season</th><th>Flights</th><th>Airtime</th><th>XC Distance</th></tr></thead>
            <tbody>
              ${
                metrics.bySeason.length > 0
                  ? metrics.bySeason
                      .map(
                        (s) => `
                    <tr class="table-row-clickable" data-action="chart-jump-season" data-anchor="${esc(s.lastDate || `${s.season}-09-15T12:00:00Z`)}" title="Jump airtime chart to XContest ${s.season}">
                      <td><strong>XContest ${s.season}</strong></td>
                      <td class="num">${s.flights}</td>
                      <td class="mono">${s.hours.toFixed(1)} h</td>
                      <td class="num">${s.distanceKm.toFixed(1)} km</td>
                    </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" class="hint">No flights linked yet.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>

      ${
        glider.notes
          ? `<div class="breakdown-item"><div class="label" style="margin-bottom:3px;">Wing Notes</div><div style="font-size:13px;color:var(--ink-secondary);">${esc(glider.notes)}</div></div>`
          : ''
      }
    `;
  } else if (activeTab === 'locations') {
    const sites = metrics.sites || [];
    const mappedCount = metrics.mappedSitesCount || 0;
    bodyHtml = `
      ${
        mappedCount > 0
          ? `<div id="wing-site-map" class="smap-wrap" aria-label="Launch sites map"></div>
             <div class="hint">Drag to pan, scroll or use + / &minus; to zoom, or click any launch below to focus it on the map. Marker size scales with hours flown.</div>`
          : `<div class="sync-status-msg is-warn">
              No GPS coordinates stored on this wing's flights yet. Re-sync your XContest season with the updated bookmarklet (or re-import your XContest JSON / CSV / .igc files) to populate launch coordinates automatically.
            </div>`
      }

      <div class="table-wrap">
        <table class="table table-compact">
          <thead><tr><th>Launch Site</th><th>Flights</th><th>Airtime</th><th>Best XC</th><th>Last Flown</th></tr></thead>
          <tbody>
            ${
              sites.length > 0
                ? sites
                    .map((s) => {
                      const hasCoord = s.lat != null && s.lon != null;
                      return `
                        <tr class="${hasCoord ? 'table-row-clickable' : ''} ${selectedSiteKey === s.key ? 'is-selected-row' : ''}" ${hasCoord ? `data-action="focus-map-site" data-site-key="${esc(s.key)}"` : ''}>
                          <td>
                            <div style="font-weight:600;color:var(--ink);">
                              ${esc(s.name)}
                              ${s.country ? `<span class="class-tag" style="margin-left:5px;">${esc(s.country)}</span>` : ''}
                            </div>
                            ${hasCoord ? `<div class="hint mono" style="font-size:11px;">${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</div>` : '<div class="hint">No GPS coords</div>'}
                          </td>
                          <td class="num">${s.flights}</td>
                          <td class="mono">${s.hours.toFixed(1)} h</td>
                          <td class="num">${s.maxDistanceKm > 0 ? `${s.maxDistanceKm.toFixed(1)} km` : '—'}</td>
                          <td class="mono">${fmtDate(s.lastFlightDate)}</td>
                        </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="5" class="hint">No launch sites logged yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  } else if (activeTab === 'maintenance') {
    bodyHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span class="hint">Logging a trim check or full check resets the corresponding wear timer from that date forward.</span>
        <button type="button" class="btn btn-sm btn-primary" data-action="open-maintenance" data-glider-id="${esc(glider.id)}">+ Log Service</button>
      </div>
      <div class="timeline">
        ${
          metrics.events.length > 0
            ? metrics.events
                .map(
                  (e) => `
              <div class="event-row">
                <div class="event-top">
                  <strong>${esc(MAINTENANCE_LABELS[e.type] || e.type)}</strong>
                  <div style="display:flex;align-items:center;gap:8px;">
                    <span class="hint mono">${esc(e.date)}</span>
                    <button type="button" class="btn btn-sm btn-ghost" data-action="delete-event" data-event-id="${esc(e.id)}" title="Delete">&times;</button>
                  </div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--ink-secondary);">
                  ${e.shop ? `<span>Loft: <strong>${esc(e.shop)}</strong></span>` : ''}
                  ${Number.isFinite(e.porositySec) ? `<span>Porosity: <strong>${e.porositySec} s</strong></span>` : ''}
                  ${e.cost ? `<span>Cost: <strong>${esc(e.cost)}</strong></span>` : ''}
                </div>
                ${e.notes ? `<div class="hint">${esc(e.notes)}</div>` : ''}
              </div>`
                )
                .join('')
            : `<div class="empty" style="padding:24px;"><h3>No maintenance logged yet</h3><p>Log your first trim check or 2-year inspection to start tracking service history.</p></div>`
        }
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="hint">Reassign any flight if you own multiple wings of the same model or flew a borrowed glider.</div>
      <div class="table-wrap">
        <table class="table table-compact">
          <thead><tr><th>Date</th><th>Takeoff</th><th>Duration</th><th>Dist</th><th>Wing</th></tr></thead>
          <tbody>
            ${
              metrics.flights.length > 0
                ? metrics.flights
                    .map(
                      (f) => `
                  <tr>
                    <td class="mono" style="white-space:nowrap;">${fmtDate(f.date)}</td>
                    <td>
                      <div style="font-weight:500;">${esc(f.takeoff)}</div>
                      <div class="hint">${esc(f.routeType)} &middot; ${f.season}</div>
                    </td>
                    <td class="mono" style="white-space:nowrap;">${f.durationSec > 0 ? formatHours(secondsToHours(f.durationSec), 'hm') : '<span class="hint">missing</span>'}</td>
                    <td class="num" style="white-space:nowrap;">${f.distanceKm ? `${f.distanceKm.toFixed(1)} km` : '—'}</td>
                    <td>
                      <select class="select" style="padding:4px 6px;font-size:12px;max-width:165px;" data-action="reassign-flight" data-flight-id="${esc(f.id)}">
                        ${allGliders
                          .map((g) => `<option value="${esc(g.id)}" ${g.id === glider.id ? 'selected' : ''}>${esc(g.manufacturer)} ${esc(g.model)}</option>`)
                          .join('')}
                      </select>
                    </td>
                  </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" class="hint">No flights assigned to this wing.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <div class="overlay is-drawer" data-action="close-overlay">
      <aside class="drawer" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div class="drawer-header-id">
            ${renderWingEmblemHtml(glider, 'card')}
            <div style="min-width:0;">
              <h2 class="modal-title">
                ${esc(glider.manufacturer)} ${esc(glider.model)}
                ${glider.faiClass ? `<span class="class-tag">${esc(glider.faiClass)}</span>` : ''}
                ${statusBadgeHtml(glider, metrics)}
              </h2>
              <p class="modal-sub">${esc([glider.nickname, glider.size, glider.serialNumber ? `S/N ${glider.serialNumber}` : null].filter(Boolean).join(' · '))}</p>
            </div>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <div class="drawer-bar">
          <div class="tabs">
            ${tabs.map((tb) => `<button type="button" class="tab ${activeTab === tb.id ? 'is-active' : ''}" data-action="set-detail-tab" data-tab="${tb.id}">${esc(tb.label)}</button>`).join('')}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" id="btn-share-dossier" class="btn btn-sm btn-primary" data-action="share-dossier" data-glider-id="${esc(glider.id)}">Share Link</button>
            <button type="button" class="btn btn-sm" data-action="export-dossier" data-glider-id="${esc(glider.id)}">Print Dossier</button>
            <button type="button" class="btn btn-sm" data-action="open-edit-glider" data-glider-id="${esc(glider.id)}">Edit Wing</button>
          </div>
        </div>

        <div class="modal-body">${bodyHtml}</div>

        <div class="modal-footer">
          <button type="button" class="btn btn-sm btn-danger" data-action="delete-glider" data-glider-id="${esc(glider.id)}">Delete Wing</button>
          <button type="button" class="btn" data-action="close-modal">Close</button>
        </div>
      </aside>
    </div>
  `;
}

export function renderQuickLogModal(gliders) {
  const today = new Date().toISOString().slice(0, 10);
  const activeGliders = gliders.filter(
    (g) => g.status !== GLIDER_STATUS.RETIRED && g.status !== GLIDER_STATUS.SOLD
  );
  const options = activeGliders.length > 0 ? activeGliders : gliders;

  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Quick Log Flight or Kiting</h2>
            <p class="modal-sub">Record a sled ride without XCTrack or ground-handling wear in seconds.</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <form id="quick-log-form" data-form="quick-log">
          <div class="modal-body">
            ${
              options.length === 0
                ? `<div class="hint">Add a wing to your fleet first before quick-logging time.</div>`
                : `<div class="form-grid">
                    <div class="field is-full">
                      <label class="label" for="ql-wing">Wing *</label>
                      <select class="input" id="ql-wing" name="gliderId" required>
                        ${options.map((g) => `<option value="${esc(g.id)}">${esc(g.manufacturer)} ${esc(g.model)}${g.nickname ? ` (${esc(g.nickname)})` : ''}</option>`).join('')}
                      </select>
                    </div>
                    <div class="field">
                      <label class="label" for="ql-kind">Activity Type *</label>
                      <select class="input" id="ql-kind" name="kind">
                        <option value="kiting">Ground Handling / Kiting</option>
                        <option value="flight">Unlogged Flight (no XCTrack)</option>
                      </select>
                    </div>
                    <div class="field">
                      <label class="label" for="ql-date">Date *</label>
                      <input class="input" id="ql-date" name="date" type="date" required value="${today}" />
                    </div>
                    <div class="field">
                      <label class="label" for="ql-hours">Hours</label>
                      <input class="input" id="ql-hours" name="hours" type="number" min="0" max="24" value="0" />
                    </div>
                    <div class="field">
                      <label class="label" for="ql-mins">Minutes</label>
                      <input class="input" id="ql-mins" name="minutes" type="number" min="0" max="59" value="45" />
                    </div>
                    <div class="field is-full">
                      <label class="label" for="ql-site">Site / Launch (optional)</label>
                      <input class="input" id="ql-site" name="site" placeholder="e.g. Tiger Mountain LZ, Training Hill" />
                    </div>
                  </div>`
            }
          </div>
          <div class="modal-footer">
            <span class="hint">Added immediately to wing wear total</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-primary" ${options.length === 0 ? 'disabled' : ''}>Save Entry</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderGliderFormModal(glider = null) {
  const isEdit = Boolean(glider && glider.id);
  const g = glider || {
    manufacturer: '',
    model: '',
    xcontestModelName: '',
    nickname: '',
    size: '',
    faiClass: 'EN-B',
    serialNumber: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    retiredDate: '',
    status: GLIDER_STATUS.ACTIVE,
    initialHours: 0,
    kitingHours: 0,
    trimIntervalHours: 80,
    trimIntervalMonths: 18,
    inspectionIntervalHours: 150,
    inspectionIntervalMonths: 24,
    notes: '',
  };
  const spec = lookupManufacturerSpec(g.manufacturer, g.model, g.faiClass);

  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">${isEdit ? 'Edit Wing' : 'Add Wing to Fleet'}</h2>
            <p class="modal-sub">XContest flights matching Manufacturer + Model link automatically.</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <form id="glider-form" data-form="glider" data-glider-id="${esc(g.id || '')}" data-is-edit="${isEdit ? '1' : '0'}">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field">
                <label class="label" for="f-mfr">Manufacturer *</label>
                <input class="input" id="f-mfr" name="manufacturer" required placeholder="e.g. AirDesign, OZONE, ADVANCE" value="${esc(g.manufacturer)}" />
              </div>
              <div class="field">
                <label class="label" for="f-model">Model *</label>
                <input class="input" id="f-model" name="model" required placeholder="e.g. Volt 5, Photon, Arak Air" value="${esc(g.model)}" />
              </div>
              <div class="field">
                <label class="label" for="f-class">EN / FAI Class</label>
                <select class="input" id="f-class" name="faiClass">
                  ${['EN-A', 'EN-B', 'EN-C', 'EN-D', 'CCC', 'Tandem']
                    .map((c) => `<option value="${c}" ${String(g.faiClass).toUpperCase() === c.toUpperCase() ? 'selected' : ''}>${c}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label class="label" for="f-status">Status</label>
                <select class="input" id="f-status" name="status">
                  <option value="active" ${g.status === 'active' ? 'selected' : ''}>Active (Primary)</option>
                  <option value="backup" ${g.status === 'backup' ? 'selected' : ''}>Backup / Hike &amp; Fly</option>
                  <option value="sold" ${g.status === 'sold' ? 'selected' : ''}>Sold</option>
                  <option value="retired" ${g.status === 'retired' ? 'selected' : ''}>Retired (Unairworthy / Kiting)</option>
                  <option value="demo" ${g.status === 'demo' ? 'selected' : ''}>Demo / Borrowed</option>
                </select>
              </div>
              <div class="field is-full">
                <div id="spec-suggestion-box" class="spec-banner">
                  <span id="spec-suggestion-text">
                    <strong>${esc(spec.matched ? `${spec.brandName} recommendation` : 'Baseline recommendation')}</strong> (${esc(spec.source)}): ${spec.trimHours}h / ${spec.trimMonths}mo trim &middot; ${spec.checkHours}h / ${spec.checkMonths}mo full check
                  </span>
                  <button type="button" id="btn-apply-spec" class="btn btn-sm" data-action="apply-mfr-spec">Apply Spec</button>
                </div>
              </div>
              <div class="field">
                <label class="label" for="f-nickname">Nickname</label>
                <input class="input" id="f-nickname" name="nickname" placeholder="e.g. Primary XC Wing" value="${esc(g.nickname)}" />
              </div>
              <div class="field">
                <label class="label" for="f-size">Size</label>
                <input class="input" id="f-size" name="size" placeholder="e.g. SM (72-92 kg)" value="${esc(g.size)}" />
              </div>
              <div class="field">
                <label class="label" for="f-serial">Serial Number</label>
                <input class="input" id="f-serial" name="serialNumber" value="${esc(g.serialNumber)}" />
              </div>
              <div class="field">
                <label class="label" for="f-purchase">Purchase Date</label>
                <input class="input" id="f-purchase" name="purchaseDate" type="date" value="${esc(g.purchaseDate || '')}" />
              </div>
              <div class="field">
                <label class="label" for="f-initial">Prior Hours (bought used)</label>
                <input class="input" id="f-initial" name="initialHours" type="number" step="0.5" min="0" value="${Number(g.initialHours) || 0}" />
              </div>
              <div class="field">
                <label class="label" for="f-kiting">Kiting / Ground Hours</label>
                <input class="input" id="f-kiting" name="kitingHours" type="number" step="0.5" min="0" value="${Number(g.kitingHours) || 0}" />
              </div>
              <div class="field">
                <label class="label" for="f-trim-h">Trim Interval (Hours)</label>
                <input class="input" id="f-trim-h" name="trimIntervalHours" type="number" step="5" min="0" value="${Number(g.trimIntervalHours) || 50}" />
              </div>
              <div class="field">
                <label class="label" for="f-trim-m">Trim Interval (Months)</label>
                <input class="input" id="f-trim-m" name="trimIntervalMonths" type="number" step="1" min="0" value="${Number(g.trimIntervalMonths) || 12}" />
              </div>
              <div class="field">
                <label class="label" for="f-check-h">Full Check (Hours)</label>
                <input class="input" id="f-check-h" name="inspectionIntervalHours" type="number" step="5" min="0" value="${Number(g.inspectionIntervalHours) || 120}" />
              </div>
              <div class="field">
                <label class="label" for="f-check-m">Full Check (Months)</label>
                <input class="input" id="f-check-m" name="inspectionIntervalMonths" type="number" step="1" min="0" value="${Number(g.inspectionIntervalMonths) || 24}" />
              </div>
              <div class="field">
                <label class="label" for="f-retired">Sold / Retired Date (optional)</label>
                <input class="input" id="f-retired" name="retiredDate" type="date" value="${esc(g.retiredDate || '')}" />
              </div>
              <div class="field">
                <label class="label" for="f-xcname">Exact XContest Match (optional)</label>
                <input class="input" id="f-xcname" name="xcontestModelName" placeholder="Leave blank for auto-match" value="${esc(g.xcontestModelName || '')}" />
              </div>
              <div class="field is-full">
                <label class="label" for="f-notes">Notes</label>
                <textarea class="textarea" id="f-notes" name="notes" rows="2">${esc(g.notes || '')}</textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <span class="hint">* Required</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Wing'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderMaintenanceModal(glider) {
  const today = new Date().toISOString().slice(0, 10);
  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Log Maintenance Event</h2>
            <p class="modal-sub">${esc(glider.manufacturer)} ${esc(glider.model)}</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <form id="maintenance-form" data-form="maintenance" data-glider-id="${esc(glider.id)}">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field">
                <label class="label" for="m-type">Service Type *</label>
                <select class="input" id="m-type" name="type">
                  <option value="trim_check">Line Trim Check (resets trim timer)</option>
                  <option value="full_inspection">Full 2-Year / J-Check (resets trim &amp; check)</option>
                  <option value="porosity_test">Porosity &amp; Tear Test</option>
                  <option value="line_replacement">Line Set Replacement</option>
                  <option value="repair">Canopy / Line Repair</option>
                </select>
              </div>
              <div class="field">
                <label class="label" for="m-date">Service Date *</label>
                <input class="input" id="m-date" name="date" type="date" required value="${today}" />
              </div>
              <div class="field">
                <label class="label" for="m-shop">Loft / Inspector</label>
                <input class="input" id="m-shop" name="shop" placeholder="e.g. Cascade Paragliding Loft" />
              </div>
              <div class="field">
                <label class="label" for="m-porosity">Porosity (JDC seconds)</label>
                <input class="input" id="m-porosity" name="porositySec" type="number" min="0" placeholder="e.g. 380" />
              </div>
              <div class="field">
                <label class="label" for="m-cost">Cost (optional)</label>
                <input class="input" id="m-cost" name="cost" placeholder="e.g. $180" />
              </div>
              <div class="field is-full">
                <label class="label" for="m-notes">Notes</label>
                <textarea class="textarea" id="m-notes" name="notes" rows="3" placeholder="Trim loop adjustments, porosity readings, repairs..."></textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <span class="hint">Updates status immediately</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Service Log</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderImportBackupModal(feedback) {
  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal is-wide" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Import Flights &amp; Backup Data</h2>
            <p class="modal-sub">Import private XContest JSON exports, IGC tracklogs, CSV files, or restore a backup.</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <div class="modal-body">
          <div class="breakdown-item" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <div>
              <div style="font-weight:600;font-size:13.5px;">Portable Backup (Laptop &harr; Phone)</div>
              <div class="hint">Your wings, prior hours, and maintenance logs stay private in your browser. Download a backup JSON anytime.</div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-action="download-backup">Download Backup JSON</button>
          </div>

          <label class="dropzone" id="dropzone" for="file-input">
            <div style="font-weight:600;margin-bottom:4px;">Drop XContest JSON, IGC tracks, CSV, or Backup JSON here — or click to browse</div>
            <div class="hint">To export private flights from XContest: open <strong>My flights</strong> &rarr; scroll to bottom &rarr; click <strong>Export: JSON</strong>.</div>
            <input id="file-input" type="file" multiple accept=".json,.igc,.csv" style="display:none;" />
          </label>

          ${
            feedback
              ? `<div class="sync-status-msg is-${feedback.error ? 'error' : 'ok'}">${esc(feedback.message)}</div>`
              : ''
          }
        </div>

        <div class="modal-footer">
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-sm" data-action="reset-sample">Load Demo Fleet</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="clear-all">Clear All Data</button>
          </div>
          <button type="button" class="btn btn-primary" data-action="close-modal">Done</button>
        </div>
      </div>
    </div>
  `;
}

export function renderCloudAccountModal(cloudSession, cloudUi, isAndroid = false) {
  const signedIn = Boolean(cloudSession?.token && cloudSession?.email);
  const mode = cloudUi.authMode || 'login';
  const lastSync = cloudSession?.lastCloudSyncAt
    ? new Date(cloudSession.lastCloudSyncAt).toLocaleString()
    : 'Not synced yet';

  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Cloud Sync Account</h2>
            <p class="modal-sub">Optional sync across browsers and devices. Everything works locally in your browser without an account.</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        ${
          signedIn
            ? `
              <div class="modal-body">
                <div class="breakdown-item">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <div>
                      <div style="font-weight:700;font-size:14px;">${esc(cloudSession.email)}</div>
                      <div class="hint mono" style="margin-top:2px;">Server: ${esc(cloudSession.serverUrl || window.location.origin)}</div>
                    </div>
                    <span class="badge badge-ok">Connected</span>
                  </div>
                  <div class="hint" style="margin-top:8px;">
                    Last synced: <strong>${esc(lastSync)}</strong> &middot; Revision <span class="mono">#${cloudSession.revision || 1}</span>
                  </div>
                </div>

                <div class="hint">
                  Need to remove your server copy? Deleting your Cloud Sync account removes your login and cloud snapshot permanently while leaving your local browser data intact.
                </div>

                ${
                  cloudUi.feedback
                    ? `<div class="sync-status-msg is-${cloudUi.feedback.error ? 'error' : 'ok'}">${esc(cloudUi.feedback.message)}</div>`
                    : ''
                }
              </div>

              <div class="modal-footer">
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-sm" data-action="cloud-logout">Sign Out</button>
                  <button type="button" id="btn-cloud-delete-account" class="btn btn-danger btn-sm" data-action="cloud-delete-account" ${cloudUi.syncing ? 'disabled' : ''}>Delete Cloud Account</button>
                </div>
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn" data-action="close-modal">Close</button>
                  <button type="button" id="btn-cloud-sync-now" class="btn btn-primary" data-action="cloud-sync-now" ${cloudUi.syncing ? 'disabled' : ''}>
                    ${cloudUi.syncing ? 'Syncing...' : 'Sync Now'}
                  </button>
                </div>
              </div>
            `
            : `
              <form data-form="cloud-auth">
                <div class="modal-body">
                  <div class="auth-tabs" role="tablist">
                    <button type="button" class="auth-tab ${mode === 'login' ? 'is-active' : ''}" data-action="set-auth-mode" data-mode="login">Sign In</button>
                    <button type="button" class="auth-tab ${mode === 'register' ? 'is-active' : ''}" data-action="set-auth-mode" data-mode="register">Create Account</button>
                  </div>

                  ${
                    isAndroid || !cloudSession?.serverUrl
                      ? `
                        <div class="field">
                          <label class="label" for="c-server">Sync Server URL (your Cloudflare Worker URL)</label>
                          <input id="c-server" name="serverUrl" class="input mono" required placeholder="https://paraglider-hours-tracker.your-name.workers.dev" value="${esc(cloudSession?.serverUrl || '')}" />
                        </div>
                      `
                      : `<input type="hidden" name="serverUrl" value="${esc(cloudSession?.serverUrl || '')}" />`
                  }

                  <div style="position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;" aria-hidden="true">
                    <label for="c-website">Website</label>
                    <input id="c-website" name="website" type="text" tabindex="-1" autocomplete="off" value="" />
                  </div>

                  <div class="field">
                    <label class="label" for="c-email">Email</label>
                    <input id="c-email" name="email" type="email" class="input" required maxlength="254" autocomplete="email" placeholder="pilot@example.com" />
                  </div>

                  <div class="field">
                    <label class="label" for="c-password">Password ${mode === 'register' ? '(8–128 characters)' : ''}</label>
                    <input id="c-password" name="password" type="password" class="input" required minlength="8" maxlength="128" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" />
                  </div>

                  ${
                    mode === 'register'
                      ? `<p class="hint" style="margin:2px 0 0;">Save your password in a password manager — there is no automated email reset yet. You can also export a JSON backup anytime.</p>`
                      : ''
                  }

                  ${
                    cloudUi.feedback
                      ? `<div class="sync-status-msg is-${cloudUi.feedback.error ? 'error' : 'ok'}">${esc(cloudUi.feedback.message)}</div>`
                      : ''
                  }
                </div>

                <div class="modal-footer">
                  <span class="hint">Powered by Cloudflare Workers + D1</span>
                  <div style="display:flex;gap:8px;">
                    <button type="button" class="btn" data-action="close-modal">Cancel</button>
                    <button type="submit" id="btn-cloud-submit" class="btn btn-primary" ${cloudUi.syncing ? 'disabled' : ''}>
                      ${cloudUi.syncing ? 'Working...' : mode === 'register' ? 'Create Account & Sync' : 'Sign In & Sync'}
                    </button>
                  </div>
                </div>
              </form>
            `
        }
      </div>
    </div>
  `;
}

function reserveBadgeHtml(reserve, metrics) {
  if (reserve.status === GLIDER_STATUS.SOLD) {
    return `<span class="badge badge-sold">Sold</span>`;
  }
  if (reserve.status === GLIDER_STATUS.RETIRED) {
    return `<span class="badge badge-neutral">Retired</span>`;
  }
  const map = {
    [ALERT_LEVEL.OK]: 'Packed / Current',
    [ALERT_LEVEL.DUE_SOON]: 'Repack Soon',
    [ALERT_LEVEL.OVERDUE]: 'Repack Overdue',
    [ALERT_LEVEL.NONE]: 'Untracked',
  };
  return `<span class="badge badge-${esc(metrics.overallAlert)}">${esc(map[metrics.overallAlert] || 'Tracked')}</span>`;
}

export function renderReserveCard(reserve, metrics) {
  const isMuted = reserve.status === GLIDER_STATUS.RETIRED || reserve.status === GLIDER_STATUS.SOLD;
  const pct = Math.min(100, Math.round((metrics.repackStatus?.dominantRatio || 0) * 100));
  const mSince = Number(metrics.monthsSince || 0);
  const mLimit = Number(metrics.intervalMonths || 12);
  const overTxt =
    metrics.overallAlert === ALERT_LEVEL.OVERDUE && metrics.monthsRemaining !== null
      ? ` (${Math.abs(metrics.monthsRemaining).toFixed(1)} mo over)`
      : metrics.monthsRemaining !== null && metrics.monthsRemaining > 0
      ? ` (${metrics.monthsRemaining.toFixed(1)} mo left)`
      : '';

  const subParts = [
    reserve.harness ? `In ${reserve.harness}` : null,
    reserve.size || null,
    reserve.serialNumber ? `S/N ${reserve.serialNumber}` : null,
  ].filter(Boolean);

  return `
    <article class="card ${isMuted ? 'is-muted-status' : ''}">
      <div class="card-head">
        <div class="card-identity">
          <span class="wing-emblem" title="Reserve Parachute">
            <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
              <path d="M5 16 C5 8, 27 8, 27 16 Z" fill="rgba(249,115,22,0.18)" stroke="#f97316" stroke-width="2" stroke-linejoin="round"/>
              <path d="M8 16 L16 26 L24 16 M13 16 L16 26 L19 16" stroke="#cbd5e1" stroke-width="1.5" fill="none" stroke-linecap="round"/>
            </svg>
          </span>
          <div style="min-width:0;">
            <h2 class="card-model">
              ${esc(reserve.manufacturer)} ${esc(reserve.model)}
              <span class="class-tag">${mLimit} mo</span>
            </h2>
            <div class="card-meta">${esc(subParts.join(' · ') || statusLabel(reserve.status))}</div>
          </div>
        </div>
        ${reserveBadgeHtml(reserve, metrics)}
      </div>

      <div class="hours-band">
        <div>
          <div class="hours-figure mono">${esc(metrics.nextDueDate || 'Not set')}</div>
          <div class="hours-caption num">Next repack due</div>
        </div>
        <div class="mini-stats">
          <div class="mini-stat">
            <span class="mini-stat-val mono">${esc(metrics.lastRepackDate || 'Never')}</span>
            <span class="mini-stat-lbl">Last Repack</span>
          </div>
          <div class="mini-stat">
            <span class="mini-stat-val num">${metrics.ageYears !== null ? `${metrics.ageYears.toFixed(1)} yr` : '—'}</span>
            <span class="mini-stat-lbl">Age</span>
          </div>
          <div class="mini-stat">
            <span class="mini-stat-val num">${metrics.repackCount}</span>
            <span class="mini-stat-lbl">Repacks</span>
          </div>
        </div>
      </div>

      <div class="schedules">
        <div class="meter">
          <div class="meter-header">
            <span class="meter-label">Repack Interval (time-based)</span>
            <span class="meter-reading num"><strong>${mSince.toFixed(1)}</strong> / ${mLimit} mo${esc(overTxt)}</span>
          </div>
          <div class="track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Repack Interval">
            <div class="fill fill-${esc(metrics.overallAlert)}" style="width:${pct}%"></div>
          </div>
        </div>
      </div>

      ${reserve.notes ? `<div class="hint" style="margin-top:-4px;">${esc(reserve.notes)}</div>` : ''}

      <div class="card-footer">
        <div class="card-footer-meta num">
          ${reserve.manufactureDate ? `<span>Mfg: <strong style="color:var(--ink);">${esc(reserve.manufactureDate)}</strong></span>` : `<span>${esc(statusLabel(reserve.status))}</span>`}
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-sm" data-action="open-reserve-history" data-reserve-id="${esc(reserve.id)}">History (${metrics.repackCount})</button>
          <button type="button" class="btn btn-sm" data-action="open-edit-reserve" data-reserve-id="${esc(reserve.id)}">Edit</button>
          <button type="button" class="btn btn-sm btn-primary" data-action="open-repack" data-reserve-id="${esc(reserve.id)}">Log Repack</button>
        </div>
      </div>
    </article>
  `;
}

export function renderReserveFormModal(reserve = null) {
  const isEdit = Boolean(reserve && reserve.id);
  const today = new Date().toISOString().slice(0, 10);
  const r = reserve || {
    manufacturer: '',
    model: '',
    size: '',
    harness: '',
    serialNumber: '',
    manufactureDate: '',
    lastRepackDate: today,
    repackIntervalMonths: 12,
    status: GLIDER_STATUS.ACTIVE,
    notes: '',
  };

  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">${isEdit ? 'Edit Reserve Parachute' : 'Add Reserve Parachute'}</h2>
            <p class="modal-sub">Strictly time-based repack reminders (typically 6 or 12 months).</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <form id="reserve-form" data-form="reserve" data-reserve-id="${esc(r.id || '')}">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field">
                <label class="label" for="r-mfr">Manufacturer *</label>
                <input class="input" id="r-mfr" name="manufacturer" required placeholder="e.g. SKYWALK, OZONE, Companion" value="${esc(r.manufacturer)}" />
              </div>
              <div class="field">
                <label class="label" for="r-model">Model *</label>
                <input class="input" id="r-model" name="model" required placeholder="e.g. TAPA X-ALPS, Angel SQ Pro" value="${esc(r.model)}" />
              </div>
              <div class="field">
                <label class="label" for="r-size">Size / Max Load</label>
                <input class="input" id="r-size" name="size" placeholder="e.g. 105 kg" value="${esc(r.size || '')}" />
              </div>
              <div class="field">
                <label class="label" for="r-harness">Installed in Harness</label>
                <input class="input" id="r-harness" name="harness" placeholder="e.g. Advance Lightness 4" value="${esc(r.harness || '')}" />
              </div>
              <div class="field">
                <label class="label" for="r-interval">Repack Interval (months) *</label>
                <select class="input" id="r-interval" name="repackIntervalMonths">
                  <option value="6" ${Number(r.repackIntervalMonths) === 6 ? 'selected' : ''}>6 months (standard / humid climate)</option>
                  <option value="12" ${Number(r.repackIntervalMonths) === 12 || !r.repackIntervalMonths ? 'selected' : ''}>12 months (annual)</option>
                  <option value="4" ${Number(r.repackIntervalMonths) === 4 ? 'selected' : ''}>4 months (competition / heavy use)</option>
                </select>
              </div>
              <div class="field">
                <label class="label" for="r-status">Status</label>
                <select class="input" id="r-status" name="status">
                  <option value="active" ${r.status === 'active' ? 'selected' : ''}>Active</option>
                  <option value="backup" ${r.status === 'backup' ? 'selected' : ''}>Backup / Second Harness</option>
                  <option value="sold" ${r.status === 'sold' ? 'selected' : ''}>Sold</option>
                  <option value="retired" ${r.status === 'retired' ? 'selected' : ''}>Retired (Past 10-12 yr service life)</option>
                </select>
              </div>
              <div class="field">
                <label class="label" for="r-last-repack">Last Repack Date</label>
                <input class="input" id="r-last-repack" name="lastRepackDate" type="date" value="${esc(r.lastRepackDate || '')}" />
              </div>
              <div class="field">
                <label class="label" for="r-mfg-date">Manufacture Date</label>
                <input class="input" id="r-mfg-date" name="manufactureDate" type="date" value="${esc(r.manufactureDate || '')}" />
              </div>
              <div class="field is-full">
                <label class="label" for="r-serial">Serial Number</label>
                <input class="input" id="r-serial" name="serialNumber" placeholder="Optional" value="${esc(r.serialNumber || '')}" />
              </div>
              <div class="field is-full">
                <label class="label" for="r-notes">Notes</label>
                <textarea class="input" id="r-notes" name="notes" rows="2" placeholder="Bridle type, inner container, deployment check notes...">${esc(r.notes || '')}</textarea>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            ${
              isEdit
                ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete-reserve" data-reserve-id="${esc(r.id)}">Delete Reserve</button>`
                : `<span class="hint">Alerts trigger at 80% of repack interval</span>`
            }
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-primary">${isEdit ? 'Save Reserve' : 'Add Reserve'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderRepackModal(reserve) {
  const today = new Date().toISOString().slice(0, 10);
  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Log Reserve Repack</h2>
            <p class="modal-sub">${esc(reserve.manufacturer)} ${esc(reserve.model)}${reserve.harness ? ` · ${esc(reserve.harness)}` : ''}</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <form id="repack-form" data-form="repack" data-reserve-id="${esc(reserve.id)}">
          <div class="modal-body">
            <div class="form-grid">
              <div class="field">
                <label class="label" for="rp-date">Repack Date *</label>
                <input class="input" id="rp-date" name="date" type="date" required value="${today}" />
              </div>
              <div class="field">
                <label class="label" for="rp-packer">Packer / Loft</label>
                <input class="input" id="rp-packer" name="packer" placeholder="e.g. Self-repack, Local Loft" />
              </div>
              <div class="field is-full">
                <label class="label" for="rp-notes">Notes</label>
                <textarea class="input" id="rp-notes" name="notes" rows="2" placeholder="Aired 24h, fresh rubber bands, compatibility test passed..."></textarea>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <span class="hint">Resets the ${reserve.repackIntervalMonths || 12}-month timer from this date</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" data-action="close-modal">Cancel</button>
              <button type="submit" class="btn btn-primary">Save Repack</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
}

export function renderReserveHistoryModal(reserve, metrics) {
  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Repack History</h2>
            <p class="modal-sub">${esc(reserve.manufacturer)} ${esc(reserve.model)}${reserve.harness ? ` · ${esc(reserve.harness)}` : ''}</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <div class="modal-body">
          <div class="timeline">
            ${
              metrics.history.length > 0
                ? metrics.history
                    .map(
                      (entry, idx) => `
                  <div class="event-row">
                    <div class="event-top">
                      <strong>Repack · ${esc(entry.date || '—')}</strong>
                      <button type="button" class="btn btn-sm btn-ghost" data-action="delete-repack" data-reserve-id="${esc(reserve.id)}" data-repack-idx="${idx}" title="Delete">&times;</button>
                    </div>
                    ${entry.packer ? `<div style="font-size:12px;color:var(--ink-secondary);">Packer: <strong>${esc(entry.packer)}</strong></div>` : ''}
                    ${entry.notes ? `<div class="hint">${esc(entry.notes)}</div>` : ''}
                  </div>`
                    )
                    .join('')
                : `<div class="empty" style="padding:20px;"><h3>No repacks logged yet</h3><p>Click Log Repack below to record your latest repack and start the countdown.</p></div>`
            }
          </div>
        </div>

        <div class="modal-footer">
          <span class="hint">Next due: <strong style="color:var(--ink);">${esc(metrics.nextDueDate || '—')}</strong></span>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn" data-action="close-modal">Close</button>
            <button type="button" class="btn btn-primary" data-action="open-repack" data-reserve-id="${esc(reserve.id)}">+ Log Repack</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderShareDossierModal(shareState) {
  return `
    <div class="overlay" data-action="close-overlay">
      <div class="modal" role="dialog" aria-modal="true" data-stop-propagation="true">
        <div class="modal-header">
          <div>
            <h2 class="modal-title">Shareable Resale Dossier Link</h2>
            <p class="modal-sub">Read-only snapshot of hours, porosity, and maintenance history for classified ads.</p>
          </div>
          <button type="button" class="close-btn" data-action="close-modal" aria-label="Close">&times;</button>
        </div>

        <div class="modal-body">
          ${
            shareState.loading
              ? `<div class="sync-status-msg is-info">Generating read-only dossier link...</div>`
              : shareState.error
              ? `<div class="sync-status-msg is-error">${esc(shareState.error)}</div>`
              : `<div class="sync-status-msg is-ok">Read-only resale link created. Anyone with this link can view your wing's verified hours, porosity, and check log — no account or editing access is exposed.</div>
                 <div class="field" style="margin-top:12px;">
                   <label class="label" for="share-dossier-url">Public Read-Only URL</label>
                   <div style="display:flex;gap:8px;">
                     <input id="share-dossier-url" class="input mono" readonly value="${esc(shareState.url || '')}" />
                     <button type="button" id="btn-copy-share-url" class="btn btn-primary" data-action="copy-share-url">Copy Link</button>
                   </div>
                 </div>
                 <p class="hint" style="margin-top:8px;">Paste directly into ParaglidingForum, Telegram, or Reddit — includes OpenGraph preview text with total hours and porosity.</p>`
          }
        </div>

        <div class="modal-footer">
          <span class="hint">Snapshot is immutable once created</span>
          <div style="display:flex;gap:8px;">
            ${
              shareState.url
                ? `<a id="btn-open-share-url" class="btn" href="${esc(shareState.url)}" target="_blank" rel="noopener">Open Preview &nearr;</a>`
                : ''
            }
            <button type="button" class="btn" data-action="close-modal">Done</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

