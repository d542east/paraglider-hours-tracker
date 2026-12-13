/**
 * Main controller for Paraglider Hours Tracker web dashboard.
 */

import {
  ALERT_LEVEL,
  GLIDER_STATUS,
  computeFleetSummary,
  computeGliderMetrics,
  computeReserveMetrics,
  getXContestSeason,
  shiftAirtimeAnchor,
} from './core/metrics.js';
import { lookupManufacturerSpec } from './core/manufacturerCatalog.js';
import { matchFlightsToGliders } from './core/matcher.js';
import {
  parseCsvFlights,
  parseIgcFile,
  parseXContestJson,
} from './parsers/fileImport.js';
import { TrackerStorage } from './services/storage.js';
import { buildBookmarkletHref, decodeBookmarkletHash } from './services/bookmarklet.js';
import { CloudSyncClient } from './services/cloudClient.js';
import {
  buildPrintableDossierHtml,
  buildShareableDossierSnapshot,
} from './ui/dossier.js';
import { mountSiteMap } from './ui/siteMap.js';
import {
  renderBookmarkletPanel,
  renderCloudAccountModal,
  renderDetailDrawer,
  renderDiscoveryBanner,
  renderGliderFormModal,
  renderImportBackupModal,
  renderMaintenanceModal,
  renderQuickLogModal,
  renderRepackModal,
  renderReserveCard,
  renderReserveFormModal,
  renderReserveHistoryModal,
  renderShareDossierModal,
  renderSummaryStrip,
  renderToolbar,
  renderTopbar,
  renderWingCard,
  renderWingTable,
} from './ui/render.js';

const storage = new TrackerStorage();
const cloud = new CloudSyncClient();
const rootEl = document.getElementById('app');
const dashboardBaseUrl = `${window.location.origin}${window.location.pathname}`;
const bookmarkletHref = buildBookmarkletHref(dashboardBaseUrl);

let state = storage.load();
let cloudSession = cloud.loadSession();

const ui = {
  filter: 'active',
  sort: 'attention',
  viewMode: 'cards',
  modal: null,
  detailTab: 'overview',
  detailChart: {
    granularity: 'month',
    anchorIso: null,
  },
  selectedSiteKey: null,
  syncGuideExpanded: null,
  syncStatus: null,
  importFeedback: null,
  toast: null,
  cloud: {
    authMode: 'login',
    syncing: false,
    feedback: null,
  },
};

let toastTimer = null;
let cloudSyncTimer = null;
let activeSiteMap = null;

function showToast(msg) {
  ui.toast = msg;
  render();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    ui.toast = null;
    render();
  }, 3600);
}

function autoRegisterDiscoveredWingsIfEmpty(sourceNote = 'Auto-created from imported flights.') {
  if (state.gliders.length > 0 || state.flights.length === 0) return;
  const { unassignedModels } = matchFlightsToGliders(state.flights, state.gliders, {});
  const nowIso = new Date().toISOString();
  for (const m of unassignedModels) {
    if (!m.modelName || m.modelName === 'Unknown Glider') continue;
    const parts = m.modelName.split(/\s+/);
    const mfr = parts[0] || m.modelName;
    const model = parts.slice(1).join(' ') || m.modelName;
    const spec = lookupManufacturerSpec(mfr, model, m.faiClass);
    state.gliders.push({
      id: `glider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      manufacturer: mfr,
      model,
      xcontestModelName: m.modelName,
      nickname: '',
      size: '',
      faiClass: m.faiClass || 'EN-B',
      serialNumber: '',
      purchaseDate: null,
      retiredDate: null,
      status: GLIDER_STATUS.ACTIVE,
      initialHours: 0,
      kitingHours: 0,
      kitingWearWeight: 1.0,
      trimIntervalHours: spec.trimHours,
      trimIntervalMonths: spec.trimMonths,
      inspectionIntervalHours: spec.checkHours,
      inspectionIntervalMonths: spec.checkMonths,
      notes: sourceNote,
      updatedAt: nowIso,
    });
  }
}

async function runCloudSync({ silent = false, replace = false } = {}) {
  if (!cloudSession?.token) return;
  ui.cloud.syncing = true;
  if (!silent) render();

  try {
    const res = replace
      ? await cloud.replaceState(cloudSession, state)
      : await cloud.syncState(cloudSession, state);

    cloudSession = res.session;
    const remoteHasData =
      (res.state?.gliders?.length || 0) > 0 ||
      (res.state?.reserves?.length || 0) > 0 ||
      (res.state?.flights?.length || 0) > 0 ||
      (res.state?.maintenanceEvents?.length || 0) > 0;

    if (remoteHasData || !state.isSampleData) {
      state = storage.applyCloudSnapshot(state, res.state);
      autoRegisterDiscoveredWingsIfEmpty('Auto-created from cloud sync.');
      storage.save(state);
    }

    if (!silent) {
      ui.cloud.feedback = {
        error: false,
        message: `Synced cleanly (revision #${cloudSession.revision}, ${state.flights.length} flights, ${state.gliders.length} wings).`,
      };
      showToast('Cloud Sync complete.');
    }
  } catch (err) {
    if (err.status === 401) {
      cloudSession = cloud.clearAuth(cloudSession);
    }
    if (!silent) {
      ui.cloud.feedback = { error: true, message: err.message };
    }
  } finally {
    ui.cloud.syncing = false;
    render();
  }
}

function scheduleCloudSync({ replace = false } = {}) {
  if (!cloudSession?.token) return;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => {
    runCloudSync({ silent: true, replace });
  }, 600);
}

