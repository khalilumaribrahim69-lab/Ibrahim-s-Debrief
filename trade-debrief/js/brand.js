/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
export const appName = 'Trade Debrief';
export const tag = "Ibrahim's Lab";
export const author = 'Ibrahim Umar';
export const year = 2026;
export const license = 'All rights reserved';
export const version = '1.0.0';
export const buildId = 'td-2026.12.15-1';

let exportSequence = 0;

const markViewBox = '0 0 32 32';
const markRect = 'x="1" y="1" width="30" height="30" rx="8"';
const markPath = 'M10 11h12M16 11v10M11 22l11-11h3';
const markTile = '#E6E9EF';
const markInk = '#0B0D11';

export function copyrightLine() {
  return `${appName} · ${tag} · © ${year} ${author}`;
}

export function licenseLine() {
  return `${copyrightLine()} · ${license}`;
}

export function newExportId(prefix = 'exp') {
  exportSequence += 1;
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${stamp}_${random}_${String(exportSequence).padStart(3, '0')}`;
}

export function exportMeta(exportId, exportedAt = new Date().toISOString()) {
  return { app: appName, tag, author, version, buildId, exportId, exportedAt };
}

export function brandMarkSvg() {
  return `<svg class="brand-mark-svg" viewBox="${markViewBox}" aria-hidden="true" focusable="false">
    <rect class="brand-mark-bg" ${markRect}></rect>
    <path class="brand-mark-line" d="${markPath}"></path>
  </svg>`;
}

export function wordmarkSvg() {
  return `<svg class="brand-wordmark" viewBox="0 0 168 32" role="img" aria-label="${appName}" focusable="false">
    <rect class="brand-mark-bg" ${markRect}></rect>
    <path class="brand-mark-line" d="${markPath}"></path>
    <text class="brand-wordmark-text" x="40" y="21">${appName}</text>
  </svg>`;
}

export function faviconHref() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${markViewBox}"><rect ${markRect} fill="${markTile}"/><path d="${markPath}" fill="none" stroke="${markInk}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function setMeta(attrs, content) {
  let el = document.head.querySelector(`meta[${Object.keys(attrs).map((k) => `${k}="${attrs[k]}"`).join('][')}]`);
  if (!el) {
    el = document.createElement('meta');
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function applyBrandMetadata() {
  document.title = appName;
  setMeta({ name: 'build-id' }, buildId);
  setMeta({ name: 'apple-mobile-web-app-title' }, appName);
  setMeta({ property: 'og:site_name' }, appName);
  setMeta({ property: 'og:title' }, appName);
  setMeta({ property: 'og:description' }, tag);
  setMeta({ name: 'twitter:card' }, 'summary');
  setMeta({ name: 'twitter:title' }, appName);
  setMeta({ name: 'twitter:description' }, tag);

  let icon = document.head.querySelector('link[rel="icon"]');
  if (!icon) {
    icon = document.createElement('link');
    icon.setAttribute('rel', 'icon');
    document.head.appendChild(icon);
  }
  icon.setAttribute('href', faviconHref());

  const brand = document.querySelector('.brand');
  if (brand) brand.innerHTML = wordmarkSvg();
  const splashMark = document.querySelector('.splash-mark');
  if (splashMark) splashMark.innerHTML = brandMarkSvg();
  const splashName = document.querySelector('.splash-name');
  if (splashName) splashName.textContent = appName;
  const footer = document.getElementById('brandFooter');
  if (footer) footer.textContent = copyrightLine();

  const setPrintBranding = () => {
    const root = document.documentElement;
    root.style.setProperty('--brand-print-header', `${appName} · ${tag}`);
    root.style.setProperty('--brand-print-footer', `${copyrightLine()} · export ${newExportId('print')}`);
  };
  setPrintBranding();
  window.addEventListener('beforeprint', setPrintBranding);
}
