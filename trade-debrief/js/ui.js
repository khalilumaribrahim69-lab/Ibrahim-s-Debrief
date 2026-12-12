import { escapeHtml } from './utils.js';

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

export function openDrawer({ title, subtitle = '', content = '' }) {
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
    overlay.classList.remove('is-open');
    overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-drawer-close]')) close();
  });
  document.addEventListener('keydown', onKey);
  return { close, root: overlay };
}

export function closeDrawer() {
  const existing = document.querySelector('.drawer-overlay');
  if (existing) existing.remove();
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
