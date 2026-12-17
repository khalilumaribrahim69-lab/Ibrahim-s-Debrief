/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { registerRoute, startRouter } from './router.js';
import { initTheme, watchSystemTheme } from './theme.js';
import { initMobileNav } from './ui.js';
import { initAuthSync } from './auth-sync.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderTrades } from './pages/trades.js';
import { renderNewTrade } from './pages/new-trade.js';
import { renderSystems } from './pages/systems.js';
import { renderReview } from './pages/review.js';
import { renderSettings } from './pages/settings.js';
import { renderUnexecutedIdeas } from './pages/unexecuted-ideas.js';
import { getMeta, setMeta, getAllTrades, getSettings, getAccounts, putSettings } from './db.js';
import { fmtDate, isBackupStale } from './utils.js';
import { maybeShowWelcome } from './welcome.js';
import { appName, tag, version, buildId, applyBrandMetadata } from './brand.js';
import { openAbout } from './about.js';

import { reportInlineStorageError, getStorageEstimate, warnIfStorageHigh } from './storage.js';
import { runDevSelfCheck } from './self-check.js';

async function ensurePersistence() {
  try {
    if (!navigator.storage?.persist) return;
    const already = await getMeta('storagePersistRequested');
    if (already) return;
    const persisted = await navigator.storage.persist();
    await setMeta('storagePersistRequested', { at: new Date().toISOString(), persisted });
  } catch {
    // Non-blocking.
  }
}

function registerRoutes() {
  const page = document.getElementById('page');
  registerRoute('/dashboard', (ctx) => renderDashboard(page, ctx));
  registerRoute('/trades', (ctx) => renderTrades(page, ctx));
  registerRoute('/new-trade', (ctx) => renderNewTrade(page, ctx));
  registerRoute('/system', (ctx) => renderSystems(page, ctx));
  registerRoute('/unexecuted-ideas', (ctx) => renderUnexecutedIdeas(page, ctx));
  registerRoute('/review', (ctx) => renderReview(page, ctx));
  registerRoute('/settings', (ctx) => renderSettings(page, ctx));
}

export async function refreshStatusLine() {
  try {
    const [trades, settings, lastBackupAt, lastBackupTradeCount, accounts] = await Promise.all([getAllTrades(), getSettings(), getMeta('lastBackupAt'), getMeta('lastBackupTradeCount'), getAccounts()]);
    const count = trades.length;
    const tradesEl = document.getElementById('statusTrades');
    const backupEl = document.getElementById('statusBackup');
    const themeEl = document.getElementById('statusTheme');
    const accountEl = document.getElementById('statusAccount');
    const active = accounts.find((a) => String(a.id) === String(settings.activeAccountId));
    const stale = isBackupStale({ tradesCount: count, lastBackupAt, lastBackupTradeCount });
    if (tradesEl) tradesEl.textContent = `trades: ${count}`;
    if (backupEl) {
      const label = lastBackupAt ? fmtDate(lastBackupAt).toLowerCase() : 'never';
      backupEl.textContent = stale ? `backup: ${label} (needed)` : `last backup: ${label}`;
      backupEl.classList.toggle('is-warn', stale);
      backupEl.classList.toggle('status-link', stale);
      backupEl.title = stale ? 'backup recommended — open settings' : '';
      backupEl.onclick = stale ? () => { window.location.hash = '#/settings'; } : null;
      backupEl.setAttribute('role', stale ? 'link' : '');
      backupEl.tabIndex = stale ? 0 : -1;
      backupEl.onkeydown = stale ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.location.hash = '#/settings'; } } : null;
    }
    if (themeEl) themeEl.textContent = `theme: ${(settings.theme || document.documentElement.dataset.theme || 'dark').toLowerCase()}`;
    if (accountEl) accountEl.textContent = active ? `account: ${active.name.toLowerCase()} (${(active.currency||'USD').toUpperCase()})` : 'account: all';
  } catch {
    // non-blocking
  }
}

