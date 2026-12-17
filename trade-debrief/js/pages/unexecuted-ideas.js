/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllJournalEntries, putJournalEntry, deleteJournalEntry, getTags, getSettings } from '../db.js';
import { INSTRUMENTS, detectSession, normalizeInstrumentPair, isSupportedInstrument } from '../calc.js';
import { renderPage, openDrawer, toast, confirmInline } from '../ui.js';
import { escapeHtml, nowLocalInput, toLocalInputValue, localInputToISO, parseNum, fmtDateTime, sortByDateDesc } from '../utils.js';

const RESULT_OPTIONS = [
  { value: 'unknown', label: 'unknown' },
  { value: 'would-win', label: 'would-win' },
  { value: 'would-loss', label: 'would-loss' },
  { value: 'breakeven', label: 'breakeven' }
];

function option(value, current, label = value) {
  return `<option value="${escapeHtml(value)}" ${String(value) === String(current) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
}

function resultPill(result) {
  const v = String(result || 'unknown');
  const cls = v === 'would-win' ? 'pill-win' : v === 'would-loss' ? 'pill-loss' : v === 'breakeven' ? '' : 'pill-muted';
  return `<span class="pill ${cls}">${escapeHtml(v)}</span>`;
}

function emptyEntry(settings = {}) {
  const d = nowLocalInput();
  const pair = normalizeInstrumentPair(settings.defaultPair || 'XAUUSD');
  return {
    date: localInputToISO(d),
    pair: isSupportedInstrument(pair) ? pair : 'XAUUSD',
    direction: 'Long',
    session: detectSession(new Date(d), settings.brokerOffsetHours ?? 0),
    setup: '',
    trigger: '',
    outcome: '',
    plannedEntry: null,
    plannedStopLoss: null,
    plannedTakeProfit: null,
    result: 'unknown',
    notes: ''
  };
}

function formHtml(entry, tags, settings) {
  const setupList = tags.setups || [];
  const sessions = ['Asian', 'London', 'New York'];
  return `<form id="journalForm" class="stack-16">
    <div class="form-grid">
      <div class="field"><label class="field-label" for="jDate">date and time</label><input class="input" id="jDate" type="datetime-local" required value="${escapeHtml(toLocalInputValue(entry.date))}"></div>
      <div class="field"><label class="field-label" for="jPair">pair</label><select class="select" id="jPair">${INSTRUMENTS.map((i) => option(i.value, entry.pair || 'XAUUSD', i.value)).join('')}</select></div>
      <div class="field"><label class="field-label" for="jDirection">direction</label><select class="select" id="jDirection">${option('Long', entry.direction || 'Long')}${option('Short', entry.direction || 'Short')}</select></div>
      <div class="field"><label class="field-label" for="jSession">session</label><select class="select" id="jSession">${sessions.map((s) => option(s, entry.session || detectSession(entry.date, settings.brokerOffsetHours ?? 0))).join('')}</select></div>
      <div class="field"><label class="field-label" for="jSetup">setup</label><select class="select" id="jSetup"><option value="">select setup</option>${setupList.map((s) => option(s, entry.setup || '')).join('')}</select></div>
      <div class="field"><label class="field-label" for="jResult">result</label><select class="select" id="jResult">${RESULT_OPTIONS.map((r) => option(r.value, entry.result || 'unknown', r.label)).join('')}</select></div>
      <div class="field"><label class="field-label" for="jPlannedEntry">planned entry</label><input class="input input-mono" id="jPlannedEntry" type="number" step="any" value="${escapeHtml(entry.plannedEntry ?? '')}" placeholder="optional"></div>
      <div class="field"><label class="field-label" for="jPlannedSl">planned stop loss</label><input class="input input-mono" id="jPlannedSl" type="number" step="any" value="${escapeHtml(entry.plannedStopLoss ?? '')}" placeholder="optional"></div>
      <div class="field"><label class="field-label" for="jPlannedTp">planned take profit</label><input class="input input-mono" id="jPlannedTp" type="number" step="any" value="${escapeHtml(entry.plannedTakeProfit ?? '')}" placeholder="optional"></div>
    </div>
    <div class="field"><label class="field-label" for="jTrigger">why i wanted to enter</label><textarea class="textarea" id="jTrigger" rows="4" placeholder="trigger, context, confluence...">${escapeHtml(entry.trigger || '')}</textarea></div>
    <div class="field"><label class="field-label" for="jOutcome">how it played out</label><textarea class="textarea" id="jOutcome" rows="4" placeholder="what happened after? did it hit levels? what did you learn?">${escapeHtml(entry.outcome || '')}</textarea></div>
    <div class="field-hint" id="jError" style="color:var(--loss)"></div>
    <div class="form-actions" style="justify-content:space-between">
      <div class="row" style="gap:8px">
        <button type="submit" class="btn btn-primary">${entry.id ? 'save changes' : 'save idea'}</button>
        <button type="button" class="btn btn-ghost" data-drawer-close>cancel</button>
      </div>
      <div id="jDeleteWrap"></div>
    </div>
  </form>`;
}

export async function renderUnexecutedIdeas(container, { params }) {
  const [entries, tags, settings] = await Promise.all([getAllJournalEntries(), getTags(), getSettings()]);
  let list = sortByDateDesc(entries);
  const state = {
    pair: params.get('pair') || '',
    direction: params.get('direction') || '',
    result: params.get('result') || ''
  };

  function applyFilters(items) {
    return items.filter((e) => {
      if (state.pair && e.pair !== state.pair) return false;
      if (state.direction && e.direction !== state.direction) return false;
      if (state.result && e.result !== state.result) return false;
      return true;
    });
  }

  function renderList() {
    const rows = applyFilters(list);
    const body = container.querySelector('#journalBody');
    const count = container.querySelector('#journalCount');
    if (count) count.textContent = `${rows.length} idea${rows.length === 1 ? '' : 's'}`;
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="6" class="muted" style="padding:18px">no unexecuted ideas yet.</td></tr>`;
      return;
    }
    body.innerHTML = rows.map((e) => `
      <tr class="row-click" data-journal-id="${escapeHtml(e.id)}">
        <td class="num">${escapeHtml(fmtDateTime(e.date))}</td>
        <td><span class="num">${escapeHtml(e.pair || '—')}</span> <span class="muted">${escapeHtml(e.direction || '')}</span></td>
        <td>${escapeHtml(e.setup || '—')}</td>
        <td>${resultPill(e.result)}</td>
        <td class="muted" style="max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(e.trigger || '—')}</td>
        <td class="muted" style="max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(e.outcome || '—')}</td>
      </tr>`).join('');
  }

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="Unexecuted ideas">~/unexecuted ideas</h1>
        <p class="page-subtitle">log trades you considered but didn't take, then review how they played out.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" id="newIdeaBtn">log unexecuted idea</button>
      </div>
    </div>

    <section class="card card-pad" data-reveal>
      <div class="card-header">
        <div><h2 class="card-title">unexecuted ideas</h2><p class="card-meta" id="journalCount"></p></div>
        <div class="filters" style="margin:0">
          <select class="select" id="jFilterPair" style="width:auto;min-width:120px">
            <option value="">all pairs</option>
            ${INSTRUMENTS.map((i) => option(i.value, state.pair, i.value)).join('')}
          </select>
          <select class="select" id="jFilterDir" style="width:auto;min-width:120px">
            <option value="">all directions</option>
            ${option('Long', state.direction)}${option('Short', state.direction)}
          </select>
          <select class="select" id="jFilterResult" style="width:auto;min-width:140px">
            <option value="">all results</option>
            ${RESULT_OPTIONS.map((r) => option(r.value, state.result, r.label)).join('')}
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>date</th><th>pair</th><th>setup</th><th>result</th><th>why enter</th><th>how it played out</th></tr></thead>
          <tbody id="journalBody"></tbody>
        </table>
      </div>
    </section>
  `, { revealKey: 'unexecuted-ideas' });

  renderList();

  function openJournalDrawer(existing = null) {
    const entry = existing ? { ...existing } : emptyEntry(settings);
    const drawer = openDrawer({
      title: existing ? 'edit unexecuted idea' : 'log unexecuted idea',
      subtitle: existing ? fmtDateTime(entry.date) : 'capture the setup before you forget it',
      content: formHtml(entry, tags, settings)
    });
    const root = drawer.root;
    const form = root.querySelector('#journalForm');
    const err = root.querySelector('#jError');

    root.querySelector('#jDate').addEventListener('change', () => {
      if (existing) return;
      const iso = localInputToISO(root.querySelector('#jDate').value);
      root.querySelector('#jSession').value = detectSession(iso, settings.brokerOffsetHours ?? 0);
    });

    if (existing) {
      const wrap = root.querySelector('#jDeleteWrap');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-sm btn-danger';
      delBtn.textContent = 'delete';
      wrap.appendChild(delBtn);
      delBtn.addEventListener('click', () => {
        confirmInline(wrap, {
          message: 'Delete this unexecuted idea entry? This cannot be undone.',
          confirmLabel: 'Delete entry',
          onConfirm: async () => {
            await deleteJournalEntry(existing.id);
            list = list.filter((x) => x.id !== existing.id);
            drawer.close();
            renderList();
            toast('unexecuted idea deleted.');
          }
        });
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const trigger = String(root.querySelector('#jTrigger').value || '').trim();
      if (!trigger) { err.textContent = '“why i wanted to enter” is required.'; return; }
      const payload = {
        ...(existing || {}),
        date: localInputToISO(root.querySelector('#jDate').value),
        pair: root.querySelector('#jPair').value,
        direction: root.querySelector('#jDirection').value,
        session: root.querySelector('#jSession').value,
        setup: root.querySelector('#jSetup').value,
        result: root.querySelector('#jResult').value || 'unknown',
        plannedEntry: parseNum(root.querySelector('#jPlannedEntry').value),
        plannedStopLoss: parseNum(root.querySelector('#jPlannedSl').value),
        plannedTakeProfit: parseNum(root.querySelector('#jPlannedTp').value),
        trigger,
        outcome: String(root.querySelector('#jOutcome').value || '').trim(),
        notes: existing?.notes || ''
      };
      try {
        const saved = await putJournalEntry(payload);
        list = [saved, ...list.filter((x) => x.id !== saved.id)].sort((a,b)=> (new Date(b.date||b.createdAt).getTime()) - (new Date(a.date||a.createdAt).getTime()));
        drawer.close();
        renderList();
        toast(existing ? 'unexecuted idea updated.' : 'unexecuted idea saved.');
      } catch (error) {
        console.error(error);
        err.textContent = `could not save: ${error?.message || error}`;
      }
    });
  }

  container.querySelector('#newIdeaBtn').addEventListener('click', () => openJournalDrawer(null));
  container.querySelector('#jFilterPair').addEventListener('change', (e) => { state.pair = e.target.value; renderList(); });
  container.querySelector('#jFilterDir').addEventListener('change', (e) => { state.direction = e.target.value; renderList(); });
  container.querySelector('#jFilterResult').addEventListener('change', (e) => { state.result = e.target.value; renderList(); });
  container.querySelector('#journalBody').addEventListener('click', (e) => {
    const row = e.target.closest('[data-journal-id]');
    if (!row) return;
    const entry = list.find((x) => String(x.id) === String(row.getAttribute('data-journal-id')));
    if (entry) openJournalDrawer(entry);
  });
}
