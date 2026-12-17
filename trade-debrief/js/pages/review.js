/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllTrades, getSettings, setSetting, getAccounts, getTransactions, getRates } from '../db.js';
import { renderPage, toast } from '../ui.js';
import { fmtMoneyCurrency, escapeHtml, startOfWeekISO, endOfWeekISO, localDayKey, roundCents, parseDateValue } from '../utils.js';
import { isTradeClosed, accountStats, isDebriefed, needsDebrief } from '../calc.js';
import { convertAmount } from '../rates.js';
import { openMonthlyShareCard } from '../share-card.js';

function tradeTimeRef(trade) {
  return isTradeClosed(trade) ? (trade.closedAt || trade.date || trade.createdAt) : (trade.date || trade.createdAt);
}

function currentMonthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function parseMonthKey(value) {
  const month = String(value || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const n = Number(month.slice(5, 7));
  return n >= 1 && n <= 12 ? month : null;
}

function shiftMonthKey(month, delta) {
  const [year, n] = String(month).split('-').map(Number);
  const d = new Date(year, n - 1 + delta, 1);
  return currentMonthKey(d);
}

function monthLabel(month) {
  const [year, n] = String(month).split('-').map(Number);
  return new Date(year, n - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }).toLowerCase();
}

function isLastDayOfMonth(date = new Date()) {
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return date.getDate() === last;
}

function inMonth(trade, month) {
  const key = localDayKey(tradeTimeRef(trade));
  return !!key && key.slice(0, 7) === month;
}

function monthlyBriefKey(month) {
  return `monthlyBrief_${month}`;
}

function savedMonthlyBriefs(settings) {
  return Object.keys(settings || {})
    .map((key) => /^monthlyBrief_(\d{4}-\d{2})$/.exec(key)?.[1] || null)
    .map((month) => parseMonthKey(month))
    .filter((month) => {
      if (!month) return false;
      const value = settings[monthlyBriefKey(month)];
      return value && typeof value === 'object' && Boolean(value.note || value.savedAt);
    })
    .sort()
    .reverse();
}

