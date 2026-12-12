import { getAllTrades, getSettings, deleteTrade, getAccounts } from '../db.js';
import { renderPage, openDrawer, toast, confirmInline, formatTagList } from '../ui.js';
import { fmtMoney, fmtPrice, fmtDate, fmtDateTime, escapeHtml, sortByDateDesc, localDayKey } from '../utils.js';
import { isTradeClosed } from '../calc.js';
import { screenshotUrl } from '../screenshots.js';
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

function renderDrawerTrade(trade, accountName) {
  const beforeUrl = trade.screenshots?.before?.blob ? screenshotUrl(trade.screenshots.before.blob) : null;
  const afterUrl = trade.screenshots?.after?.blob ? screenshotUrl(trade.screenshots.after.blob) : null;
  const violations = trade.ruleViolations || [];
  return `
    <div class="stack-24">
      <div class="detail-grid">
        <div class="detail-block"><div class="detail-label">Date</div><div class="detail-value">${escapeHtml(fmtDateTime(trade.date))}</div></div>
        <div class="detail-block"><div class="detail-label">Account</div><div class="detail-value">${escapeHtml(accountName || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Session</div><div class="detail-value">${escapeHtml(trade.session || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Pair</div><div class="detail-value num">${escapeHtml(trade.pair || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Direction</div><div class="detail-value">${escapeHtml(trade.direction || '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Lot size</div><div class="detail-value num">${escapeHtml(trade.lotSize ?? '—')}</div></div>
        <div class="detail-block"><div class="detail-label">Entry</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.entry))}</div></div>
        <div class="detail-block"><div class="detail-label">Exit</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.exit))}</div></div>
        <div class="detail-block"><div class="detail-label">Stop loss</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.stopLoss))}</div></div>
        <div class="detail-block"><div class="detail-label">Take profit</div><div class="detail-value num">${escapeHtml(fmtPrice(trade.takeProfit))}</div></div>
        <div class="detail-block"><div class="detail-label">P&L</div><div class="detail-value num ${pnlClass(trade.pnl)}">${escapeHtml(fmtMoney(trade.pnl || 0))}</div></div>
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
        <div class="detail-label">Rule violations</div>
        ${violations.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${violations.map((v) => `<span class="pill pill-warn">${escapeHtml(v)}</span>`).join('')}</div>` : '<div class="detail-value">No violations.</div>'}
      </div>
      <div>
        <div class="detail-label">Notes</div>
        <div class="detail-value note-text">${escapeHtml(trade.notes || '—')}</div>
      </div>
      <div>
        <div class="detail-label">Screenshots</div>
        <div class="screenshot-grid">
          <div>
            <div class="field-hint" style="margin-bottom:8px">Before</div>
            <div class="screenshot-box">${beforeUrl ? `<img src="${beforeUrl}" alt="Before screenshot">` : '<div class="screenshot-empty">No screenshot</div>'}</div>
          </div>
          <div>
            <div class="field-hint" style="margin-bottom:8px">After</div>
            <div class="screenshot-box">${afterUrl ? `<img src="${afterUrl}" alt="After screenshot">` : '<div class="screenshot-empty">No screenshot</div>'}</div>
          </div>
        </div>
      </div>
      <div class="form-actions" style="justify-content:space-between">
        <a class="btn" href="#/new-trade?id=${encodeURIComponent(trade.id)}">Edit trade</a>
        <div id="deleteWrap"></div>
      </div>
    </div>`;
}

export async function renderTrades(container) {
  const [allTrades, settings, accounts, transactions] = await Promise.all([getAllTrades(), getSettings(), getAccounts(), getTransactions()]);
  const accountById = new Map(accounts.map((a) => [String(a.id), a]));
  let trades = sortByDateDesc(allTrades);
  const active = settings.activeAccountId && settings.activeAccountId !== 'all' ? String(settings.activeAccountId) : '';
  const state = { from: '', to: '', direction: '', session: '', setup: '', tag: '', accountId: active };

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
      return true;
    });
  }

  function renderTable() {
    const rows = applyFilters();
    const single = state.accountId && accountById.has(state.accountId) ? accountById.get(state.accountId) : null;
    // running balance: compute chronologically for selected account then map by id
    const balById = new Map();
    if (single) {
      const asc = rows.slice().sort((a,b)=> new Date(a.date||0)-new Date(b.date||0) || (a.id>b.id?1:-1));
      let bal = getAccountBalanceAt(single, trades, transactions, '0000-01-01T00:00:00.000Z');
      // recompute incrementally in time order including cashflows
      // easier: compute balance after each trade by evaluating at trade time + epsilon
      asc.forEach((t) => {
        const at = new Date(new Date(t.date || 0).getTime() + 1).toISOString();
        bal = getAccountBalanceAt(single, trades, transactions, at);
        balById.set(String(t.id), bal);
      });
    }
    const body = rows.length ? rows.map((t) => {
      const acct = accountById.get(String(t.accountId || ''));
      const cur = acct?.currency || 'USD';
      const bal = single ? balById.get(String(t.id)) : null;
      const balCell = single ? `<td class="num">${Number.isFinite(Number(bal)) ? escapeHtml(fmtMoneyCurrency(bal, cur)) : '—'}</td>` : '';
      return `
      <tr data-trade-id="${escapeHtml(t.id)}">
        <td>${escapeHtml(fmtDate(t.date))}</td>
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
    }).join('') : `<tr class="empty-row"><td colspan="${single ? 13 : 12}">No trades match these filters.</td></tr>`;

    const head = container.querySelector('#tradesHead');
    if (head) head.innerHTML = `<tr>
      <th>Date</th><th>Account</th><th class="num">Pair</th><th>Direction</th><th class="num">Lots</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">P&L</th><th class="num">R</th><th>Session</th><th>Setup</th>${single?'<th class="num">Balance</th>':''}<th>Source</th>
    </tr>`;
    container.querySelector('#tradesBody').innerHTML = body;
    container.querySelector('#tradeCount').textContent = `${rows.length} trade${rows.length === 1 ? '' : 's'}${single ? ` · ${escapeHtml(single.name)} running balance` : ''}`;
  }

  const setups = uniqueValues(trades, 'setup');
  const tags = [...new Set(trades.flatMap((t) => [...(t.mistakes || []), ...(t.emotions || [])]).filter(Boolean))].sort();

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Trades">~/trades</h1>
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
  container.querySelector('#fAccount').addEventListener('change', (e) => { state.accountId = e.target.value; renderTable(); });

  container.querySelector('#tradesBody').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-trade-id]');
    if (!row) return;
    const id = row.getAttribute('data-trade-id');
    const trade = trades.find((t) => String(t.id) === String(id));
    if (!trade) return;
    const account = trade.accountId ? accountById.get(String(trade.accountId)) : null;
    const accountName = account?.name || '';
    const currency = account?.currency || 'USD';
    const drawer = openDrawer({
      title: `${trade.pair || 'Trade'} ${trade.direction || ''}`.trim(),
      subtitle: fmtDateTime(trade.date),
      content: renderDrawerTrade(trade, accountName, currency)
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
  });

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
