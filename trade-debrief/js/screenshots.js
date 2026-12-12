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

export async function compressImage(file, { maxWidth = 1600, quality = 0.85, type = 'image/webp' } = {}) {
  const image = await loadImage(file);
  const scale = image.width > maxWidth ? maxWidth / image.width : 1;
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) {
    // Fallback for browsers without WebP toBlob support; flatten alpha onto bg for JPEG.
    const canvas2 = document.createElement('canvas');
    canvas2.width = width;
    canvas2.height = height;
    const ctx2 = canvas2.getContext('2d');
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0B0C0F';
    ctx2.fillStyle = bg;
    ctx2.fillRect(0, 0, width, height);
    ctx2.drawImage(canvas, 0, 0);
    const fallback = await new Promise((resolve) => canvas2.toBlob(resolve, 'image/jpeg', quality));
    return { blob: fallback || file, width, height, type: fallback ? 'image/jpeg' : file.type, name: `${uid('shot')}.jpg` };
  }
  return { blob, width, height, type, name: `${uid('shot')}.webp` };
}

export async function fileToScreenshot(file) {
  const compressed = await compressImage(file);
  return {
    id: uid('img'),
    name: file.name || compressed.name,
    type: compressed.type,
    width: compressed.width,
    height: compressed.height,
    size: compressed.blob.size,
    blob: compressed.blob,
    createdAt: new Date().toISOString()
  };
}

export function screenshotUrl(screenshot) {
  if (!screenshot?.blob) return null;
  return URL.createObjectURL(screenshot.blob);
}
