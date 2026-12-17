/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { escapeHtml } from './utils.js';
import { releaseScreenshotUrls } from './screenshots.js';

export function toast(message, { error = false, timeout = 2600 } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) { console[error ? 'error' : 'log']('[toast]', message); return; }
  const el = document.createElement('div');
  el.className = `toast${error ? ' is-error' : ''}`;
  el.textContent = String(message ?? '').toLowerCase();
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-visible'));
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    window.setTimeout(() => el.remove(), 180);
  }, timeout);
}

const revealedRoutes = new Set();

export function renderPage(container, html, { revealKey = '' } = {}) {
  if (!container) return;
  releaseScreenshotUrls();
  container.innerHTML = html;
  const items = [...container.querySelectorAll('[data-reveal]')];
  let reduce = false;
  try { reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch {}
  const shouldReveal = revealKey && !revealedRoutes.has(revealKey) && !reduce;
  items.forEach((el, index) => {
    if (!shouldReveal) { el.classList.add('is-visible'); return; }
    el.classList.add('reveal');
    window.setTimeout(() => el.classList.add('is-visible'), index * 40);
  });
  if (revealKey && shouldReveal) revealedRoutes.add(revealKey);
}

export function setActiveNav(route) {
  document.querySelectorAll('[data-route]').forEach((link) => {
    const active = link.getAttribute('data-route') === route;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

export function initMobileNav() {
  const toggle = document.getElementById('menuToggle');
  const closeBtn = document.getElementById('menuClose');
  const overlay = document.getElementById('navDrawerOverlay');
  const drawer = document.getElementById('navDrawer');
  if (!toggle || !overlay || !drawer) return;
  const setOpen = (open) => {
    overlay.classList.toggle('is-open', open);
    overlay.setAttribute('aria-hidden', open ? 'false' : 'true');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('nav-open', open);
    if (open) (drawer.querySelector('[data-route].is-active') || drawer.querySelector('[data-route]') || closeBtn)?.focus?.({ preventScroll: true });
  };
  toggle.addEventListener('click', () => setOpen(!overlay.classList.contains('is-open')));
  closeBtn?.addEventListener('click', () => setOpen(false));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) setOpen(false); });
  drawer.addEventListener('click', (e) => { if (e.target.closest('[data-route]')) setOpen(false); });
  window.addEventListener('hashchange', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  const cal = document.getElementById('mobileCalendarBtn');
  cal?.addEventListener('click', () => {
    if (window.location.hash !== '#/dashboard') window.location.hash = '#/dashboard';
    window.setTimeout(() => document.getElementById('dashboardCalendar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  });
  const acctBtn = document.getElementById('mobileAccountBtn');
  acctBtn?.addEventListener('click', () => {
    setOpen(true);
    window.setTimeout(() => document.getElementById('mobileAccountSwitcher')?.focus?.(), 80);
  });
  window.__closeMobileNav = () => setOpen(false);
}

export function openDrawer({ title, subtitle = '', content = '', onClose = null }) {
  closeDrawer();
  const overlay = document.createElement('div');
  overlay.className = 'drawer-overlay';
  overlay.innerHTML = `
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="drawer-header">
        <div>
          <h2 class="drawer-title">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="drawer-sub">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-drawer-close>Close</button>
      </div>
      <div class="drawer-body">${content}</div>
    </aside>`;
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-open'));
  const close = () => {
    if (overlay.dataset.closing) return;
    overlay.dataset.closing = '1';
    try { onClose?.(); } catch {}
    overlay.classList.remove('is-open');
    overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
    document.removeEventListener('keydown', onKey);
  };
  overlay.closeDrawer = close;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-drawer-close]')) close();
  });
  document.addEventListener('keydown', onKey);
  return { close, root: overlay };
}

export function closeDrawer() {
  const existing = document.querySelector('.drawer-overlay');
  if (!existing) return;
  if (typeof existing.closeDrawer === 'function') existing.closeDrawer();
  else existing.remove();
}

export function confirmInline(container, { message, confirmLabel = 'confirm', cancelLabel = 'cancel', onConfirm }) {
  container.innerHTML = `
    <div class="inline-confirm is-open">
      <p>${escapeHtml(message)}</p>
      <div class="row">
        <button type="button" class="btn btn-danger btn-sm" data-confirm>${escapeHtml(confirmLabel)}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-cancel>${escapeHtml(cancelLabel)}</button>
      </div>
    </div>`;
  const close = () => { container.innerHTML = ''; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  container.querySelector('[data-cancel]').addEventListener('click', close);
  container.querySelector('[data-confirm]').addEventListener('click', async () => {
    const btn = container.querySelector('[data-confirm]');
    btn.disabled = true;
    await onConfirm();
    close();
  });
  document.addEventListener('keydown', onKey);
  container.querySelector('[data-cancel]').focus();
}

export function formatTagList(tags, cls = '') {
  const list = (tags || []).filter(Boolean);
  if (!list.length) return '<span class="tertiary">—</span>';
  return list.map((tag) => `<span class="tag ${cls}">${escapeHtml(tag)}</span>`).join('');
}

export function openImageOverlay({ url, title = 'screenshot', onClose } = {}) {
  if (!url) return { close() {} };
  const overlay = document.createElement('div');
  overlay.className = 'image-overlay';
  overlay.innerHTML = `
    <div class="image-overlay-bar">
      <div class="image-overlay-title">${escapeHtml(title)}</div>
      <button type="button" class="btn btn-ghost btn-sm" data-image-close>close</button>
    </div>
    <div class="image-overlay-body" data-image-close>
      <img class="image-overlay-img" src="${escapeHtml(url)}" alt="">
    </div>`;
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-open'));
  const close = () => {
    if (overlay.dataset.closing) return;
    overlay.dataset.closing = '1';
    overlay.classList.remove('is-open');
    overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
    window.removeEventListener('keydown', onKey);
    if (typeof onClose === 'function') onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  overlay.addEventListener('click', (e) => {
    if (e.target.closest('[data-image-close]') && !e.target.closest('.image-overlay-img')) close();
  });
  window.addEventListener('keydown', onKey);
  const img = overlay.querySelector('img');
  if (img) img.addEventListener('error', () => {
    const body = overlay.querySelector('.image-overlay-body');
    if (body) body.innerHTML = '<div class="screenshot-empty">image could not be loaded.</div>';
  });
  return { close, root: overlay };
}

export function bindScreenshotFallbacks(root, { onMissing } = {}) {
  if (!root) return;
  root.querySelectorAll('img[data-shot-fallback]').forEach((img) => {
    if (img.dataset.fallbackBound) return;
    img.dataset.fallbackBound = '1';
    const fail = () => {
      if (img.dataset.fallbackDone) return;
      img.dataset.fallbackDone = '1';
      const tradeId = img.dataset.tradeId || '';
      const side = img.dataset.shotSide || '';
      console.warn('[screenshot] failed to render', { tradeId, side, src: img.getAttribute('src') || '' });
      const box = img.closest('.screenshot-box, .open-pos-thumb');
      if (box) {
        const link = tradeId ? `<a class="btn btn-ghost btn-sm" href="#/new-trade?id=${encodeURIComponent(tradeId)}">add screenshot</a>` : '';
        box.classList.add('is-missing');
        box.removeAttribute('data-shot-url');
        box.setAttribute('aria-label', 'missing screenshot');
        box.innerHTML = `<div class="screenshot-empty"><span>missing screenshot</span>${link ? `<div style="margin-top:8px">${link}</div>` : ''}</div>`;
      }
      if (typeof onMissing === 'function') onMissing({ tradeId, side });
    };
    img.addEventListener('error', fail, { once: true });
    const immediateSrc = img.getAttribute('src');
    if (immediateSrc && img.complete && img.naturalWidth === 0 && (img.currentSrc || img.src)) fail();
  });
}