export async function refreshAccountSwitcher() {
  const sels = [document.getElementById('accountSwitcher'), document.getElementById('mobileAccountSwitcher')].filter(Boolean);
  if (!sels.length) return;
  try {
    const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
    const activeId = settings.activeAccountId || '';
    const visible = accounts.filter((a) => !a.archived || String(a.id) === String(activeId));
    const html = `<option value="">all accounts</option>` + visible.map((a) => `<option value="${a.id}" ${String(a.id)===String(activeId)?'selected':''}>${a.name} (${(a.currency||'USD').toUpperCase()})${a.archived?' · archived':''}</option>`).join('');
    sels.forEach((sel) => { sel.innerHTML = html; sel.value = activeId || ''; });
    const mobileLabel = document.getElementById('mobileAccountLabel');
    if (mobileLabel) {
      const active = accounts.find((a) => String(a.id) === String(activeId));
      mobileLabel.textContent = (active ? active.name : 'all').toLowerCase();
    }
  } catch {}
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
  const isPrivateLan = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(window.location.hostname);
  const isLocal = isLocalHost || isPrivateLan;
  if (window.location.protocol !== 'https:' && !isLocal) return;
  if (isLocal) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      if (regs.length && window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith('debrief-')).map((k) => caches.delete(k)));
      }
    } catch {}
    return; // avoid stale-cache surprises during local/LAN development
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

function dismissSplashThen(fn) {
  const splash = document.getElementById('splash');
  if (!splash) { fn(); return; }
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    splash.remove();
    fn();
  };
  splash.addEventListener('animationend', (e) => { if (e.animationName === 'splash-out') finish(); }, { once: true });
  window.setTimeout(finish, 3600);
}

async function init() {
  applyBrandMetadata();
  console.log(`${appName} · ${tag} · v${version} · ${buildId}`);
  await initTheme();
  reportInlineStorageError();
  void getStorageEstimate().then(warnIfStorageHigh);
  watchSystemTheme();
  registerRoutes();
  initMobileNav();
  void initAuthSync();
  startRouter();
  ensurePersistence();
  registerServiceWorker();
  await refreshAccountSwitcher();
  await refreshStatusLine();
  void runDevSelfCheck();
  dismissSplashThen(() => { maybeShowWelcome().catch(() => {}); });
  const brandFooter = document.getElementById('brandFooter');
  if (brandFooter) brandFooter.addEventListener('click', openAbout);
  const onAccountChange = async (value) => {
    try {
      await putSettings({ activeAccountId: value || null });
      await refreshAccountSwitcher();
      await refreshStatusLine();
      window.dispatchEvent(new CustomEvent('debrief:account-changed', { detail: { accountId: value || '' } }));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch {}
  };
  const switcher = document.getElementById('accountSwitcher');
  if (switcher) switcher.addEventListener('change', () => onAccountChange(switcher.value));
  const mobileSwitcher = document.getElementById('mobileAccountSwitcher');
  if (mobileSwitcher) mobileSwitcher.addEventListener('change', () => onAccountChange(mobileSwitcher.value));
  window.addEventListener('hashchange', () => { refreshStatusLine().catch(console.error); refreshAccountSwitcher().catch(console.error); });
  window.addEventListener('debrief:data-changed', () => { refreshStatusLine().catch(console.error); refreshAccountSwitcher().catch(console.error); });
  window.addEventListener('debrief:profile-changed', () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
}

window.addEventListener('error', (e) => {
  console.error('[app] uncaught error:', e.error || e.message || e);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[app] unhandled rejection:', e.reason || e);
});

init().catch((err) => {
  const page = document.getElementById('page');
  if (page) page.innerHTML = `<div class="card card-pad"><div class="card-title">Unable to load journal</div><p class="card-meta" style="margin-top:8px">${String(err?.message || err)}</p><p class="card-meta" style="margin-top:8px">Run the local server from the trade-debrief folder: <span class="mono">node serve.mjs</span> then open http://127.0.0.1:8765/</p></div>`;
  console.error(err);
});
