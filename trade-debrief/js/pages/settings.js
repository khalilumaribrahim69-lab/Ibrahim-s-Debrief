/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getSettings, setSetting, putSettings, getRules, saveRules, getTags, saveTagList, getAllTrades, clearTrades, getAccounts, putAccount, getTransactions, putTransaction, deleteTransaction, getRates, putRate, getMeta } from '../db.js';
import { isTradeClosed, accountStats } from '../calc.js';
import { ISO_CURRENCIES, fetchRatesForPairs, rateKey, normalizeCurrency } from '../rates.js';
import { renderPage, toast, confirmInline } from '../ui.js';
import { escapeHtml, uid, fmtMoneyCurrency, localDayKey, todayISO, fmtDate, isBackupStale } from '../utils.js';
import { applyTheme } from '../theme.js';
import { exportJSON, importJSONFile, exportTradesCSV } from '../backup.js';
import { detectLegacyData, importLegacyData, markLegacyImportDone } from '../migrate-legacy.js';
import { syncDealsJson } from '../import/sync.js';
import { appName } from '../brand.js';
import { openAbout } from '../about.js';
import { getStorageEstimate, formatBytes, warnIfStorageHigh } from '../storage.js';

function settingsRow(label, desc, controlHtml) {
  return `<div class="settings-row">
    <div>
      <div class="settings-label">${escapeHtml(label)}</div>
      ${desc ? `<div class="settings-desc">${escapeHtml(desc)}</div>` : ''}
    </div>
    <div class="settings-control">${controlHtml}</div>
  </div>`;
}

function listEditor(items, type) {
  return `<div class="stack" id="${type}List">
    ${(items || []).map((item, index) => `
      <div class="row" style="gap:8px;align-items:center" data-${type}-row="${escapeHtml(item.id || String(index))}">
        ${type === 'rule' ? `<input type="checkbox" data-rule-active="${escapeHtml(item.id)}" ${item.active !== false ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent);flex:0 0 auto">` : ''}
        <input class="input" data-${type}-label="${escapeHtml(item.id || String(index))}" value="${escapeHtml(item.label || item)}" style="flex:1">
        <button type="button" class="btn btn-ghost btn-sm" data-${type}-del="${escapeHtml(item.id || String(index))}">remove</button>
      </div>`).join('')}
  </div>`;
}

