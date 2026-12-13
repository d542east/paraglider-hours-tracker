/**
 * Main controller for the standalone Paraglider Hours Tracker web app.
 */

import {
  ALERT_LEVEL,
  GLIDER_STATUS,
  computeFleetSummary,
  computeGliderMetrics,
  getDefaultIntervals,
  getXContestSeason,
} from './core/metrics.js';
import { matchFlightsToGliders } from './core/matcher.js';
import {
  parseCsvFlights,
  parseIgcFile,
  parseXContestJson,
} from './parsers/fileImport.js';
import { TrackerStorage } from './services/storage.js';
import { syncPublicXContestFlights } from './services/syncClient.js';
import { buildPrintableDossierHtml } from './ui/dossier.js';
import {
  renderDetailDrawer,
  renderDiscoveryBanner,
  renderGliderFormModal,
  renderImportBackupModal,
  renderMaintenanceModal,
  renderQuickLogModal,
  renderSummaryStrip,
  renderSyncPanel,
  renderToolbar,
  renderTopbar,
  renderWingCard,
  renderWingTable,
} from './ui/render.js';

const storage = new TrackerStorage();
const rootEl = document.getElementById('app');

let state = storage.load();
const ui = {
  filter: 'active',
  sort: 'attention',
  viewMode: 'cards',
  modal: null,
  detailTab: 'overview',
  syncing: false,
  syncStatus: null,
  importFeedback: null,
  toast: null,
};

let toastTimer = null;

function showToast(msg) {
  ui.toast = msg;
  render();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    ui.toast = null;
    render();
  }, 3600);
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

  const summary = computeFleetSummary(state.gliders, metricsByGliderId, now);
  return { metricsByGliderId, unassignedModels, summary };
}