function shortText(value, max = 140) {
  const text = String(value || '').trim().replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function inThisWeek(trade) {
  if (!isTradeClosed(trade)) return false;
  const d = parseDateValue(tradeTimeRef(trade));
  if (!d) return false;
  const start = startOfWeekISO(new Date());
  const end = endOfWeekISO(new Date());
  return d >= start && d < end;
}

function sumPnl(trades) {
  const n = trades.reduce((s, t) => s + (isTradeClosed(t) && Number.isFinite(Number(t.pnl)) ? Number(t.pnl) : 0), 0);
  return roundCents(n);
}

function groupCost(trades, key, accountCurrencyById, baseCurrency, rates, convert) {
  const map = new Map();
  let missing = 0;
  trades.forEach((t) => {
    if (!isTradeClosed(t)) return;
    (t[key] || []).forEach((tag) => {
      const name = String(tag || '').trim();
      if (!name) return;
      const item = map.get(name) || { name, count: 0, pnl: 0, nativeParts: new Map() };
      item.count += 1;
      const cur = accountCurrencyById.get(String(t.accountId || '')) || 'USD';
      const amt = Number(t.pnl);
      if (!Number.isFinite(amt)) { missing++; item.hasMissing = true; return; }
      item.nativeParts.set(cur, (item.nativeParts.get(cur) || 0) + amt);
      if (convert) {
        const conv = convertAmount(amt, cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates);
        if (conv.missing) { missing++; item.hasMissing = true; }
        else item.pnl += conv.value;
      } else {
        item.pnl += amt;
      }
      map.set(name, item);
    });
  });
  const rows = [...map.values()].map((r) => ({ ...r, pnl: roundCents(r.pnl) })).sort((a, b) => a.pnl - b.pnl || b.count - a.count);
  return { rows, missing };
}

function bestSetup(trades, accountCurrencyById, baseCurrency, rates, convert) {
  const map = new Map();
  let missing = 0;
  trades.forEach((t) => {
    if (!isTradeClosed(t)) return;
    const name = String(t.setup || '').trim();
    if (!name) return;
    const item = map.get(name) || { name, count: 0, pnl: 0, wins: 0, hasMissing: false };
    item.count += 1;
    const cur = accountCurrencyById.get(String(t.accountId || '')) || 'USD';
    const amt = Number(t.pnl || 0);
    if (convert) {
      const conv = convertAmount(amt, cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates);
      if (conv.missing) { missing++; item.hasMissing = true; } else item.pnl += conv.value;
    } else item.pnl += amt;
    if (amt > 0) item.wins += 1;
    map.set(name, item);
  });
  const rows = [...map.values()].map((r)=>({ ...r, pnl: roundCents(r.pnl) })).sort((a, b) => b.pnl - a.pnl || b.wins - a.wins);
  return { best: rows[0] || null, missing };
}

function metricCard(label, value, note = '', cls = '') {
  return `<article class="card card-pad" data-reveal>
    <div class="stat-label">${escapeHtml(label)}</div>
    <div class="stat-value ${cls}" style="font-size:24px">${value}</div>
    ${note ? `<div class="stat-note">${escapeHtml(note)}</div>` : ''}
  </article>`;
}

export async function renderReview(container, { params = new URLSearchParams() } = {}) {
  const [trades, settings, accounts, transactions, rates] = await Promise.all([getAllTrades(), getSettings(), getAccounts(), getTransactions(), getRates()]);
  const activeAccountId = settings.activeAccountId && settings.activeAccountId !== 'all' ? String(settings.activeAccountId) : 'all';
  const isAll = activeAccountId === 'all';
  const scoped = isAll ? trades : trades.filter((t) => String(t.accountId || '') === activeAccountId);
  const currentMonth = currentMonthKey();
  const explicitMonth = parseMonthKey(params.get('month'));
  const savedMonths = savedMonthlyBriefs(settings);
  const lastDay = isLastDayOfMonth();
  const selectedMonth = explicitMonth ? (explicitMonth > currentMonth ? currentMonth : explicitMonth) : (lastDay ? currentMonth : (savedMonths[0] || ''));
  const showMonthlyBrief = Boolean(selectedMonth && (explicitMonth || lastDay || savedMonths.length));
  const monthClosed = selectedMonth ? scoped.filter((t) => isTradeClosed(t) && inMonth(t, selectedMonth)) : [];
  const monthDebriefed = monthClosed.filter(isDebriefed).length;
  const monthNeeds = monthClosed.filter(needsDebrief).length;
  const savedRaw = selectedMonth ? settings[monthlyBriefKey(selectedMonth)] : null;
  const savedBrief = savedRaw && typeof savedRaw === 'object' ? savedRaw : {};
  const nextFixes = monthClosed
    .filter((t) => String(t.debrief?.nextFix || '').trim())
    .slice(0, 3)
    .map((t) => ({
      id: String(t.id || ''),
      date: localDayKey(tradeTimeRef(t)) || '—',
      pair: String(t.pair || '').trim(),
      text: shortText(t.debrief.nextFix)
    }));
  const weekTrades = scoped.filter(inThisWeek);
  const closedWeek = weekTrades.filter(isTradeClosed);
  const baseCurrency = String(settings.baseCurrency || 'GBP').toUpperCase();
  const accountById = new Map(accounts.map((a) => [String(a.id), a]));
  const accountCurrencyById = new Map(accounts.map((a) => [String(a.id), String(a.currency || 'USD').toUpperCase()]));
  const visibleAccounts = isAll ? accounts.filter((a) => !a.archived) : accounts.filter((a) => String(a.id) === activeAccountId);
  const currencies = [...new Set(visibleAccounts.map((a) => String(a.currency || 'USD').toUpperCase()))];
  const mixed = isAll && currencies.length > 1;
  const convert = mixed;

  const netNative = sumPnl(closedWeek);
  let net = netNative;
  let netMissing = 0;
  if (convert) {
    let n = 0;
    for (const t of closedWeek) {
      const cur = accountCurrencyById.get(String(t.accountId || '')) || 'USD';
      const conv = convertAmount(Number(t.pnl || 0), cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates);
      if (conv.missing) netMissing++; else n += conv.value;
    }
    net = netMissing ? null : roundCents(n);
  }

  const wins = closedWeek.filter((t) => Number(t.pnl) > 0).length;
  const losses = closedWeek.filter((t) => Number(t.pnl) < 0).length;
  const winRate = closedWeek.length ? ((wins / closedWeek.length) * 100).toFixed(1) + '%' : '—';
  const { best, missing: bestMissing } = bestSetup(weekTrades, accountCurrencyById, baseCurrency, rates, convert);
  const mistakesRes = groupCost(weekTrades, 'mistakes', accountCurrencyById, baseCurrency, rates, convert);
  const mistakes = mistakesRes.rows;
  const costliestMistake = mistakes[0] || null;

  const violatedTrades = weekTrades.filter((t) => (t.ruleViolations || []).length > 0);
  const violationCount = weekTrades.reduce((s, t) => s + ((t.ruleViolations || []).length), 0);
  const cleanTrades = closedWeek.filter((t) => (t.ruleViolations || []).length === 0);
  const sumMaybe = (list) => {
    if (!convert) return sumPnl(list);
    let n=0; let miss=false;
    for (const t of list.filter(isTradeClosed)) { const cur = accountCurrencyById.get(String(t.accountId||''))||'USD'; const conv = convertAmount(Number(t.pnl||0), cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates); if (conv.missing) { miss=true; break; } n+=conv.value; }
    return miss ? null : roundCents(n);
  };
  const violationCost = sumMaybe(violatedTrades);
  const cleanCost = sumMaybe(cleanTrades);
  const missingAny = netMissing + bestMissing + mistakesRes.missing;
  const riskVals = closedWeek.map((t) => Number(t.riskPct)).filter(Number.isFinite);
  const avgRisk = riskVals.length ? riskVals.reduce((a,b)=>a+b,0)/riskVals.length : null;
  const maxRisk = riskVals.length ? Math.max(...riskVals) : null;

  const start = startOfWeekISO(new Date());
  const end = new Date(endOfWeekISO(new Date()) - 1);
  const range = `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} - ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const activeAccount = !isAll ? accountById.get(activeAccountId) : null;
  const scopeLabel = isAll ? (mixed ? `all accounts (converted to ${baseCurrency})` : `all accounts (${currencies[0] || baseCurrency})`) : `${(activeAccount?.name||'account').toLowerCase()} (${(activeAccount?.currency||'USD')})`;
  const money = (v) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return 'n/a';
    if (mixed) return fmtMoneyCurrency(v, baseCurrency, { prefix: '~' });
    const cur = isAll ? (currencies[0] || 'USD') : (activeAccount?.currency || 'USD');
    return fmtMoneyCurrency(v, cur);
  };
  let monthNet = 0;
  let monthNetMissing = 0;
  for (const t of monthClosed) {
    if (!convert) { monthNet += Number(t.pnl || 0); continue; }
    const cur = accountCurrencyById.get(String(t.accountId || '')) || 'USD';
    const conv = convertAmount(Number(t.pnl || 0), cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates);
    if (conv.missing) monthNetMissing++; else monthNet += conv.value;
  }
  const monthNetLabel = convert && monthNetMissing ? 'n/a' : money(monthNet);

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Review">~/review</h1>
        <p class="page-subtitle">Weekly summary. ${escapeHtml(range)}. ${escapeHtml(scopeLabel)}.</p>
      </div>
    </div>
    ${showMonthlyBrief ? `
    <section class="card card-pad" data-reveal style="margin-bottom:16px">
      <div class="card-header">
        <div>
          <h2 class="card-title">monthly brief · ${escapeHtml(monthLabel(selectedMonth))}${lastDay && selectedMonth === currentMonth ? ' · closes today' : ' · archive'}</h2>
          <p class="card-meta">debriefed ${monthDebriefed} / ${monthClosed.length} · ${monthNeeds} ${monthNeeds === 1 ? 'trade needs' : 'trades need'} debrief.</p>
        </div>
        <div class="row" style="gap:6px;align-items:center">
          <a class="btn btn-ghost btn-sm" href="#/review?month=${encodeURIComponent(shiftMonthKey(selectedMonth, -1))}" aria-label="previous month">←</a>
          <span class="field-hint" style="min-width:70px;text-align:center">${escapeHtml(selectedMonth)}</span>
          ${shiftMonthKey(selectedMonth, 1) <= currentMonth
            ? `<a class="btn btn-ghost btn-sm" href="#/review?month=${encodeURIComponent(shiftMonthKey(selectedMonth, 1))}" aria-label="next month">→</a>`
            : '<span class="btn btn-ghost btn-sm" style="opacity:.35;pointer-events:none" aria-hidden="true">→</span>'}
          <a class="btn btn-ghost btn-sm" href="#/review?month=${currentMonth}">today</a>
          <button type="button" class="btn btn-ghost btn-sm" id="shareMonthlyCard">share card</button>
        </div>
      </div>
      ${monthNeeds ? `<div class="field-hint" style="margin:8px 0 14px"><a href="#/trades?status=needs-debrief">${monthNeeds} ${monthNeeds === 1 ? 'trade needs' : 'trades need'} debrief</a></div>` : ''}
      ${nextFixes.length ? `
      <div class="stack" style="gap:8px;margin:12px 0 16px">
        ${nextFixes.map((item) => `
        <div class="settings-row" style="padding:10px 0;align-items:flex-start">
          <div>
            <div class="settings-label">${escapeHtml(`${item.date}${item.pair ? ` · ${item.pair}` : ''}`)}</div>
            <div class="settings-desc">${escapeHtml(item.text)}</div>
          </div>
          <a class="btn btn-ghost btn-sm" href="#/trades?id=${encodeURIComponent(item.id)}">open</a>
        </div>
        `).join('')}
      </div>
      ` : '<div class="field-hint" style="margin:12px 0 16px">no next fixes recorded this month.</div>'}
      <div class="field">
        <label class="field-label" for="monthlyBriefNote">note for next month</label>
        <textarea class="textarea" id="monthlyBriefNote" rows="6" maxlength="4000" placeholder="what should change next month?">${escapeHtml(String(savedBrief.note || ''))}</textarea>
      </div>
      <div class="row" style="margin-top:12px">
        <button type="button" class="btn btn-sm" id="saveMonthlyBrief">save brief</button>
        <span class="field-hint" id="monthlyBriefStatus">${savedBrief.savedAt ? `saved ${escapeHtml(String(savedBrief.savedAt).slice(0, 10))}` : ''}</span>
      </div>
    </section>
    ` : ''}
    ${mixed && missingAny ? `<div class="card card-pad" data-reveal style="margin-bottom:16px"><span class="pill pill-warn">missing rates</span> <span class="field-hint">some converted figures unavailable. <a href="#/settings">open rates settings</a></span></div>` : ''}

    <section class="grid-4">
      ${metricCard('net pnl', `<span class="num">${escapeHtml(money(net))}</span>`, `${closedWeek.length} closed trades this week${mixed ? ' (converted)' : ''}`, (net||0) > 0 ? 'value-positive' : (net||0) < 0 ? 'value-negative' : '')}
      ${metricCard('win rate', `<span class="num">${escapeHtml(winRate)}</span>`, `${wins} wins / ${losses} losses`)}
      ${metricCard('best setup', `<span>${escapeHtml(best?.name || '—')}</span>`, best ? `${escapeHtml(money(best.hasMissing ? null : best.pnl))} across ${best.count} trades` : 'no setup data this week', best && best.pnl > 0 ? 'value-positive' : best && best.pnl < 0 ? 'value-negative' : '')}
      ${metricCard('costliest mistake', `<span>${escapeHtml(costliestMistake?.name || '—')}</span>`, costliestMistake ? `${escapeHtml(money(costliestMistake.hasMissing ? null : costliestMistake.pnl))} across ${costliestMistake.count} trades` : 'no mistake tags this week', costliestMistake && costliestMistake.pnl < 0 ? 'value-negative' : '')}
    </section>

    <section class="grid-2 section-gap">
      <article class="card card-pad" data-reveal>
        <div class="card-header">
          <div>
            <h2 class="card-title">system violations</h2>
            <p class="card-meta">the cost of missing entry criteria or breaking management rules this week.</p>
          </div>
        </div>
        <div class="stack">
          <div class="settings-row" style="padding-top:0">
            <div><div class="settings-label">violation count</div><div class="settings-desc">total missed criteria and checked management answers across this week's trades.</div></div>
            <div class="num" style="font-size:20px;font-weight:500">${violationCount}</div>
          </div>
          <div class="settings-row">
            <div><div class="settings-label">trades with violations</div><div class="settings-desc">trades with at least one missed criterion or management violation.</div></div>
            <div class="num" style="font-size:20px;font-weight:500">${violatedTrades.length}</div>
          </div>
          <div class="settings-row">
            <div><div class="settings-label">cost of violating trades</div><div class="settings-desc">net pnl from trades with violations.</div></div>
            <div class="num ${(violationCost||0) < 0 ? 'value-negative' : (violationCost||0) > 0 ? 'value-positive' : ''}" style="font-size:20px;font-weight:500">${escapeHtml(money(violationCost))}</div>
          </div>
          <div class="settings-row">
            <div><div class="settings-label">clean trades pnl</div><div class="settings-desc">net pnl from trades with no system violations.</div></div>
            <div class="num ${(cleanCost||0) < 0 ? 'value-negative' : (cleanCost||0) > 0 ? 'value-positive' : ''}" style="font-size:20px;font-weight:500">${escapeHtml(money(cleanCost))}</div>
          </div>
          <div class="settings-row" style="border-bottom:0;padding-bottom:0">
            <div><div class="settings-label">risk per trade (avg / max)</div><div class="settings-desc">risk % on closed trades with risk data.</div></div>
            <div class="num" style="font-size:20px;font-weight:500">${avgRisk===null?'n/a':escapeHtml(avgRisk.toFixed(2)+'% / '+maxRisk.toFixed(2)+'%')}</div>
          </div>
        </div>
      </article>

      <article class="card card-pad" data-reveal>
        <div class="card-header">
          <div>
            <h2 class="card-title">change for next week</h2>
            <p class="card-meta">one rule or adjustment to carry forward.</p>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="reviewNote">next week focus</label>
          <textarea class="textarea" id="reviewNote" rows="8" placeholder="write one clear change to make next week...">${escapeHtml(settings.reviewNote || '')}</textarea>
        </div>
        <div class="row" style="margin-top:16px">
          <button type="button" class="btn" id="saveNote">save note</button>
          <span class="field-hint" id="noteStatus"></span>
        </div>
      </article>
    </section>

    <section class="card card-pad section-gap" data-reveal>
      <div class="card-header">
        <div>
          <h2 class="card-title">this week by setup</h2>
          <p class="card-meta">where the week's pnl came from.</p>
        </div>
      </div>
      ${renderSetupTable(weekTrades, accountCurrencyById, baseCurrency, rates, convert, money)}
      ${isAll ? renderAccountBreakdown(visibleAccounts, trades.filter(inThisWeek), transactions, rates, baseCurrency, mixed) : ''}
    </section>
  `, { revealKey: 'review' });

  container.querySelector('#saveNote').addEventListener('click', async () => {
    const value = container.querySelector('#reviewNote').value.trim();
    await setSetting('reviewNote', value);
    toast('Review note saved.');
  });

  const shareMonthlyCard = container.querySelector('#shareMonthlyCard');
  if (shareMonthlyCard) {
    shareMonthlyCard.addEventListener('click', () => openMonthlyShareCard({ month: selectedMonth, trades: monthClosed, netLabel: monthNetLabel }));
  }

  const saveMonthlyBrief = container.querySelector('#saveMonthlyBrief');
  if (saveMonthlyBrief) {
    saveMonthlyBrief.addEventListener('click', async () => {
      const note = String(container.querySelector('#monthlyBriefNote')?.value || '').trim().slice(0, 4000);
      const savedAt = note ? new Date().toISOString() : null;
      await setSetting(monthlyBriefKey(selectedMonth), { note, savedAt });
      const status = container.querySelector('#monthlyBriefStatus');
      if (status) status.textContent = note ? `saved ${savedAt.slice(0, 10)}` : 'brief cleared.';
      toast(note ? 'Monthly brief saved.' : 'Monthly brief cleared.');
    });
  }
}

