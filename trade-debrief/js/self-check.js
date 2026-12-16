/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllTrades } from './db.js';
import { isTradeClosed } from './calc.js';
import { parseDateValue } from './utils.js';

function isDevMode() {
  try {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('dev') === '1' || params.has('dev');
  } catch {
    return false;
  }
}

export async function runDevSelfCheck() {
  if (!isDevMode()) return;
  try {
    const trades = await getAllTrades();
    const issues = [];
    const seenIds = new Map();
    for (const trade of trades) {
      const id = String(trade?.id || '');
      const label = id || '(missing id)';
      const closed = isTradeClosed(trade);
      const pnlMissing = trade?.pnl === null || trade?.pnl === undefined || trade?.pnl === '';
      const pnlValue = Number(trade?.pnl);
      if (closed && (trade?.exit === null || trade?.exit === undefined || trade?.exit === '')) {
        issues.push({ type: 'closed_without_exit', tradeId: label, debriefId: trade?.debriefId || null });
      }
      if (!closed && (!pnlMissing || Number.isFinite(pnlValue))) {
        issues.push({ type: 'open_with_pnl', tradeId: label, debriefId: trade?.debriefId || null, pnl: trade?.pnl ?? null });
      }
      const debriefId = String(trade?.debriefId || '').trim();
      if (debriefId) {
        const prev = seenIds.get(debriefId) || [];
        prev.push(label);
        seenIds.set(debriefId, prev);
      }
      const dateRaw = trade?.date;
      if (dateRaw && !parseDateValue(dateRaw)) {
        issues.push({ type: 'invalid_date', tradeId: label, field: 'date', value: dateRaw });
      }
      const closedRaw = trade?.closedAt;
      if (closedRaw && !parseDateValue(closedRaw)) {
        issues.push({ type: 'invalid_date', tradeId: label, field: 'closedAt', value: closedRaw });
      }
    }
    for (const [debriefId, ids] of seenIds.entries()) {
      if (ids.length > 1) issues.push({ type: 'duplicate_debrief_id', debriefId, tradeIds: ids });
    }
    if (issues.length) {
      console.warn(`[self-check] ${issues.length} issue(s) found`, issues);
    } else {
      console.info('[self-check] ok');
    }
  } catch (err) {
    console.error('[self-check] failed:', err);
  }
}