function computeModel() {
  const now = new Date();
  const { flightsByGlider, unassignedModels } = matchFlightsToGliders(
    state.flights,
    state.gliders,
    state.flightOverrides || {}
  );

  const eventsByGlider = new Map();
  for (const ev of state.maintenanceEvents) {
    if (!eventsByGlider.has(ev.gliderId)) eventsByGlider.set(ev.gliderId, []);
    eventsByGlider.get(ev.gliderId).push(ev);
  }

  const metricsByGliderId = new Map();
  for (const g of state.gliders) {
    metricsByGliderId.set(
      g.id,
      computeGliderMetrics(g, flightsByGlider.get(g.id) || [], eventsByGlider.get(g.id) || [], now)
    );
  }

  const metricsByReserveId = new Map();
  for (const r of state.reserves || []) {
    metricsByReserveId.set(r.id, computeReserveMetrics(r, now));
  }

  const summary = computeFleetSummary(
    state.gliders,
    metricsByGliderId,
    now,
    [...metricsByReserveId.values()]
  );
  return { metricsByGliderId, metricsByReserveId, unassignedModels, summary };
}

function filterAndSort(metricsByGliderId) {
  const items = state.gliders.map((glider) => ({
    glider,
    metrics: metricsByGliderId.get(glider.id),
  }));

  const isInactive = (st) => st === GLIDER_STATUS.RETIRED || st === GLIDER_STATUS.SOLD;

  const counts = {
    all: items.length,
    active: items.filter((i) => !isInactive(i.glider.status)).length,
    sold: items.filter((i) => i.glider.status === GLIDER_STATUS.SOLD).length,
    retired: items.filter((i) => i.glider.status === GLIDER_STATUS.RETIRED).length,
    attention: items.filter(
      (i) => i.metrics.overallAlert === ALERT_LEVEL.OVERDUE || i.metrics.overallAlert === ALERT_LEVEL.DUE_SOON
    ).length,
    reserves: (state.reserves || []).length,
  };

  const filtered = items.filter(({ glider, metrics }) => {
    if (ui.filter === 'active') return !isInactive(glider.status);
    if (ui.filter === 'sold') return glider.status === GLIDER_STATUS.SOLD;
    if (ui.filter === 'retired') return glider.status === GLIDER_STATUS.RETIRED;
    if (ui.filter === 'attention') {
      return metrics.overallAlert === ALERT_LEVEL.OVERDUE || metrics.overallAlert === ALERT_LEVEL.DUE_SOON;
    }
    return true;
  });

  const sev = { overdue: 3, due_soon: 2, ok: 1, none: 0 };
  filtered.sort((a, b) => {
    if (ui.sort === 'hours') return b.metrics.totalWearHours - a.metrics.totalWearHours;
    if (ui.sort === 'recent') {
      return (
        (b.metrics.lastFlightDate ? new Date(b.metrics.lastFlightDate).getTime() : 0) -
        (a.metrics.lastFlightDate ? new Date(a.metrics.lastFlightDate).getTime() : 0)
      );
    }
    if (ui.sort === 'name') {
      return `${a.glider.manufacturer} ${a.glider.model}`.localeCompare(
        `${b.glider.manufacturer} ${b.glider.model}`
      );
    }
    const diff = sev[b.metrics.overallAlert] - sev[a.metrics.overallAlert];
    return diff !== 0 ? diff : b.metrics.totalWearHours - a.metrics.totalWearHours;
  });

  return { filtered, counts };
}

