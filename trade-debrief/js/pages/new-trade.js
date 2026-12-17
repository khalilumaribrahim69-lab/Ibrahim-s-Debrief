/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getTrade, putTrade, getSettings, normalizeSystem, getTags, saveTagList, getAccounts, putSettings, getAllTrades, getTransactions } from '../db.js';
import { normalizeTrade, normalizeSystemSnapshot, systemSnapshotViolations, calcPnl, calcR, detectSession, isTradeClosed, calcRiskAmount, calcRiskPct, balanceAtEntry, suggestedLotSize, contractSizeForPair, normalizeInstrumentPair, isSupportedInstrument, INSTRUMENTS } from '../calc.js';
import { renderPage, toast, bindScreenshotFallbacks } from '../ui.js';
import { escapeHtml, nowLocalInput, toLocalInputValue, localInputToISO, parseNum, uid, fmtMoneyCurrency, roundCents } from '../utils.js';
import { fileToScreenshot, screenshotUrl, screenshotIssue, releaseScreenshotUrl } from '../screenshots.js';

const NEWS_OPTIONS = ['None', 'NFP', 'CPI', 'FOMC', 'Other'];

function option(value, current, label = value) {
  return `<option value="${escapeHtml(value)}" ${String(value) === String(current) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
}

function chipHtml(list, selected = [], cls = '') {
  const set = new Set((selected || []).map((v) => String(v).toLowerCase()));
  return (list || []).map((item) => {
    const on = set.has(String(item).toLowerCase());
    return `<button type="button" class="chip ${cls} ${on ? 'is-selected' : ''}" data-chip="${escapeHtml(item)}">${escapeHtml(item)}</button>`;
  }).join('');
}

function detailBlock(label, value) {
  if (!value) return '';
  return `<div class="detail-block"><div class="detail-label">${escapeHtml(label)}</div><div class="detail-value" style="white-space:pre-wrap">${escapeHtml(value)}</div></div>`;
}

function snapshotFromSystem(system, storedChecks = []) {
  const entryModels = (system.entryCriteria?.models || []).filter((m) => m.active !== false).map((model) => ({
    id: model.id,
    name: model.name,
    description: model.description,
    setups: model.setups,
    selected: true,
    criteria: (model.criteria || []).filter((c) => c.active !== false).map((c) => ({ id: c.id, label: c.label, active: true, met: true }))
  }));
  const managementChecks = (storedChecks.length ? storedChecks : (system.inTradeManagement?.checks || []).filter((c) => c.active !== false))
    .map((c) => ({ id: c.id, label: c.label, active: c.active !== false, checked: !!c.checked }));
  return normalizeSystemSnapshot({
    updatedAt: system.updatedAt,
    strategy: system.strategy,
    lookingFor: system.lookingFor,
    entryProcess: system.entryProcess,
    risk: system.risk,
    targets: system.targets,
    exitCriteria: system.exitCriteria,
    notes: system.notes,
    entryCriteriaNotes: system.entryCriteria?.notes,
    inTradeManagementNotes: system.inTradeManagement?.notes,
    entryModels,
    managementChecks
  });
}

function snapshotSource(system, stored) {
  const saved = normalizeSystemSnapshot(stored);
  if (saved.entryModels.length) return saved;
  const generated = snapshotFromSystem(system, saved.managementChecks);
  const textFields = ['strategy', 'lookingFor', 'entryProcess', 'risk', 'targets', 'exitCriteria', 'notes', 'entryCriteriaNotes', 'inTradeManagementNotes'];
  for (const key of textFields) if (!generated[key] && saved[key]) generated[key] = saved[key];
  return normalizeSystemSnapshot(generated);
}

function systemSummaryHtml(snapshot) {
  const blocks = [
    detailBlock('strategy', snapshot.strategy),
    detailBlock('looking for', snapshot.lookingFor),
    detailBlock('entry process', snapshot.entryProcess),
    detailBlock('risk', snapshot.risk),
    detailBlock('targets', snapshot.targets),
    detailBlock('entry notes', snapshot.entryCriteriaNotes),
    detailBlock('management notes', snapshot.inTradeManagementNotes),
    detailBlock('exit criteria', snapshot.exitCriteria),
    detailBlock('notes', snapshot.notes)
  ].join('');
  return `<div class="form-section" style="padding:12px">
    <details>
      <summary class="form-section-title" style="cursor:pointer">system summary</summary>
      <div class="detail-grid" style="margin-top:12px">${blocks || '<div class="field-hint">no system details yet. write them on the system page.</div>'}</div>
    </details>
  </div>`;
}

function entryModelsHtml(snapshot) {
  const models = snapshot.entryModels;
  if (!models.length) return '<div class="field-hint">no active entry models yet. add them on the <a href="#/system">system page</a>.</div>';
  return models.map((model, modelIndex) => {
    const key = model.id || `model_${modelIndex}`;
    const criteria = model.criteria.length
      ? model.criteria.map((criterion, criterionIndex) => `
        <label class="check-row"><input type="checkbox" data-entry-criterion="${escapeHtml(key)}" data-criterion-index="${criterionIndex}" ${criterion.met ? 'checked' : ''}><span>${escapeHtml(criterion.label)}</span></label>`).join('')
      : '<div class="field-hint">no criteria for this model.</div>';
    return `<div class="card" style="padding:12px;margin-top:10px">
      <label class="check-row"><input type="checkbox" data-entry-model="${escapeHtml(key)}" ${model.selected !== false ? 'checked' : ''}><span><strong>${escapeHtml(model.name || `entry model ${modelIndex + 1}`)}</strong></span></label>
      ${model.description ? `<div class="field-hint" style="margin-top:6px;white-space:pre-wrap">${escapeHtml(model.description)}</div>` : ''}
      ${model.setups.length ? `<div class="field-hint" style="margin-top:6px">setups: ${escapeHtml(model.setups.join(', '))}</div>` : ''}
      <div class="checklist" style="margin-top:10px">${criteria}</div>
    </div>`;
  }).join('');
}

function readEntrySnapshot(root, base) {
  const entryModels = base.entryModels.map((model, modelIndex) => {
    const key = model.id || `model_${modelIndex}`;
    const selectedInput = root.querySelector(`[data-entry-model="${CSS.escape(key)}"]`);
    return {
      ...model,
      selected: !!selectedInput?.checked,
      criteria: model.criteria.map((criterion, criterionIndex) => {
        const input = root.querySelector(`[data-entry-criterion="${CSS.escape(key)}"][data-criterion-index="${criterionIndex}"]`);
        return { ...criterion, met: !!input?.checked };
      })
    };
  });
  return normalizeSystemSnapshot({ ...base, entryModels });
}

function getSelectedChips(root, selector) {
  return [...root.querySelectorAll(`${selector}.is-selected`)].map((el) => el.getAttribute('data-chip')).filter(Boolean);
}

function calcPreview(root, settings, account, allTrades, transactions, existingId) {
  const direction = root.querySelector('#direction').value;
  const entry = parseNum(root.querySelector('#entry').value);
  const exit = parseNum(root.querySelector('#exit').value);
  const stopLoss = parseNum(root.querySelector('#stopLoss').value);
  const lotSize = parseNum(root.querySelector('#lotSize').value);
  const contractSize = parseNum(root.dataset.contractSize ?? settings?.contractSize ?? 100);
  const pnl = calcPnl({ direction, entry, exit, lotSize, contractSize });
  const r = calcR({ direction, entry, stopLoss, exit });
  const pnlEl = root.querySelector('#calcPnl');
  const rEl = root.querySelector('#calcR');
  pnlEl.textContent = pnl === null ? '—' : fmtMoneyCurrency(pnl, account?.currency || 'USD');
  pnlEl.className = `stat-value ${pnl > 0 ? 'value-positive' : pnl < 0 ? 'value-negative' : ''}`;
  pnlEl.style.fontSize = '20px';
  rEl.textContent = r === null ? '—' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`;
  rEl.className = `stat-value ${r > 0 ? 'value-positive' : r < 0 ? 'value-negative' : ''}`;
  rEl.style.fontSize = '20px';

  const riskAmount = calcRiskAmount({ direction, entry, stopLoss, lotSize, contractSize });
  const entryDate = localInputToISO(root.querySelector('#date').value);
  const bal = account ? balanceAtEntry({ account, trades: (allTrades || []).filter(t => t.id !== existingId), transactions: transactions || [], entryDate }) : null;
  const riskPct = calcRiskPct(riskAmount, bal);
  const suggested = account ? suggestedLotSize({ balanceAtEntry: bal, riskPerTradePct: account.riskPerTradePct, entry, stopLoss, contractSize }) : null;
  const riskAmtEl = root.querySelector('#calcRiskAmt');
  const riskPctEl = root.querySelector('#calcRiskPct');
  const balEl = root.querySelector('#calcBalAtEntry');
  const sugEl = root.querySelector('#calcSuggestedLot');
  const warnEl = root.querySelector('#riskLimitWarn');
  const currency = account?.currency || 'USD';
  if (riskAmtEl) riskAmtEl.textContent = riskAmount === null ? '—' : fmtMoneyCurrency(riskAmount, currency);
  if (riskPctEl) riskPctEl.textContent = riskPct === null ? '—' : `${riskPct.toFixed(2)}%`;
  if (balEl) balEl.textContent = bal === null ? '—' : fmtMoneyCurrency(bal, currency);
  if (sugEl) sugEl.textContent = suggested === null ? 'n/a' : String(suggested.toFixed(2));
  const limit = Number(account?.riskPerTradePct);
  const breached = Number.isFinite(riskPct) && Number.isFinite(limit) && riskPct > limit + 1e-9;
  if (warnEl) warnEl.innerHTML = breached ? `<span class="pill pill-warn">risk limit exceeded (${riskPct.toFixed(2)}% > ${limit}%)</span>` : '';
  return { riskAmount: riskAmount === null ? null : roundCents(riskAmount), riskPct: riskPct === null ? null : Math.round(riskPct*100)/100, balanceAtEntry: bal === null ? null : roundCents(bal), riskLimitBreached: breached };
}

