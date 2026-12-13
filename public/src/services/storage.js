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
          return {
            reserves: [],
            ...parsed,
            reserves: Array.isArray(parsed.reserves) ? parsed.reserves : [],
          };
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
        reserves: state.reserves || [],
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
        lastSyncedAt: null,
        lastSyncSource: null,
      },
      pilot: backup.pilot || { username: '', displayName: '', country: '' },
      gliders: Array.isArray(backup.gliders) ? backup.gliders : [],
      reserves: Array.isArray(backup.reserves) ? backup.reserves : [],
      maintenanceEvents: Array.isArray(backup.maintenanceEvents) ? backup.maintenanceEvents : [],
      flights: Array.isArray(backup.flights) ? backup.flights : [],
      flightOverrides: backup.flightOverrides || {},
      tombstones: backup.tombstones || { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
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
            reserves: [],
            maintenanceEvents: [],
            flights: [],
            flightOverrides: {},
            tombstones: { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
          }
        : {
            ...state,
            isSampleData: false,
            reserves: Array.isArray(state.reserves) ? state.reserves : [],
            tombstones: state.tombstones || { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
          };

    const merged = mergeFlightsDeduplicated(baseState.flights, incomingFlights);
    baseState.flights = merged.merged;
    this.save(baseState);
    return { state: baseState, ...merged };
  }

  applyCloudSnapshot(state, cloudState) {
    const next = {
      ...state,
      isSampleData: false,
      pilot: cloudState.pilot || state.pilot || { username: '', displayName: '', country: '' },
      gliders: Array.isArray(cloudState.gliders) ? cloudState.gliders : [],
      reserves: Array.isArray(cloudState.reserves) ? cloudState.reserves : [],
      maintenanceEvents: Array.isArray(cloudState.maintenanceEvents) ? cloudState.maintenanceEvents : [],
      flights: Array.isArray(cloudState.flights) ? cloudState.flights : [],
      flightOverrides: cloudState.flightOverrides || {},
      tombstones: cloudState.tombstones || { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
    };
    return this.save(next);
  }

  resetSample() {
    return this.save(createSampleState());
  }

  clearAll() {
    return this.save({
      isSampleData: false,
      syncConfig: {
        lastSyncedAt: null,
        lastSyncSource: null,
      },
      pilot: { username: '', displayName: '', country: '' },
      gliders: [],
      reserves: [],
      maintenanceEvents: [],
      flights: [],
      flightOverrides: {},
      tombstones: { gliders: {}, reserves: {}, flights: {}, maintenanceEvents: {} },
    });
  }
}