function render() {
  if (activeSiteMap) {
    activeSiteMap.destroy();
    activeSiteMap = null;
  }

  const { metricsByGliderId, metricsByReserveId, unassignedModels, summary } = computeModel();
  const { filtered, counts } = filterAndSort(metricsByGliderId);

  let fleetHtml = '';
  if (ui.filter === 'reserves') {
    const reserves = [...(state.reserves || [])];
    const sev = { overdue: 3, due_soon: 2, ok: 1, none: 0 };
    reserves.sort((a, b) => {
      const ma = metricsByReserveId.get(a.id);
      const mb = metricsByReserveId.get(b.id);
      const diff = (sev[mb?.overallAlert] || 0) - (sev[ma?.overallAlert] || 0);
      if (diff !== 0) return diff;
      return String(ma?.nextDueDate || '9999').localeCompare(String(mb?.nextDueDate || '9999'));
    });

    if (reserves.length === 0) {
      fleetHtml = `
        <div class="empty">
          <h3>No reserve parachutes tracked yet</h3>
          <p>Add your reserve(s) to get time-based repack reminders on a 6- or 12-month schedule.</p>
          <div style="display:flex;gap:8px;margin-top:6px;">
            <button type="button" class="btn btn-primary" data-action="open-add-reserve">+ Add Reserve</button>
          </div>
        </div>
      `;
    } else {
      fleetHtml = `<section class="grid" aria-label="Reserve parachutes">${reserves
        .map((r) => renderReserveCard(r, metricsByReserveId.get(r.id)))
        .join('')}</section>`;
    }
  } else if (filtered.length === 0) {
    fleetHtml = `
      <div class="empty">
        <h3>No wings in this view</h3>
        <p>Use the XContest bookmarklet above, import XContest JSON / CSV / .igc files, sign in to Cloud Sync, or add a wing manually.</p>
        <div style="display:flex;gap:8px;margin-top:6px;">
          <button type="button" class="btn btn-primary" data-action="open-add-glider">+ Add Wing</button>
          <button type="button" class="btn" data-action="open-import">Import IGC / JSON</button>
        </div>
      </div>
    `;
  } else if (ui.viewMode === 'table') {
    fleetHtml = renderWingTable(filtered);
  } else {
    fleetHtml = `<section class="grid" aria-label="Wing fleet">${filtered
      .map(({ glider, metrics }) => renderWingCard(glider, metrics))
      .join('')}</section>`;
  }

  let modalHtml = '';
  let detailMetricsForMap = null;
  if (ui.modal) {
    const m = ui.modal;
    if (m.type === 'detail') {
      const g = state.gliders.find((x) => x.id === m.gliderId);
      const metrics = g ? metricsByGliderId.get(g.id) : null;
      if (g && metrics) {
        modalHtml = renderDetailDrawer(
          g,
          metrics,
          state.gliders,
          ui.detailTab,
          ui.detailChart,
          ui.selectedSiteKey
        );
        if (ui.detailTab === 'locations' && metrics.mappedSitesCount > 0) {
          detailMetricsForMap = metrics;
        }
      }
    } else if (m.type === 'gliderForm') {
      modalHtml = renderGliderFormModal(m.glider || null);
    } else if (m.type === 'maintenance') {
      const g = state.gliders.find((x) => x.id === m.gliderId);
      if (g) modalHtml = renderMaintenanceModal(g);
    } else if (m.type === 'reserveForm') {
      modalHtml = renderReserveFormModal(m.reserve || null);
    } else if (m.type === 'repack') {
      const r = (state.reserves || []).find((x) => x.id === m.reserveId);
      if (r) modalHtml = renderRepackModal(r);
    } else if (m.type === 'reserveHistory') {
      const r = (state.reserves || []).find((x) => x.id === m.reserveId);
      const rm = r ? metricsByReserveId.get(r.id) : null;
      if (r && rm) modalHtml = renderReserveHistoryModal(r, rm);
    } else if (m.type === 'shareDossier') {
      modalHtml = renderShareDossierModal(m);
    } else if (m.type === 'quickLog') {
      modalHtml = renderQuickLogModal(state.gliders);
    } else if (m.type === 'import') {
      modalHtml = renderImportBackupModal(ui.importFeedback);
    } else if (m.type === 'cloud') {
      modalHtml = renderCloudAccountModal(cloudSession, ui.cloud);
    }
  }

  const syncPanelHtml = renderBookmarkletPanel(state, ui, bookmarkletHref);

  rootEl.innerHTML = `
    ${renderTopbar(cloudSession, ui.cloud)}
    <main class="shell">
      ${syncPanelHtml}
      ${renderSummaryStrip(summary)}
      ${renderDiscoveryBanner(unassignedModels)}
      ${renderToolbar(ui, counts)}
      ${fleetHtml}
      <footer class="footer-note">
        <span>Paraglider Hours Tracker — Open-source pilot tool (not affiliated with XContest.org).</span>
        <span>Data stays in your browser or syncs via your optional Cloudflare D1 account.</span>
      </footer>
    </main>
    ${modalHtml}
    ${ui.toast ? `<div class="toast" role="status">${ui.toast}</div>` : ''}
  `;

  if (detailMetricsForMap) {
    const mapEl = document.getElementById('wing-site-map');
    if (mapEl) {
      activeSiteMap = mountSiteMap(mapEl, detailMetricsForMap.sites, {
        selectedKey: ui.selectedSiteKey,
        onSelectSite(key) {
          ui.selectedSiteKey = key;
          rootEl.querySelectorAll('[data-action="focus-map-site"]').forEach((row) => {
            row.classList.toggle('is-selected-row', row.dataset.siteKey === key);
          });
        },
      });
    }
  }
}

function processBookmarkletHash() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#xc-import=')) return false;

  try {
    const decoded = decodeBookmarkletHash(hash);
    if (!decoded || !decoded.flights.length) {
      ui.syncStatus = { kind: 'warn', message: 'Bookmarklet payload contained 0 flights.' };
      return true;
    }

    const merged = storage.mergeSyncedFlights(state, decoded.flights, { clearSampleIfDemo: true });
    state = merged.state;

    if (decoded.pilot) {
      state.pilot = {
        username: decoded.pilot,
        displayName: decoded.pilot,
        country: state.pilot?.country || '',
      };
    }
    state.syncConfig = {
      ...state.syncConfig,
      lastSyncedAt: new Date().toISOString(),
      lastSyncSource: 'bookmarklet',
    };

    autoRegisterDiscoveredWingsIfEmpty('Auto-created from XContest bookmarklet sync.');
    storage.save(state);
    scheduleCloudSync();

    const missingDur = decoded.flights.filter((f) => f.durationMissing).length;
    const seasonNote = decoded.season ? ` (season ${decoded.season})` : '';
    const durNote =
      missingDur > 0
        ? ` (${missingDur} flights had no airtime on the summary page — import .igc or JSON files to fill exact hours.)`
        : '';

    ui.syncStatus = {
      kind: 'ok',
      message: `Synced from XContest${seasonNote}: ${merged.addedCount} new flights added, ${merged.updatedCount} durations updated, ${merged.skippedCount} already up to date.${durNote}`,
      showImportHint: missingDur > 0,
    };
    showToast(`Imported ${merged.addedCount} new flights from XContest.`);
  } catch (err) {
    ui.syncStatus = {
      kind: 'error',
      message: `Could not read bookmarklet import data: ${err.message}`,
      showImportHint: true,
    };
  } finally {
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // Ignore history restrictions
    }
  }
  return true;
}

