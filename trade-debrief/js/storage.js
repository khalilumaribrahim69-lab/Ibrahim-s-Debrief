/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
const QUOTA_WARN_RATIO = 0.8;
const QUOTA_RESET_RATIO = 0.75;

let warnedLocalStorage = false;
let warnedQuota = false;

async function notify(message) {
  try {
    const { toast } = await import('./ui.js');
    toast(message, { error: true, timeout: 4200 });
  } catch (err) {
    console.error('[storage]', message, err);
  }
}

export function localGet(key) {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    if (!warnedLocalStorage) {
      warnedLocalStorage = true;
      console.error('[storage] localStorage read failed:', err);
      void notify('local storage unavailable; appearance may not persist.');
    }
    return null;
  }
}

export function localSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (!warnedLocalStorage) {
      warnedLocalStorage = true;
      console.error('[storage] localStorage write failed:', err);
      void notify('local storage unavailable; appearance may not persist.');
    }
    return false;
  }
}

export function reportInlineStorageError() {
  try {
    if (!window.__debriefLocalStorageError) return;
    delete window.__debriefLocalStorageError;
    warnedLocalStorage = true;
    void notify('local storage unavailable; appearance may not persist.');
  } catch {}
}

export async function getStorageEstimate() {
  if (!navigator.storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    const used = Number(usage) || 0;
    const total = Number(quota) || 0;
    const ratio = total > 0 ? used / total : 0;
    return { usage: used, quota: total, ratio, percent: total > 0 ? Math.round(ratio * 100) : 0 };
  } catch (err) {
    console.error('[storage] estimate failed:', err);
    return null;
  }
}

export function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return 'unavailable';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unit]}`;
}

export async function warnIfStorageHigh(estimate) {
  if (!estimate || !Number.isFinite(estimate.ratio)) return;
  if (estimate.ratio < QUOTA_RESET_RATIO) warnedQuota = false;
  if (estimate.ratio >= QUOTA_WARN_RATIO && !warnedQuota) {
    warnedQuota = true;
    void notify('storage is over 80 percent full. export a backup and free space.');
  }
}