export async function renderNewTrade(container, { params }) {
  const [settings, tags, accounts, allTrades, transactions] = await Promise.all([getSettings(), getTags(), getAccounts(), getAllTrades(), getTransactions()]);
  const id = params.get('id');
  const existing = id ? await getTrade(id) : null;
  const system = normalizeSystem(settings.system);
  const baseSnapshot = snapshotSource(system, existing?.systemSnapshot);
  const presetDate = params.get('date');
  const defaultDate = presetDate ? `${presetDate}T${new Date().toTimeString().slice(0,5)}` : nowLocalInput();
  const visibleAccounts = accounts.filter((a) => !a.archived || String(a.id) === String(existing?.accountId || settings.activeAccountId || ''));
  const trade = existing || {
    date: localInputToISO(defaultDate),
    pair: settings.defaultPair || 'XAUUSD',
    direction: 'Long',
    lotSize: settings.defaultLotSize ?? 0.1,
    entry: '',
    stopLoss: '',
    takeProfit: '',
    exit: '',
    pnl: '',
    rMultiple: '',
    session: detectSession(new Date(defaultDate), settings.brokerOffsetHours ?? 0),
    newsFlag: 'None',
    setup: '',
    emotions: [],
    mistakes: [],
    ruleViolations: [],
    systemSnapshot: baseSnapshot,
    screenshots: { before: null, after: null },
    notes: '',
    contractSize: settings.contractSize ?? 100,
    source: 'Manual',
    accountId: settings.activeAccountId || (visibleAccounts[0]?.id || '')
  };

  let beforeShot = existing?.screenshots?.before || null;
  let afterShot = existing?.screenshots?.after || null;
  let setupList = tags.setups || [];
  let mistakeList = tags.mistakes || [];
  let emotionList = tags.emotions || [];

  renderPage(container, `
    <div class="page-header" data-reveal>
      <div>
        <h1 class="page-title" aria-label="${existing ? 'Edit trade' : 'New trade'}">${existing ? '~/trade-history/edit' : '~/new-trade'}</h1>
        <p class="page-subtitle">log a trade in under 30 seconds. leave exit empty to save it as an open position.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-ghost" href="#/trades">cancel</a>
      </div>
    </div>

    <form class="card card-pad" id="tradeForm" data-reveal>
      <div class="form-grid">
        <div class="field"><label class="field-label" for="date">date and time</label><input class="input" id="date" name="date" type="datetime-local" required value="${escapeHtml(toLocalInputValue(trade.date))}"></div>
        <div class="field"><label class="field-label" for="accountId">account</label><select class="select" id="accountId"><option value="">no account</option>${visibleAccounts.map((a) => option(a.id, trade.accountId || '', `${a.name} (${a.currency || 'USD'})`)).join('')}</select><div class="field-hint" id="accountRiskHint">manage accounts in settings.</div></div>
        <div class="field"><label class="field-label" for="pair">pair</label><select class="select" id="pair" name="pair" required>
          ${['BTCUSD','XAUUSD','XAGUSD'].map((p)=>`<option value="${p}" ${String(trade.pair||'').toUpperCase()===p?'selected':''}>${p}</option>`).join('')}
        </select><div class="field-hint" id="pairHint"></div></div>
        <div class="field"><label class="field-label" for="direction">direction</label><select class="select" id="direction" name="direction">${option('Long', trade.direction)}${option('Short', trade.direction)}</select></div>
        <div class="field"><label class="field-label" for="lotSize">lot size</label><input class="input input-mono" id="lotSize" name="lotSize" type="number" step="0.01" min="0" value="${escapeHtml(trade.lotSize ?? '')}" placeholder="0.10"></div>

        <div class="field"><label class="field-label" for="entry">opening price</label><input class="input input-mono" id="entry" name="entry" type="number" step="any" value="${escapeHtml(trade.entry ?? '')}" placeholder="0.00"></div>
        <div class="field"><label class="field-label" for="stopLoss">stop loss</label><input class="input input-mono" id="stopLoss" name="stopLoss" type="number" step="any" value="${escapeHtml(trade.stopLoss ?? '')}" placeholder="0.00"></div>
        <div class="field"><label class="field-label" for="takeProfit">take profit</label><input class="input input-mono" id="takeProfit" name="takeProfit" type="number" step="any" value="${escapeHtml(trade.takeProfit ?? '')}" placeholder="0.00"></div>
        <div class="field"><label class="field-label" for="exit">exit price</label><input class="input input-mono" id="exit" name="exit" type="number" step="any" value="${escapeHtml(trade.exit ?? '')}" placeholder="optional (leave empty to keep open)"><div class="field-hint">leave empty to save as an open position. closing details are added later.</div></div>

        <div class="field"><label class="field-label" for="pnl">P&L</label><input class="input input-mono" id="pnl" name="pnl" type="number" step="any" value="${escapeHtml(trade.pnl ?? '')}" placeholder="Calculated if empty"><div class="field-hint">Broker/imported value overrides calculation.</div></div>
        <div class="field"><label class="field-label" for="rMultiple">R multiple</label><input class="input input-mono" id="rMultiple" name="rMultiple" type="number" step="any" value="${escapeHtml(trade.rMultiple ?? '')}" placeholder="Calculated if empty"></div>
        <div class="field"><label class="field-label" for="session">session</label><select class="select" id="session" name="session">${option('Asian', trade.session || detectSession(trade.date, settings.brokerOffsetHours))}${option('London', trade.session || detectSession(trade.date, settings.brokerOffsetHours))}${option('New York', trade.session || detectSession(trade.date, settings.brokerOffsetHours))}</select><div class="field-hint">Auto-detected from UTC + broker offset.</div></div>
        <div class="field"><label class="field-label" for="newsFlag">News flag</label><select class="select" id="newsFlag" name="newsFlag">${NEWS_OPTIONS.map((n) => option(n, trade.newsFlag || 'None')).join('')}</select></div>
        <div class="field"><label class="field-label" for="setup">setup</label><select class="select" id="setup" name="setup"><option value="">select setup</option>${setupList.map((s) => option(s, trade.setup || '')).join('')}</select></div>
        <div class="field span-3">
          <div class="stat-label">calculated preview</div>
          <div style="display:flex;gap:24px;flex-wrap:wrap">
            <div><div class="field-hint">P&L</div><div id="calcPnl" class="stat-value" style="font-size:20px">—</div></div>
            <div><div class="field-hint">R multiple</div><div id="calcR" class="stat-value" style="font-size:20px">—</div></div>
            <div><div class="field-hint">risk amount</div><div id="calcRiskAmt" class="stat-value num" style="font-size:20px">—</div></div>
            <div><div class="field-hint">risk % (at entry)</div><div id="calcRiskPct" class="stat-value num" style="font-size:20px">—</div></div>
            <div><div class="field-hint">balance at entry</div><div id="calcBalAtEntry" class="stat-value num" style="font-size:20px">—</div></div>
            <div><div class="field-hint">suggested lot size</div><div id="calcSuggestedLot" class="stat-value num" style="font-size:20px">—</div></div>
          </div>
          <div id="riskLimitWarn" style="margin-top:8px"></div>
          <div class="field-hint" style="margin-top:8px">suggested lot uses account risk % and stop distance. hint only; never auto-applied.</div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">system entry criteria</div>
        <div class="field-hint" style="margin-bottom:10px">criteria are snapshotted at entry. uncheck anything you did not meet; close answers cannot change this snapshot. edit the system on the <a href="#/system">system page</a>.</div>
        ${systemSummaryHtml(baseSnapshot)}
        <div id="entryModelsWrap">${entryModelsHtml(baseSnapshot)}</div>
        <div class="field-hint" style="margin-top:8px" id="violationCount"></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">Mistake tags</div>
        <div class="chips" id="mistakeChips">${chipHtml(mistakeList, trade.mistakes, 'mistake')}</div>
        <div class="row" style="margin-top:12px;max-width:360px"><input class="input" id="newMistake" type="text" placeholder="add custom mistake"><button type="button" class="btn btn-ghost btn-sm" id="addMistake">add</button></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">Emotion tags</div>
        <div class="chips" id="emotionChips">${chipHtml(emotionList, trade.emotions, 'emotion')}</div>
        <div class="row" style="margin-top:12px;max-width:360px"><input class="input" id="newEmotion" type="text" placeholder="add custom emotion"><button type="button" class="btn btn-ghost btn-sm" id="addEmotion">add</button></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">Screenshots</div>
        <div class="screenshot-grid">
          <div>
            <div class="field-label" style="margin-bottom:8px">before</div>
            <div class="screenshot-box screenshot-box-input" id="beforeBox" role="button" tabindex="0" aria-label="upload before screenshot"><div class="screenshot-empty">click to upload, or paste an image</div></div>
            <div class="row" style="margin-top:8px">
              <label class="btn btn-ghost btn-sm" style="position:relative;overflow:hidden">choose file<input type="file" accept="image/*" id="beforeFile" style="position:absolute;inset:0;opacity:0"></label>
              <button type="button" class="btn btn-ghost btn-sm" id="beforeclear">remove</button>
            </div>
          </div>
          <div>
            <div class="field-label" style="margin-bottom:8px">after</div>
            <div class="screenshot-box screenshot-box-input" id="afterBox" role="button" tabindex="0" aria-label="upload after screenshot"><div class="screenshot-empty">click to upload, or paste an image</div></div>
            <div class="row" style="margin-top:8px">
              <label class="btn btn-ghost btn-sm" style="position:relative;overflow:hidden">choose file<input type="file" accept="image/*" id="afterFile" style="position:absolute;inset:0;opacity:0"></label>
              <button type="button" class="btn btn-ghost btn-sm" id="afterclear">remove</button>
            </div>
          </div>
        </div>
        <div class="field-hint" style="margin-top:8px">click a box or choose file. paste from clipboard while this page is focused. images are resized to about 1600px wide and stored as WebP.</div>
      </div>

      <div class="form-section">
        <div class="field full"><label class="field-label" for="notes">notes</label><textarea class="textarea" id="notes" name="notes" rows="5" placeholder="Context, execution, lessons...">${escapeHtml(trade.notes || '')}</textarea></div>
      </div>

      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${existing ? 'save changes' : 'save trade'}</button>
        <a class="btn btn-ghost" href="#/trades">cancel</a>
      </div>
    </form>
  `, { revealKey: 'new-trade' });

  const root = container;
  const form = root.querySelector('#tradeForm');
  const dateInput = root.querySelector('#date');
  const sessionSelect = root.querySelector('#session');

  function getSelectedAccount() {
    const id = root.querySelector('#accountId').value;
    return visibleAccounts.find((a) => String(a.id) === String(id)) || null;
  }

  function updateSessionFromDate() {
    const iso = localInputToISO(dateInput.value);
    sessionSelect.value = detectSession(new Date(iso), settings.brokerOffsetHours ?? 0);
  }
  function updateViolationCount() {
    const snapshot = readEntrySnapshot(root, baseSnapshot);
    const count = systemSnapshotViolations(snapshot).length;
    root.querySelector('#violationCount').textContent = count ? `${count} system violation${count === 1 ? '' : 's'} will be saved with this entry.` : 'no system violations.';
  }

  function renderScreenshot(target, shot) {
    const box = root.querySelector(target === 'before' ? '#beforeBox' : '#afterBox');
    const issue = screenshotIssue(shot);
    const url = !issue ? screenshotUrl(shot) : null;
    if (issue) console.warn('[screenshot] invalid stored screenshot (new-trade)', { target, tradeId: existing?.id || null, issue });
    if (!url) {
      box.innerHTML = `<div class="screenshot-empty">${issue ? 'missing screenshot — choose file to replace' : 'click to upload, or paste an image'}</div>`;
      return;
    }
    box.innerHTML = `<img src="${escapeHtml(url)}" alt="" loading="lazy" data-shot-fallback="1" data-trade-id="${escapeHtml(String(existing?.id || ''))}" data-shot-side="${escapeHtml(target)}">`;
    bindScreenshotFallbacks(box);
  }

  async function handleScreenshotFile(target, file, input) {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const shot = await fileToScreenshot(file);
      if (target === 'before') beforeShot = shot; else afterShot = shot;
      renderScreenshot(target, shot);
    } catch (err) {
      toast('Could not process image.', { error: true });
      console.error(err);
    } finally {
      if (input) input.value = '';
    }
  }

  function refreshAccountHint() {
    const a = getSelectedAccount();
    const hint = root.querySelector('#accountRiskHint');
    if (!a) { hint.textContent = 'manage accounts in settings.'; return; }
    const bal = balanceAtEntry({ account: a, trades: allTrades.filter(t => t.id !== existing?.id), transactions, entryDate: localInputToISO(dateInput.value) });
    const riskPct = Number(a.riskPerTradePct);
    if (Number.isFinite(bal) && Number.isFinite(riskPct) && riskPct >= 0) {
      const riskAmt = roundCents(bal * (riskPct / 100));
      hint.textContent = `risk ${fmtMoneyCurrency(riskAmt, a.currency || 'USD')} per trade (${riskPct}% of current ${fmtMoneyCurrency(bal, a.currency || 'USD')}).`;
    } else {
      hint.textContent = `${a.name} selected. set starting balance and risk % in settings for risk guidance.`;
    }
  }

  function syncInstrument() {
    const pair = normalizeInstrumentPair(root.querySelector('#pair').value);
    const cs = contractSizeForPair(pair, 100);
    root.dataset.contractSize = String(cs);
    const hint = root.querySelector('#pairHint');
    if (hint) hint.textContent = isSupportedInstrument(pair) ? `contract size: ${cs} (fixed)` : 'contract size: 100 (default)';
  }

  function refreshAllCalcs() {
    syncInstrument();
    calcPreview(root, settings, getSelectedAccount(), allTrades, transactions, existing?.id);
    refreshAccountHint();
  }

  renderScreenshot('before', beforeShot);
  renderScreenshot('after', afterShot);
  const initialPair = normalizeInstrumentPair(trade.pair || settings.defaultPair || 'XAUUSD');
  if (['BTCUSD','XAUUSD','XAGUSD'].includes(initialPair)) root.querySelector('#pair').value = initialPair;
  root.dataset.contractSize = String(contractSizeForPair(root.querySelector('#pair').value, trade.contractSize ?? 100));
  refreshAllCalcs();
  updateViolationCount();
  if (!existing) updateSessionFromDate();

  ['direction','entry','exit','stopLoss','lotSize','pair'].forEach((id2) => {
    const el = root.querySelector(`#${id2}`);
    if (!el) return;
    el.addEventListener('input', refreshAllCalcs);
    el.addEventListener('change', refreshAllCalcs);
  });
  ['pnl','rMultiple','takeProfit'].forEach((id2) => {
    root.querySelector(`#${id2}`).addEventListener('input', () => {});
  });
  dateInput.addEventListener('change', () => { if (!existing) updateSessionFromDate(); refreshAllCalcs(); });
  root.querySelector('#accountId').addEventListener('change', refreshAllCalcs);

  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-chip]');
    if (chip) chip.classList.toggle('is-selected');
  });
  root.querySelector('#entryModelsWrap').addEventListener('change', (e) => {
    if (e.target.matches('[data-entry-model], [data-entry-criterion]')) updateViolationCount();
  });

  root.querySelector('#addSetupQuick')?.addEventListener('click', async () => {});
  root.querySelector('#addMistake').addEventListener('click', async () => {
    const input = root.querySelector('#newMistake');
    const value = input.value.trim();
    if (!value) return;
    if (!mistakeList.some((m) => m.toLowerCase() === value.toLowerCase())) {
      mistakeList = [...mistakeList, value];
      await saveTagList('mistakes', mistakeList);
    }
    input.value = '';
    const selected = new Set(getSelectedChips(root, '#mistakeChips .chip').concat([value]).map((v) => v.toLowerCase()));
    root.querySelector('#mistakeChips').innerHTML = chipHtml(mistakeList, [...selected], 'mistake');
  });
  root.querySelector('#addEmotion').addEventListener('click', async () => {
    const input = root.querySelector('#newEmotion');
    const value = input.value.trim();
    if (!value) return;
    if (!emotionList.some((m) => m.toLowerCase() === value.toLowerCase())) {
      emotionList = [...emotionList, value];
      await saveTagList('emotions', emotionList);
    }
    input.value = '';
    const selected = new Set(getSelectedChips(root, '#emotionChips .chip').concat([value]).map((v) => v.toLowerCase()));
    root.querySelector('#emotionChips').innerHTML = chipHtml(emotionList, [...selected], 'emotion');
  });

  root.querySelector('#beforeFile').addEventListener('change', (e) => handleScreenshotFile('before', e.target.files?.[0], e.target));
  root.querySelector('#afterFile').addEventListener('change', (e) => handleScreenshotFile('after', e.target.files?.[0], e.target));
  root.querySelector('#beforeclear').addEventListener('click', () => { beforeShot = null; renderScreenshot('before', null); root.querySelector('#beforeFile').value = ''; });
  root.querySelector('#afterclear').addEventListener('click', () => { afterShot = null; renderScreenshot('after', null); root.querySelector('#afterFile').value = ''; });
  root.querySelector('#beforeBox').addEventListener('click', (e) => { if (e.target.closest('img')) return; root.querySelector('#beforeFile').click(); });
  root.querySelector('#afterBox').addEventListener('click', (e) => { if (e.target.closest('img')) return; root.querySelector('#afterFile').click(); });
  root.querySelector('#beforeBox').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); root.querySelector('#beforeFile').click(); } });
  root.querySelector('#afterBox').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); root.querySelector('#afterFile').click(); } });

  root.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])];
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (!imageItem) return;
    e.preventDefault();
    const file = imageItem.getAsFile();
    const target = !beforeShot ? 'before' : 'after';
    await handleScreenshotFile(target, file);
    toast(`${target === 'before' ? 'before' : 'after'} screenshot added.`);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const systemSnapshot = readEntrySnapshot(root, baseSnapshot);
      const ruleViolations = systemSnapshotViolations(systemSnapshot);
      const account = getSelectedAccount();
      const exitVal = parseNum(root.querySelector('#exit').value);
      const payload = normalizeTrade({
        ...(existing || {}),
        id: existing?.id || uid('trade'),
        accountId: root.querySelector('#accountId').value || '',
        date: localInputToISO(root.querySelector('#date').value),
        pair: root.querySelector('#pair').value.trim().toUpperCase(),
        direction: root.querySelector('#direction').value,
        lotSize: parseNum(root.querySelector('#lotSize').value),
        entry: parseNum(root.querySelector('#entry').value),
        stopLoss: parseNum(root.querySelector('#stopLoss').value),
        takeProfit: parseNum(root.querySelector('#takeProfit').value),
        exit: exitVal,
        pnl: parseNum(root.querySelector('#pnl').value),
        rMultiple: parseNum(root.querySelector('#rMultiple').value),
        contractSize: contractSizeForPair(root.querySelector('#pair').value, parseNum(root.dataset.contractSize) ?? 100),
        session: root.querySelector('#session').value,
        newsFlag: root.querySelector('#newsFlag').value,
        setup: root.querySelector('#setup').value,
        emotions: getSelectedChips(root, '#emotionChips .chip'),
        mistakes: getSelectedChips(root, '#mistakeChips .chip'),
        checklist: {},
        systemSnapshot,
        ruleViolations,
        screenshots: { before: beforeShot, after: afterShot },
        notes: root.querySelector('#notes').value.trim(),
        source: existing?.source || 'Manual',
        sourceTicket: existing?.sourceTicket || '',
        createdAt: existing?.createdAt || new Date().toISOString(),
        closedAt: exitVal === null ? null : (existing?.closedAt || localInputToISO(root.querySelector('#date').value))
      }, settings, account, { trades: allTrades.filter(t=>t.id !== (existing?.id)), transactions });
      if (exitVal === null) {
        payload.exit = null;
        payload.pnl = null;
        payload.rMultiple = null;
        payload.closedAt = null;
      }

      await putTrade(payload);
      if (payload.accountId) await putSettings({ activeAccountId: payload.accountId });
      toast(existing ? 'trade updated.' : (exitVal === null ? 'open trade saved.' : 'trade saved.'));
      window.location.hash = '#/trades';
    } catch (err) {
      console.error(err);
      toast(`could not save trade: ${err?.message || err}`, { error: true, timeout: 4200 });
    }
  });
}
