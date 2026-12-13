/**
 * Safe bridge wrapper for the Android sideload companion app (`window.AndroidWingBridge`).
 * In normal desktop/mobile browsers, `isAndroidApp()` returns false and all calls are safe no-ops.
 */

function getBridge() {
  if (typeof window === 'undefined') return null;
  const b = window.AndroidWingBridge;
  return b && typeof b.isAndroidApp === 'function' ? b : null;
}

export function isAndroidApp() {
  const b = getBridge();
  try {
    return Boolean(b && b.isAndroidApp());
  } catch {
    return false;
  }
}

export function getAndroidFolderStatus() {
  const b = getBridge();
  if (!b || typeof b.getConnectedFolderJson !== 'function') {
    return {
      connected: false,
      label: '',
      lastScanAt: null,
      cachedFileCount: 0,
      backgroundSyncEnabled: false,
    };
  }
  try {
    return JSON.parse(b.getConnectedFolderJson());
  } catch {
    return {
      connected: false,
      label: '',
      lastScanAt: null,
      cachedFileCount: 0,
      backgroundSyncEnabled: false,
    };
  }
}

export function pickXCTrackFolder() {
  const b = getBridge();
  if (b && typeof b.pickXCTrackFolder === 'function') {
    b.pickXCTrackFolder();
    return true;
  }
  return false;
}

export function scanXCTrackNow() {
  const b = getBridge();
  if (b && typeof b.scanTracklogsNow === 'function') {
    b.scanTracklogsNow();
    return true;
  }
  return false;
}

export function disconnectXCTrackFolder() {
  const b = getBridge();
  if (b && typeof b.disconnectFolder === 'function') {
    b.disconnectFolder();
    return true;
  }
  return false;
}

export function syncAndroidBackgroundConfig({ serverUrl = '', token = '', enabled = false }) {
  const b = getBridge();
  if (b && typeof b.setBackgroundSyncConfig === 'function') {
    try {
      b.setBackgroundSyncConfig(String(serverUrl || ''), String(token || ''), Boolean(enabled));
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
