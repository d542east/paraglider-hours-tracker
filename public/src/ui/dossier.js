/**
 * Printable Wing Maintenance & Resale Dossier generator.
 */

import { MAINTENANCE_LABELS, formatHours } from '../core/metrics.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPrintableDossierHtml(glider, metrics, pilot) {
  const generatedAt = new Date().toISOString().slice(0, 10);
  const eventRows =
    metrics.events.length > 0
      ? metrics.events
          .map(
            (e) => `
          <tr>
            <td>${esc(e.date)}</td>
            <td><strong>${esc(MAINTENANCE_LABELS[e.type] || e.type)}</strong></td>
            <td>${esc(e.shop || '—')}</td>
            <td>${Number.isFinite(e.porositySec) ? `${e.porositySec} s` : '—'}</td>
            <td>${esc(e.notes || '')}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="5" style="color:#64748b;">No maintenance events logged yet.</td></tr>`;

  const seasonRows =
    metrics.bySeason.length > 0
      ? metrics.bySeason
          .map(
            (s) => `
          <tr>
            <td>XContest ${s.season}</td>
            <td>${s.flights}</td>
            <td>${formatHours(s.hours)}</td>
            <td>${s.distanceKm.toFixed(1)} km</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="color:#64748b;">No flights linked.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Wing Dossier — ${esc(glider.manufacturer)} ${esc(glider.model)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 820px; margin: 32px auto; padding: 0 20px; line-height: 1.5; }
    header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 22px; }
    h1 { margin: 0; font-size: 22px; }
    .meta { color: #475569; font-size: 13px; margin-top: 4px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; }
    .box-lbl { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; }
    .box-val { font-size: 18px; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
    h2 { font-size: 15px; margin: 22px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 16px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #475569; }
    .footer { margin-top: 28px; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 10px; display: flex; justify-content: space-between; }
    @media print { body { margin: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${esc(glider.manufacturer)} ${esc(glider.model)} ${glider.size ? `(${esc(glider.size)})` : ''}</h1>
      <div class="meta">
        Class: <strong>${esc(glider.faiClass || '—')}</strong> &middot;
        Serial: <strong>${esc(glider.serialNumber || '—')}</strong> &middot;
        Purchased: <strong>${esc(glider.purchaseDate || '—')}</strong>
      </div>
    </div>
    <div style="text-align:right;font-size:12.5px;color:#475569;">
      <div><strong>Pilot:</strong> ${esc(pilot?.displayName || pilot?.username || 'Paraglider Pilot')}</div>
      <div>Generated: ${generatedAt}</div>
      <button id="btn-print-dossier" type="button" class="no-print" style="margin-top:8px;padding:6px 12px;cursor:pointer;">Print / Save PDF</button>
    </div>
  </header>

  <section class="grid">
    <div class="box"><div class="box-lbl">Total Wear Hours</div><div class="box-val">${formatHours(metrics.totalWearHours)}</div></div>
    <div class="box"><div class="box-lbl">Logged Airtime</div><div class="box-val">${formatHours(metrics.loggedHours)} (${metrics.flightCount} flts)</div></div>
    <div class="box"><div class="box-lbl">Prior + Kiting</div><div class="box-val">${formatHours(metrics.priorHours)} + ${formatHours(metrics.kitingHours)}</div></div>
    <div class="box"><div class="box-lbl">Latest Porosity</div><div class="box-val">${metrics.latestPorositySec ? `${metrics.latestPorositySec} s` : '—'}</div></div>
  </section>

  ${glider.notes ? `<p style="font-size:13px;color:#334155;"><strong>Wing Notes:</strong> ${esc(glider.notes)}</p>` : ''}

  <h2>Maintenance &amp; Trim History</h2>
  <table>
    <thead><tr><th>Date</th><th>Service Type</th><th>Loft / Shop</th><th>Porosity</th><th>Notes</th></tr></thead>
    <tbody>${eventRows}</tbody>
  </table>

  <h2>Airtime by XContest Season</h2>
  <table>
    <thead><tr><th>Season</th><th>Flights</th><th>Airtime</th><th>Total XC Distance</th></tr></thead>
    <tbody>${seasonRows}</tbody>
  </table>

  <div class="footer">
    <span>Paraglider Hours Tracker — Wing Dossier</span>
    <span>Since last trim: ${formatHours(metrics.trimStatus.hoursSince)} &middot; Since last full check: ${formatHours(metrics.inspectionStatus.hoursSince)}</span>
  </div>
</body>
</html>`;
}

function statusLabelForLevel(level) {
  if (level === 'overdue') return 'Overdue';
  if (level === 'due_soon') return 'Service Soon';
  if (level === 'ok') return 'Current';
  return 'Untracked';
}

function porosityRatingForSec(sec) {
  if (!Number.isFinite(sec)) return '';
  if (sec >= 300) return 'Like New';
  if (sec >= 150) return 'Good';
  if (sec >= 80) return 'Fair';
  return 'Low';
}

export function buildShareableDossierSnapshot(glider, metrics, pilot) {
  const longestDist = (metrics.flights || []).reduce(
    (max, f) => Math.max(max, Number(f.distanceKm) || 0),
    0
  );
  const latestPorosityEvent = (metrics.events || []).find((e) => Number.isFinite(e.porositySec));

  return {
    manufacturer: glider.manufacturer || '',
    model: glider.model || '',
    size: glider.size || '',
    faiClass: glider.faiClass || '',
    serialNumber: glider.serialNumber || '',
    purchaseDate: glider.purchaseDate || '',
    status: glider.status || 'active',
    notes: glider.notes || '',
    pilotLabel: pilot?.displayName || pilot?.username || '',
    summary: {
      totalHours: metrics.totalWearHours,
      loggedHours: metrics.loggedHours,
      baselineHours: metrics.priorHours,
      groundHandlingHours: metrics.kitingHours,
      flightCount: metrics.flightCount,
      totalDistanceKm: Math.round(metrics.totalDistanceKm || 0),
      longestFlightHours: Math.round((metrics.longestFlightHours || 0) * 10) / 10,
      longestDistanceKm: Math.round(longestDist),
      firstFlightDate: metrics.firstFlightDate ? String(metrics.firstFlightDate).slice(0, 10) : '',
      lastFlightDate: metrics.lastFlightDate ? String(metrics.lastFlightDate).slice(0, 10) : '',
      trimStatus: metrics.trimStatus?.level || 'none',
      trimStatusLabel: statusLabelForLevel(metrics.trimStatus?.level),
      hoursSinceTrim: metrics.trimStatus?.hoursSince || 0,
      trimIntervalHours: metrics.trimStatus?.hourLimit || 0,
      lastTrimDate: metrics.lastTrimEvent?.date || '',
      fullCheckStatus: metrics.inspectionStatus?.level || 'none',
      fullCheckStatusLabel: statusLabelForLevel(metrics.inspectionStatus?.level),
      hoursSinceFullCheck: metrics.inspectionStatus?.hoursSince || 0,
      fullCheckIntervalHours: metrics.inspectionStatus?.hourLimit || 0,
      lastFullCheckDate: metrics.lastInspectionEvent?.date || '',
      porositySec: metrics.latestPorositySec ?? null,
      porosityDate: latestPorosityEvent?.date || '',
      porosityRating: porosityRatingForSec(metrics.latestPorositySec),
    },
    events: (metrics.events || []).map((e) => ({
      date: e.date || '',
      typeLabel: MAINTENANCE_LABELS[e.type] || e.type || 'Maintenance',
      provider: e.shop || '',
      porositySec: Number.isFinite(e.porositySec) ? e.porositySec : null,
      cost: e.cost || '',
      notes: e.notes || '',
    })),
    bySeason: (metrics.bySeason || []).map((s) => ({
      season: String(s.season),
      flights: s.flights,
      hours: Math.round(s.hours * 10) / 10,
      distanceKm: Math.round(s.distanceKm || 0),
    })),
    sites: (metrics.sites || [])
      .filter((s) => s.name && s.name !== 'Unknown Launch')
      .slice(0, 12)
      .map((s) => ({
        name: s.country ? `${s.name} (${s.country})` : s.name,
        flights: s.flights,
        hours: Math.round(s.hours * 10) / 10,
      })),
  };
}

