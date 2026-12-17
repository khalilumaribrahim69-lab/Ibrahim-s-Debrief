/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllTrades, getSettings, getAccounts, getTransactions, getRates, putTrade, normalizeSystem, getTags, getMeta } from '../db.js';
import { renderPage, openDrawer, toast, openImageOverlay, bindScreenshotFallbacks } from '../ui.js';
import { fmtMoney, fmtMoneyCompact, fmtMoneyCurrency, fmtMoneyCurrencyPlain, escapeHtml, monthKey, localDayKey, roundCents, fmtDate, fmtPrice, nowLocalInput, toLocalInputValue, localInputToISO, parseNum, isBackupStale, sortByDateDesc, parseDateValue } from '../utils.js';
import { isTradeClosed, isTradeOpen, isTradeRunningOnDay, holdDays, accountStats, normalizeTrade, normalizeSystemSnapshot, calcPnl, calcR, needsDebrief } from '../calc.js';
import { convertAmount, latestRateDate } from '../rates.js';
import { screenshotUrl, releaseScreenshotUrl, fileToScreenshot, screenshotIssue, hasDisplayableScreenshot } from '../screenshots.js';
import { exportJSON } from '../backup.js';

function greetingName(settings) {
  return String(settings?.displayName || '').trim().slice(0, 32);
}

function statCard(label, value, note = '', cls = '', badge = '') {
  return `<article class="card card-pad stat-card" data-reveal>
    ${badge ? `<span class="stat-badge">${badge}</span>` : ''}
    <div class="stat-label">${escapeHtml(label)}</div>
    <div class="stat-value ${cls}">${value}</div>
    ${note ? `<div class="stat-note">${escapeHtml(note)}</div>` : ''}
  </article>`;
}

function na() { return '<span class="tertiary">n/a</span>'; }

function fmtPct(value) { return Number.isFinite(value) ? `${value.toFixed(1)}%` : null; }
function fmtFactor(value) {
  if (!Number.isFinite(value)) return null;
  if (value === Infinity) return '∞';
  return value.toFixed(2);
}
function fmtR(value) {
  if (!Number.isFinite(value)) return null;
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}r`;
}

function fmtHold(value) {
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}d`;
}

function computeStats(trades) {
  const closed = trades.filter(isTradeClosed);
  const net = roundCents(closed.reduce((sum, t) => sum + Number(t.pnl || 0), 0)) ?? 0;
  const wins = closed.filter((t) => Number(t.pnl) > 0);
  const losses = closed.filter((t) => Number(t.pnl) < 0);
  const grossProfit = wins.reduce((s, t) => s + Number(t.pnl || 0), 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + Number(t.pnl || 0), 0));
  const winRate = closed.length ? (wins.length / closed.length) * 100 : null;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : null);
  const rValues = closed.map((t) => Number(t.rMultiple)).filter((n) => Number.isFinite(n));
  const avgR = rValues.length ? rValues.reduce((a, b) => a + b, 0) / rValues.length : null;
  const holds = closed.map((t) => holdDays(t)).filter((n) => Number.isFinite(n));
  const avgHoldDays = holds.length ? holds.reduce((a, b) => a + b, 0) / holds.length : null;
  return { net, winRate, profitFactor, avgR, avgHoldDays, count: closed.length, wins: wins.length, losses: losses.length, openCount: trades.filter(isTradeOpen).length };
}

function buildCalendar(trades, monthDate, rates, baseCurrency, accountCurrencyById, convertMode, displayCurrency = 'USD') {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const offset = (first.getDay() + 6) % 7; // Monday start
  const byDay = new Map();
  let missing = 0;
  trades.forEach((t) => {
    if (!isTradeClosed(t)) return;
    const d = parseDateValue(t.closedAt || t.date || t.createdAt);
    if (!d) return;
    if (d.getFullYear() !== year || d.getMonth() !== month) return;
    const key = localDayKey(d);
    const item = byDay.get(key) || { pnl: 0, count: 0, missing: 0 };
    let value = Number(t.pnl || 0);
    if (convertMode) {
      const from = accountCurrencyById.get(String(t.accountId || '')) || baseCurrency;
      const conv = convertAmount(value, from, baseCurrency, key, rates);
      if (conv.missing) { item.missing++; missing++; value = 0; item.hasMissing = true; }
      else value = conv.value;
    }
    item.pnl += value;
    item.count += 1;
    byDay.set(key, item);
  });

  const today = new Date();
  const todayKey = localDayKey(today);
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push('<div class="cal-cell empty" aria-hidden="true"></div>');
  for (let day = 1; day <= last.getDate(); day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const item = byDay.get(dateStr);
    const pnl = item ? roundCents(item.pnl) : null;
    const running = !item && trades.some((t) => isTradeRunningOnDay(t, dateStr, todayKey));
    const cls = pnl > 0 ? 'is-profit' : pnl < 0 ? 'is-loss' : (running ? 'is-running' : '');
    const isToday = dateStr === todayKey;
    const weekday = new Date(year, month, day).getDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const full = item ? (convertMode ? fmtMoneyCurrency(pnl, baseCurrency, { prefix: '~' }) : fmtMoneyCurrency(pnl, displayCurrency)) : (running ? 'trade running' : 'no trades');
    const compact = item ? fmtMoneyCompact(pnl) : '';
    const missingNote = item?.hasMissing ? ' (some items excluded: missing rate)' : '';
    const aria = isToday
      ? `today, ${dateStr}, ${full}${item ? `, ${item.count} trade${item.count === 1 ? '' : 's'}` : ''}${missingNote}`
      : `open ${dateStr}${item ? `, ${full}, ${item.count} trade${item.count === 1 ? '' : 's'}` : (running ? ', trade running' : ', no trades')}${missingNote}`;
    cells.push(`<button type="button" class="cal-cell ${cls} ${isToday ? 'is-today' : ''} ${isWeekend ? 'is-weekend' : ''}" data-date="${dateStr}" aria-label="${escapeHtml(aria)}">
      <div class="cal-top">
        <span class="cal-day">${day}</span>
        <span class="cal-top-right">${isToday ? '<span class="cal-today-tag">today</span>' : ''}${item ? `<span class="cal-count">${item.count}</span>` : ''}</span>
      </div>
      <div class="cal-pnl" title="${escapeHtml(full)}"><span class="cal-pnl-full">${item ? escapeHtml(full) : (running ? 'running' : '')}</span><span class="cal-pnl-compact" aria-hidden="true">${item ? escapeHtml(compact) : ''}</span></div>
      <div class="cal-sub">${item ? `${item.count} trade${item.count === 1 ? '' : 's'}${item.hasMissing ? ' · rate missing' : ''}` : (running ? 'trade running' : '')}</div>
    </button>`);
  }
  return { html: cells.join(''), missing };
}

