/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getSettings, putSettings, getAccounts, getAllTrades, getTransactions, normalizeSystem } from '../db.js';
import { balanceAtEntry } from '../calc.js';
import { renderPage, toast } from '../ui.js';
import { escapeHtml, uid, fmtMoneyCurrency, roundCents } from '../utils.js';

function createCriterion() {
  return { id: uid('criterion'), label: '', active: true };
}

function createModel() {
  return { id: uid('model'), name: '', description: '', setups: [], active: true, criteria: [createCriterion()] };
}

function createCheck() {
  return { id: uid('mng'), label: '', active: true };
}

function attr(value) {
  return escapeHtml(String(value));
}

function textField(label, id, value, placeholder = '', rows = 4, hint = '') {
  return `<div class="field" style="margin-top:12px">
    <label class="field-label" for="${id}">${escapeHtml(label)}</label>
    <textarea class="textarea" id="${id}" rows="${rows}" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value || '')}</textarea>
    ${hint ? `<div class="field-hint">${escapeHtml(hint)}</div>` : ''}
  </div>`;
}

function riskHint(settings, accounts, trades, transactions) {
  const account = accounts.find((a) => String(a.id) === String(settings.activeAccountId || ''));
  if (!account) return 'no active account selected. account risk appears here once one is active.';
  const pct = Number(account.riskPerTradePct);
  const balance = balanceAtEntry({ account, trades, transactions, entryDate: new Date().toISOString() });
  const amount = Number.isFinite(balance) && Number.isFinite(pct) && pct >= 0 ? roundCents(balance * (pct / 100)) : null;
  const amountText = amount === null ? 'set a starting balance to see the amount' : `${fmtMoneyCurrency(amount, account.currency || 'USD')} per trade`;
  return `${account.name} · ${Number.isFinite(pct) ? pct.toFixed(2) : 'n/a'}% · ${amountText}. the text below is your own rule.`;
}

function modelHtml(model) {
  const id = attr(model.id);
  return `<div class="card" style="padding:14px;margin-top:12px">
    <div class="row" style="gap:8px;align-items:center">
      <label class="check-row" style="gap:6px"><input type="checkbox" data-model-active="${id}" ${model.active !== false ? 'checked' : ''}><span>active</span></label>
      <input class="input" data-model-name="${id}" value="${attr(model.name)}" placeholder="entry model name" style="flex:1">
      <button type="button" class="btn btn-ghost btn-sm" data-model-del="${id}">remove</button>
    </div>
    <div class="field" style="margin-top:10px"><textarea class="textarea" data-model-desc="${id}" rows="2" placeholder="how this entry model works">${escapeHtml(model.description || '')}</textarea></div>
    <div class="field" style="margin-top:10px"><input class="input" data-model-setups="${id}" value="${attr((model.setups || []).join(', '))}" placeholder="setups, comma separated"><div class="field-hint">linked setup tags, comma separated.</div></div>
    <div class="field-hint" style="margin-top:12px">criteria</div>
    <div class="stack" style="gap:6px;margin-top:6px">
      ${(model.criteria || []).map((criterion) => {
        const cid = attr(criterion.id);
        return `<div class="row" style="gap:8px;align-items:center">
          <input type="checkbox" data-criterion-active="${id}" data-criterion-id="${cid}" ${criterion.active !== false ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent);flex:0 0 auto">
          <input class="input" data-criterion-label="${id}" data-criterion-id="${cid}" value="${attr(criterion.label)}" placeholder="criterion" style="flex:1">
          <button type="button" class="btn btn-ghost btn-sm" data-criterion-del="${id}" data-criterion-id="${cid}">remove</button>
        </div>`;
      }).join('') || '<div class="muted" style="font-size:13px">no criteria yet.</div>'}
    </div>
    <button type="button" class="btn btn-ghost btn-sm" data-add-criterion="${id}" style="margin-top:8px">add criterion</button>
  </div>`;
}

