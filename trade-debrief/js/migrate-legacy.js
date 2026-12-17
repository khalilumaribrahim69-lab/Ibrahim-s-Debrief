/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getAllTrades, getMeta, getSettings, importLegacyBundle } from './db.js';
import { uid, parseDateValue } from './utils.js';
import { normalizeTrade } from './calc.js';
import { localGet } from './storage.js';

function safeJSON(value, fallback) {
  try { return JSON.parse(value); } catch { return fallback; }
}

function mapLegacyDate(value) {
  const d = parseDateValue(value);
  if (!d) return new Date().toISOString();
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

function mapLegacyTrade(t, settings) {
  const date = t.date ? mapLegacyDate(t.date) : new Date().toISOString();
  const base = {
    id: uid('trade'),
    date,
    pair: t.sym || 'XAUUSD',
    direction: t.dir === 'Sell' ? 'Short' : 'Long',
    lotSize: t.lots ?? null,
    entry: t.en ?? null,
    stopLoss: null,
    takeProfit: null,
    exit: t.ex ?? null,
    pnl: t.pnl ?? null,
    rMultiple: null,
    session: null,
    newsFlag: 'None',
    setup: t.tag || '',
    emotions: Array.isArray(t.emotions) ? t.emotions : [],
    mistakes: Array.isArray(t.mistakes) ? t.mistakes : [],
    ruleViolations: Array.isArray(t.ruleViolations) ? t.ruleViolations : [],
    checklist: t.checklist && typeof t.checklist === 'object' ? t.checklist : {},
    screenshots: { before: null, after: null },
    notes: t.nt || '',
    source: t.src || 'Legacy import',
    sourceTicket: t.ticket ? String(t.ticket) : '',
    contractSize: settings.contractSize ?? 100,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  return normalizeTrade(base, settings);
}

export async function detectLegacyData() {
  const migrated = await getMeta('legacyImportDone');
  if (migrated) return { available: false, reason: 'done' };
  const rawTrades = localGet('tj_trades_v1');
  const trades = safeJSON(rawTrades || '[]', []);
  const rawRules = localGet('tj_rules_v1');
  const rawTags = localGet('tj_tags_v1');
  const rules = safeJSON(rawRules || 'null', null);
  const tags = safeJSON(rawTags || 'null', null);
  if (!Array.isArray(trades) || trades.length === 0) {
    // still offer if rules/tags exist
    if (!Array.isArray(rules) && !tags) return { available: false, reason: 'none' };
  }
  return { available: true, trades: Array.isArray(trades) ? trades : [], rules: Array.isArray(rules) ? rules : null, tags: tags && typeof tags === 'object' ? tags : null };
}

export async function importLegacyData(legacy) {
  const settings = await getSettings();
  const existing = await getAllTrades();
  const existingTickets = new Set(existing.map((t) => t.sourceTicket).filter(Boolean));
  const mapped = (legacy.trades || []).map((t) => mapLegacyTrade(t, settings)).filter((t) => {
    if (t.sourceTicket && existingTickets.has(t.sourceTicket)) return false;
    return true;
  });
  return importLegacyBundle({ trades: mapped, rules: legacy.rules || [], tags: legacy.tags || {} });
}

export async function markLegacyImportDone() {
  const { setMeta } = await import('./db.js');
  await setMeta('legacyImportDone', new Date().toISOString());
}