// Event delegation
rootEl.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  if (action === 'close-overlay') {
    if (e.target.closest('[data-stop-propagation="true"]')) return;
    ui.modal = null;
    render();
    return;
  }

  if (action === 'close-modal') {
    ui.modal = null;
    render();
    return;
  }

  if (action === 'open-cloud') {
    ui.cloud.feedback = null;
    ui.modal = { type: 'cloud' };
    render();
    return;
  }

  if (action === 'set-auth-mode') {
    ui.cloud.authMode = el.dataset.mode === 'register' ? 'register' : 'login';
    ui.cloud.feedback = null;
    render();
    return;
  }

  if (action === 'cloud-sync-now') {
    runCloudSync({ silent: false });
    return;
  }

  if (action === 'cloud-logout') {
    cloud.logout(cloudSession).then((next) => {
      cloudSession = next;
      ui.cloud.feedback = null;
      showToast('Signed out of Cloud Sync.');
    });
    return;
  }

  if (action === 'cloud-delete-account') {
    if (
      !window.confirm(
        'Permanently delete your Cloud Sync account and server backup? Your local data in this browser will stay intact.'
      )
    ) {
      return;
    }
    ui.cloud.syncing = true;
    ui.cloud.feedback = null;
    render();
    cloud
      .deleteAccount(cloudSession)
      .then((next) => {
        cloudSession = next;
        ui.cloud.syncing = false;
        ui.cloud.feedback = null;
        ui.modal = null;
        showToast('Cloud Sync account deleted. Local browser data was kept.');
      })
      .catch((err) => {
        ui.cloud.syncing = false;
        ui.cloud.feedback = { error: true, message: err.message };
        render();
      });
    return;
  }

  if (action === 'bookmarklet-click') {
    e.preventDefault();
    ui.syncStatus = {
      kind: 'info',
      message:
        'Drag the orange "Sync XContest -> Wing Tracker" button onto your browser bookmarks bar (do not click it here), then click that bookmark while viewing your XContest My flights page.',
    };
    render();
    return;
  }

  if (action === 'copy-bookmarklet') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(bookmarkletHref)
        .then(() => {
          ui.syncStatus = {
            kind: 'ok',
            message:
              'Bookmarklet code copied. Create a new bookmark in your browser and paste this code into its URL / Location field.',
          };
          showToast('Bookmarklet code copied to clipboard.');
        })
        .catch(() => {
          window.prompt('Copy this bookmarklet URL into a new browser bookmark:', bookmarkletHref);
        });
    } else {
      window.prompt('Copy this bookmarklet URL into a new browser bookmark:', bookmarkletHref);
    }
    return;
  }

  if (action === 'toggle-sync-guide') {
    const hasRealFlights = !state.isSampleData && state.flights.length > 0;
    const currentlyShown = ui.syncGuideExpanded ?? !hasRealFlights;
    ui.syncGuideExpanded = !currentlyShown;
    render();
    return;
  }

  if (action === 'set-filter') {
    ui.filter = el.dataset.filter;
    render();
    return;
  }

  if (action === 'set-view') {
    ui.viewMode = el.dataset.view;
    render();
    return;
  }

  if (action === 'set-detail-tab') {
    ui.detailTab = el.dataset.tab;
    render();
    return;
  }

  if (action === 'open-detail') {
    const gliderId = el.dataset.gliderId;
    const { metricsByGliderId } = computeModel();
    const m = metricsByGliderId.get(gliderId);
    ui.detailTab = 'overview';
    ui.detailChart = {
      granularity: 'month',
      anchorIso: m?.lastFlightDate || null,
    };
    ui.selectedSiteKey = null;
    ui.modal = { type: 'detail', gliderId };
    render();
    return;
  }

  if (action === 'chart-granularity') {
    ui.detailChart.granularity = el.dataset.granularity || 'month';
    render();
    return;
  }

  if (action === 'chart-prev' || action === 'chart-next') {
    const dir = action === 'chart-prev' ? -1 : 1;
    const { metricsByGliderId } = computeModel();
    const m = ui.modal?.gliderId ? metricsByGliderId.get(ui.modal.gliderId) : null;
    const curAnchor = ui.detailChart.anchorIso || m?.lastFlightDate || new Date().toISOString();
    const shifted = shiftAirtimeAnchor(curAnchor, ui.detailChart.granularity, dir);
    ui.detailChart.anchorIso = shifted.toISOString();
    render();
    return;
  }

  if (action === 'chart-latest') {
    const { metricsByGliderId } = computeModel();
    const m = ui.modal?.gliderId ? metricsByGliderId.get(ui.modal.gliderId) : null;
    ui.detailChart.anchorIso = m?.lastFlightDate || null;
    render();
    return;
  }

  if (action === 'chart-jump-season') {
    ui.detailChart.anchorIso = el.dataset.anchor || null;
    render();
    return;
  }

  if (action === 'focus-map-site') {
    const key = el.dataset.siteKey;
    ui.selectedSiteKey = key;
    if (activeSiteMap) {
      activeSiteMap.focusSite(key);
      rootEl.querySelectorAll('[data-action="focus-map-site"]').forEach((row) => {
        row.classList.toggle('is-selected-row', row.dataset.siteKey === key);
      });
    }
    return;
  }

  if (action === 'apply-mfr-spec') {
    const form = el.closest('form');
    if (form) {
      const mfr = form.querySelector('#f-mfr')?.value || '';
      const model = form.querySelector('#f-model')?.value || '';
      const faiClass = form.querySelector('#f-class')?.value || 'EN-B';
      const spec = lookupManufacturerSpec(mfr, model, faiClass);
      const setV = (id, v) => {
        const input = form.querySelector(`#${id}`);
        if (input) input.value = String(v);
      };
      setV('f-trim-h', spec.trimHours);
      setV('f-trim-m', spec.trimMonths);
      setV('f-check-h', spec.checkHours);
      setV('f-check-m', spec.checkMonths);
      const textEl = form.querySelector('#spec-suggestion-text');
      if (textEl) {
        textEl.innerHTML = `<strong>Applied ${spec.brandName} intervals</strong> (${spec.source}): ${spec.trimHours}h / ${spec.trimMonths}mo trim &middot; ${spec.checkHours}h / ${spec.checkMonths}mo full check`;
      }
    }
    return;
  }

  if (action === 'open-add-glider') {
    ui.modal = { type: 'gliderForm', glider: null };
    render();
    return;
  }

  if (action === 'open-edit-glider') {
    const g = state.gliders.find((x) => x.id === el.dataset.gliderId);
    if (g) {
      ui.modal = { type: 'gliderForm', glider: g };
      render();
    }
    return;
  }

  if (action === 'open-maintenance') {
    ui.modal = { type: 'maintenance', gliderId: el.dataset.gliderId };
    render();
    return;
  }

  if (action === 'open-quick-log') {
    ui.modal = { type: 'quickLog' };
    render();
    return;
  }

  if (action === 'open-import') {
    ui.importFeedback = null;
    ui.modal = { type: 'import' };
    render();
    return;
  }

  if (action === 'quick-track-model') {
    const full = el.dataset.model || 'Unknown Glider';
    const faiClass = el.dataset.class || 'EN-B';
    const parts = full.trim().split(/\s+/);
    const mfr = parts[0] || full;
    const model = parts.slice(1).join(' ') || full;
    const spec = lookupManufacturerSpec(mfr, model, faiClass);
    state.gliders.unshift({
      id: `glider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      manufacturer: mfr,
      model,
      xcontestModelName: full,
      nickname: '',
      size: '',
      faiClass,
      serialNumber: '',
      purchaseDate: new Date().toISOString().slice(0, 10),
      retiredDate: null,
      status: GLIDER_STATUS.ACTIVE,
      initialHours: 0,
      kitingHours: 0,
      kitingWearWeight: 1.0,
      trimIntervalHours: spec.trimHours,
      trimIntervalMonths: spec.trimMonths,
      inspectionIntervalHours: spec.checkHours,
      inspectionIntervalMonths: spec.checkMonths,
      notes: '',
      updatedAt: new Date().toISOString(),
    });
    state.isSampleData = false;
    storage.save(state);
    scheduleCloudSync();
    showToast(`Added ${full} to your fleet.`);
    return;
  }

  if (action === 'delete-glider') {
    const id = el.dataset.gliderId;
    const nowIso = new Date().toISOString();
    state.tombstones = state.tombstones || { gliders: {}, flights: {}, maintenanceEvents: {} };
    state.tombstones.gliders[id] = nowIso;
    for (const ev of state.maintenanceEvents) {
      if (ev.gliderId === id) state.tombstones.maintenanceEvents[ev.id] = nowIso;
    }
    state.gliders = state.gliders.filter((g) => g.id !== id);
    state.maintenanceEvents = state.maintenanceEvents.filter((ev) => ev.gliderId !== id);
    ui.modal = null;
    storage.save(state);
    scheduleCloudSync();
    showToast('Wing removed from fleet.');
    return;
  }

  if (action === 'delete-event') {
    const id = el.dataset.eventId;
    state.tombstones = state.tombstones || { gliders: {}, flights: {}, maintenanceEvents: {} };
    state.tombstones.maintenanceEvents[id] = new Date().toISOString();
    state.maintenanceEvents = state.maintenanceEvents.filter((ev) => ev.id !== id);
    storage.save(state);
    scheduleCloudSync();
    showToast('Maintenance entry deleted.');
    return;
  }

  if (action === 'export-dossier') {
    const g = state.gliders.find((x) => x.id === el.dataset.gliderId);
    const { metricsByGliderId } = computeModel();
    const metrics = g ? metricsByGliderId.get(g.id) : null;
    if (g && metrics) {
      const html = buildPrintableDossierHtml(g, metrics, state.pilot);
      const w = window.open('', '_blank', 'width=900,height=780');
      if (w) {
        w.document.open();
        w.document.write(html);
        w.document.close();
        w.document.getElementById('btn-print-dossier')?.addEventListener('click', () => w.print());
      } else {
        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${g.manufacturer}-${g.model}-dossier.html`.toLowerCase().replace(/\s+/g, '-');
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
    return;
  }

  if (action === 'share-dossier') {
    const g = state.gliders.find((x) => x.id === el.dataset.gliderId);
    const { metricsByGliderId } = computeModel();
    const metrics = g ? metricsByGliderId.get(g.id) : null;
    if (!g || !metrics) return;

    ui.modal = { type: 'shareDossier', loading: true, url: '', error: null };
    render();

    const snapshot = buildShareableDossierSnapshot(g, metrics, state.pilot);
    const serverUrl = cloudSession?.serverUrl || window.location.origin;
    cloud
      .createSharedDossier(serverUrl, snapshot)
      .then((res) => {
        ui.modal = { type: 'shareDossier', loading: false, url: res.url, error: null };
        render();
      })
      .catch((err) => {
        ui.modal = {
          type: 'shareDossier',
          loading: false,
          url: '',
          error: err.message || 'Could not create shareable link.',
        };
        render();
      });
    return;
  }

  if (action === 'copy-share-url') {
    const input = document.getElementById('share-dossier-url');
    const urlText = input?.value || ui.modal?.url || '';
    if (!urlText) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(urlText)
        .then(() => showToast('Shareable dossier link copied to clipboard.'))
        .catch(() => window.prompt('Copy this shareable link:', urlText));
    } else {
      window.prompt('Copy this shareable link:', urlText);
    }
    return;
  }

  if (action === 'open-add-reserve') {
    ui.modal = { type: 'reserveForm', reserve: null };
    render();
    return;
  }

  if (action === 'open-edit-reserve') {
    const r = (state.reserves || []).find((x) => x.id === el.dataset.reserveId);
    if (r) {
      ui.modal = { type: 'reserveForm', reserve: r };
      render();
    }
    return;
  }

  if (action === 'open-repack') {
    ui.modal = { type: 'repack', reserveId: el.dataset.reserveId };
    render();
    return;
  }

  if (action === 'open-reserve-history') {
    ui.modal = { type: 'reserveHistory', reserveId: el.dataset.reserveId };
    render();
    return;
  }

  if (action === 'delete-reserve') {
    const id = el.dataset.reserveId;
    const nowIso = new Date().toISOString();
    state.tombstones = state.tombstones || { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} };
    state.tombstones.reserves = state.tombstones.reserves || {};
    state.tombstones.reserves[id] = nowIso;
    state.reserves = (state.reserves || []).filter((r) => r.id !== id);
    ui.modal = null;
    storage.save(state);
    scheduleCloudSync();
    showToast('Reserve removed.');
    return;
  }

  if (action === 'delete-repack') {
    const id = el.dataset.reserveId;
    const idx = Number(el.dataset.repackIdx);
    const r = (state.reserves || []).find((x) => x.id === id);
    if (r && Number.isInteger(idx)) {
      const sorted = [...(r.repackHistory || [])].sort(
        (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
      );
      sorted.splice(idx, 1);
      r.repackHistory = sorted;
      r.lastRepackDate = sorted[0]?.date || null;
      r.updatedAt = new Date().toISOString();
      state.isSampleData = false;
      storage.save(state);
      scheduleCloudSync();
      showToast('Repack entry removed.');
    }
    return;
  }

  if (action === 'download-backup') {
    const json = storage.exportBackupJson(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `paraglider-hours-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Backup JSON downloaded.');
    return;
  }

  if (action === 'reset-sample') {
    state = storage.resetSample();
    ui.syncStatus = null;
    ui.importFeedback = { error: false, message: 'Loaded demo fleet.' };
    render();
    return;
  }

  if (action === 'clear-all') {
    state = storage.clearAll();
    ui.syncStatus = null;
    ui.importFeedback = { error: false, message: 'Cleared all local data.' };
    scheduleCloudSync({ replace: true });
    render();
  }
});

function refreshGliderFormSpec(form, { autoFillIfNew = false } = {}) {
  if (!form || form.dataset.form !== 'glider') return;
  const mfr = form.querySelector('#f-mfr')?.value || '';
  const model = form.querySelector('#f-model')?.value || '';
  const faiClass = form.querySelector('#f-class')?.value || 'EN-B';
  const spec = lookupManufacturerSpec(mfr, model, faiClass);

  const textEl = form.querySelector('#spec-suggestion-text');
  if (textEl) {
    textEl.textContent = `${spec.matched ? `${spec.brandName} recommendation` : 'Baseline recommendation'} (${spec.source}): ${spec.trimHours}h / ${spec.trimMonths}mo trim · ${spec.checkHours}h / ${spec.checkMonths}mo full check`;
  }

  if (autoFillIfNew && form.dataset.isEdit === '0') {
    const setV = (id, v) => {
      const input = form.querySelector(`#${id}`);
      if (input) input.value = String(v);
    };
    setV('f-trim-h', spec.trimHours);
    setV('f-trim-m', spec.trimMonths);
    setV('f-check-h', spec.checkHours);
    setV('f-check-m', spec.checkMonths);
  }
}