function currencyOptions(selected) {
  const sel = String(selected || 'USD').toUpperCase();
  const codes = [...new Set([sel, ...ISO_CURRENCIES])];
  return codes.map((c) => `<option value="${escapeHtml(c)}" ${c === sel ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
}
function currencyDatalist(id='currencyList') {
  return `<datalist id="${id}">${ISO_CURRENCIES.map(c=>`<option value="${c}"></option>`).join('')}</datalist>`;
}

export async function renderSettings(container) {
  const [settings, rules, tags, trades, legacy, accounts, transactions, rates, lastBackupAt, lastBackupTradeCount, storageEstimate] = await Promise.all([
    getSettings(), getRules(), getTags(), getAllTrades(), detectLegacyData(), getAccounts(), getTransactions(), getRates(), getMeta('lastBackupAt'), getMeta('lastBackupTradeCount'), getStorageEstimate()
  ]);
  void warnIfStorageHigh(storageEstimate);
  const backupStale = isBackupStale({ tradesCount: trades.length, lastBackupAt, lastBackupTradeCount });
  let localRules = rules.slice();
  let setups = (tags.setups || []).slice();
  let mistakes = (tags.mistakes || []).slice();
  let emotions = (tags.emotions || []).slice();
  let localAccounts = accounts.slice();
  const baseCurrency = String(settings.baseCurrency || 'GBP').toUpperCase();

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Settings">~/settings</h1>
        <p class="page-subtitle">accounts, preferences, data, and imports.</p>
      </div>
    </div>

    <section class="card card-pad" data-reveal>
      <div class="card-header"><div><h2 class="card-title">about</h2><p class="card-meta">${escapeHtml(appName)} — local-only trading journal.</p></div><button type="button" class="btn btn-ghost btn-sm" id="openAbout">details</button></div>
      <div class="field-hint">Data is stored locally in this browser (IndexedDB). Export JSON backups to move or protect data.</div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">preferences</h2><p class="card-meta">applied immediately.</p></div></div>
      ${settingsRow('display name', 'shown as your welcome greeting on the dashboard. leave empty to use a generic welcome.', `<input class="input" id="displayName" maxlength="32" value="${escapeHtml(settings.displayName || '')}" placeholder="e.g. ibrahim">`)}
      ${settingsRow('theme', 'choose system, dark, or light appearance.', `
        <select class="select" id="themeSelect">
          <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>system</option>
          <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>dark</option>
          <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>light</option>
        </select>`)}
      ${settingsRow('base currency', 'used for combined all-accounts figures. changing this recomputes converted figures only; stored trades stay native.', `
        <select class="select" id="baseCurrency">${currencyOptions(baseCurrency)}</select>`)}
      ${settingsRow('default pair', 'used when creating a new trade.', `<select class="select input-mono" id="defaultPair">${['BTCUSD','XAUUSD','XAGUSD'].map((p)=>`<option value="${p}" ${String(settings.defaultPair||'XAUUSD').toUpperCase()===p?'selected':''}>${p}</option>`).join('')}</select><div class="field-hint">contract sizes: BTCUSD=1, XAUUSD=100, XAGUSD=5000</div>`)}
      ${settingsRow('default lot size', 'used when creating a new trade.', `<input class="input input-mono" id="defaultLotSize" type="number" step="0.01" min="0" value="${escapeHtml(settings.defaultLotSize ?? 0.1)}">`)}
      ${settingsRow('broker server offset (hours)', 'used for mt5 report timestamps and session auto-detection. example: gmt+2 = 2, gmt+3 = 3.', `<input class="input input-mono" id="brokerOffsetHours" type="number" step="0.5" value="${escapeHtml(settings.brokerOffsetHours ?? 0)}">`)}
      <div class="form-actions" style="padding-top:16px;margin-top:8px"><button type="button" class="btn" id="savePrefs">save preferences</button></div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">accounts</h2><p class="card-meta">set starting balance manually; current balance and risk are calculated from closed P&L and cashflows.</p></div></div>
      <div class="stack" id="accountsList">
        ${localAccounts.length ? localAccounts.map((a) => {
          const acctTrades = trades.filter((t) => String(t.accountId || '') === String(a.id));
          const closedCount = acctTrades.filter(isTradeClosed).length;
          const hasTrades = acctTrades.length > 0;
          const stats = accountStats({ account: a, trades, transactions, rates, baseCurrency });
          const cur = stats.currentBalanceNative;
          const fmt = (n) => fmtMoneyCurrency(n, a.currency || 'USD', { prefix: '' });
          const riskAmt = (Number.isFinite(cur) && Number.isFinite(Number(a.riskPerTradePct))) ? Math.round(cur * (Number(a.riskPerTradePct) / 100) * 100) / 100 : null;
          return `
          <div class="settings-row" data-account-row="${escapeHtml(a.id)}" style="align-items:flex-start;flex-direction:column;gap:10px">
            <div style="width:100%;display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
              <div style="flex:1;min-width:0">
                <div class="form-grid" style="grid-template-columns:repeat(5,minmax(0,1fr));gap:12px">
                  <div class="field"><label class="field-label">account name</label><input class="input" data-account-name="${escapeHtml(a.id)}" value="${escapeHtml(a.name || '')}" placeholder="e.g. Exness main"></div>
                  <div class="field"><label class="field-label">currency</label><select class="select" data-account-currency="${escapeHtml(a.id)}" data-orig-currency="${escapeHtml(a.currency || 'USD')}">${currencyOptions(a.currency || 'USD')}</select></div>
                  <div class="field"><label class="field-label">starting balance</label><input class="input input-mono" data-account-start="${escapeHtml(a.id)}" type="number" step="any" value="${escapeHtml(a.startingBalance ?? '')}" placeholder="0"></div>
                  <div class="field"><label class="field-label">risk per trade (%)</label><input class="input input-mono" data-account-risk="${escapeHtml(a.id)}" type="number" step="any" min="0" value="${escapeHtml(a.riskPerTradePct ?? 1)}" placeholder="1"></div>
                  <div class="field"><label class="field-label">max daily loss (%)</label><input class="input input-mono" data-account-maxloss="${escapeHtml(a.id)}" type="number" step="any" min="0" value="${escapeHtml(a.maxDailyLossPct ?? '')}" placeholder="optional"></div>
                </div>
                <div class="field-hint" style="margin-top:8px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
                  ${settings.activeAccountId === a.id ? '<span class="pill">active</span>' : `<button type="button" class="btn btn-ghost btn-sm" data-account-active="${escapeHtml(a.id)}">set active</button>`}
                  ${a.archived ? '<span class="pill pill-warn">archived</span>' : ''}
                  <span class="muted">current ${Number.isFinite(cur) ? escapeHtml(fmt(cur)) : 'n/a'}</span>
                  <span class="${stats.realizedNative > 0 ? 'value-positive' : stats.realizedNative < 0 ? 'value-negative' : 'muted'}">realized ${escapeHtml(fmt(stats.realizedNative))}</span>
                  <span class="muted">${riskAmt !== null ? `risk/trade ${escapeHtml(fmt(riskAmt))} (${escapeHtml(String(a.riskPerTradePct ?? 1))}%)` : 'risk/trade n/a'}</span>
                  <span class="muted">${closedCount} closed / ${acctTrades.length} trades</span>
                </div>
                <div id="acctWarn_${escapeHtml(a.id)}"></div>
                <div id="acctTx_${escapeHtml(a.id)}"></div>
              </div>
              <div style="padding-bottom:2px;display:flex;gap:8px;flex-direction:column">
                <button type="button" class="btn btn-ghost btn-sm" data-account-archive="${escapeHtml(a.id)}">${a.archived ? 'unarchive' : 'archive'}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-account-tx="${escapeHtml(a.id)}">cashflows</button>
                <button type="button" class="btn btn-ghost btn-sm" data-account-del="${escapeHtml(a.id)}">remove</button>
              </div>
            </div>
          </div>`;
        }).join('') : `<div class="muted" id="noAccounts">no accounts yet. add one below.</div>`}
      </div>
      <div class="form-section" style="margin-top:16px;padding-top:16px">
        <div class="field-label" style="margin-bottom:8px">add account</div>
        <div class="form-grid" style="grid-template-columns:repeat(5,minmax(0,1fr));gap:12px">
          <div class="field"><input class="input" id="newAccountName" placeholder="account name"></div>
          <div class="field"><select class="select" id="newAccountCurrency">${currencyOptions('USD')}</select></div>
          <div class="field"><input class="input input-mono" id="newAccountStart" type="number" step="any" placeholder="starting balance"></div>
          <div class="field"><input class="input input-mono" id="newAccountRisk" type="number" step="any" min="0" value="1" placeholder="risk %"></div>
          <div class="field"><input class="input input-mono" id="newAccountMaxLoss" type="number" step="any" min="0" placeholder="max daily loss %"></div>
        </div>
        <div class="row" style="margin-top:12px;gap:8px">
          <button type="button" class="btn btn-sm" id="addAccountBtn">add account</button>
          <button type="button" class="btn btn-ghost btn-sm" id="saveAccountsBtn">save accounts</button>
        </div>
      </div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header">
        <div><h2 class="card-title">exchange rates</h2><p class="card-meta">used for combined base-currency figures. rates are fetched only when you press update. currency codes and dates only are sent.</p></div>
        <div class="row" style="gap:8px">
          <button type="button" class="btn btn-sm" id="updateRatesBtn">update rates</button>
        </div>
      </div>
      <div class="field-hint" id="ratesStatus">last update: ${settings.ratesLastUpdatedAt ? escapeHtml(String(settings.ratesLastUpdatedAt).slice(0, 10)) : 'never'} · base: ${escapeHtml(baseCurrency)} · manual rates take priority over fetched rates for the same date and pair.</div>
      <div class="table-wrap" style="margin-top:12px">
        <table class="table">
          <thead><tr><th>date</th><th>from</th><th>to</th><th class="num">rate</th><th>source</th><th>note</th></tr></thead>
          <tbody id="ratesBody">
            ${rates.length ? rates.slice(0, 50).map((r) => `
              <tr>
                <td class="num">${escapeHtml(r.date || '')}</td>
                <td>${escapeHtml(r.from || '')}</td>
                <td>${escapeHtml(r.to || '')}</td>
                <td class="num">${escapeHtml(Number(r.rate).toFixed(6))}</td>
                <td>${escapeHtml(r.source || '')}</td>
                <td class="muted">${r.carriedForwardFrom ? `carried from ${escapeHtml(r.carriedForwardFrom)}` : ''}</td>
              </tr>`).join('') : `<tr class="empty-row"><td colspan="6">no rates stored yet.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="form-section" style="margin-top:16px;padding-top:16px">
        <div class="field-label" style="margin-bottom:8px">add / override manual rate</div>
        <div class="form-grid" style="grid-template-columns:repeat(5,minmax(0,1fr));gap:12px">
          <div class="field"><label class="field-label">date</label><input class="input input-mono" id="rateDate" type="date" value="${escapeHtml(todayISO())}"></div>
          <div class="field"><label class="field-label">from</label><select class="select" id="rateFrom">${currencyOptions('EUR')}</select></div>
          <div class="field"><label class="field-label">to</label><select class="select" id="rateTo">${currencyOptions(baseCurrency)}</select></div>
          <div class="field"><label class="field-label">rate</label><input class="input input-mono" id="rateValue" type="number" step="any" min="0" placeholder="1.2345"></div>
          <div class="field" style="align-self:end"><button type="button" class="btn btn-sm" id="saveRateBtn">save rate</button></div>
        </div>
      </div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">data</h2><p class="card-meta">export regularly. json is the backup source of truth.</p></div></div>
      ${settingsRow('storage used', 'estimated local storage for this browser and origin.', `
        <div class="settings-desc">
          ${storageEstimate ? `${escapeHtml(formatBytes(storageEstimate.usage))} / ${escapeHtml(formatBytes(storageEstimate.quota))} · ${storageEstimate.percent}%` : 'unavailable'}
          ${storageEstimate && storageEstimate.ratio >= 0.8 ? '<span class="pill pill-warn">nearly full</span>' : ''}
        </div>`)}
      ${settingsRow('last backup', `json backups include settings and trading data.${backupStale ? ' backup recommended.' : ''}`, `
        <div class="settings-desc">
          ${lastBackupAt ? fmtDate(lastBackupAt) : 'never'}${Number.isFinite(Number(lastBackupTradeCount)) ? ` · ${Number(lastBackupTradeCount)} trade${Number(lastBackupTradeCount) === 1 ? '' : 's'} at backup` : ''}
          ${backupStale ? '<span class="pill pill-warn">backup recommended</span>' : ''}
        </div>`)}
      ${settingsRow('export json', 'includes trades, rules, tags, settings, accounts, transactions, and rates. screenshots can be included or omitted.', `
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn btn-sm" id="exportJson">export with images</button>
          <button type="button" class="btn btn-ghost btn-sm" id="exportJsonNoImages">export without images</button>
        </div>`)}
      ${settingsRow('import json backup', 'merges imported data into this journal. use this to move data between devices/origins.', `
        <label class="btn btn-sm" style="position:relative;overflow:hidden">choose json file<input type="file" id="importJson" accept=".json,application/json" style="position:absolute;inset:0;opacity:0"></label>`)}
      ${settingsRow('export trades csv', 'spreadsheet-friendly trade export.', `<button type="button" class="btn btn-ghost btn-sm" id="exportCsv">export csv</button>`)}
      ${settingsRow('clear data', 'removes all trades from this browser. rules and settings remain.', `
        <div>
          <button type="button" class="btn btn-sm" id="clearDataBtn">clear trades</button>
          <div id="clearConfirm"></div>
        </div>`)}
      <div class="field-hint" style="margin-top:16px">note: github pages and localhost are different origins with separate local databases. use json export/import to move data.</div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">imports and sync</h2><p class="card-meta">mt5/exness/vantage history import and optional deals.json sync hook.</p></div></div>
      ${settingsRow('mt5 / broker history import', 'import a closed-deals report (.csv, .xml, .html). net pnl uses profit + swap + commission. duplicates are skipped by ticket.', `
        <label class="btn btn-sm" style="position:relative;overflow:hidden">import report<input type="file" id="importMt5" accept=".csv,.xml,.txt,.html,.htm" style="position:absolute;inset:0;opacity:0"></label>`)}
      ${settingsRow('legacy localstorage import', legacy.available ? 'found data from the old trading-journal.html on this same origin. import it once into indexeddb.' : 'no legacy localstorage data found on this origin. if the old file was opened from a different path/origin, export from the old file and import here.', `
        <div class="row" style="justify-content:flex-end">
          ${legacy.available ? `<button type="button" class="btn btn-sm" id="importLegacy">import legacy data</button>` : `<button type="button" class="btn btn-ghost btn-sm" id="markLegacy">mark as checked</button>`}
        </div>`)}
      ${settingsRow('deals.json sync hook', 'optional. fetches ./deals.json (or a url you provide) and imports new deals. use with a local bridge/server; isolated from core app.', `
        <div class="stack" style="gap:8px">
          <input class="input input-mono" id="syncUrl" value="./deals.json" placeholder="./deals.json">
          <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-sm" id="syncNow">sync now</button></div>
        </div>`)}
      <div class="field-hint" id="syncStatus" style="margin-top:8px"></div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">pre-trade rules</h2><p class="card-meta">active rules appear in the new trade checklist. unchecked active rules are saved as violations.</p></div></div>
      ${listEditor(localRules, 'rule')}
      <div class="row" style="margin-top:16px;max-width:520px">
        <input class="input" id="newRule" placeholder="add a rule">
        <button type="button" class="btn btn-sm" id="addRule">add rule</button>
      </div>
      <div class="form-actions" style="padding-top:16px;margin-top:16px"><button type="button" class="btn" id="saveRules">save rules</button></div>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">setups and tags</h2><p class="card-meta">used in new trade and filters.</p></div></div>
      <div class="grid-2">
        <div>
          <div class="field-label" style="margin-bottom:8px">setups</div>
          <div class="stack" id="setupList">${setups.map((s, i) => `<div class="row" style="gap:8px"><input class="input" data-setup-label="${i}" value="${escapeHtml(s)}"><button type="button" class="btn btn-ghost btn-sm" data-setup-del="${i}">remove</button></div>`).join('')}</div>
          <div class="row" style="margin-top:12px"><input class="input" id="newSetup" placeholder="add setup"><button type="button" class="btn btn-ghost btn-sm" id="addSetup">add</button></div>
        </div>
        <div>
          <div class="field-label" style="margin-bottom:8px">mistake tags</div>
          <div class="stack" id="mistakeList">${mistakes.map((s, i) => `<div class="row" style="gap:8px"><input class="input" data-mistake-label="${i}" value="${escapeHtml(s)}"><button type="button" class="btn btn-ghost btn-sm" data-mistake-del="${i}">remove</button></div>`).join('')}</div>
          <div class="row" style="margin-top:12px"><input class="input" id="newMistakeTag" placeholder="add mistake tag"><button type="button" class="btn btn-ghost btn-sm" id="addMistakeTag">add</button></div>
        </div>
      </div>
      <div style="margin-top:24px;max-width:calc(50% - 8px);min-width:280px">
        <div class="field-label" style="margin-bottom:8px">emotion tags</div>
        <div class="stack" id="emotionList">${emotions.map((s, i) => `<div class="row" style="gap:8px"><input class="input" data-emotion-label="${i}" value="${escapeHtml(s)}"><button type="button" class="btn btn-ghost btn-sm" data-emotion-del="${i}">remove</button></div>`).join('')}</div>
        <div class="row" style="margin-top:12px"><input class="input" id="newEmotionTag" placeholder="add emotion tag"><button type="button" class="btn btn-ghost btn-sm" id="addEmotionTag">add</button></div>
      </div>
      <div class="form-actions" style="padding-top:16px;margin-top:16px"><button type="button" class="btn" id="saveTags">save tags</button></div>
    </section>
  `, { revealKey: 'settings' });

  const root = container;

  root.querySelector('#openAbout').addEventListener('click', openAbout);

  root.querySelector('#themeSelect').addEventListener('change', (e) => {
    applyTheme(e.target.value, true);
  });

  root.querySelector('#savePrefs').addEventListener('click', async () => {
    try {
      const displayName = String(root.querySelector('#displayName').value || '').trim().slice(0, 32);
      const pair = root.querySelector('#defaultPair').value.trim().toUpperCase() || 'XAUUSD';
      const lot = Number(root.querySelector('#defaultLotSize').value);
      const offset = Number(root.querySelector('#brokerOffsetHours').value);
      const base = String(root.querySelector('#baseCurrency').value || 'GBP').toUpperCase();
      const theme = root.querySelector('#themeSelect').value;
      await putSettings({
        displayName,
        ...(displayName ? { welcomeSeen: true } : {}),
        defaultPair: pair,
        defaultLotSize: Number.isFinite(lot) && lot > 0 ? lot : 0.1,
        brokerOffsetHours: Number.isFinite(offset) ? offset : 0,
        baseCurrency: base
      });
      applyTheme(theme, true);
      toast('preferences saved.');
      renderSettings(container);
    } catch (err) {
      console.error(err);
      toast(`could not save preferences: ${err?.message || err}`, { error: true, timeout: 4200 });
    }
  });

  // Accounts
  function readAccountsFromDom() {
    return localAccounts.map((a) => {
      const name = root.querySelector(`[data-account-name="${CSS.escape(a.id)}"]`)?.value.trim() || a.name || '';
      const currency = String(root.querySelector(`[data-account-currency="${CSS.escape(a.id)}"]`)?.value || a.currency || 'USD').toUpperCase();
      const startRaw = root.querySelector(`[data-account-start="${CSS.escape(a.id)}"]`)?.value;
      const riskRaw = root.querySelector(`[data-account-risk="${CSS.escape(a.id)}"]`)?.value;
      const maxLossRaw = root.querySelector(`[data-account-maxloss="${CSS.escape(a.id)}"]`)?.value;
      return { ...a, name, currency, startingBalance: startRaw === '' ? null : Number(startRaw), riskPerTradePct: riskRaw === '' ? 1 : Number(riskRaw), maxDailyLossPct: maxLossRaw === '' ? null : Number(maxLossRaw) };
    }).filter((a) => a.name);
  }

  root.querySelector('#addAccountBtn').addEventListener('click', async () => {
    const name = root.querySelector('#newAccountName').value.trim();
    if (!name) { toast('account name required.', { error: true }); return; }
    const currency = String(root.querySelector('#newAccountCurrency').value || 'USD').toUpperCase();
    const start = root.querySelector('#newAccountStart').value;
    const risk = root.querySelector('#newAccountRisk').value;
    const maxLoss = root.querySelector('#newAccountMaxLoss').value;
    const created = await putAccount({ name, currency, startingBalance: start === '' ? null : Number(start), riskPerTradePct: risk === '' ? 1 : Number(risk), maxDailyLossPct: maxLoss === '' ? null : Number(maxLoss), archived: false });
    if (!settings.activeAccountId && created?.id) await putSettings({ activeAccountId: created.id });
    toast('account added.');
    renderSettings(container);
  });

  root.querySelector('#saveAccountsBtn').addEventListener('click', async () => {
    const updated = readAccountsFromDom();
    // currency-change warning: if changed and account has trades, require explicit confirmation per account
    for (const a of updated) {
      const orig = localAccounts.find((x) => x.id === a.id);
      const hasTrades = trades.some((t) => String(t.accountId || '') === String(a.id));
      const changedCurrency = orig && String(orig.currency || 'USD').toUpperCase() !== String(a.currency || 'USD').toUpperCase();
      if (changedCurrency && hasTrades) {
        const warn = root.querySelector(`#acctWarn_${CSS.escape(a.id)}`);
        if (warn && !warn.dataset.confirmed) {
          confirmInline(warn, {
            message: `change ${orig.name} currency from ${orig.currency} to ${a.currency}? figures will not be converted.`,
            confirmLabel: `change currency to ${a.currency} (no conversion)`,
            cancelLabel: 'cancel',
            onConfirm: async () => { warn.dataset.confirmed = '1'; }
          });
          toast('confirm currency change, then save again.', { error: true });
          return;
        }
      }
    }
    for (const a of updated) await putAccount(a);
    toast('accounts saved.');
    renderSettings(container);
  });

  root.querySelectorAll('[data-account-active]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.getAttribute('data-account-active');
    await putSettings({ activeAccountId: id });
    toast('active account set.');
    renderSettings(container);
  }));

  root.querySelectorAll('[data-account-archive]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.getAttribute('data-account-archive');
    const a = localAccounts.find((x) => x.id === id);
    if (!a) return;
    await putAccount({ ...a, archived: !a.archived });
    if (a.archived === false && settings.activeAccountId === id) {
      // archiving active: pick another non-archived
      const next = localAccounts.find((x) => x.id !== id && !x.archived);
      await putSettings({ activeAccountId: next?.id || null });
    }
    toast(a.archived ? 'account unarchived.' : 'account archived.');
    renderSettings(container);
  }));

  root.querySelectorAll('[data-account-del]').forEach((btn) => btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-account-del');
    const a = localAccounts.find((x) => x.id === id);
    const hasTrades = trades.some((t) => String(t.accountId || '') === String(id));
    const row = btn.closest('[data-account-row]');
    if (hasTrades) {
      confirmInline(row?.querySelector(`#acctWarn_${CSS.escape(id)}`) || row || btn.parentElement, {
        message: 'this account has trades and cannot be deleted. archive it instead?',
        confirmLabel: 'archive account',
        cancelLabel: 'cancel',
        onConfirm: async () => {
          await putAccount({ ...a, archived: true });
          if (settings.activeAccountId === id) {
            const next = localAccounts.find((x) => x.id !== id && !x.archived);
            await putSettings({ activeAccountId: next?.id || null });
          }
          toast('account archived.');
          renderSettings(container);
        }
      });
      return;
    }
    confirmInline(row?.querySelector(`#acctWarn_${CSS.escape(id)}`) || row || btn.parentElement, {
      message: 'remove this empty account? this cannot be undone.',
      confirmLabel: 'remove account',
      onConfirm: async () => {
        const { deleteAccount } = await import('../db.js');
        await deleteAccount(id);
        if (settings.activeAccountId === id) {
          const remaining = localAccounts.filter((x) => x.id !== id);
          await putSettings({ activeAccountId: remaining[0]?.id || null });
        }
        toast('account removed.');
        renderSettings(container);
      }
    });
  }));

  // Cashflows (deposit/withdrawal) per account
  root.querySelectorAll('[data-account-tx]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.getAttribute('data-account-tx');
    const a = localAccounts.find((x) => x.id === id);
    const wrap = root.querySelector(`#acctTx_${CSS.escape(id)}`);
    if (!wrap) return;
    if (wrap.dataset.open === '1') { wrap.innerHTML = ''; wrap.dataset.open = '0'; return; }
    const txs = transactions.filter((t) => String(t.accountId || '') === String(id)).sort((x,y)=>String(y.timestamp||'').localeCompare(String(x.timestamp||'')));
    wrap.dataset.open = '1';
    wrap.innerHTML = `
      <div class="form-section" style="padding-top:12px;margin-top:8px">
        <div class="field-label" style="margin-bottom:8px">cashflows (deposits / withdrawals, not P&L)</div>
        <div class="form-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">
          <div class="field"><label class="field-label">type</label><select class="select" id="txType_${escapeHtml(id)}"><option value="deposit">deposit</option><option value="withdrawal">withdrawal</option></select></div>
          <div class="field"><label class="field-label">amount</label><input class="input input-mono" id="txAmt_${escapeHtml(id)}" type="number" step="any" min="0" placeholder="0.00"></div>
          <div class="field"><label class="field-label">date</label><input class="input" id="txDate_${escapeHtml(id)}" type="datetime-local" value="${escapeHtml(new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16))}"></div>
          <div class="field"><label class="field-label">note</label><input class="input" id="txNote_${escapeHtml(id)}" placeholder="optional"></div>
        </div>
        <div class="row" style="margin-top:8px;gap:8px"><button type="button" class="btn btn-sm" id="txAdd_${escapeHtml(id)}">add cashflow</button></div>
        <div class="stack" style="margin-top:10px">
          ${txs.length ? txs.map((t) => `<div class="row" style="gap:8px;justify-content:space-between;font-size:13px"><span class="num">${escapeHtml(t.type)} ${escapeHtml(fmtMoneyCurrency(t.amount, a?.currency || 'USD', { prefix: '' }))}</span><span class="muted">${escapeHtml(String(t.timestamp || '').slice(0,16).replace('T',' '))}</span><span class="muted">${escapeHtml(t.note || '')}</span><button type="button" class="btn btn-ghost btn-sm" data-tx-del="${escapeHtml(t.id)}">remove</button></div>`).join('') : '<div class="muted">no cashflows.</div>'}
        </div>
      </div>`;
    wrap.querySelector(`#txAdd_${CSS.escape(id)}`)?.addEventListener('click', async () => {
      const type = wrap.querySelector(`#txType_${CSS.escape(id)}`).value;
      const amt = Number(wrap.querySelector(`#txAmt_${CSS.escape(id)}`).value);
      const dateVal = wrap.querySelector(`#txDate_${CSS.escape(id)}`).value;
      const note = wrap.querySelector(`#txNote_${CSS.escape(id)}`).value.trim();
      if (!Number.isFinite(amt) || amt <= 0) { toast('amount required.', { error: true }); return; }
      const ts = dateVal ? new Date(dateVal).toISOString() : new Date().toISOString();
      await putTransaction({ id: uid('txn'), accountId: id, type, amount: amt, timestamp: ts, note });
      toast('cashflow added.');
      renderSettings(container);
    });
    wrap.querySelectorAll('[data-tx-del]').forEach((b) => b.addEventListener('click', () => {
      const txId = b.getAttribute('data-tx-del');
      confirmInline(b.parentElement, {
        message: 'remove this cashflow entry?',
        confirmLabel: 'remove cashflow',
        onConfirm: async () => { await deleteTransaction(txId); toast('cashflow removed.'); renderSettings(container); }
      });
    }));
  }));

  // Rates
  root.querySelector('#saveRateBtn').addEventListener('click', async () => {
    const date = root.querySelector('#rateDate').value;
    const from = normalizeCurrency(root.querySelector('#rateFrom').value);
    const to = normalizeCurrency(root.querySelector('#rateTo').value);
    const rate = Number(root.querySelector('#rateValue').value);
    if (!date || !from || !to || !Number.isFinite(rate) || rate <= 0) { toast('valid date/from/to/rate required.', { error: true }); return; }
    if (from === to) { toast('from and to must differ.', { error: true }); return; }
    await putRate({ date, from, to, rate, source: 'manual', fetchedAt: new Date().toISOString() });
    toast('manual rate saved.');
    renderSettings(container);
  });

  root.querySelector('#updateRatesBtn').addEventListener('click', async () => {
    const status = root.querySelector('#ratesStatus');
    status.textContent = 'updating rates...';
    try {
      const base = String(root.querySelector('#baseCurrency').value || settings.baseCurrency || 'GBP').toUpperCase();
      // collect needed pairs: account currency -> base, and base->account? we convert from account currency to base
      const pairs = [];
      const currencies = [...new Set(accounts.map((a) => String(a.currency || 'USD').toUpperCase()).filter((c) => c && c !== base))];
      // needed dates: trade close dates, transaction dates, and today for current balance
      const dates = [...new Set([
        ...trades.filter(isTradeClosed).map((t) => localDayKey(t.closedAt || t.date)),
        ...transactions.map((t) => localDayKey(t.timestamp)),
        todayISO()
      ].filter(Boolean))].sort();
      for (const c of currencies) {
        for (const d of dates) pairs.push({ from: c, to: base, dates: [d] });
      }
      if (!pairs.length) { status.textContent = 'no currency conversion needed.'; return; }
      // dedupe by from and fetch per date
      const fetched = await fetchRatesForPairs({ pairs });
      let saved = 0; let errors = 0;
      for (const r of fetched) {
        if (r.error) { errors++; continue; }
        try { await putRate(r); saved++; } catch { errors++; }
      }
      await putSettings({ ratesLastUpdatedAt: new Date().toISOString() });
      status.textContent = `rates updated: ${saved} saved${errors ? `, ${errors} errors` : ''}. last update: ${new Date().toISOString().slice(0,10)}.`;
      toast(`rates updated (${saved}).`);
      renderSettings(container);
    } catch (err) {
      console.error(err);
      status.textContent = `rate update failed: ${err.message || err}`;
      toast('rate update failed.', { error: true });
    }
  });

  // Data
  root.querySelector('#exportJson').addEventListener('click', async () => {
    try {
      const count = await exportJSON({ includeImages: true });
      toast(`exported ${count} trades.`);
      renderSettings(container);
    } catch (err) {
      console.error(err);
      toast(`export failed: ${err?.message || err}`, { error: true, timeout: 4200 });
    }
  });
  root.querySelector('#exportJsonNoImages').addEventListener('click', async () => {
    try {
      const count = await exportJSON({ includeImages: false });
      toast(`exported ${count} trades without images.`);
      renderSettings(container);
    } catch (err) {
      console.error(err);
      toast(`export failed: ${err?.message || err}`, { error: true, timeout: 4200 });
    }
  });
  root.querySelector('#exportCsv').addEventListener('click', async () => {
    try {
      exportTradesCSV(await getAllTrades());
    } catch (err) {
      console.error(err);
      toast(`csv export failed: ${err?.message || err}`, { error: true, timeout: 4200 });
    }
  });
  root.querySelector('#importJson').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await importJSONFile(file, { mode: 'merge' });
      toast(`imported ${result.trades} trades from backup.`);
      renderSettings(container);
    } catch (err) {
      console.error(err);
      toast('import failed. check the json file.', { error: true });
    } finally {
      e.target.value = '';
    }
  });

  root.querySelector('#clearDataBtn').addEventListener('click', () => {
    confirmInline(root.querySelector('#clearConfirm'), {
      message: `delete all ${trades.length} trades from this browser? this cannot be undone.`,
      confirmLabel: 'delete all trades',
      onConfirm: async () => {
        await clearTrades();
        toast('trades cleared.');
        renderSettings(container);
      }
    });
  });

  root.querySelector('#importMt5').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { importMT5Report } = await import('../import/mt5.js');
      const result = await importMT5Report(file, await getSettings());
      toast(`imported ${result.added} new trades (${result.seen} rows read).`);
    } catch (err) {
      console.error(err);
      toast('mt5 import failed.', { error: true });
    } finally {
      e.target.value = '';
    }
  });

  const legacyBtn = root.querySelector('#importLegacy');
  if (legacyBtn) {
    legacyBtn.addEventListener('click', async () => {
      try {
        const result = await importLegacyData(legacy);
        toast(`imported ${result.imported} legacy trades.`);
        renderSettings(container);
      } catch (err) {
        console.error(err);
        toast('legacy import failed.', { error: true });
      }
    });
  }
  const markLegacy = root.querySelector('#markLegacy');
  if (markLegacy) {
    markLegacy.addEventListener('click', async () => {
      await markLegacyImportDone('checked-no-data');
      toast('legacy import marked as checked.');
      renderSettings(container);
    });
  }

  root.querySelector('#syncNow').addEventListener('click', async () => {
    const url = root.querySelector('#syncUrl').value.trim() || './deals.json';
    const status = root.querySelector('#syncStatus');
    status.textContent = 'syncing...';
    try {
      const result = await syncDealsJson(url, await getSettings());
      status.textContent = `sync complete: ${result.added} added, ${result.skipped} skipped.`;
      toast(`sync complete: ${result.added} added.`);
    } catch (err) {
      console.error(err);
      status.textContent = `sync failed: ${err.message}. serve deals.json over http(s) from the same origin or a CORS-enabled endpoint.`;
      toast('sync failed.', { error: true });
    }
  });

  // Rules
  root.querySelector('#addRule').addEventListener('click', () => {
    const input = root.querySelector('#newRule');
    const value = input.value.trim();
    if (!value) return;
    localRules.push({ id: uid('rule'), label: value, active: true });
    input.value = '';
    renderSettings(container);
  });
  root.querySelectorAll('[data-rule-del]').forEach((btn) => btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-rule-del');
    localRules = localRules.filter((r) => String(r.id) !== String(id));
    renderSettings(container);
  }));
  root.querySelector('#saveRules').addEventListener('click', async () => {
    localRules = localRules.map((r) => {
      const label = root.querySelector(`[data-rule-label="${CSS.escape(String(r.id))}"]`)?.value.trim();
      const active = root.querySelector(`[data-rule-active="${CSS.escape(String(r.id))}"]`)?.checked;
      return { ...r, label: label || r.label, active: !!active };
    }).filter((r) => r.label);
    await saveRules(localRules);
    toast('rules saved.');
  });

  // Tags
  function bindTagList(kind, list, getName) {
    root.querySelectorAll(`[data-${kind}-del]`).forEach((btn) => btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute(`data-${kind}-del`));
      list.splice(idx, 1);
      if (kind === 'setup') setups = list; if (kind === 'mistake') mistakes = list; if (kind === 'emotion') emotions = list;
      renderSettings(container);
    }));
    return () => list.map((_, i) => root.querySelector(`[data-${kind}-label="${i}"]`)?.value.trim()).filter(Boolean);
  }
  const readSetups = bindTagList('setup', setups);
  const readMistakes = bindTagList('mistake', mistakes);
  const readEmotions = bindTagList('emotion', emotions);

  root.querySelector('#addSetup').addEventListener('click', () => { const v = root.querySelector('#newSetup').value.trim(); if (!v) return; setups = readSetups(); setups.push(v); renderSettings(container); });
  root.querySelector('#addMistakeTag').addEventListener('click', () => { const v = root.querySelector('#newMistakeTag').value.trim(); if (!v) return; mistakes = readMistakes(); mistakes.push(v); renderSettings(container); });
  root.querySelector('#addEmotionTag').addEventListener('click', () => { const v = root.querySelector('#newEmotionTag').value.trim(); if (!v) return; emotions = readEmotions(); emotions.push(v); renderSettings(container); });

  root.querySelector('#saveTags').addEventListener('click', async () => {
    setups = readSetups();
    mistakes = readMistakes();
    emotions = readEmotions();
    await saveTagList('setups', setups);
    await saveTagList('mistakes', mistakes);
    await saveTagList('emotions', emotions);
    toast('tags saved.');
    renderSettings(container);
  });
}
