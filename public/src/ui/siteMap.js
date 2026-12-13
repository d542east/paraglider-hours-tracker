/**
 * Zero-dependency interactive dark Slippy Tile Map for wing launch locations.
 * Renders Web Mercator CartoDB Dark Matter tiles with pan/zoom, proportional
 * amber launch-site markers, and click-to-inspect callouts.
 */

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 13;

function clampLat(lat) {
  return Math.max(-85.0511, Math.min(85.0511, lat));
}

function project(lat, lon, zoom) {
  const scale = TILE_SIZE * 2 ** zoom;
  const x = ((lon + 180) / 360) * scale;
  const sin = Math.sin((clampLat(lat) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function unproject(x, y, zoom) {
  const scale = TILE_SIZE * 2 ** zoom;
  const lon = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat: clampLat(lat), lon: ((lon + 540) % 360) - 180 };
}

function computeFitView(sites, width, height) {
  if (!sites.length) return { lat: 42, lon: -40, zoom: 2 };
  if (sites.length === 1) return { lat: sites[0].lat, lon: sites[0].lon, zoom: 9 };

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const s of sites) {
    minLat = Math.min(minLat, s.lat);
    maxLat = Math.max(maxLat, s.lat);
    minLon = Math.min(minLon, s.lon);
    maxLon = Math.max(maxLon, s.lon);
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLon = (minLon + maxLon) / 2;
  const padW = Math.max(120, width - 90);
  const padH = Math.max(100, height - 80);

  for (let z = 11; z >= MIN_ZOOM; z -= 1) {
    const p1 = project(maxLat, minLon, z);
    const p2 = project(minLat, maxLon, z);
    if (Math.abs(p2.x - p1.x) <= padW && Math.abs(p2.y - p1.y) <= padH) {
      return { lat: centerLat, lon: centerLon, zoom: z };
    }
  }
  return { lat: centerLat, lon: centerLon, zoom: MIN_ZOOM };
}

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Mount an interactive dark launch-site map into `containerEl`.
 * Returns a controller `{ focusSite(key), destroy() }`.
 */
export function mountSiteMap(containerEl, allSites = [], { selectedKey = null, onSelectSite = null } = {}) {
  const sites = (allSites || []).filter((s) => s.lat != null && s.lon != null);
  const rect = containerEl.getBoundingClientRect();
  const width = Math.max(320, Math.round(rect.width || 620));
  const height = Math.max(240, Math.round(rect.height || 300));

  let view = computeFitView(sites, width, height);
  let activeKey = selectedKey || (sites[0] ? sites[0].key : null);
  const maxHours = Math.max(1, ...sites.map((s) => s.hours || 0));

  containerEl.innerHTML = `
    <div class="smap-stage">
      <div class="smap-tiles"></div>
      <div class="smap-markers"></div>
      <div class="smap-controls">
        <button type="button" class="smap-btn" data-map-op="zoom-in" title="Zoom in" aria-label="Zoom in">+</button>
        <button type="button" class="smap-btn" data-map-op="zoom-out" title="Zoom out" aria-label="Zoom out">&minus;</button>
        <button type="button" class="smap-btn smap-btn-fit" data-map-op="fit" title="Fit all launch sites">Fit</button>
      </div>
      <div class="smap-callout" hidden></div>
      <div class="smap-attr">&copy; OpenStreetMap &middot; &copy; CARTO</div>
    </div>
  `;

  const stageEl = containerEl.querySelector('.smap-stage');
  const tilesEl = containerEl.querySelector('.smap-tiles');
  const markersEl = containerEl.querySelector('.smap-markers');
  const calloutEl = containerEl.querySelector('.smap-callout');

  function renderMap() {
    const w = Math.max(280, stageEl.clientWidth || width);
    const h = Math.max(220, stageEl.clientHeight || height);
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(view.zoom)));
    const center = project(view.lat, view.lon, z);
    const topLeftX = center.x - w / 2;
    const topLeftY = center.y - h / 2;

    const tileCount = 2 ** z;
    const minTileX = Math.floor(topLeftX / TILE_SIZE);
    const maxTileX = Math.floor((topLeftX + w) / TILE_SIZE);
    const minTileY = Math.max(0, Math.floor(topLeftY / TILE_SIZE));
    const maxTileY = Math.min(tileCount - 1, Math.floor((topLeftY + h) / TILE_SIZE));

    const subdomains = ['a', 'b', 'c', 'd'];
    tilesEl.textContent = '';
    const frag = document.createDocumentFragment();
    for (let tx = minTileX; tx <= maxTileX; tx += 1) {
      const wrappedX = ((tx % tileCount) + tileCount) % tileCount;
      for (let ty = minTileY; ty <= maxTileY; ty += 1) {
        const left = Math.round(tx * TILE_SIZE - topLeftX);
        const top = Math.round(ty * TILE_SIZE - topLeftY);
        const sub = subdomains[Math.abs(wrappedX + ty) % subdomains.length];
        const img = document.createElement('img');
        img.className = 'smap-tile';
        img.alt = '';
        img.draggable = false;
        img.style.left = `${left}px`;
        img.style.top = `${top}px`;
        img.style.width = `${TILE_SIZE}px`;
        img.style.height = `${TILE_SIZE}px`;
        img.style.opacity = '0';
        img.addEventListener('load', () => {
          img.style.opacity = '1';
        });
        img.addEventListener('error', () => {
          img.remove();
        });
        img.src = `https://${sub}.basemaps.cartocdn.com/dark_all/${z}/${wrappedX}/${ty}.png`;
        frag.appendChild(img);
      }
    }
    tilesEl.appendChild(frag);

    const worldWidth = TILE_SIZE * tileCount;
    const markerParts = [];
    for (const s of sites) {
      const pt = project(s.lat, s.lon, z);
      let sx = pt.x - topLeftX;
      // Handle antimeridian wrap
      if (sx < -40) sx += worldWidth;
      if (sx > w + 40) sx -= worldWidth;
      const sy = pt.y - topLeftY;
      if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

      const ratio = Math.sqrt((s.hours || 0.2) / maxHours);
      const size = Math.round(12 + ratio * 14);
      const isSelected = s.key === activeKey;
      markerParts.push(`
        <button
          type="button"
          class="smap-pin ${isSelected ? 'is-selected' : ''}"
          data-site-key="${esc(s.key)}"
          style="left:${Math.round(sx)}px;top:${Math.round(sy)}px;width:${size}px;height:${size}px;"
          title="${esc(`${s.name}${s.country ? ` (${s.country})` : ''} — ${s.hours.toFixed(1)} h · ${s.flights} flts`)}"
          aria-label="${esc(s.name)}"
        ></button>
      `);
    }
    markersEl.innerHTML = markerParts.join('');

    const selected = sites.find((s) => s.key === activeKey) || null;
    if (selected) {
      calloutEl.hidden = false;
      calloutEl.innerHTML = `
        <div class="smap-callout-name">${esc(selected.name)}${selected.country ? ` <span class="smap-cc">${esc(selected.country)}</span>` : ''}</div>
        <div class="smap-callout-meta mono">
          ${selected.hours.toFixed(1)} h &middot; ${selected.flights} flt${selected.flights === 1 ? '' : 's'}${selected.maxDistanceKm > 0 ? ` &middot; best ${selected.maxDistanceKm.toFixed(1)} km` : ''}
        </div>
        <div class="smap-callout-coord mono">${selected.lat.toFixed(4)}, ${selected.lon.toFixed(4)}</div>
      `;
    } else {
      calloutEl.hidden = true;
    }
  }

  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOriginCenter = null;

  const onPointerDown = (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragOriginCenter = project(view.lat, view.lon, Math.round(view.zoom));
    stageEl.classList.add('is-dragging');
    stageEl.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!dragging || !dragOriginCenter) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    const next = unproject(dragOriginCenter.x - dx, dragOriginCenter.y - dy, Math.round(view.zoom));
    view = { ...view, lat: next.lat, lon: next.lon };
    renderMap();
  };

  const onPointerUp = (e) => {
    if (!dragging) return;
    dragging = false;
    stageEl.classList.remove('is-dragging');
    stageEl.releasePointerCapture?.(e.pointerId);
  };

  const onWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    view = { ...view, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(view.zoom) + delta)) };
    renderMap();
  };

  const onClick = (e) => {
    const opBtn = e.target.closest('[data-map-op]');
    if (opBtn) {
      const op = opBtn.dataset.mapOp;
      if (op === 'zoom-in') {
        view = { ...view, zoom: Math.min(MAX_ZOOM, Math.round(view.zoom) + 1) };
      } else if (op === 'zoom-out') {
        view = { ...view, zoom: Math.max(MIN_ZOOM, Math.round(view.zoom) - 1) };
      } else if (op === 'fit') {
        view = computeFitView(sites, stageEl.clientWidth || width, stageEl.clientHeight || height);
      }
      renderMap();
      return;
    }

    const pin = e.target.closest('[data-site-key]');
    if (pin) {
      activeKey = pin.dataset.siteKey;
      renderMap();
      onSelectSite?.(activeKey);
    }
  };

  stageEl.addEventListener('pointerdown', onPointerDown);
  stageEl.addEventListener('pointermove', onPointerMove);
  stageEl.addEventListener('pointerup', onPointerUp);
  stageEl.addEventListener('pointercancel', onPointerUp);
  stageEl.addEventListener('wheel', onWheel, { passive: false });
  stageEl.addEventListener('click', onClick);

  renderMap();

  return {
    focusSite(key) {
      const target = sites.find((s) => s.key === key);
      if (!target) return;
      activeKey = target.key;
      view = { lat: target.lat, lon: target.lon, zoom: Math.max(view.zoom, 9) };
      renderMap();
    },
    destroy() {
      stageEl.removeEventListener('pointerdown', onPointerDown);
      stageEl.removeEventListener('pointermove', onPointerMove);
      stageEl.removeEventListener('pointerup', onPointerUp);
      stageEl.removeEventListener('pointercancel', onPointerUp);
      stageEl.removeEventListener('wheel', onWheel);
      stageEl.removeEventListener('click', onClick);
    },
  };
}