rootEl.addEventListener('input', (e) => {
  const target = e.target;
  if (target.id === 'f-mfr' || target.id === 'f-model') {
    refreshGliderFormSpec(target.closest('form'), { autoFillIfNew: true });
  }
});

rootEl.addEventListener('change', async (e) => {
  const target = e.target;
  if (target.id === 'sort-select') {
    ui.sort = target.value;
    render();
    return;
  }

  if (target.dataset.action === 'reassign-flight') {
    state.flightOverrides = state.flightOverrides || {};
    state.flightOverrides[target.dataset.flightId] = target.value;
    storage.save(state);
    scheduleCloudSync();
    showToast('Flight reassigned.');
    return;
  }

  if (target.id === 'f-class') {
    refreshGliderFormSpec(target.closest('form'), { autoFillIfNew: true });
    return;
  }

  if (target.id === 'file-input' && target.files?.length) {
    await handleFiles(Array.from(target.files));
  }
});

rootEl.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const fd = new FormData(form);

  if (form.dataset.form === 'cloud-auth') {
    const serverUrl = String(fd.get('serverUrl') || cloudSession.serverUrl || '').trim();
    const email = String(fd.get('email') || '').trim();
    const password = String(fd.get('password') || '');
    const website = String(fd.get('website') || '');
    const deviceLabel = 'Web Browser';

    ui.cloud.syncing = true;
    ui.cloud.feedback = null;
    render();

    try {
      cloudSession =
        ui.cloud.authMode === 'register'
          ? await cloud.register({ serverUrl, email, password, deviceLabel, website })
          : await cloud.login({ serverUrl, email, password, deviceLabel });

      await runCloudSync({ silent: false });
    } catch (err) {
      ui.cloud.syncing = false;
      ui.cloud.feedback = { error: true, message: err.message };
      render();
    }
    return;
  }

  if (form.dataset.form === 'quick-log') {
    const gliderId = String(fd.get('gliderId') || '');
    const kind = String(fd.get('kind') || 'kiting');
    const date = String(fd.get('date') || new Date().toISOString().slice(0, 10));
    const hours = Math.max(0, Number(fd.get('hours')) || 0);
    const mins = Math.max(0, Number(fd.get('minutes')) || 0);
    const totalSec = Math.round(hours * 3600 + mins * 60);
    if (totalSec <= 0) return;

    const wing = state.gliders.find((g) => g.id === gliderId);
    if (!wing) return;

    const nowIso = new Date().toISOString();
    if (kind === 'kiting') {
      wing.kitingHours = Math.round(((Number(wing.kitingHours) || 0) + totalSec / 3600) * 100) / 100;
      wing.updatedAt = nowIso;
      state.isSampleData = false;
      storage.save(state);
      scheduleCloudSync();
      ui.modal = null;
      showToast(`Added ${(totalSec / 3600).toFixed(2)} h ground handling to ${wing.manufacturer} ${wing.model}.`);
    } else {
      const iso = `${date}T12:00:00.000Z`;
      state.flights.unshift({
        id: `manual-${Date.now()}`,
        date: iso,
        season: getXContestSeason(iso),
        gliderName: wing.xcontestModelName || `${wing.manufacturer} ${wing.model}`,
        faiClass: wing.faiClass || '',
        durationSec: totalSec,
        distanceKm: 0,
        points: 0,
        routeType: 'Manual Log',
        takeoff: String(fd.get('site') || '').trim() || 'Local Site',
        country: '',
        url: null,
        pilotGliderId: wing.id,
        source: 'manual',
        updatedAt: nowIso,
      });
      state.isSampleData = false;
      storage.save(state);
      scheduleCloudSync();
      ui.modal = null;
      showToast(`Logged flight on ${wing.manufacturer} ${wing.model}.`);
    }
    return;
  }

  if (form.dataset.form === 'glider') {
    const id = form.dataset.gliderId;
    const nowIso = new Date().toISOString();
    const payload = {
      manufacturer: String(fd.get('manufacturer') || '').trim(),
      model: String(fd.get('model') || '').trim(),
      xcontestModelName: String(fd.get('xcontestModelName') || '').trim(),
      nickname: String(fd.get('nickname') || '').trim(),
      size: String(fd.get('size') || '').trim(),
      faiClass: String(fd.get('faiClass') || '').trim(),
      serialNumber: String(fd.get('serialNumber') || '').trim(),
      purchaseDate: String(fd.get('purchaseDate') || '').trim() || null,
      retiredDate: String(fd.get('retiredDate') || '').trim() || null,
      status: String(fd.get('status') || GLIDER_STATUS.ACTIVE),
      initialHours: Math.max(0, Number(fd.get('initialHours')) || 0),
      kitingHours: Math.max(0, Number(fd.get('kitingHours')) || 0),
      trimIntervalHours: Math.max(0, Number(fd.get('trimIntervalHours')) || 0),
      trimIntervalMonths: Math.max(0, Number(fd.get('trimIntervalMonths')) || 0),
      inspectionIntervalHours: Math.max(0, Number(fd.get('inspectionIntervalHours')) || 0),
      inspectionIntervalMonths: Math.max(0, Number(fd.get('inspectionIntervalMonths')) || 0),
      notes: String(fd.get('notes') || '').trim(),
      updatedAt: nowIso,
    };

    state.isSampleData = false;
    if (id) {
      state.gliders = state.gliders.map((g) => (g.id === id ? { ...g, ...payload } : g));
      ui.modal = { type: 'detail', gliderId: id };
      storage.save(state);
      scheduleCloudSync();
      showToast(`Updated ${payload.manufacturer} ${payload.model}.`);
    } else {
      const newId = `glider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      state.gliders.unshift({ id: newId, retiredDate: null, kitingWearWeight: 1.0, ...payload });
      ui.modal = { type: 'detail', gliderId: newId };
      storage.save(state);
      scheduleCloudSync();
      showToast(`Added ${payload.manufacturer} ${payload.model}.`);
    }
    return;
  }

  if (form.dataset.form === 'maintenance') {
    const gliderId = form.dataset.gliderId;
    const por = String(fd.get('porositySec') || '').trim();
    state.maintenanceEvents.unshift({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      gliderId,
      type: String(fd.get('type') || 'trim_check'),
      date: String(fd.get('date') || new Date().toISOString().slice(0, 10)),
      shop: String(fd.get('shop') || '').trim(),
      porositySec: por !== '' && Number.isFinite(Number(por)) ? Number(por) : null,
      cost: String(fd.get('cost') || '').trim(),
      notes: String(fd.get('notes') || '').trim(),
      updatedAt: new Date().toISOString(),
    });
    state.isSampleData = false;
    ui.detailTab = 'maintenance';
    ui.modal = { type: 'detail', gliderId };
    storage.save(state);
    scheduleCloudSync();
    showToast('Service logged and maintenance timers updated.');
    return;
  }

  if (form.dataset.form === 'reserve') {
    const id = form.dataset.reserveId;
    const nowIso = new Date().toISOString();
    const lastRepackDate = String(fd.get('lastRepackDate') || '').trim() || null;
    const payload = {
      manufacturer: String(fd.get('manufacturer') || '').trim(),
      model: String(fd.get('model') || '').trim(),
      size: String(fd.get('size') || '').trim(),
      harness: String(fd.get('harness') || '').trim(),
      serialNumber: String(fd.get('serialNumber') || '').trim(),
      manufactureDate: String(fd.get('manufactureDate') || '').trim() || null,
      lastRepackDate,
      repackIntervalMonths: Math.max(1, Number(fd.get('repackIntervalMonths')) || 12),
      status: String(fd.get('status') || GLIDER_STATUS.ACTIVE),
      notes: String(fd.get('notes') || '').trim(),
      updatedAt: nowIso,
    };

    state.reserves = state.reserves || [];
    state.isSampleData = false;
    if (id) {
      state.reserves = state.reserves.map((r) => (r.id === id ? { ...r, ...payload } : r));
      ui.modal = null;
      storage.save(state);
      scheduleCloudSync();
      showToast(`Updated ${payload.manufacturer} ${payload.model}.`);
    } else {
      const newId = `reserve-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const initialHistory = lastRepackDate
        ? [{ date: lastRepackDate, packer: '', notes: 'Initial repack date recorded.' }]
        : [];
      state.reserves.unshift({
        id: newId,
        repackHistory: initialHistory,
        ...payload,
      });
      ui.filter = 'reserves';
      ui.modal = null;
      storage.save(state);
      scheduleCloudSync();
      showToast(`Added reserve ${payload.manufacturer} ${payload.model}.`);
    }
    return;
  }

  if (form.dataset.form === 'repack') {
    const reserveId = form.dataset.reserveId;
    const r = (state.reserves || []).find((x) => x.id === reserveId);
    if (!r) return;
    const date = String(fd.get('date') || new Date().toISOString().slice(0, 10));
    const packer = String(fd.get('packer') || '').trim();
    const notes = String(fd.get('notes') || '').trim();
    r.repackHistory = [
      { date, packer, notes },
      ...(r.repackHistory || []),
    ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
    r.lastRepackDate = r.repackHistory[0]?.date || date;
    r.updatedAt = new Date().toISOString();
    state.isSampleData = false;
    ui.modal = null;
    storage.save(state);
    scheduleCloudSync();
    showToast(`Logged repack for ${r.manufacturer} ${r.model}.`);
  }
});