function checkHtml(check) {
  const id = attr(check.id);
  return `<div class="row" style="gap:8px;align-items:center;margin-top:6px">
    <input type="checkbox" data-check-active="${id}" ${check.active !== false ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent);flex:0 0 auto">
    <input class="input" data-check-label="${id}" value="${attr(check.label)}" placeholder="question asked when closing" style="flex:1">
    <button type="button" class="btn btn-ghost btn-sm" data-check-del="${id}">remove</button>
  </div>`;
}

export async function renderSystems(container) {
  const [settings, accounts, trades, transactions] = await Promise.all([getSettings(), getAccounts(), getAllTrades(), getTransactions()]);
  let draft = normalizeSystem(settings.system);
  const hint = riskHint(settings, accounts, trades, transactions);

  function readForm() {
    const value = (selector) => String(container.querySelector(selector)?.value ?? '').trim();
    const checked = (selector) => !!container.querySelector(selector)?.checked;
    const models = draft.entryCriteria.models.map((model) => {
      const mid = CSS.escape(String(model.id));
      const criteria = model.criteria.map((criterion) => {
        const cid = CSS.escape(String(criterion.id));
        return {
          id: criterion.id,
          label: value(`[data-criterion-label="${mid}"][data-criterion-id="${cid}"]`),
          active: checked(`[data-criterion-active="${mid}"][data-criterion-id="${cid}"]`)
        };
      });
      return {
        id: model.id,
        name: value(`[data-model-name="${mid}"]`),
        description: value(`[data-model-desc="${mid}"]`),
        setups: value(`[data-model-setups="${mid}"]`).split(',').map((s) => s.trim()).filter(Boolean),
        active: checked(`[data-model-active="${mid}"]`),
        criteria
      };
    });
    const checks = draft.inTradeManagement.checks.map((check) => {
      const cid = CSS.escape(String(check.id));
      return {
        id: check.id,
        label: value(`[data-check-label="${cid}"]`),
        active: checked(`[data-check-active="${cid}"]`)
      };
    });
    return normalizeSystem({
      strategy: value('#systemStrategy'),
      lookingFor: value('#systemLookingFor'),
      entryProcess: value('#systemEntryProcess'),
      risk: value('#systemRisk'),
      targets: value('#systemTargets'),
      entryCriteria: { notes: value('#entryCriteriaNotes'), models },
      inTradeManagement: { notes: value('#managementNotes'), checks },
      exitCriteria: value('#systemExit'),
      notes: value('#systemNotes'),
      updatedAt: draft.updatedAt
    });
  }

  function bind() {
    const form = container.querySelector('#systemForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const next = readForm();
        next.updatedAt = new Date().toISOString();
        await putSettings({ system: next });
        draft = next;
        toast('system saved.');
        render();
      } catch (err) {
        console.error(err);
        toast(`could not save system: ${err?.message || err}`, { error: true, timeout: 4200 });
      }
    });

    function editAndRender(mutator) {
      draft = readForm();
      mutator(draft);
      render();
    }

    container.querySelectorAll('[data-add-model]').forEach((btn) => btn.addEventListener('click', () => editAndRender((next) => {
      next.entryCriteria.models.push(createModel());
    })));
    container.querySelectorAll('[data-model-del]').forEach((btn) => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-model-del');
      editAndRender((next) => { next.entryCriteria.models = next.entryCriteria.models.filter((m) => String(m.id) !== String(id)); });
    }));
    container.querySelectorAll('[data-add-criterion]').forEach((btn) => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-criterion');
      editAndRender((next) => {
        const model = next.entryCriteria.models.find((m) => String(m.id) === String(id));
        if (model) model.criteria.push(createCriterion());
      });
    }));
    container.querySelectorAll('[data-criterion-del]').forEach((btn) => btn.addEventListener('click', () => {
      const modelId = btn.getAttribute('data-criterion-del');
      const criterionId = btn.getAttribute('data-criterion-id');
      editAndRender((next) => {
        const model = next.entryCriteria.models.find((m) => String(m.id) === String(modelId));
        if (model) model.criteria = model.criteria.filter((c) => String(c.id) !== String(criterionId));
      });
    }));
    container.querySelectorAll('[data-add-check]').forEach((btn) => btn.addEventListener('click', () => editAndRender((next) => {
      next.inTradeManagement.checks.push(createCheck());
    })));
    container.querySelectorAll('[data-check-del]').forEach((btn) => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-check-del');
      editAndRender((next) => { next.inTradeManagement.checks = next.inTradeManagement.checks.filter((c) => String(c.id) !== String(id)); });
    }));
  }

  function render() {
    renderPage(container, `
      <div class="page-header" data-reveal>
        <div>
          <h1 class="page-title" aria-label="System">~/system</h1>
          <p class="page-subtitle">your trading system, explained from start to finish.</p>
        </div>
        <div class="page-actions">
          <a class="btn btn-ghost" href="#/dashboard">dashboard</a>
        </div>
      </div>

      <form class="card card-pad" id="systemForm" data-reveal>
        <div class="form-section">
          <div class="form-section-title">strategy</div>
          <div class="field-hint">explain the whole playbook: the setup, the context, the trigger, and how the trade resolves.</div>
          ${textField('strategy from start to finish', 'systemStrategy', draft.strategy, 'write your strategy from beginning to end...', 12)}
          ${textField('what you look for', 'systemLookingFor', draft.lookingFor, 'market conditions, pairs, sessions, news filters...', 5)}
          ${textField('how you enter', 'systemEntryProcess', draft.entryProcess, 'the sequence you follow before and at entry...', 5)}
        </div>

        <div class="form-section">
          <div class="form-section-title">risk and targets</div>
          <div class="field-hint">${escapeHtml(hint)}</div>
          ${textField('how much you risk', 'systemRisk', draft.risk, 'risk rule, sizing rule, max loss...', 5)}
          ${textField('targets', 'systemTargets', draft.targets, 'target R, profit goal, minimum RR...', 5)}
        </div>

        <div class="form-section">
          <div class="form-section-title">entry criteria</div>
          <div class="field-hint">entry models are listed here with the criteria you check when a trade is entered.</div>
          ${textField('entry criteria notes', 'entryCriteriaNotes', draft.entryCriteria.notes, 'anything that applies to every entry model...', 4)}
          <div class="stack" style="gap:0;margin-top:12px">
            ${draft.entryCriteria.models.map(modelHtml).join('') || '<div class="muted" style="font-size:13px">no entry models yet. add one below.</div>'}
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-add-model style="margin-top:12px">add entry model</button>
        </div>

        <div class="form-section">
          <div class="form-section-title">in-trade management</div>
          <div class="field-hint">these questions power the close-trade checklist. a checked answer means the action happened and is saved as a violation.</div>
          ${textField('management notes', 'managementNotes', draft.inTradeManagement.notes, 'rules for stops, targets, adding, trailing...', 4)}
          <div class="stack" style="gap:0">
            ${draft.inTradeManagement.checks.map(checkHtml).join('') || '<div class="muted" style="font-size:13px">no management questions yet.</div>'}
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-add-check style="margin-top:12px">add management question</button>
        </div>

        <div class="form-section">
          <div class="form-section-title">exit criteria</div>
          ${textField('exit criteria', 'systemExit', draft.exitCriteria, 'when you close, what confirms the exit, time stops...', 6)}
          ${textField('anything else', 'systemNotes', draft.notes, 'the rest of the system...', 6)}
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary">save system</button>
          <a class="btn btn-ghost" href="#/dashboard">cancel</a>
          ${draft.updatedAt ? `<span class="field-hint">saved ${escapeHtml(String(draft.updatedAt).slice(0, 10))}</span>` : ''}
        </div>
      </form>
    `, { revealKey: 'system' });
    bind();
  }

  render();
}