function filterAndSort(metricsByGliderId) {
  const items = state.gliders.map((glider) => ({
    glider,
    metrics: metricsByGliderId.get(glider.id),
  }));

  const counts = {
    all: items.length,
    active: items.filter((i) => i.glider.status !== GLIDER_STATUS.RETIRED).length,
    retired: items.filter((i) => i.glider.status === GLIDER_STATUS.RETIRED).length,
    attention: items.filter(
      (i) => i.metrics.overallAlert === ALERT_LEVEL.OVERDUE || i.metrics.overallAlert === ALERT_LEVEL.DUE_SOON
    ).length,
  };

  const filtered = items.filter(({ glider, metrics }) => {
    if (ui.filter === 'active') return glider.status !== GLIDER_STATUS.RETIRED;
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
  const { metricsByGliderId, unassignedModels, summary } = computeModel();
  const { filtered, counts } = filterAndSort(metricsByGliderId);

  let fleetHtml = '';
  if (filtered.length === 0) {
    fleetHtml = `
      <div class="empty">
        <h3>No wings in this view</h3>
        <p>Enter your XContest username above to sync your public flights, import an XContest JSON file, or add a wing manually.</p>
        <div style="display:flex;gap:8px;margin-top:6px;">
          <button type="button" class="btn btn-primary" data-action="open-add-glider">+ Add Wing</button>
          <button type="button" class="btn" data-action="open-import">Import JSON / IGC</button>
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
  if (ui.modal) {
    const m = ui.modal;
    if (m.type === 'detail') {
      const g = state.gliders.find((x) => x.id === m.gliderId);
      const metrics = g ? metricsByGliderId.get(g.id) : null;
      if (g && metrics) modalHtml = renderDetailDrawer(g, metrics, state.gliders, ui.detailTab);
    } else if (m.type === 'gliderForm') {
      modalHtml = renderGliderFormModal(m.glider || null);
    } else if (m.type === 'maintenance') {
      const g = state.gliders.find((x) => x.id === m.gliderId);
      if (g) modalHtml = renderMaintenanceModal(g);
    } else if (m.type === 'quickLog') {
      modalHtml = renderQuickLogModal(state.gliders);
    } else if (m.type === 'import') {
      modalHtml = renderImportBackupModal(ui.importFeedback);
    }
  }

  rootEl.innerHTML = `
    ${renderTopbar()}
    <main class="shell">
      ${renderSyncPanel(state, ui)}
      ${renderSummaryStrip(summary)}
      ${renderDiscoveryBanner(unassignedModels)}
      ${renderToolbar(ui, counts)}
      ${fleetHtml}
    </main>
    <footer class="footer-note">
      <span>Paraglider Hours Tracker — Open-source standalone pilot tool (not affiliated with XContest.org).</span>
      <span>Your wing data stays locally in your browser; use Import / Backup to move between devices.</span>
    </footer>
    ${modalHtml}
    ${ui.toast ? `<div class="toast" role="status">${ui.toast}</div>` : ''}
  `;
}

async function runXContestSync(username, { refresh = false } = {}) {
  const cleanUser = String(username || '').trim();
  if (!cleanUser) {
    ui.syncStatus = { kind: 'warn', message: 'Enter your XContest username first (for example, d542east).' };
    render();
    return;
  }

  const seasons = state.syncConfig?.seasons?.length
    ? state.syncConfig.seasons
    : [getXContestSeason(new Date().toISOString())];

  state.syncConfig = { ...state.syncConfig, username: cleanUser };
  storage.save(state);

  ui.syncing = true;
  ui.syncStatus = { kind: 'info', message: `Fetching public XContest flights for "${cleanUser}" (${seasons.join(', ')})…` };
  render();

  try {
    const res = await syncPublicXContestFlights({ username: cleanUser, seasons, refresh });
    const hadDemo = state.isSampleData;
    const merged = storage.mergeSyncedFlights(state, res.flights || [], { clearSampleIfDemo: true });
    state = merged.state;
    state.pilot = res.pilot || { username: cleanUser, displayName: cleanUser, country: '' };
    state.syncConfig = {
      ...state.syncConfig,
      username: cleanUser,
      lastSyncedAt: res.syncedAt || new Date().toISOString(),
    };

    // Auto-register discovered wings when switching from demo fleet to real synced flights
    if (hadDemo && state.gliders.length === 0 && state.flights.length > 0) {
      const { unassignedModels } = matchFlightsToGliders(state.flights, state.gliders, {});
      for (const m of unassignedModels) {
        if (!m.modelName || m.modelName === 'Unknown Glider') continue;
        const parts = m.modelName.split(/\s+/);
        const defaults = getDefaultIntervals(m.faiClass);
        state.gliders.push({
          id: `glider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          manufacturer: parts[0] || m.modelName,
          model: parts.slice(1).join(' ') || m.modelName,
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
          trimIntervalHours: defaults.trimHours,
          trimIntervalMonths: defaults.trimMonths,
          inspectionIntervalHours: defaults.checkHours,
          inspectionIntervalMonths: defaults.checkMonths,
          notes: 'Auto-created from XContest public sync.',
        });
      }
    }

    storage.save(state);

    const erroredSeasons = (res.seasons || []).filter((s) => s.status === 'upstream_error' || s.status === 'error');
    if ((res.flightCount || 0) === 0) {
      ui.syncStatus = {
        kind: 'warn',
        message:
          erroredSeasons.length > 0
            ? `XContest could not be reached for ${erroredSeasons.map((s) => s.season).join(', ')}. You can still import your XContest JSON export directly.`
            : `No public flights found for "${cleanUser}" in ${seasons.join(', ')}. If your flights are private, import your XContest JSON export instead.`,
        showImportHint: true,
      };
    } else {
      const note =
        res.missingDurationCount > 0
          ? ` (${res.missingDurationCount} flights had no duration in the public summary — drop your XContest JSON export to fill exact airtime.)`
          : '';
      ui.syncStatus = {
        kind: 'ok',
        message: `Synced "${cleanUser}": ${merged.addedCount} new flights added, ${merged.updatedCount} updated, ${merged.skippedCount} already up to date.${note}`,
        showImportHint: res.missingDurationCount > 0,
      };
    }
  } catch (err) {
    ui.syncStatus = {
      kind: 'error',
      message: `${err.message}`,
      showImportHint: true,
    };
  } finally {
    ui.syncing = false;
    render();
  }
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

  if (action === 'toggle-season') {
    const yr = Number(el.dataset.season);
    const cur = new Set(state.syncConfig?.seasons || []);
    if (cur.has(yr) && cur.size > 1) cur.delete(yr);
    else cur.add(yr);
    state.syncConfig = { ...state.syncConfig, seasons: Array.from(cur).sort((a, b) => b - a) };
    storage.save(state);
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
    ui.detailTab = 'overview';
    ui.modal = { type: 'detail', gliderId: el.dataset.gliderId };
    render();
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
    const defaults = getDefaultIntervals(faiClass);
    state.gliders.unshift({
      id: `glider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      manufacturer: parts[0] || full,
      model: parts.slice(1).join(' ') || full,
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
      trimIntervalHours: defaults.trimHours,
      trimIntervalMonths: defaults.trimMonths,
      inspectionIntervalHours: defaults.checkHours,
      inspectionIntervalMonths: defaults.checkMonths,
      notes: '',
    });
    storage.save(state);
    showToast(`Added ${full} to your fleet.`);
    return;
  }

  if (action === 'delete-glider') {
    const id = el.dataset.gliderId;
    state.gliders = state.gliders.filter((g) => g.id !== id);
    state.maintenanceEvents = state.maintenanceEvents.filter((ev) => ev.gliderId !== id);
    ui.modal = null;
    storage.save(state);
    showToast('Wing removed from fleet.');
    return;
  }

  if (action === 'delete-event') {
    const id = el.dataset.eventId;
    state.maintenanceEvents = state.maintenanceEvents.filter((ev) => ev.id !== id);
    storage.save(state);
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
    render();
  }
});

rootEl.addEventListener('change', async (e) => {
  const target = e.target;
  if (target.id === 'sort-select') {
    ui.sort = target.value;
    render();
    return;
  }

  if (target.dataset.action === 'toggle-autosync') {
    state.syncConfig = { ...state.syncConfig, autoSyncOnLoad: Boolean(target.checked) };
    storage.save(state);
    return;
  }

  if (target.dataset.action === 'reassign-flight') {
    state.flightOverrides = state.flightOverrides || {};
    state.flightOverrides[target.dataset.flightId] = target.value;
    storage.save(state);
    showToast('Flight reassigned.');
    return;
  }

  if (target.id === 'f-class') {
    const form = target.closest('form');
    if (form && !form.dataset.gliderId) {
      const d = getDefaultIntervals(target.value);
      const setV = (id, v) => {
        const input = form.querySelector(`#${id}`);
        if (input) input.value = String(v);
      };
      setV('f-trim-h', d.trimHours);
      setV('f-trim-m', d.trimMonths);
      setV('f-check-h', d.checkHours);
      setV('f-check-m', d.checkMonths);
    }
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

  if (form.dataset.form === 'sync') {
    await runXContestSync(fd.get('username'), { refresh: true });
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

    if (kind === 'kiting') {
      wing.kitingHours = Math.round(((Number(wing.kitingHours) || 0) + totalSec / 3600) * 100) / 100;
      storage.save(state);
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
      });
      state.isSampleData = false;
      storage.save(state);
      ui.modal = null;
      showToast(`Logged flight on ${wing.manufacturer} ${wing.model}.`);
    }
    return;
  }

  if (form.dataset.form === 'glider') {
    const id = form.dataset.gliderId;
    const payload = {
      manufacturer: String(fd.get('manufacturer') || '').trim(),
      model: String(fd.get('model') || '').trim(),
      xcontestModelName: String(fd.get('xcontestModelName') || '').trim(),
      nickname: String(fd.get('nickname') || '').trim(),
      size: String(fd.get('size') || '').trim(),
      faiClass: String(fd.get('faiClass') || '').trim(),
      serialNumber: String(fd.get('serialNumber') || '').trim(),
      purchaseDate: String(fd.get('purchaseDate') || '').trim() || null,
      status: String(fd.get('status') || GLIDER_STATUS.ACTIVE),
      initialHours: Math.max(0, Number(fd.get('initialHours')) || 0),
      kitingHours: Math.max(0, Number(fd.get('kitingHours')) || 0),
      trimIntervalHours: Math.max(0, Number(fd.get('trimIntervalHours')) || 0),
      trimIntervalMonths: Math.max(0, Number(fd.get('trimIntervalMonths')) || 0),
      inspectionIntervalHours: Math.max(0, Number(fd.get('inspectionIntervalHours')) || 0),
      inspectionIntervalMonths: Math.max(0, Number(fd.get('inspectionIntervalMonths')) || 0),
      notes: String(fd.get('notes') || '').trim(),
    };

    state.isSampleData = false;
    if (id) {
      state.gliders = state.gliders.map((g) => (g.id === id ? { ...g, ...payload } : g));
      ui.modal = { type: 'detail', gliderId: id };
      storage.save(state);
      showToast(`Updated ${payload.manufacturer} ${payload.model}.`);
    } else {
      const newId = `glider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      state.gliders.unshift({ id: newId, retiredDate: null, kitingWearWeight: 1.0, ...payload });
      ui.modal = { type: 'detail', gliderId: newId };
      storage.save(state);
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
    });
    ui.detailTab = 'maintenance';
    ui.modal = { type: 'detail', gliderId };
    storage.save(state);
    showToast('Service logged and maintenance timers updated.');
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
  ui.importFeedback = {
    error: false,
    message: `Imported ${merged.addedCount} new flights (${merged.updatedCount} durations filled, ${merged.skippedCount} duplicates skipped).${errors.length ? ` Warnings: ${errors.join('; ')}` : ''}`,
  };
  render();
}

// Initial render + optional auto-sync on open
render();
if (state.syncConfig?.autoSyncOnLoad && state.syncConfig?.username) {
  runXContestSync(state.syncConfig.username, { refresh: false });
}