function chipToggleHtml(list, selected = [], cls = '') {
  const set = new Set((selected || []).map((v) => String(v).toLowerCase()));
  return (list || []).map((item) => {
    const on = set.has(String(item).toLowerCase());
    return `<button type="button" class="chip ${cls} ${on ? 'is-selected' : ''}" data-chip="${escapeHtml(item)}">${escapeHtml(item)}</button>`;
  }).join('');
}
function closeSnapshotForTrade(trade, system) {
  const saved = normalizeSystemSnapshot(trade?.systemSnapshot);
  const state = new Map(saved.managementChecks.map((c) => [String(c.id), !!c.checked]));
  const checks = (system.inTradeManagement?.checks || []).filter((c) => c.active !== false).map((c) => ({
    id: c.id,
    label: c.label,
    active: true,
    checked: state.get(String(c.id)) || false
  }));
  return normalizeSystemSnapshot({ ...saved, managementChecks: checks });
}

function managementChecklistHtml(checks, state = {}) {
  const active = (checks || []).filter((c) => c.active !== false);
  if (!active.length) return '<div class="muted" style="font-size:13px">No active management questions. add them on the system page.</div>';
  return active.map((check) => {
    const checked = !!state[check.id];
    return `<label class="check-row"><input type="checkbox" data-management-id="${escapeHtml(check.id)}" ${checked ? 'checked' : ''}><span>${escapeHtml(check.label)}</span></label>`;
  }).join('');
}

function getManagementState(root, checks) {
  const state = {};
  (checks || []).filter((c) => c.active !== false).forEach((check) => {
    const input = root.querySelector(`[data-management-id="${CSS.escape(check.id)}"]`);
    state[check.id] = !!input?.checked;
  });
  return state;
}

function getSelected(root, selector) { return [...root.querySelectorAll(`${selector}.is-selected`)].map((el) => el.getAttribute('data-chip')).filter(Boolean); }

