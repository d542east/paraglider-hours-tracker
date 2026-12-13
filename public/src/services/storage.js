/**
 * Browser localStorage persistence + portable JSON backup/restore.
 * Keeps pilot wing serials, prior hours, and maintenance logs private in the
 * pilot's browser with zero server database cost.
 */

import { createSampleState } from '../core/sampleData.js';
import { mergeFlightsDeduplicated } from '../parsers/fileImport.js';

const STORAGE_KEY = 'paraglider_hours_tracker_v1';

export class TrackerStorage {
  constructor(key = STORAGE_KEY) {
    this.key = key;
  }

  load() {
    try {
      const raw = window.localStorage.getItem(this.key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.gliders) && Array.isArray(parsed.flights)) {
          return parsed;
        }
      }
    } catch {
      // Fallback to sample state
    }
    const sample = createSampleState();
    this.save(sample);
    return sample;
  }

  save(state) {
    try {
      window.localStorage.setItem(this.key, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
    return state;
  }

  exportBackupJson(state) {
    return JSON.stringify(
      {
        backupFormat: 'paraglider-hours-tracker-v1',
        exportedAt: new Date().toISOString(),
        syncConfig: state.syncConfig,
        pilot: state.pilot,
        gliders: state.gliders,
        maintenanceEvents: state.maintenanceEvents,
        flights: state.flights,
        flightOverrides: state.flightOverrides || {},
      },
      null,
      2
    );
  }

  restoreBackup(backup) {
    const next = {
      isSampleData: false,
      syncConfig: backup.syncConfig || {
        username: backup.pilot?.username || '',
        seasons: [2027, 2026, 2025, 2024],
        autoSyncOnLoad: false,
        lastSyncedAt: null,
        lastSyncSummary: null,
      },
      pilot: backup.pilot || { username: '', displayName: '', country: '' },
      gliders: Array.isArray(backup.gliders) ? backup.gliders : [],
      maintenanceEvents: Array.isArray(backup.maintenanceEvents) ? backup.maintenanceEvents : [],
      flights: Array.isArray(backup.flights) ? backup.flights : [],
      flightOverrides: backup.flightOverrides || {},
    };
    return this.save(next);
  }

  mergeSyncedFlights(state, incomingFlights, { clearSampleIfDemo = true } = {}) {
    const baseState =
      clearSampleIfDemo && state.isSampleData
        ? {
            ...state,
            isSampleData: false,
            gliders: [],
            maintenanceEvents: [],
            flights: [],
            flightOverrides: {},
          }
        : { ...state, isSampleData: false };

    const merged = mergeFlightsDeduplicated(baseState.flights, incomingFlights);
    baseState.flights = merged.merged;
    this.save(baseState);
    return { state: baseState, ...merged };
  }

  resetSample() {
    return this.save(createSampleState());
  }

  clearAll() {
    return this.save({
      isSampleData: false,
      syncConfig: {
        username: '',
        seasons: [2027, 2026, 2025, 2024],
        autoSyncOnLoad: false,
        lastSyncedAt: null,
        lastSyncSummary: null,
      },
      pilot: { username: '', displayName: '', country: '' },
      gliders: [],
      maintenanceEvents: [],
      flights: [],
      flightOverrides: {},
    });
  }
}
