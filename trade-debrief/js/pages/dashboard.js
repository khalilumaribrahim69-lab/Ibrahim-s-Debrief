import { getAllTrades, getSettings, getAccounts, getTransactions, getRates } from '../db.js';
import { renderPage } from '../ui.js';
import { fmtMoney, fmtMoneyCompact, fmtMoneyCurrency, escapeHtml, monthKey, localDayKey, roundCents } from '../utils.js';
import { isTradeClosed, accountStats } from '../calc.js';
import { convertAmount, latestRateDate } from '../rates.js';

function statCard(label, value, note = '', cls = '') {
  return `<article class="card card-pad" data-reveal>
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
  return { net, winRate, profitFactor, avgR, count: closed.length, wins: wins.length, losses: losses.length };
}

function buildCalendar(trades, monthDate, rates, baseCurrency, accountCurrencyById, convertMode) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const offset = (first.getDay() + 6) % 7; // Monday start
  const byDay = new Map();
  let missing = 0;
  trades.forEach((t) => {
    if (!isTradeClosed(t)) return;
    const d = new Date(t.date);
    if (Number.isNaN(d.getTime())) return;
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
    const cls = pnl > 0 ? 'is-profit' : pnl < 0 ? 'is-loss' : '';
    const isToday = dateStr === todayKey;
    const weekday = new Date(year, month, day).getDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const nativeCur = item?.currency || (currencies[0] || 'USD');
    const full = item ? (convertMode ? fmtMoneyCurrency(pnl, baseCurrency, { prefix: '~' }) : fmtMoneyCurrency(pnl, nativeCur)) : 'no trades';
    const compact = item ? fmtMoneyCompact(pnl) : '';
    const missingNote = item?.hasMissing ? ' (some items excluded: missing rate)' : '';
    const aria = isToday
      ? `today, ${dateStr}, ${full}${item ? `, ${item.count} trade${item.count === 1 ? '' : 's'}` : ''}${missingNote}`
      : `open ${dateStr}${item ? `, ${full}, ${item.count} trade${item.count === 1 ? '' : 's'}` : ', no trades'}${missingNote}`;
    cells.push(`<button type="button" class="cal-cell ${cls} ${isToday ? 'is-today' : ''} ${isWeekend ? 'is-weekend' : ''}" data-date="${dateStr}" aria-label="${escapeHtml(aria)}">
      <div class="cal-top">
        <span class="cal-day">${day}</span>
        <span class="cal-top-right">${isToday ? '<span class="cal-today-tag">today</span>' : ''}${item ? `<span class="cal-count">${item.count}</span>` : ''}</span>
      </div>
      <div class="cal-pnl" title="${item ? escapeHtml(full) : ''}"><span class="cal-pnl-full">${item ? escapeHtml(full) : ''}</span><span class="cal-pnl-compact" aria-hidden="true">${item ? escapeHtml(compact) : ''}</span></div>
      <div class="cal-sub">${item ? `${item.count} trade${item.count === 1 ? '' : 's'}${item.hasMissing ? ' · rate missing' : ''}` : ''}</div>
    </button>`);
  }
  return { html: cells.join(''), missing };
}

export async function renderDashboard(container, { params }) {
  const [allTrades, settings, accounts, transactions, rates] = await Promise.all([getAllTrades(), getSettings(), getAccounts(), getTransactions(), getRates()]);
  const baseCurrency = String(settings.baseCurrency || 'GBP').toUpperCase();
  const accountParam = params.get('account');
  const accountId = accountParam === null ? (settings.activeAccountId || '') : (accountParam === 'all' ? '' : accountParam);
  const activeAccount = accounts.find((a) => String(a.id) === String(accountId)) || null;
  const isAll = !activeAccount;
  const scopedTrades = accountId ? allTrades.filter((t) => String(t.accountId || '') === String(accountId)) : allTrades;
  const stats = computeStats(scopedTrades);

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
          const conv = convertAmount(Number(t.pnl||0), from, baseCurrency, localDayKey(t.date), rates);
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

  // calendar net (month)
  const monthTrades = scopedTrades.filter((t) => {
    if (!isTradeClosed(t)) return false;
    const d = new Date(t.date);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === safeMonth.getFullYear() && d.getMonth() === safeMonth.getMonth();
  });
  let monthNet = 0; let monthMissing = 0;
  for (const t of monthTrades) {
    const val = Number(t.pnl || 0);
    if (convertMode) {
      const from = accountCurrencyById.get(String(t.accountId||'')) || baseCurrency;
      const conv = convertAmount(val, from, baseCurrency, localDayKey(t.date), rates);
      if (conv.missing) { monthMissing++; continue; }
      monthNet += conv.value;
    } else monthNet += val;
  }
  monthNet = roundCents(monthNet) ?? 0;

  const calendar = buildCalendar(scopedTrades, safeMonth, rates, baseCurrency, accountCurrencyById, convertMode);
  const totalMissing = missingConv + calendar.missing + monthMissing;
  const money = (v) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return na();
    const cur = isAll ? (currencies[0] || baseCurrency) : (activeAccount?.currency || 'USD');
    return `<span class="num ${Number(v)>0?'value-positive':Number(v)<0?'value-negative':''}">${escapeHtml(fmtMoneyCurrency(v, cur))}</span>`;
  };
  const realizedLabel = 'realized P&L';
  const balanceLabel = 'balance';
  const subtitle = isAll ? (singleCurrency ? `all accounts (${currencies[0] || baseCurrency}).` : `all accounts. mixed currencies — totals shown per currency.`) : `${activeAccount.name.toLowerCase()} (${(activeAccount.currency||'USD').toUpperCase()}).`;

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Dashboard">~/dashboard</h1>
        <p class="page-subtitle">${escapeHtml(subtitle)}</p>
      </div>
      <div class="page-actions">
        ${accounts.length ? `<select class="select" id="accountFilter" aria-label="Account" style="width:auto;min-width:180px"><option value="" ${!accountId ? 'selected' : ''}>all accounts</option>${accounts.filter(a=>!a.archived || String(a.id)===String(accountId)).map((a) => `<option value="${escapeHtml(a.id)}" ${String(a.id) === String(accountId) ? 'selected' : ''}>${escapeHtml(a.name)} (${escapeHtml(a.currency||'USD')})</option>`).join('')}</select>` : ''}
        <a class="btn btn-primary" href="#/new-trade">new trade</a>
      </div>
    </div>

    ${mixedCurrencies ? `
      <section class="card card-pad" data-reveal>
        <div class="card-header"><div><h2 class="card-title">totals by currency</h2><p class="card-meta">mixed currencies — no combined number. native totals only.</p></div></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>currency</th><th class="num">accounts</th><th class="num">balance</th><th class="num">realized P&L</th></tr></thead><tbody>
          ${perCurrencyTotals.map((r)=>`<tr><td>${escapeHtml(r.currency)}</td><td class="num">${r.accounts}</td><td class="num">${escapeHtml(fmtMoneyCurrency(r.balance,r.currency))}</td><td class="num ${r.realized>0?'value-positive':r.realized<0?'value-negative':''}">${escapeHtml(fmtMoneyCurrency(r.realized,r.currency))}</td></tr>`).join('')}
        </tbody></table></div>
      </section>` : `
      <section class="grid-4">
        ${statCard(balanceLabel, money(combinedBalance), activeAccount ? `starting ${escapeHtml(fmtMoneyCurrency(Number(activeAccount.startingBalance||0), activeAccount.currency||'USD'))}` : `${visibleAcctStats.length} accounts`)}
        ${statCard(realizedLabel, money(combinedRealized), `${stats.count} closed trades`)}
        ${statCard('win rate', winRate ? `<span class="num">${escapeHtml(winRate)}</span>` : na(), `${stats.wins} wins / ${stats.losses} losses`)}
        ${statCard('profit factor', pf ? `<span class="num">${escapeHtml(pf)}</span>` : na(), 'gross profit / gross loss')}
      </section>`}
    <section class="grid-4 section-gap" style="margin-top:16px">
      ${statCard('average r', avgR ? `<span class="num ${stats.avgR > 0 ? 'value-positive' : stats.avgR < 0 ? 'value-negative' : ''}">${escapeHtml(avgR)}</span>` : na(), 'per closed trade')}
      ${statCard('average risk %', (() => { const vals = scopedTrades.filter(isTradeClosed).map(t=>Number(t.riskPct)).filter(Number.isFinite); if (!vals.length) return na(); const avg = vals.reduce((a,b)=>a+b,0)/vals.length; return `<span class="num">${escapeHtml(avg.toFixed(2))}%</span>`; })(), 'closed trades with risk data')}
      ${statCard('trade count', `<span class="num">${stats.count}</span>`, `${scopedTrades.length - stats.count} open excluded`)}
      ${statCard('risk breaches', `<span class="num ${scopedTrades.filter(t=>t.riskLimitBreached).length ? 'value-negative' : ''}">${scopedTrades.filter(t=>t.riskLimitBreached).length}</span>`, 'trades over account risk limit')}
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
          <p class="card-meta num"><span class="${monthNet > 0 ? 'value-positive' : monthNet < 0 ? 'value-negative' : ''}">${escapeHtml(mixedCurrencies ? fmtMoneyCurrency(monthNet, baseCurrency, { prefix: '~' }) : fmtMoneyCurrency(monthNet, (activeAccount?.currency || currencies[0] || 'USD')))}</span> in ${escapeHtml(monthLabel)}${mixedCurrencies ? ` (~ ${escapeHtml(baseCurrency)}, converted)` : ''}</p>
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

  container.querySelectorAll('.cal-cell[data-date]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const date = cell.getAttribute('data-date');
      window.location.hash = `#/new-trade?date=${encodeURIComponent(date)}`;
    });
  });

  const acctFilter = container.querySelector('#accountFilter');
  if (acctFilter) acctFilter.addEventListener('change', () => {
    const nextId = acctFilter.value;
    const month = monthKey(safeMonth);
    window.location.hash = `#/dashboard?month=${month}&account=${encodeURIComponent(nextId || 'all')}`;
  });
}
