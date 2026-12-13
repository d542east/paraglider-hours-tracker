/**
 * Flight-to-glider instance matching engine.
 * Precedence:
 *   1. Explicit flight override (`overrides[flight.id]` or `flight.pilotGliderId`)
 *   2. Normalized XContest glider model match whose ownership window covers `flight.date`
 *   3. Most recent glider matching that model name
 *   4. Unmatched (surfaced for 1-click wing creation)
 */

export function normalizeModelKey(manufacturer = '', model = '') {
  return `${manufacturer} ${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getGliderModelKey(glider) {
  if (glider.xcontestModelName) return normalizeModelKey('', glider.xcontestModelName);
  return normalizeModelKey(glider.manufacturer, glider.model);
}

export function getFlightModelKey(flight) {
  if (flight.gliderName) return normalizeModelKey('', flight.gliderName);
  return normalizeModelKey(flight.gliderManufacturer, flight.gliderModel);
}

function isWithinOwnershipWindow(flightDateIso, glider) {
  const fTime = new Date(flightDateIso).getTime();
  if (Number.isNaN(fTime)) return true;

  if (glider.purchaseDate) {
    const start = new Date(glider.purchaseDate).getTime() - 24 * 60 * 60 * 1000;
    if (!Number.isNaN(start) && fTime < start) return false;
  }
  if (glider.retiredDate) {
    const end = new Date(glider.retiredDate).getTime() + 24 * 60 * 60 * 1000;
    if (!Number.isNaN(end) && fTime > end) return false;
  }
  return true;
}

export function matchFlightsToGliders(flights, gliders, overrides = {}) {
  const flightsByGlider = new Map();
  const gliderById = new Map();
  const glidersByModelKey = new Map();

  for (const g of gliders) {
    flightsByGlider.set(g.id, []);
    gliderById.set(g.id, g);
    const key = getGliderModelKey(g);
    if (!glidersByModelKey.has(key)) glidersByModelKey.set(key, []);
    glidersByModelKey.get(key).push(g);
  }

  for (const list of glidersByModelKey.values()) {
    list.sort((a, b) => {
      const da = a.purchaseDate ? new Date(a.purchaseDate).getTime() : 0;
      const db = b.purchaseDate ? new Date(b.purchaseDate).getTime() : 0;
      return db - da;
    });
  }

  const unassignedFlights = [];

  for (const flight of flights) {
    const overrideId = overrides[flight.id] || flight.pilotGliderId;
    if (overrideId && gliderById.has(overrideId)) {
      flightsByGlider.get(overrideId).push(flight);
      continue;
    }

    const fKey = getFlightModelKey(flight);
    const candidates = glidersByModelKey.get(fKey) || [];
    if (candidates.length === 1) {
      flightsByGlider.get(candidates[0].id).push(flight);
      continue;
    }
    if (candidates.length > 1) {
      const inWindow = candidates.find((g) => isWithinOwnershipWindow(flight.date, g));
      flightsByGlider.get((inWindow || candidates[0]).id).push(flight);
      continue;
    }

    unassignedFlights.push(flight);
  }

  const modelMap = new Map();
  for (const f of unassignedFlights) {
    const key = getFlightModelKey(f) || 'unknown';
    const existing = modelMap.get(key) || {
      modelKey: key,
      modelName: f.gliderName || 'Unknown Glider',
      faiClass: f.faiClass || '',
      flightCount: 0,
      totalDurationSec: 0,
    };
    existing.flightCount += 1;
    existing.totalDurationSec += f.durationSec || 0;
    modelMap.set(key, existing);
  }

  return {
    flightsByGlider,
    unassignedFlights,
    unassignedModels: Array.from(modelMap.values()).sort(
      (a, b) => b.totalDurationSec - a.totalDurationSec
    ),
  };
}