export async function renderDashboard(container, { params }) {
  const [allTrades, settings, accounts, transactions, rates, tags, lastBackupAt, lastBackupTradeCount] = await Promise.all([getAllTrades(), getSettings(), getAccounts(), getTransactions(), getRates(), getTags(), getMeta('lastBackupAt'), getMeta('lastBackupTradeCount')]);
  const backupStale = isBackupStale({ tradesCount: allTrades.length, lastBackupAt, lastBackupTradeCount });
  const baseCurrency = String(settings.baseCurrency || 'GBP').toUpperCase();
  const accountParam = params.get('account');
  const accountId = accountParam === null ? (settings.activeAccountId || '') : (accountParam === 'all' ? '' : accountParam);
  const activeAccount = accounts.find((a) => String(a.id) === String(accountId)) || null;
  const isAll = !activeAccount;
  const scopedTrades = accountId ? allTrades.filter((t) => String(t.accountId || '') === String(accountId)) : allTrades;
  const stats = computeStats(scopedTrades);
  const accountById = new Map(accounts.map((a) => [String(a.id), a]));

  const monthParam = params.get('month');
  const monthDate = monthParam ? new Date(`${monthParam}-01T00:00:00`) : new Date();
  const safeMonth = Number.isNaN(monthDate.getTime()) ? new Date() : monthDate;
  const monthLabel = safeMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }).toLowerCase();
  const prev = new Date(safeMonth.getFullYear(), safeMonth.getMonth() - 1, 1);
  const next = new Date(safeMonth.getFullYear(), safeMonth.getMonth() + 1, 1);
  const thisMonth = monthKey(new Date());

  const winRate = fmtPct(stats.winRate);
  const pf = fmtFactor(stats.profitFactor);
  const avgR = fmtR(stats.avgR);

  // per-account stats
  const acctStats = accounts.filter((a) => !a.archived || String(a.id) === String(accountId)).map((a) => accountStats({ account: a, trades: allTrades, transactions, rates, baseCurrency }));
  const visibleAcctStats = isAll ? acctStats.filter((s) => accounts.find(a=>a.id===s.accountId && !a.archived)) : acctStats.filter((s)=>s.accountId===accountId);
  const currencies = [...new Set(visibleAcctStats.map((s) => s.currency))];
  const singleCurrency = currencies.length <= 1;
  const mixedCurrencies = isAll && !singleCurrency;
  const convertMode = mixedCurrencies; // calendar/combined display in base
  const accountCurrencyById = new Map(accounts.map((a) => [String(a.id), a.currency || 'USD']));

  let combinedBalance = null;
  let combinedRealized = null;
  let missingConv = 0;
  let latestDate = null;
  if (isAll) {
    if (singleCurrency) {
      combinedBalance = roundCents(visibleAcctStats.reduce((s, x) => s + (Number(x.currentBalanceNative) || 0), 0));
      combinedRealized = roundCents(visibleAcctStats.reduce((s, x) => s + (Number(x.realizedNative) || 0), 0));
    } else {
      // mixed currencies: no combined number (spec). compute missing count for notice only.
      for (const x of visibleAcctStats) {
        const from = x.currency;
        if (Number.isFinite(x.currentBalanceNative)) {
          const d = latestRateDate(rates, from, baseCurrency) || localDayKey(new Date());
          const conv = convertAmount(x.currentBalanceNative, from, baseCurrency, d, rates);
          if (conv.missing) missingConv++;
          else latestDate = [latestDate, d, conv.rateRecord?.date].filter(Boolean).sort().pop() || latestDate;
        }
        const closed = allTrades.filter(t=>String(t.accountId||'')===String(x.accountId) && isTradeClosed(t));
        for (const t of closed) {
          const conv = convertAmount(Number(t.pnl||0), from, baseCurrency, localDayKey(t.closedAt || t.date), rates);
          if (conv.missing) missingConv++;
          else latestDate = [latestDate, conv.rateRecord?.date || conv.rateRecord?.carriedForwardFrom].filter(Boolean).sort().pop() || latestDate;
        }
      }
      combinedBalance = null;
      combinedRealized = null;
    }
  } else {
    const s = visibleAcctStats[0];
    combinedBalance = s?.currentBalanceNative ?? null;
    combinedRealized = s?.realizedNative ?? null;
  }
  // per-currency totals for mixed mode
  const perCurrencyTotals = mixedCurrencies ? currencies.map((cur) => {
    const rows = visibleAcctStats.filter((s)=>s.currency===cur);
    return { currency: cur, balance: roundCents(rows.reduce((s,x)=>s+(Number(x.currentBalanceNative)||0),0)), realized: roundCents(rows.reduce((s,x)=>s+(Number(x.realizedNative)||0),0)), accounts: rows.length };
  }) : [];

  // calendar net (month) — group by closedAt
  const monthTrades = scopedTrades.filter((t) => {
    if (!isTradeClosed(t)) return false;
    const d = parseDateValue(t.closedAt || t.date || t.createdAt);
    return !!d && d.getFullYear() === safeMonth.getFullYear() && d.getMonth() === safeMonth.getMonth();
  });
  let monthNet = 0; let monthMissing = 0;
  for (const t of monthTrades) {
    const val = Number(t.pnl || 0);
    if (convertMode) {
      const from = accountCurrencyById.get(String(t.accountId||'')) || baseCurrency;
      const conv = convertAmount(val, from, baseCurrency, localDayKey(t.closedAt || t.date), rates);
      if (conv.missing) { monthMissing++; continue; }
      monthNet += conv.value;
    } else monthNet += val;
  }
  monthNet = roundCents(monthNet) ?? 0;

  const displayCurrency = isAll ? (currencies[0] || baseCurrency || 'USD') : (activeAccount?.currency || 'USD');
  const calendar = buildCalendar(scopedTrades, safeMonth, rates, baseCurrency, accountCurrencyById, convertMode, displayCurrency);
  const totalMissing = missingConv + (calendar.missing || 0) + monthMissing;
  const money = (v) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return na();
    const cur = isAll ? (currencies[0] || baseCurrency || 'USD') : (activeAccount?.currency || 'USD');
    return `<span class="num ${Number(v)>0?'value-positive':Number(v)<0?'value-negative':''}">${escapeHtml(fmtMoneyCurrency(v, cur))}</span>`;
  };
  const balanceMoney = (v) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return na();
    const cur = isAll ? (currencies[0] || baseCurrency || 'USD') : (activeAccount?.currency || 'USD');
    return `<span class="num ${Number(v)>0?'value-positive':Number(v)<0?'value-negative':''}">${escapeHtml(fmtMoneyCurrencyPlain(v, cur))}</span>`;
  };
  const riskBadge = (() => {
    if (!activeAccount || !Number.isFinite(combinedBalance)) return '';
    const pct = Number(activeAccount.riskPerTradePct);
    if (!Number.isFinite(pct) || pct < 0) return '';
    const amt = roundCents(Number(combinedBalance) * (pct / 100));
    if (amt === null) return '';
    const pctText = `${Number(pct.toFixed(2))}%`;
    const amtText = fmtMoneyCurrencyPlain(amt, activeAccount.currency || 'USD');
    return escapeHtml(`${pctText} · ${amtText}`);
  })();
  const realizedLabel = 'realized P&L';
  const balanceLabel = 'balance';
  const subtitleBase = isAll ? (singleCurrency ? `all accounts (${currencies[0] || baseCurrency || 'USD'}).` : `all accounts. mixed currencies — totals shown per currency.`) : `${activeAccount.name.toLowerCase()} (${(activeAccount.currency||'USD').toUpperCase()}).`;
  const name = greetingName(settings);
  const titleText = name ? `welcome, ${name.toLowerCase()}` : 'welcome';
  const subtitle = `dashboard · ${subtitleBase}`;

  const debriefQueue = sortByDateDesc(allTrades.filter(needsDebrief)).slice(0, 5);
  const openTrades = scopedTrades.filter(isTradeOpen).sort((a,b)=> (parseDateValue(a.date||a.createdAt)?.getTime()||0) - (parseDateValue(b.date||b.createdAt)?.getTime()||0));
  const openPositionsHtml = openTrades.length ? `
    <section class="card card-pad section-gap" data-reveal id="dashboardCalendar">
      <div class="card-header">
        <div>
          <h2 class="card-title">open positions</h2>
          <p class="card-meta">${openTrades.length} open trade${openTrades.length===1?'':'s'} · excluded from stats until closed</p>
        </div>
      </div>
      <div class="open-positions">
        ${openTrades.map((t) => {
          const acct = accountById.get(String(t.accountId||''));
          const cur = acct?.currency || 'USD';
          const dayN = holdDays(t);
          const beforeShot = t.screenshots?.before || null;
          const beforeIssue = screenshotIssue(beforeShot);
          const beforeKind = !beforeIssue && hasDisplayableScreenshot(beforeShot) ? 'image' : 'missing';
          if (beforeIssue) console.warn('[screenshot] invalid before screenshot', { tradeId: t.id, issue: beforeIssue, before: beforeShot });
          const beforeThumb = beforeKind === 'image'
            ? `<button type="button" class="open-pos-thumb screenshot-thumb" data-shot-trade="${escapeHtml(String(t.id || ''))}" data-shot-side="before" data-shot-title="before screenshot" aria-label="open before screenshot"><img src="" alt="" loading="lazy" data-shot-fallback="1" data-trade-id="${escapeHtml(String(t.id || ''))}" data-shot-side="before"></button>`
            : `<a class="open-pos-thumb screenshot-missing" href="#/new-trade?id=${encodeURIComponent(t.id)}" aria-label="add before screenshot"><span class="screenshot-missing-label">${beforeIssue ? 'missing screenshot' : 'add screenshot'}</span></a>`;
          return `<article class="open-pos-card">
            <div class="open-pos-main">
              <div class="open-pos-top">
                <span class="num" style="font-size:13px;font-weight:500">${escapeHtml(t.pair || '—')}</span>
                <span class="pill">${escapeHtml(t.direction || '—')}</span>
                <span class="muted" style="font-size:12px">day ${dayN ?? '—'}</span>
                ${t.setup ? `<span class="muted" style="font-size:12px">${escapeHtml(t.setup)}</span>` : ''}
              </div>
              <div class="open-pos-meta">
                <span>lot <span class="num">${escapeHtml(t.lotSize ?? '—')}</span></span>
                <span>entry <span class="num">${escapeHtml(fmtPrice(t.entry))}</span></span>
                <span>sl <span class="num">${escapeHtml(fmtPrice(t.stopLoss))}</span></span>
                <span>tp <span class="num">${escapeHtml(fmtPrice(t.takeProfit))}</span></span>
                <span>opened ${escapeHtml(fmtDate(t.date))}</span>
                ${acct ? `<span>${escapeHtml(acct.name)}</span>` : ''}
              </div>
            </div>
            ${beforeThumb}
            <div class="open-pos-actions">
              <button type="button" class="btn btn-sm" data-close-trade="${escapeHtml(t.id)}">close</button>
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>` : '';

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Welcome">${escapeHtml(titleText)}</h1>
        <p class="page-subtitle">${escapeHtml(subtitle)}</p>
      </div>
      <div class="page-actions">
        ${accounts.length ? `<select class="select" id="accountFilter" aria-label="Account" style="width:auto;min-width:180px"><option value="" ${!accountId ? 'selected' : ''}>all accounts</option>${accounts.filter(a=>!a.archived || String(a.id)===String(accountId)).map((a) => `<option value="${escapeHtml(a.id)}" ${String(a.id) === String(accountId) ? 'selected' : ''}>${escapeHtml(a.name)} (${escapeHtml(a.currency||'USD')})</option>`).join('')}</select>` : ''}
      </div>
    </div>
    ${backupStale ? `<section class="card card-pad section-gap" data-reveal style="border-color:var(--warn)">
      <div class="card-header" style="margin-bottom:12px">
        <div>
          <h2 class="card-title">backup recommended</h2>
          <p class="card-meta">last backup: ${lastBackupAt ? escapeHtml(fmtDate(lastBackupAt).toLowerCase()) : 'never'} · ${allTrades.length} trade${allTrades.length === 1 ? '' : 's'} in this browser.</p>
        </div>
      </div>
      <div class="row"><button type="button" class="btn btn-sm" id="dashboardExport">export json</button><a class="btn btn-ghost btn-sm" href="#/settings">open settings</a></div>
    </section>` : ''}
    ${debriefQueue.length ? `<section class="card card-pad section-gap" data-reveal>
      <div class="card-header" style="margin-bottom:12px">
        <div>
          <h2 class="card-title">needs debrief</h2>
          <p class="card-meta">closed trades without a debrief yet.</p>
        </div>
        <a class="btn btn-ghost btn-sm" href="#/trades?status=needs-debrief">view all</a>
      </div>
      <div class="stack">
        ${debriefQueue.map((t) => {
          const acct = accountById.get(String(t.accountId || ''));
          const d = t.closedAt || t.date;
          return `<div class="row" style="justify-content:space-between;gap:12px">
            <span class="num">${escapeHtml(fmtDate(d))} · ${escapeHtml(t.pair || '—')} · ${escapeHtml(t.direction || '—')}</span>
            <span class="${Number(t.pnl || 0) > 0 ? 'value-positive' : Number(t.pnl || 0) < 0 ? 'value-negative' : 'muted'}">${escapeHtml(fmtMoneyCurrency(t.pnl || 0, acct?.currency || 'USD'))}</span>
            <a class="btn btn-ghost btn-sm" href="#/trades?id=${encodeURIComponent(t.id)}">debrief</a>
          </div>`;
        }).join('')}
      </div>
    </section>` : ''}
    ${openPositionsHtml}

    ${mixedCurrencies ? `
      <section class="card card-pad" data-reveal>
        <div class="card-header"><div><h2 class="card-title">totals by currency</h2><p class="card-meta">mixed currencies — no combined number. native totals only.</p></div></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>currency</th><th class="num">accounts</th><th class="num">balance</th><th class="num">realized P&L</th></tr></thead><tbody>
          ${perCurrencyTotals.map((r)=>`<tr><td>${escapeHtml(r.currency)}</td><td class="num">${r.accounts}</td><td class="num">${escapeHtml(fmtMoneyCurrency(r.balance,r.currency))}</td><td class="num ${r.realized>0?'value-positive':r.realized<0?'value-negative':''}">${escapeHtml(fmtMoneyCurrency(r.realized,r.currency))}</td></tr>`).join('')}
        </tbody></table></div>
      </section>` : `
      <section class="grid-4">
        ${statCard(balanceLabel, balanceMoney(combinedBalance), '', '', riskBadge)}
        ${statCard(realizedLabel, money(combinedRealized), `${stats.count} closed trades`)}
        ${statCard('win rate', winRate ? `<span class="num">${escapeHtml(winRate)}</span>` : na(), `${stats.wins} wins / ${stats.losses} losses`)}
        ${statCard('profit factor', pf ? `<span class="num">${escapeHtml(pf)}</span>` : na(), 'gross profit / gross loss')}
      </section>`}
    <section class="grid-4 section-gap" style="margin-top:16px">
      ${statCard('average r', avgR ? `<span class="num ${stats.avgR > 0 ? 'value-positive' : stats.avgR < 0 ? 'value-negative' : ''}">${escapeHtml(avgR)}</span>` : na(), 'per closed trade')}
      ${statCard('average hold time (days)', stats.avgHoldDays !== null ? `<span class="num">${escapeHtml(fmtHold(stats.avgHoldDays))}</span>` : na(), 'closed trades, open to close')}
      ${statCard('average risk %', (() => { const vals = scopedTrades.filter(isTradeClosed).map(t=>Number(t.riskPct)).filter(Number.isFinite); if (!vals.length) return na(); const avg = vals.reduce((a,b)=>a+b,0)/vals.length; return `<span class="num">${escapeHtml(avg.toFixed(2))}%</span>`; })(), 'closed trades with risk data')}
      ${statCard('trade count', `<span class="num">${stats.count}</span>`, `${scopedTrades.length - stats.count} open excluded`)}
    </section>

    ${(isAll && !singleCurrency) ? `<section class="card card-pad section-gap" data-reveal>
      <div class="card-header"><div><h2 class="card-title">accounts</h2><p class="card-meta">native figures first. converted columns shown with ~ prefix (base ${escapeHtml(baseCurrency)}). missing rates excluded.</p></div></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>account</th><th>currency</th><th class="num">native balance</th><th class="num">native realized P&L</th><th class="num">~ balance</th><th class="num">~ realized P&L</th><th>rate note</th></tr></thead>
          <tbody>
            ${visibleAcctStats.map((s) => {
              const a = accounts.find(x=>x.id===s.accountId);
              const nativeBal = Number.isFinite(s.currentBalanceNative) ? fmtMoneyCurrency(s.currentBalanceNative, s.currency) : 'n/a';
              const nativePnl = fmtMoneyCurrency(s.realizedNative, s.currency);
              const convBal = s.currentBalanceConv !== null ? fmtMoneyCurrency(s.currentBalanceConv, baseCurrency, { prefix: '~' }) : 'n/a';
              const convPnl = s.realizedConv !== null ? fmtMoneyCurrency(s.realizedConv, baseCurrency, { prefix: '~' }) : 'n/a';
              const note = (s.realizedConvMissing || s.currentBalanceConv === null) ? 'missing rate' : `in ${baseCurrency}`;
              return `<tr><td>${escapeHtml(a?.name || s.accountId)}</td><td>${escapeHtml(s.currency)}</td><td class="num">${escapeHtml(nativeBal)}</td><td class="num ${s.realizedNative>0?'value-positive':s.realizedNative<0?'value-negative':''}">${escapeHtml(nativePnl)}</td><td class="num">${escapeHtml(convBal)}</td><td class="num ${Number(s.realizedConv)>0?'value-positive':Number(s.realizedConv)<0?'value-negative':''}">${escapeHtml(convPnl)}</td><td class="muted">${escapeHtml(note)}</td></tr>`;
            }).join('') || `<tr class="empty-row"><td colspan="7">no accounts.</td></tr>`}
          </tbody>
        </table>
      </div>
      ${totalMissing > 0 ? `<div class="field-hint" style="margin-top:12px"><span class="pill pill-warn">missing rates</span> ${totalMissing} item(s) excluded from converted figures. <a href="#/settings">open rates settings</a></div>` : `<div class="field-hint" style="margin-top:12px">converted at stored ecb/manual rates${latestDate ? `, latest ${escapeHtml(latestDate)}` : ''}.</div>`}
    </section>` : ''}

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header">
        <div>
          <h2 class="card-title">monthly pnl</h2>
          <p class="card-meta num"><span class="${monthNet > 0 ? 'value-positive' : monthNet < 0 ? 'value-negative' : ''}">${escapeHtml(mixedCurrencies ? fmtMoneyCurrency(monthNet, baseCurrency, { prefix: '~' }) : fmtMoneyCurrency(monthNet, (activeAccount?.currency || currencies[0] || baseCurrency || 'USD')))}</span> in ${escapeHtml(monthLabel)}${mixedCurrencies ? ` (~ ${escapeHtml(baseCurrency)}, converted)` : ''}</p>
        </div>
        <div class="month-controls" aria-label="Month navigation">
          <a class="btn btn-ghost btn-sm month-nav" href="#/dashboard?month=${monthKey(prev)}${accountId ? `&account=${encodeURIComponent(accountId)}` : '&account=all'}" aria-label="previous month">&lt;</a>
          <div class="month-label">${escapeHtml(monthLabel)}</div>
          <a class="btn btn-ghost btn-sm month-nav" href="#/dashboard?month=${monthKey(next)}${accountId ? `&account=${encodeURIComponent(accountId)}` : '&account=all'}" aria-label="next month">&gt;</a>
          <a class="btn btn-ghost btn-sm month-today" href="#/dashboard?month=${thisMonth}${accountId ? `&account=${encodeURIComponent(accountId)}` : '&account=all'}">today</a>
        </div>
      </div>
      <div class="calendar" aria-label="Monthly pnl calendar">
        ${['mon','tue','wed','thu','fri','sat','sun'].map((d) => `<div class="cal-weekday">${d}</div>`).join('')}
        ${calendar.html}
      </div>
      ${(monthMissing > 0 && convertMode) ? `<div class="field-hint" style="margin-top:10px"><span class="pill pill-warn">missing rates</span> ${monthMissing} trade(s) excluded from converted month total.</div>` : ''}
    </section>

    ${scopedTrades.length === 0 ? `<section class="section-gap" data-reveal><div class="empty-state empty-state-line"><p>no trades yet.</p></div></section>` : ''}
  `, { revealKey: 'dashboard' });
  async function openCloseFlow({ tradeId = '', presetDate = '' } = {}) {
    const [freshTrades, freshTags, freshSettings, freshAccounts, freshTxns] = await Promise.all([getAllTrades(), getTags(), getSettings(), getAccounts(), getTransactions()]);
    const system = normalizeSystem(freshSettings.system);
    const presetDay = presetDate || localDayKey(new Date());
    const scopedOpen = freshTrades.filter((t) => {
      const day = localDayKey(t.date || t.createdAt);
      return isTradeOpen(t) && (!accountId || String(t.accountId||'') === String(accountId)) && !!day && day <= presetDay;
    });
    const openList = scopedOpen.sort((a,b)=> (parseDateValue(a.date||a.createdAt)?.getTime()||0) - (parseDateValue(b.date||b.createdAt)?.getTime()||0));
    const presetTrade = tradeId ? (openList.find((t)=>String(t.id)===String(tradeId)) || freshTrades.find((t)=>String(t.id)===String(tradeId) && isTradeOpen(t))) : null;
    const candidates = openList.length ? openList : (tradeId && presetTrade ? [presetTrade] : []);
    if (!candidates.length) { toast(presetDate ? 'no open trades opened on or before this day.' : 'no open trades to close.', { error: true }); return; }
    const selectedId = presetTrade?.id || candidates[0].id;
    const defaultClose = presetDate ? `${presetDate}T${new Date().toTimeString().slice(0,5)}` : nowLocalInput();

    const drawer = openDrawer({
      title: 'close trade',
      subtitle: presetDate ? `preset to ${presetDate}` : 'record exit and close position',
      onClose: () => { if (afterPreviewUrl) releaseScreenshotUrl(afterPreviewUrl); },
      content: `<div class="stack-16" id="closeFlow">
        <div class="field"><label class="field-label" for="closeTradeId">open trade</label><select class="select" id="closeTradeId">${candidates.map((t) => {
          const dayN = holdDays(t);
          return `<option value="${escapeHtml(t.id)}" ${String(t.id)===String(selectedId)?'selected':''}>${escapeHtml(t.pair||'—')} ${escapeHtml(t.direction||'')} · ${escapeHtml(fmtDate(t.date))} · day ${dayN ?? '—'}</option>`;
        }).join('')}</select></div>
        <div class="field"><label class="field-label" for="closeDate">date and time closed</label><input class="input" id="closeDate" type="datetime-local" value="${escapeHtml(defaultClose)}"></div>
        <div class="field"><label class="field-label" for="closeExit">exit price</label><input class="input input-mono" id="closeExit" type="number" step="any" placeholder="0.00"></div>
        <div class="field"><label class="field-label" for="closePnl">P&L override (optional)</label><input class="input input-mono" id="closePnl" type="number" step="any" placeholder="calculated from exit"><div class="field-hint">leave empty to calculate from exit, entry, lot size and contract size.</div></div>
        <div class="field"><label class="field-label">close preview</label><div class="field-hint" id="closePreview">enter exit price to preview P&L and R.</div></div>
        <div class="field"><label class="field-label" for="closeNotes">closing notes (optional)</label><textarea class="textarea" id="closeNotes" rows="3" placeholder="appended to trade notes"></textarea></div>
        <div class="form-section" style="margin-top:4px"><div class="form-section-title">after screenshot</div>
          <div class="screenshot-box screenshot-box-input" id="closeAfterBox" role="button" tabindex="0" aria-label="upload after screenshot"><div class="screenshot-empty">click to upload after screenshot</div></div>
          <div class="row" style="margin-top:8px"><label class="btn btn-ghost btn-sm" style="position:relative;overflow:hidden">choose file<input type="file" accept="image/*" id="closeAfterFile" style="position:absolute;inset:0;opacity:0"></label><button type="button" class="btn btn-ghost btn-sm" id="closeAfterClear">remove</button></div>
        </div>
        <div class="form-section"><div class="form-section-title">in-trade management</div><div class="field-hint" style="margin-bottom:8px">entry criteria are locked from the trade entry. check any management rule that happened; checked answers are saved as violations.</div><div class="checklist" id="closeChecklist"></div></div>
        <div class="form-section"><div class="form-section-title">mistake tags</div><div class="chips" id="closeMistakes"></div></div>
        <div class="form-section"><div class="form-section-title">emotion tags</div><div class="chips" id="closeEmotions"></div></div>
        <div class="form-actions"><button type="button" class="btn btn-primary" id="closeSave">close trade</button><button type="button" class="btn btn-ghost" data-drawer-close>cancel</button></div>
        <div class="field-hint" id="closeError" style="color:var(--loss)"></div>
      </div>`
    });

    const root = drawer.root;
    let afterShot = null;
    let afterPreviewUrl = null;
    const getTrade = () => freshTrades.find((t) => String(t.id) === String(root.querySelector('#closeTradeId').value));

    function renderTradeFields() {
      const t = getTrade();
      if (!t) return;
      const closeSnapshot = closeSnapshotForTrade(t, system);
      root.querySelector('#closeChecklist').innerHTML = managementChecklistHtml(closeSnapshot.managementChecks, Object.fromEntries(closeSnapshot.managementChecks.map((c) => [c.id, c.checked])));
      root.querySelector('#closeMistakes').innerHTML = chipToggleHtml(freshTags.mistakes || [], t.mistakes || [], 'mistake');
      root.querySelector('#closeEmotions').innerHTML = chipToggleHtml(freshTags.emotions || [], t.emotions || [], 'emotion');
      // preset after screenshot if exists? no, closing adds after screenshot; keep empty
      updatePreview();
    }

    function updatePreview() {
      const t = getTrade();
      const exit = parseNum(root.querySelector('#closeExit').value);
      const override = parseNum(root.querySelector('#closePnl').value);
      const out = root.querySelector('#closePreview');
      if (!t || exit === null) { out.textContent = 'enter exit price to preview P&L and R.'; return; }
      const fake = { ...t, exit };
      const pnl = override !== null ? override : calcPnl(fake);
      const r = calcR(fake);
      const acct = freshAccounts.find((a)=>String(a.id)===String(t.accountId||''));
      const cur = acct?.currency || 'USD';
      const pnlText = pnl === null ? 'n/a' : fmtMoneyCurrency(pnl, cur);
      const rText = Number.isFinite(r) ? `${r >= 0 ? '+' : ''}${Number(r).toFixed(2)}R` : 'n/a';
      out.textContent = `P&L ${pnlText} · R ${rText}`;
    }

    function renderAfter() {
      const box = root.querySelector('#closeAfterBox');
      if (afterPreviewUrl) { releaseScreenshotUrl(afterPreviewUrl); afterPreviewUrl = null; }
      const issue = screenshotIssue(afterShot);
      const url = !issue ? screenshotUrl(afterShot) : null;
      if (!url) {
        if (issue) console.warn('[screenshot] invalid after screenshot (close modal)', { issue, tradeId: getTrade()?.id || null });
        box.innerHTML = '<div class="screenshot-empty">click to upload after screenshot</div>';
        return;
      }
      if (String(url).startsWith('blob:')) afterPreviewUrl = url;
      box.innerHTML = `<button type="button" class="shot-open-btn" data-shot-url="${escapeHtml(url)}" data-shot-title="after screenshot" aria-label="open after screenshot" style="all:unset;display:block;width:100%;height:100%;cursor:zoom-in"><img src="${escapeHtml(url)}" alt="" loading="lazy" data-shot-fallback="1" data-trade-id="${escapeHtml(String(getTrade()?.id || ''))}" data-shot-side="after"></button>`;
      bindScreenshotFallbacks(box);
    }
    async function handleAfter(file, input) {
      if (!file || !file.type.startsWith('image/')) return;
      try { afterShot = await fileToScreenshot(file); renderAfter(); }
      catch (err) { console.error(err); toast('could not process image.', { error: true }); }
      finally { if (input) input.value = ''; }
    }

    renderTradeFields();
    root.querySelector('#closeTradeId').addEventListener('change', () => { afterShot = null; renderAfter(); renderTradeFields(); });
    ['closeExit','closePnl'].forEach((id) => root.querySelector('#'+id).addEventListener('input', updatePreview));
    root.addEventListener('click', (e) => {
      const shot = e.target.closest('[data-shot-url]');
      if (shot) { e.preventDefault(); const url = shot.getAttribute('data-shot-url'); if (url) openImageOverlay({ url, title: shot.getAttribute('data-shot-title') || 'screenshot' }); return; }
      const chip = e.target.closest('[data-chip]'); if (chip) chip.classList.toggle('is-selected');
    });
    root.querySelector('#closeAfterFile').addEventListener('change', (e) => handleAfter(e.target.files?.[0], e.target));
    root.querySelector('#closeAfterClear').addEventListener('click', () => { afterShot = null; renderAfter(); root.querySelector('#closeAfterFile').value=''; });
    root.querySelector('#closeAfterBox').addEventListener('click', (e) => { if (e.target.closest('img')) return; root.querySelector('#closeAfterFile').click(); });

    root.querySelector('#closeSave').addEventListener('click', async () => {
      const t = getTrade();
      const err = root.querySelector('#closeError');
      err.textContent = '';
      if (!t) { err.textContent = 'select an open trade.'; return; }
      const closeInput = root.querySelector('#closeDate').value;
      const closedAt = closeInput ? localInputToISO(closeInput) : null;
      const closeDate = parseDateValue(closedAt);
      const openDate = parseDateValue(t.date || t.createdAt);
      if (!closeDate) { err.textContent = 'enter a valid close date/time.'; return; }
      if (!openDate || closeDate.getTime() <= openDate.getTime()) { err.textContent = 'close time must be after open time.'; return; }
      const exit = parseNum(root.querySelector('#closeExit').value);
      if (exit === null) { err.textContent = 'exit price is required.'; return; }
      const pnlOverride = parseNum(root.querySelector('#closePnl').value);
      const closeSnapshot = closeSnapshotForTrade(t, system);
      const managementState = getManagementState(root, closeSnapshot.managementChecks);
      closeSnapshot.managementChecks = closeSnapshot.managementChecks.map((check) => ({ ...check, checked: !!managementState[check.id] }));
      const systemSnapshot = normalizeSystemSnapshot(closeSnapshot);
      const closeNote = String(root.querySelector('#closeNotes').value || '').trim();
      const notes = closeNote ? (String(t.notes || '').trim() ? `${t.notes.trim()}\n\n[close] ${closeNote}` : closeNote) : (t.notes || '');
      const account = freshAccounts.find((a)=>String(a.id)===String(t.accountId||'')) || null;
      const payload = normalizeTrade({
        ...t,
        exit,
        pnl: pnlOverride !== null ? pnlOverride : null,
        rMultiple: null,
        closedAt,
        checklist: {},
        systemSnapshot,
        mistakes: getSelected(root, '#closeMistakes .chip'),
        emotions: getSelected(root, '#closeEmotions .chip'),
        notes,
        screenshots: { ...(t.screenshots || {}), before: t.screenshots?.before || null, after: afterShot || t.screenshots?.after || null }
      }, freshSettings, account, { trades: freshTrades.filter((x)=>x.id!==t.id), transactions: freshTxns });
      // recompute pnl/r explicitly per spec
      const computedPnl = pnlOverride !== null ? pnlOverride : calcPnl(payload);
      payload.pnl = computedPnl === null ? null : roundCents(computedPnl);
      const r = calcR(payload);
      payload.rMultiple = r === null ? null : Math.round(r * 100) / 100;
      payload.closedAt = closedAt;
      await putTrade(payload);
      drawer.close();
      toast('trade closed.');
      const closeMonth = monthKey(closeDate);
      window.location.hash = `#/dashboard?month=${closeMonth}${accountId ? `&account=${encodeURIComponent(accountId)}` : '&account=all'}`;
      renderDashboard(container, { params: new URLSearchParams(`month=${closeMonth}${accountId ? `&account=${encodeURIComponent(accountId)}` : '&account=all'}`) });
    });
  }

  const dashboardExport = container.querySelector('#dashboardExport');
  if (dashboardExport) dashboardExport.addEventListener('click', async () => {
    try {
      const count = await exportJSON({ includeImages: true });
      toast(`exported ${count} trades.`);
      renderDashboard(container, { params });
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (err) {
      console.error(err);
      toast('export failed.', { error: true });
    }
  });

  container.querySelectorAll('[data-close-trade]').forEach((btn) => {
    btn.addEventListener('click', () => openCloseFlow({ tradeId: btn.getAttribute('data-close-trade') }));
  });

  container.querySelectorAll('.cal-cell[data-date]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const date = cell.getAttribute('data-date');
      window.location.hash = `#/new-trade?date=${encodeURIComponent(date)}`;
    });
  });

  // hydrate open-position thumbnails after render (renderPage revokes active blob URLs)
  container.querySelectorAll('[data-shot-trade][data-shot-side]').forEach((btn) => {
    const tradeId = btn.getAttribute('data-shot-trade');
    const side = btn.getAttribute('data-shot-side');
    const trade = openTrades.find((t) => String(t.id) === String(tradeId));
    const shot = side === 'before' ? trade?.screenshots?.before : trade?.screenshots?.after;
    const issue = screenshotIssue(shot);
    const url = !issue ? screenshotUrl(shot) : null;
    if (!url) {
      btn.classList.add('is-missing');
      btn.innerHTML = `<div class="screenshot-empty"><span>missing screenshot</span><div style="margin-top:8px"><a class="btn btn-ghost btn-sm" href="#/new-trade?id=${encodeURIComponent(tradeId || '')}">add screenshot</a></div></div>`;
      return;
    }
    btn.setAttribute('data-shot-url', url);
    const img = btn.querySelector('img');
    if (img) img.src = url;
  });

  bindScreenshotFallbacks(container);
  container.addEventListener('click', (e) => {
    const add = e.target.closest('.screenshot-missing a, .screenshot-empty a');
    if (add) return; // allow navigation
    const shot = e.target.closest('[data-shot-url]');
    if (shot) {
      e.preventDefault();
      const url = shot.getAttribute('data-shot-url');
      if (url) openImageOverlay({ url, title: shot.getAttribute('data-shot-title') || 'screenshot' });
      return;
    }
  });

  const acctFilter = container.querySelector('#accountFilter');
  if (acctFilter) acctFilter.addEventListener('change', () => {
    const nextId = acctFilter.value;
    const month = monthKey(safeMonth);
    window.location.hash = `#/dashboard?month=${month}&account=${encodeURIComponent(nextId || 'all')}`;
  });
}
