/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { setActiveNav } from './ui.js';

const routes = new Map();
let current = null;

export function registerRoute(path, render) {
  routes.set(path, render);
}

function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/dashboard';
  const [pathPart, queryPart] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const params = new URLSearchParams(queryPart || '');
  return { path, params };
}

export async function navigate(path) {
  const normalized = path.startsWith('#') ? path : `#${path}`;
  if (window.location.hash === normalized) {
    await renderCurrent();
    return;
  }
  window.location.hash = normalized;
}

function showRouteError(err) {
  console.error('[router] render failed:', err);
  const page = document.getElementById('page');
  if (page) {
    const msg = String(err && (err.message || err) || 'unknown error').replace(/[<>&]/g, (c) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));
    page.innerHTML = `<div class="card card-pad"><div class="card-title">page error</div><p class="card-meta" style="margin-top:8px">${msg}</p><p class="card-meta" style="margin-top:8px">try reload, or open settings and export a backup first.</p></div>`;
  }
}

export async function renderCurrent() {
  const { path, params } = parseHash();
  const route = routes.get(path) ? path : '/dashboard';
  current = route;
  setActiveNav(route.replace('/', ''));
  const render = routes.get(route);
  if (typeof render !== 'function') {
    showRouteError(new Error(`missing route: ${route}`));
    return;
  }
  try {
    await render({ params, path: route });
  } catch (err) {
    showRouteError(err);
  }
}

export function startRouter() {
  window.addEventListener('hashchange', () => { void renderCurrent(); });
  if (!window.location.hash) {
    window.location.hash = '#/dashboard';
    return;
  }
  void renderCurrent();
}

export function getCurrentRoute() {
  return current;
}
