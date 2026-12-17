/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllTrades, bulkPutTrades } from '../db.js';
import { normalizeTrade, contractSizeForPair, normalizeInstrumentPair } from '../calc.js';
import { parseNum, uid, parseDateValue } from '../utils.js';

function parseDate(value) {
  const d = parseDateValue(value);
  return d ? d.toISOString() : null;
}

function normDirection(value) {
  const s = String(value || '').toLowerCase();
  if (s.includes('sell') || s.includes('short')) return 'Short';
  return 'Long';
}

export async function syncDealsJson(url = './deals.json', settings = {}) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const deals = Array.isArray(data) ? data : (data.deals || data.trades || []);
  const mapped = deals.map((d) => {
    const date = parseDate(d.closeTime || d.time || d.date) || new Date().toISOString();
    const profit = parseNum(d.profit) || 0;
    const commission = parseNum(d.commission) || 0;
    const swap = parseNum(d.swap) || 0;
    const pnl = d.pnl != null ? parseNum(d.pnl) : Math.round((profit + commission + swap) * 100) / 100;
    return normalizeTrade({
      id: uid('trade'),
      date,
      pair: String(d.symbol || d.sym || d.pair || '').toUpperCase(),
      direction: normDirection(d.type || d.side || d.direction || d.dir),
      lotSize: parseNum(d.lots ?? d.volume ?? d.lotSize),
      entry: parseNum(d.open ?? d.entry ?? d.openPrice),
      stopLoss: parseNum(d.stopLoss ?? d.sl),
      takeProfit: parseNum(d.takeProfit ?? d.tp),
      exit: parseNum(d.close ?? d.exit ?? d.closePrice),
      pnl,
      rMultiple: parseNum(d.rMultiple ?? d.r),
      session: d.session || null,
      newsFlag: d.newsFlag || 'None',
      setup: d.setup || '',
      emotions: Array.isArray(d.emotions) ? d.emotions : [],
      mistakes: Array.isArray(d.mistakes) ? d.mistakes : [],
      ruleViolations: Array.isArray(d.ruleViolations) ? d.ruleViolations : [],
      checklist: {},
      screenshots: { before: null, after: null },
      notes: String(d.comment || d.note || d.notes || ''),
      source: String(d.source || 'MT5 sync'),
      sourceTicket: d.ticket != null ? String(d.ticket) : '',
      contractSize: contractSizeForPair(normalizeInstrumentPair(String(d.symbol || d.sym || d.pair || '').toUpperCase()), parseNum(d.contractSize) ?? 100),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }, settings);
  }).filter((t) => t.pair && t.date);

  const existing = await getAllTrades();
  const seen = new Set(existing.map((t) => t.sourceTicket).filter(Boolean).map(String));
  const fresh = mapped.filter((t) => !t.sourceTicket || !seen.has(String(t.sourceTicket)));
  if (fresh.length) await bulkPutTrades(fresh);
  return { added: fresh.length, seen: mapped.length };
}
