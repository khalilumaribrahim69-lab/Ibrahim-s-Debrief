/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { uid } from './utils.js';

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

export async function compressImage(file, { maxWidth = 1200, quality = 0.82, type = 'image/jpeg' } = {}) {
  const image = await loadImage(file);
  const scale = image.width > maxWidth ? maxWidth / image.width : 1;
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0B0C0F';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  if (blob) return { blob, width, height, type, name: `${uid('shot')}.jpg` };
  const fallback = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return { blob: fallback || file, width, height, type: fallback ? 'image/png' : (file.type || 'image/jpeg'), name: fallback ? `${uid('shot')}.png` : (file.name || `${uid('shot')}.jpg`) };
}

export async function fileToScreenshot(file) {
  const compressed = await compressImage(file);
  return {
    id: uid('img'),
    name: file.name || compressed.name,
    type: compressed.type,
    width: compressed.width,
    height: compressed.height,
    size: compressed.blob?.size ?? file.size ?? 0,
    blob: compressed.blob,
    createdAt: new Date().toISOString()
  };
}

const activeUrls = new Set();

function isValidBlob(blob) {
  if (typeof Blob === 'undefined' || !(blob instanceof Blob)) return false;
  if (blob.size <= 0) return false;
  const type = String(blob.type || '').toLowerCase();
  return !type || type.startsWith('image/');
}

function isUsableDataUrl(value) {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(v) && v.length > 32;
}

export function hasDisplayableScreenshot(screenshot) {
  if (!screenshot || typeof screenshot !== 'object') return false;
  const blob = screenshot.blob || (typeof Blob !== 'undefined' && screenshot instanceof Blob ? screenshot : null);
  if (isValidBlob(blob)) return true;
  return isUsableDataUrl(screenshot.dataUrl);
}

export function screenshotIssue(screenshot) {
  if (!screenshot) return null;
  if (hasDisplayableScreenshot(screenshot)) return null;
  if (typeof screenshot === 'string') return screenshot.startsWith('blob:') ? 'blob-url' : 'invalid-string';
  if (screenshot && typeof screenshot === 'object') {
    if (typeof screenshot.dataUrl === 'string' && screenshot.dataUrl.startsWith('blob:')) return 'blob-url';
    if (screenshot.dataUrl === '' || screenshot.url === '' || screenshot.src === '') return 'empty';
    if (screenshot.blob && !isValidBlob(screenshot.blob)) return 'invalid-blob';
    if (screenshot.dataUrl && !isUsableDataUrl(screenshot.dataUrl)) return 'invalid-data-url';
    if (!screenshot.blob && !screenshot.dataUrl) return 'missing-data';
  }
  return 'invalid';
}

export function screenshotUrl(screenshot) {
  const blob = screenshot?.blob || (typeof Blob !== 'undefined' && screenshot instanceof Blob ? screenshot : null);
  if (isValidBlob(blob)) {
    const url = URL.createObjectURL(blob);
    activeUrls.add(url);
    return url;
  }
  if (isUsableDataUrl(screenshot?.dataUrl)) return screenshot.dataUrl.trim();
  return null;
}

export function releaseScreenshotUrl(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('blob:') || !activeUrls.delete(url)) return;
  URL.revokeObjectURL(url);
}

export function releaseScreenshotUrls() {
  for (const url of activeUrls) URL.revokeObjectURL(url);
  activeUrls.clear();
}
