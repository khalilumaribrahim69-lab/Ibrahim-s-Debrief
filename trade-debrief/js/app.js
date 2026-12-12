import { registerRoute, startRouter } from './router.js';
import { initTheme, watchSystemTheme } from './theme.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderTrades } from './pages/trades.js';
import { renderNewTrade } from './pages/new-trade.js';
import { renderReview } from './pages/review.js';
import { renderSettings } from './pages/settings.js';
import { getMeta, setMeta, getAllTrades, getSettings, getAccounts, putSettings } from './db.js';
import { fmtDate } from './utils.js';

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
  registerRoute('/review', (ctx) => renderReview(page, ctx));
  registerRoute('/settings', (ctx) => renderSettings(page, ctx));
}

export async function refreshStatusLine() {
  try {
    const [trades, settings, lastBackupAt, accounts] = await Promise.all([getAllTrades(), getSettings(), getMeta('lastBackupAt'), getAccounts()]);
    const count = trades.length;
    const tradesEl = document.getElementById('statusTrades');
    const backupEl = document.getElementById('statusBackup');
    const themeEl = document.getElementById('statusTheme');
    const accountEl = document.getElementById('statusAccount');
    const active = accounts.find((a) => String(a.id) === String(settings.activeAccountId));
    if (tradesEl) tradesEl.textContent = `trades: ${count}`;
    if (backupEl) backupEl.textContent = `last backup: ${lastBackupAt ? fmtDate(lastBackupAt).toLowerCase() : 'never'}`;
    if (themeEl) themeEl.textContent = `theme: ${(settings.theme || document.documentElement.dataset.theme || 'dark').toLowerCase()}`;
    if (accountEl) accountEl.textContent = active ? `account: ${active.name.toLowerCase()} (${(active.currency||'USD').toUpperCase()})` : 'account: all';
  } catch {
    // non-blocking
  }
}

export async function refreshAccountSwitcher() {
  const sel = document.getElementById('accountSwitcher');
  if (!sel) return;
  try {
    const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
    const activeId = settings.activeAccountId || '';
    const visible = accounts.filter((a) => !a.archived || String(a.id) === String(activeId));
    sel.innerHTML = `<option value="">all accounts</option>` + visible.map((a) => `<option value="${a.id}" ${String(a.id)===String(activeId)?'selected':''}>${a.name} (${(a.currency||'USD').toUpperCase()})${a.archived?' · archived':''}</option>`).join('');
  } catch {}
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

async function init() {
  await initTheme();
  watchSystemTheme();
  registerRoutes();
  startRouter();
  ensurePersistence();
  registerServiceWorker();
  await refreshAccountSwitcher();
  await refreshStatusLine();
  const switcher = document.getElementById('accountSwitcher');
  if (switcher) switcher.addEventListener('change', async () => {
    try {
      await putSettings({ activeAccountId: switcher.value || null });
      await refreshStatusLine();
      window.dispatchEvent(new CustomEvent('debrief:account-changed', { detail: { accountId: switcher.value || '' } }));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (err) {
      console.error('[app] account switch failed:', err);
    }
  });
  window.addEventListener('hashchange', () => { refreshStatusLine().catch(console.error); refreshAccountSwitcher().catch(console.error); });
  window.addEventListener('debrief:data-changed', () => { refreshStatusLine().catch(console.error); refreshAccountSwitcher().catch(console.error); });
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