rootEl.addEventListener('dragover', (e) => {
  const dz = e.target.closest('#dropzone');
  if (!dz) return;
  e.preventDefault();
  dz.classList.add('is-dragover');
});

rootEl.addEventListener('dragleave', (e) => {
  const dz = e.target.closest('#dropzone');
  if (!dz) return;
  dz.classList.remove('is-dragover');
});

rootEl.addEventListener('drop', async (e) => {
  const dz = e.target.closest('#dropzone');
  if (!dz) return;
  e.preventDefault();
  dz.classList.remove('is-dragover');
  if (e.dataTransfer?.files?.length) {
    await handleFiles(Array.from(e.dataTransfer.files));
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.modal) {
    ui.modal = null;
    render();
  }
});

// CSP-safe fallback handler for remote manufacturer logos (no inline onerror)
rootEl.addEventListener(
  'error',
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains('brand-logo-img')) return;
    const fallbackSrc = img.dataset.fallbackSrc;
    if (fallbackSrc && img.dataset.triedFallback !== '1') {
      img.dataset.triedFallback = '1';
      img.src = fallbackSrc;
      return;
    }
    img.hidden = true;
    const wrap = img.parentElement;
    if (wrap) {
      wrap.classList.remove('is-logo-plate');
      wrap.classList.add('is-logo-fallback');
      const fb = wrap.querySelector('.brand-logo-fallback');
      if (fb) fb.hidden = false;
    }
  },
  true
);

