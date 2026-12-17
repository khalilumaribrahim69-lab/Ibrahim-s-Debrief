/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllTrades, getSettings, deleteTrade, getAccounts, getTransactions, putTrade } from '../db.js';
import { renderPage, openDrawer, toast, confirmInline, formatTagList, bindScreenshotFallbacks, openImageOverlay } from '../ui.js';
import { fmtMoney, fmtMoneyCurrency, fmtPrice, fmtDate, fmtDateTime, escapeHtml, sortByDateDesc, localDayKey, parseDateValue } from '../utils.js';
import { isTradeClosed, getAccountBalanceAt, normalizeDebrief, isDebriefed, needsDebrief, normalizeSystemSnapshot } from '../calc.js';
import { screenshotUrl, releaseScreenshotUrl, screenshotIssue } from '../screenshots.js';
import { importMT5Report } from '../import/mt5.js';

function fmtR(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(2)}r`;
}

function pnlClass(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  if (n > 0) return 'value-positive';
  if (n < 0) return 'value-negative';
  return '';
}

function uniqueValues(trades, key) {
  return [...new Set(trades.map((t) => String(t[key] || '').trim()).filter(Boolean))].sort();
}

function renderShotBox({ url, side, tradeId, label }) {
  if (url) {
    return `<button type="button" class="screenshot-box shot-open-btn" data-shot-url="${escapeHtml(url)}" data-shot-title="${escapeHtml(label)}" aria-label="open ${escapeHtml(label)}" style="padding:0;cursor:zoom-in">
      <img src="${escapeHtml(url)}" alt="" loading="lazy" data-shot-fallback="1" data-trade-id="${escapeHtml(String(tradeId || ''))}" data-shot-side="${escapeHtml(side)}">
    </button>`;
  }
  const add = tradeId ? `<div style="margin-top:8px"><a class="btn btn-ghost btn-sm" href="#/new-trade?id=${encodeURIComponent(tradeId)}">add screenshot</a></div>` : '';
  return `<div class="screenshot-box is-missing"><div class="screenshot-empty"><span>missing screenshot</span>${add}</div></div>`;
}

function systemSnapshotHtml(trade) {
  const snapshot = normalizeSystemSnapshot(trade.systemSnapshot);
  const hasSnapshot = snapshot.strategy || snapshot.lookingFor || snapshot.entryProcess || snapshot.risk || snapshot.targets || snapshot.entryModels.length || snapshot.managementChecks.length || snapshot.exitCriteria;
  if (!hasSnapshot) return '';
  const summary = [
    ['strategy', snapshot.strategy],
    ['looking for', snapshot.lookingFor],
    ['entry process', snapshot.entryProcess],
    ['risk', snapshot.risk],
    ['targets', snapshot.targets],
    ['entry notes', snapshot.entryCriteriaNotes],
    ['management notes', snapshot.inTradeManagementNotes],
    ['exit criteria', snapshot.exitCriteria]
  ].filter(([, value]) => value).map(([label, value]) => `<div class="detail-block"><div class="detail-label">${label}</div><div class="detail-value" style="white-space:pre-wrap">${escapeHtml(value)}</div></div>`).join('');
  const models = snapshot.entryModels.map((model) => {
    const criteria = model.criteria.map((c) => `<span class="pill ${c.met ? '' : 'pill-warn'}">${escapeHtml(c.label)}: ${c.met ? 'met' : 'missed'}</span>`).join('');
    return `<div style="margin-bottom:8px"><div class="detail-label">${escapeHtml(model.name || 'entry model')}${model.selected ? '' : ' · skipped'}</div><div style="display:flex;gap:6px;flex-wrap:wrap">${criteria || '<span class="detail-value">no criteria</span>'}</div></div>`;
  }).join('');
  const checks = snapshot.managementChecks.map((c) => `<span class="pill ${c.checked ? 'pill-warn' : ''}">${escapeHtml(c.label)}: ${c.checked ? 'yes' : 'no'}</span>`).join('');
  return `<div>
    <div class="detail-label">system snapshot</div>
    <div class="stack" style="gap:12px">
      ${summary ? `<div class="detail-grid">${summary}</div>` : ''}
      ${models ? `<div>${models}</div>` : ''}
      ${checks ? `<div><div class="detail-label">in-trade management</div><div style="display:flex;gap:6px;flex-wrap:wrap">${checks}</div></div>` : ''}
    </div>
  </div>`;
}

function renderDrawerTrade(trade, accountName, currency = 'USD', { params = new URLSearchParams(), screenshotUrls = {} } = {}) {
  const beforeUrl = screenshotUrls.before || null;
  const afterUrl = screenshotUrls.after || null;
  const violations = trade.ruleViolations || [];
  return `
    <div class="stack-24">
      <div class="detail-grid">
        <div class="detail-block"><div class="detail-label">Opened</div><div class="detail-value">${escapeHtml(fmtDateTime(trade.date))}</div></div>
        <div class="detail-block"><div class="detail-label">Closed</div><div class="detail-value">${escapeHtml(isTradeClosed(trade) ? fmtDateTime(trade.closedAt || trade.date) : 'Open')}</div></div>
        <div class="detail-block"><div class="detail-label">Debrief ID</div><div class="detail-value num">${escapeHtml(isTradeClosed(trade) ? (trade.debriefId || '—') : '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Account</div><div class="detail-value">${escapeHtml(accountName || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Session</div><div class="detail-value">${escapeHtml(trade.session || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Pair</div><div class="detail-value num">${escapeHtml(trade.pair || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Direction</div><div class="detail-value">${escapeHtml(trade.direction || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Lot size</div><div class="detail-value num">${escapeHtml(trade.lotSize ?? '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Entry</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.entry))}</div></div>
        <div class="detail-block"><div class="detail-label">Exit</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.exit))}</div></div>
        <div class="detail-block"><div class="detail-label">Stop loss</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.stopLoss))}</div></div>
        <div class="detail-block"><div class="detail-label">Take profit</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.takeProfit))}</div></div>
        <div class="detail-block"><div class="detail-label">P&L</div><div class="detail-value num ${pnlClass(trade.pnl)}">${escapeHtml(isTradeClosed(trade) && trade.pnl !== null && trade.pnl !== undefined && trade.pnl !== '' ? fmtMoneyCurrency(trade.pnl, currency) : 'n/a')}</div></div>
        <div class="detail-block"><div class="detail-label">R multiple</div><div class="detail-value num ${pnlClass(trade.rMultiple)}">${escapeHtml(fmtR(trade.rMultiple))}</div></div>
        <div class="detail-block"><div class="detail-label">Setup</div><div class="detail-value">${escapeHtml(trade.setup || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">News</div><div class="detail-value">${escapeHtml(trade.newsFlag || 'None')}</div></div>
      </div>

      <div>
        <div class="detail-label">Mistake tags</div>
        <div>${formatTagList(trade.mistakes || [], 'mistake')}</div>
      </div>
      <div>
        <div class="detail-label">Emotion tags</div>
        <div>${formatTagList(trade.emotions || [], 'emo')}</div>
      </div>
      <div>
        <div class="detail-label">System violations</div>
        ${violations.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${violations.map((v) => `<span class="pill pill-warn">${escapeHtml(v)}</span>`).join('')}</div>` : '<div class="detail-value">No violations.</div>'}
      </div>
      ${systemSnapshotHtml(trade)}
      <div>
        <div class="detail-label">Notes</div>
        <div class="detail-value note-text">${escapeHtml(trade.notes || '—')}</div>
      </div>
      <div class="form-section" style="padding-top:12px;margin-top:4px">
        <div class="form-section-title">debrief</div>
        <div class="field-hint" style="margin-bottom:8px">${isDebriefed(trade) ? 'debrief saved.' : (isTradeClosed(trade) ? 'closed trade — add a short critique.' : 'open trade — debrief after close.')}</div>
        ${isTradeClosed(trade) ? `
          <div class="stack" style="gap:12px">
            <div class="field"><label class="field-label" for="debriefPlan">plan vs execution</label><textarea class="textarea" id="debriefPlan" rows="3" placeholder="did you follow the plan? where did execution drift?">${escapeHtml(trade.debrief?.planVsExecution || '')}</textarea></div>
            <div class="field"><label class="field-label" for="debriefLesson">mistake / lesson</label><textarea class="textarea" id="debriefLesson" rows="3" placeholder="what did this trade teach you?">${escapeHtml(trade.debrief?.lesson || '')}</textarea></div>
            <div class="field"><label class="field-label" for="debriefNextFix">one fix next time</label><textarea class="textarea" id="debriefNextFix" rows="2" placeholder="one concrete adjustment.">${escapeHtml(trade.debrief?.nextFix || '')}</textarea></div>
            <div class="row"><button type="button" class="btn btn-sm" id="saveDebrief">save debrief</button></div>
            <div class="field-hint" id="debriefStatus"></div>
          </div>` : ''}
      </div>
      <div>
        <div class="detail-label">Screenshots</div>
        <div class="screenshot-grid">
          <div>
            <div class="field-hint" style="margin-bottom:8px">Before</div>
            ${renderShotBox({ url: beforeUrl, side: 'before', tradeId: trade.id, label: 'before screenshot' })}
          </div>
          <div>
            <div class="field-hint" style="margin-bottom:8px">After</div>
            ${renderShotBox({ url: afterUrl, side: 'after', tradeId: trade.id, label: 'after screenshot' })}
          </div>
        </div>
      </div>
      <div class="form-actions" style="justify-content:space-between">
        <a class="btn" href="#/new-trade?id=${encodeURIComponent(trade.id)}">Edit trade</a>
        <div id="deleteWrap"></div>
      </div>
    </div>`;
}

export async function renderTrades(container, { params = new URLSearchParams() } = {}) {
  const [allTrades, settings, accounts, transactions] = await Promise.all([getAllTrades(), getSettings(), getAccounts(), getTransactions()]);
  const accountById = new Map(accounts.map((a) => [String(a.id), a]));
  let trades = sortByDateDesc(allTrades);
  const active = settings.activeAccountId && settings.activeAccountId !== 'all' ? String(settings.activeAccountId) : '';
  const statusParam = params.get('status');
  const state = { from: '', to: '', direction: '', session: '', setup: '', tag: '', accountId: active, status: ['open', 'closed', 'needs-debrief'].includes(statusParam) ? statusParam : '' };

  function applyFilters() {
    return trades.filter((t) => {
      const d = t.date ? localDayKey(t.date) : '';
      if (state.from && d < state.from) return false;
      if (state.to && d > state.to) return false;
      if (state.accountId && String(t.accountId || '') !== state.accountId) return false;
      if (state.direction && t.direction !== state.direction) return false;
      if (state.session && t.session !== state.session) return false;
      if (state.setup && t.setup !== state.setup) return false;
      if (state.tag) {
        const tags = [...(t.mistakes || []), ...(t.emotions || [])];
        if (!tags.includes(state.tag)) return false;
      }
      if (state.status === 'open' && isTradeClosed(t)) return false;
      if (state.status === 'closed' && !isTradeClosed(t)) return false;
      if (state.status === 'needs-debrief' && !needsDebrief(t)) return false;
      return true;
    });
  }

  function renderTable() {
    const rows = applyFilters();
    const single = state.accountId && accountById.has(state.accountId) ? accountById.get(state.accountId) : null;
    const balById = new Map();
    if (single) {
      const asc = rows.slice().sort((a, b) => (parseDateValue(a.date || a.createdAt)?.getTime() || 0) - (parseDateValue(b.date || b.createdAt)?.getTime() || 0) || String(a.id || '').localeCompare(String(b.id || '')));
      asc.forEach((t) => {
        const base = parseDateValue(isTradeClosed(t) ? (t.closedAt || t.date || t.createdAt) : (t.date || t.createdAt));
        if (!base) return;
        const bal = getAccountBalanceAt(single, trades, transactions, new Date(base.getTime() + 1).toISOString());
        balById.set(String(t.id), bal);
      });
    }
    const body = rows.length ? rows.map((t) => {
      const acct = accountById.get(String(t.accountId || ''));
      const cur = acct?.currency || 'USD';
      const bal = single ? balById.get(String(t.id)) : null;
      const balCell = single ? `<td class="num">${Number.isFinite(Number(bal)) ? escapeHtml(fmtMoneyCurrency(bal, cur)) : '—'}</td>` : '';
      const d = isTradeClosed(t) ? (t.closedAt || t.date) : t.date;
      return `
      <tr data-trade-id="${escapeHtml(t.id)}">
        <td>${escapeHtml(fmtDate(d))}${isTradeClosed(t) ? '' : ' <span class="pill">open</span>'}</td>
        <td class="num">${escapeHtml(isTradeClosed(t) ? (t.debriefId || '—') : '—')}</td>
        <td>${escapeHtml(acct?.name || '—')}</td>
        <td class="num">${escapeHtml(t.pair || '—')}</td>
        <td>${escapeHtml(t.direction || '—')}</td>
        <td class="num">${escapeHtml(t.lotSize ?? '—')}</td>
        <td class="num">${escapeHtml(fmtPrice(t.entry))}</td>
        <td class="num">${escapeHtml(fmtPrice(t.exit))}</td>
        <td class="num ${pnlClass(t.pnl)}">${escapeHtml(isTradeClosed(t) ? fmtMoneyCurrency(t.pnl, cur) : 'n/a')}</td>
        <td class="num ${pnlClass(t.rMultiple)}">${escapeHtml(isTradeClosed(t) ? fmtR(t.rMultiple) : 'n/a')}</td>
        <td>${escapeHtml(t.session || '—')}</td>
        <td>${escapeHtml(t.setup || '—')}</td>
        ${balCell}
        <td>${escapeHtml((t.source || 'Manual'))}</td>
      </tr>`;
    }).join('') : `<tr class="empty-row"><td colspan="${single ? 14 : 13}">No trades match these filters.</td></tr>`;

    const head = container.querySelector('#tradesHead');
    if (head) head.innerHTML = `<tr>
      <th>Date</th><th class="num">Debrief ID</th><th>Account</th><th class="num">Pair</th><th>Direction</th><th class="num">Lots</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">P&L</th><th class="num">R</th><th>Session</th><th>Setup</th>${single?'<th class="num">Balance</th>':''}<th>Source</th>
    </tr>`;
    container.querySelector('#tradesBody').innerHTML = body;
    container.querySelector('#tradeCount').textContent = `${rows.length} trade${rows.length === 1 ? '' : 's'}${single ? ` · ${escapeHtml(single.name)} running balance` : ''}`;
  }

  const setups = uniqueValues(trades, 'setup');
  const tags = [...new Set(trades.flatMap((t) => [...(t.mistakes || []), ...(t.emotions || [])]).filter(Boolean))].sort();

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Trade history">~/trade history</h1>
        <p class="page-subtitle">Review, filter, and inspect every entry.</p>
      </div>
      <div class="page-actions">
        <label class="btn" style="position:relative;overflow:hidden">Import MT5 report<input type="file" id="mt5File" accept=".csv,.xml,.txt,.html,.htm" style="position:absolute;inset:0;opacity:0"></label>
        <a class="btn btn-primary" href="#/new-trade">New trade</a>
      </div>
    </div>

    <section class="card card-pad" data-reveal>
      <div class="filter-bar">
        <div class="field"><label class="field-label" for="fromDate">From</label><input class="input" id="fromDate" type="date"></div>
        <div class="field"><label class="field-label" for="toDate">To</label><input class="input" id="toDate" type="date"></div>
        <div class="field"><label class="field-label" for="fDirection">Direction</label><select class="select" id="fDirection"><option value="">All</option><option value="Long">Long</option><option value="Short">Short</option></select></div>
        <div class="field"><label class="field-label" for="fSession">Session</label><select class="select" id="fSession"><option value="">All</option><option>Asian</option><option>London</option><option>New York</option></select></div>
        <div class="field"><label class="field-label" for="fSetup">Setup</label><select class="select" id="fSetup"><option value="">All</option>${setups.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}</select></div>
        <div class="field"><label class="field-label" for="fTag">Tag</label><select class="select" id="fTag"><option value="">All</option>${tags.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}</select></div>
        <div class="field"><label class="field-label" for="fStatus">Status</label><select class="select" id="fStatus"><option value="" ${state.status === '' ? 'selected' : ''}>All</option><option value="open" ${state.status === 'open' ? 'selected' : ''}>Open</option><option value="closed" ${state.status === 'closed' ? 'selected' : ''}>Closed</option><option value="needs-debrief" ${state.status === 'needs-debrief' ? 'selected' : ''}>Needs debrief</option></select></div>
        <div class="field"><label class="field-label" for="fAccount">Account</label><select class="select" id="fAccount"><option value="">All accounts</option>${accounts.filter((a)=>!a.archived || String(a.id)===state.accountId).map((a) => `<option value="${escapeHtml(a.id)}" ${String(a.id)===state.accountId?'selected':''}>${escapeHtml(a.name)}</option>`).join('')}</select></div>
      </div>

      <div class="card-header" style="margin-bottom:12px">
        <div class="card-meta" id="tradeCount"></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead id="tradesHead"></thead>
          <tbody id="tradesBody"></tbody>
        </table>
      </div>
    </section>
  `, { revealKey: 'trades' });

  renderTable();

  container.querySelector('#fromDate').addEventListener('change', (e) => { state.from = e.target.value; renderTable(); });
  container.querySelector('#toDate').addEventListener('change', (e) => { state.to = e.target.value; renderTable(); });
  container.querySelector('#fDirection').addEventListener('change', (e) => { state.direction = e.target.value; renderTable(); });
  container.querySelector('#fSession').addEventListener('change', (e) => { state.session = e.target.value; renderTable(); });
  container.querySelector('#fSetup').addEventListener('change', (e) => { state.setup = e.target.value; renderTable(); });
  container.querySelector('#fTag').addEventListener('change', (e) => { state.tag = e.target.value; renderTable(); });
  container.querySelector('#fStatus').addEventListener('change', (e) => { state.status = e.target.value; renderTable(); });
  container.querySelector('#fAccount').addEventListener('change', (e) => { state.accountId = e.target.value; renderTable(); });

  function openTradeDrawer(trade) {
    const account = trade.accountId ? accountById.get(String(trade.accountId)) : null;
    const accountName = account?.name || '';
    const currency = account?.currency || 'USD';
    const beforeIssue = screenshotIssue(trade.screenshots?.before);
    const afterIssue = screenshotIssue(trade.screenshots?.after);
    if (beforeIssue) console.warn('[screenshot] invalid before screenshot (drawer)', { tradeId: trade.id, issue: beforeIssue });
    if (afterIssue) console.warn('[screenshot] invalid after screenshot (drawer)', { tradeId: trade.id, issue: afterIssue });
    const screenshotUrls = {
      before: !beforeIssue ? screenshotUrl(trade.screenshots?.before) : null,
      after: !afterIssue ? screenshotUrl(trade.screenshots?.after) : null
    };
    const drawer = openDrawer({
      title: `${trade.pair || 'Trade'} ${trade.direction || ''}`.trim(),
      subtitle: fmtDateTime(trade.date),
      content: renderDrawerTrade(trade, accountName, currency, { params, screenshotUrls }),
      onClose: () => {
        releaseScreenshotUrl(screenshotUrls.before);
        releaseScreenshotUrl(screenshotUrls.after);
      }
    });
    bindScreenshotFallbacks(drawer.root);
    drawer.root.addEventListener('click', (e) => {
      const shot = e.target.closest('[data-shot-url]');
      if (!shot) return;
      e.preventDefault();
      const url = shot.getAttribute('data-shot-url');
      if (url) openImageOverlay({ url, title: shot.getAttribute('data-shot-title') || 'screenshot' });
    });
    const saveDebrief = drawer.root.querySelector('#saveDebrief');
    if (saveDebrief) saveDebrief.addEventListener('click', async () => {
      const debrief = normalizeDebrief({
        planVsExecution: drawer.root.querySelector('#debriefPlan')?.value || '',
        lesson: drawer.root.querySelector('#debriefLesson')?.value || '',
        nextFix: drawer.root.querySelector('#debriefNextFix')?.value || ''
      });
      const has = Object.values(debrief).some(Boolean);
      const saved = await putTrade({ ...trade, debrief, debriefedAt: has ? new Date().toISOString() : null });
      trades = trades.map((t) => String(t.id) === String(saved.id) ? saved : t);
      const status = drawer.root.querySelector('#debriefStatus');
      if (status) status.textContent = has ? 'debrief saved.' : 'debrief cleared.';
      toast(has ? 'debrief saved.' : 'debrief cleared.');
      renderTable();
    });
    const wrap = drawer.root.querySelector('#deleteWrap');
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-sm btn-danger';
    delBtn.textContent = 'Delete';
    wrap.appendChild(delBtn);
    delBtn.addEventListener('click', () => {
      confirmInline(wrap, {
        message: 'Delete this trade? This cannot be undone.',
        confirmLabel: 'Delete trade',
        onConfirm: async () => {
          await deleteTrade(trade.id);
          trades = trades.filter((t) => t.id !== trade.id);
          drawer.close();
          renderTable();
          toast('trade deleted.');
        }
      });
    });
  }

  container.querySelector('#tradesBody').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-trade-id]');
    if (!row) return;
    const id = row.getAttribute('data-trade-id');
    const trade = trades.find((t) => String(t.id) === String(id));
    if (trade) openTradeDrawer(trade);
  });

  const deepLinkId = params.get('id');
  if (deepLinkId) {
    const trade = trades.find((t) => String(t.id) === String(deepLinkId));
    if (trade) openTradeDrawer(trade);
  }

  container.querySelector('#mt5File').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await importMT5Report(file, settings);
      trades = sortByDateDesc(await getAllTrades());
      renderTable();
      toast(`Imported ${result.added} new trades (${result.seen} rows read).`);
    } catch (err) {
      console.error(err);
      toast('Import failed. Check the report format.', { error: true });
    } finally {
      e.target.value = '';
    }
  });
}