function renderSetupTable(trades, accountCurrencyById, baseCurrency, rates, convert, money) {
  const map = new Map();
  trades.forEach((t) => {
    if (!isTradeClosed(t)) return;
    const name = String(t.setup || 'No setup').trim() || 'No setup';
    const item = map.get(name) || { name, count: 0, pnl: 0, wins: 0, hasMissing:false };
    item.count += 1;
    const cur = accountCurrencyById.get(String(t.accountId || '')) || 'USD';
    const amt = Number(t.pnl || 0);
    if (convert) { const conv = convertAmount(amt, cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates); if (conv.missing) item.hasMissing=true; else item.pnl += conv.value; }
    else item.pnl += amt;
    if (amt > 0) item.wins += 1;
    map.set(name, item);
  });
  const rows = [...map.values()].map(r=>({ ...r, pnl: roundCents(r.pnl) })).sort((a, b) => b.pnl - a.pnl);
  if (!rows.length) return '<div class="empty-state"><p>no closed trades this week.</p></div>';
  return `<div class="table-wrap"><table class="table" style="min-width:520px"><thead><tr><th>setup</th><th class="num">trades</th><th class="num">win rate</th><th class="num">net pnl</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${escapeHtml(r.name)}</td><td class="num">${r.count}</td><td class="num">${((r.wins / r.count) * 100).toFixed(0)}%</td><td class="num ${r.pnl > 0 ? 'value-positive' : r.pnl < 0 ? 'value-negative' : ''}">${escapeHtml(money(r.hasMissing ? null : r.pnl))}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function renderAccountBreakdown(accounts, weekTrades, transactions, rates, baseCurrency, mixed) {
  if (!accounts.length) return '';
  const rows = accounts.map((a) => {
    const cur = String(a.currency || 'USD').toUpperCase();
    const acctTrades = weekTrades.filter((t) => String(t.accountId || '') === String(a.id));
    const closed = acctTrades.filter(isTradeClosed);
    const pnl = roundCents(closed.reduce((s,t)=>s+Number(t.pnl||0),0));
    const wins = closed.filter(t=>Number(t.pnl)>0).length;
    const winRate = closed.length ? ((wins/closed.length)*100).toFixed(1)+'%' : '—';
    const breaches = acctTrades.filter(t=>t.riskLimitBreached).length;
    let conv = null; let missing=false;
    if (mixed) {
      let n=0; for (const t of closed) { const c = convertAmount(Number(t.pnl||0), cur, baseCurrency, localDayKey(tradeTimeRef(t)), rates); if (c.missing) { missing=true; break; } n+=c.value; }
      conv = missing ? null : roundCents(n);
    }
    return { name:a.name, cur, count: closed.length, winRate, breaches, pnl, conv, missing };
  });
  return `<div class="section-gap" style="margin-top:20px"><div class="card-header"><div><h2 class="card-title">by account (this week)</h2><p class="card-meta">native pnl per account. ${mixed ? `converted column shows ~ ${escapeHtml(baseCurrency)}.` : 'single currency.'}</p></div></div>
    <div class="table-wrap"><table class="table" style="min-width:680px"><thead><tr><th>account</th><th>ccy</th><th class="num">trades</th><th class="num">win rate</th><th class="num">risk breaches</th><th class="num">net pnl (native)</th>${mixed?'<th class="num">~ net pnl</th>':''}</tr></thead><tbody>
      ${rows.map(r=>`<tr><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.cur)}</td><td class="num">${r.count}</td><td class="num">${escapeHtml(r.winRate)}</td><td class="num ${r.breaches?'value-negative':''}">${r.breaches}</td><td class="num ${r.pnl>0?'value-positive':r.pnl<0?'value-negative':''}">${escapeHtml(fmtMoneyCurrency(r.pnl,r.cur))}</td>${mixed?'<td class="num '+( (r.conv||0)>0?'value-positive':(r.conv||0)<0?'value-negative':'')+'">'+escapeHtml(r.conv===null?'n/a':fmtMoneyCurrency(r.conv,baseCurrency,{prefix:'~'}))+'</td>':''}</tr>`).join('')}
    </tbody></table></div></div>`;
}