async function handleFiles(files) {
  const incoming = [];
  const errors = [];

  for (const file of files) {
    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.igc')) {
        incoming.push(parseIgcFile(text, file.name));
      } else if (lower.endsWith('.csv')) {
        incoming.push(...parseCsvFlights(text));
      } else {
        const res = parseXContestJson(text);
        if (res.kind === 'backup') {
          state = storage.restoreBackup(res.backup);
          scheduleCloudSync({ replace: true });
          ui.importFeedback = {
            error: false,
            message: `Restored backup (${state.gliders.length} wings, ${state.flights.length} flights, ${state.maintenanceEvents.length} service records).`,
          };
          render();
          return;
        }
        incoming.push(...res.flights);
      }
    } catch (err) {
      errors.push(`${file.name}: ${err.message}`);
    }
  }

  if (incoming.length === 0) {
    ui.importFeedback = { error: true, message: errors.join(' | ') || 'No valid flights found.' };
    render();
    return;
  }

  const merged = storage.mergeSyncedFlights(state, incoming, { clearSampleIfDemo: true });
  state = merged.state;
  autoRegisterDiscoveredWingsIfEmpty('Auto-created from imported flight files.');
  storage.save(state);
  scheduleCloudSync();
  ui.importFeedback = {
    error: false,
    message: `Imported ${merged.addedCount} new flights (${merged.updatedCount} durations filled, ${merged.skippedCount} duplicates skipped).${errors.length ? ` Warnings: ${errors.join('; ')}` : ''}`,
  };
  render();
}

// Startup: handle bookmarklet hash, render, and pull cloud sync if signed in
processBookmarkletHash();
render();

window.addEventListener('hashchange', () => {
  if (processBookmarkletHash()) {
    render();
  }
});

if (cloudSession?.token) {
  runCloudSync({ silent: true });
}
