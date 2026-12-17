/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { uid, parseDateValue, parseNum } from './utils.js';
import { normalizeInstrumentPair, contractSizeForPair, isSupportedInstrument } from './calc.js';

const DB_NAME = 'ibrahims-debrief';
const DB_VERSION = 4;
const SCHEMA_VERSION = 6;
function notifyDataChanged() {
  try { window.dispatchEvent(new CustomEvent('debrief:data-changed')); } catch {}
}

function hasExitValue(trade) {
  return trade.exit !== null && trade.exit !== undefined && trade.exit !== '';
}

function debriefDatePart(trade) {
  if (!hasExitValue(trade)) return '';
  const d = parseDateValue(trade.closedAt || trade.date || trade.createdAt || trade.updatedAt);
  if (!d) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function normalizeTradeRecord(trade) {
  if (!trade || typeof trade !== 'object') return trade;
  const t = { ...trade };
  const normalizedPair = normalizeInstrumentPair(t.pair || '');
  if (normalizedPair) t.pair = normalizedPair;
  if (isSupportedInstrument(t.pair)) {
    const mapped = contractSizeForPair(t.pair, NaN);
    const current = Number(t.contractSize);
    if (Number.isFinite(mapped)) {
      // Backfill missing/legacy wrong contract sizes for supported instruments.
      // Do not touch stored pnl/rMultiple/debriefId/closedAt.
      if (!Number.isFinite(current) || current <= 0 || (t.pair === 'XAGUSD' && current === 100) || (t.pair === 'BTCUSD' && current === 100)) {
        t.contractSize = mapped;
      }
    }
  }
  if (hasExitValue(t)) {
    if (t.closedAt === undefined || t.closedAt === null || t.closedAt === '') t.closedAt = t.date || t.createdAt || t.updatedAt || null;
  } else {
    t.closedAt = null;
    delete t.debriefId;
    if (t.exit === '') t.exit = null;
    if (t.pnl === '') t.pnl = null;
    if (t.rMultiple === '') t.rMultiple = null;
  }
  const screenshots = t.screenshots && typeof t.screenshots === 'object' ? t.screenshots : {};
  t.screenshots = { before: screenshots.before || null, after: screenshots.after || null };
  return t;
}

async function loadUsedDebriefIds(store) {
  const items = await req(store.getAll());
  const used = new Set();
  for (const item of items) {
    const id = String(item?.debriefId || '').trim();
    if (id) used.add(id);
  }
  return used;
}

function assignDebriefId(trade, usedIds) {
  const record = normalizeTradeRecord(trade);
  if (!hasExitValue(record)) return record;
  const existing = String(record.debriefId || '').trim();
  if (existing) {
    record.debriefId = existing;
    usedIds.add(existing);
    return record;
  }
  const datePart = debriefDatePart(record);
  if (!datePart) return record;
  const prefix = `TD-${datePart}-`;
  let maxN = 0;
  for (const id of usedIds) {
    if (!id.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > maxN) maxN = n;
  }
  let n = maxN + 1;
  let candidate = `${prefix}${String(n).padStart(2, '0')}`;
  while (usedIds.has(candidate)) {
    n += 1;
    candidate = `${prefix}${String(n).padStart(2, '0')}`;
  }
  record.debriefId = candidate;
  usedIds.add(candidate);
  return record;
}

const DEFAULT_MANAGEMENT_CHECKS = [
  { id: 'mng_move_stop', label: 'Did you move your stop?', active: true },
  { id: 'mng_adjust_stop', label: 'Did you adjust your stop?', active: true },
  { id: 'mng_move_tp', label: 'Did you move your TP?', active: true },
  { id: 'mng_trail_sl', label: 'At any point, did you trail your stop loss?', active: true },
  { id: 'mng_add_positions', label: 'Did you add any positions?', active: true }
];

function createDefaultSystem() {
  return {
    strategy: '',
    lookingFor: '',
    entryProcess: '',
    risk: '',
    targets: '',
    entryCriteria: { notes: '', models: [] },
    inTradeManagement: { notes: '', checks: DEFAULT_MANAGEMENT_CHECKS.map((c) => ({ ...c })) },
    exitCriteria: '',
    notes: '',
    updatedAt: null
  };
}

export function normalizeSystem(value) {
  const base = value && typeof value === 'object' ? value : createDefaultSystem();
  const entry = base.entryCriteria && typeof base.entryCriteria === 'object' ? base.entryCriteria : {};
  const management = base.inTradeManagement && typeof base.inTradeManagement === 'object' ? base.inTradeManagement : {};
  const text = (v) => String(v ?? '').trim();
  const models = (Array.isArray(entry.models) ? entry.models : []).map((model) => {
    const criteria = (Array.isArray(model?.criteria) ? model.criteria : [])
      .map((c) => ({ id: String(c?.id || uid('criterion')), label: text(c?.label), active: c?.active !== false }))
      .filter((c) => c.label);
    return {
      id: String(model?.id || uid('model')),
      name: text(model?.name) || 'Untitled entry model',
      description: text(model?.description),
      setups: Array.isArray(model?.setups) ? model.setups.filter(Boolean).map((s) => String(s).trim()).filter(Boolean) : [],
      criteria,
      active: model?.active !== false
    };
  });
  const checks = (Array.isArray(management.checks) ? management.checks : DEFAULT_MANAGEMENT_CHECKS)
    .map((c) => ({ id: String(c?.id || uid('mng')), label: text(c?.label), active: c?.active !== false }))
    .filter((c) => c.label);
  return {
    strategy: text(base.strategy),
    lookingFor: text(base.lookingFor),
    entryProcess: text(base.entryProcess),
    risk: text(base.risk),
    targets: text(base.targets),
    entryCriteria: { notes: text(entry.notes), models },
    inTradeManagement: { notes: text(management.notes), checks },
    exitCriteria: text(base.exitCriteria),
    notes: text(base.notes),
    updatedAt: base.updatedAt || null
  };
}

const DEFAULT_SETTINGS = {
  theme: 'dark',
  defaultPair: 'XAUUSD',
  defaultLotSize: 0.1,
  brokerOffsetHours: 0,
  reviewNote: '',
  lastLegacyImportAt: null,
  activeAccountId: null,
  baseCurrency: 'GBP',
  ratesLastUpdatedAt: null,
  displayName: '',
  welcomeSeen: false,
  system: createDefaultSystem()
};

const DEFAULT_RULES = [
  { id: 'rule_bias', label: 'Trade with daily bias only', active: true },
  { id: 'rule_session_ny', label: 'NY session only', active: true },
  { id: 'rule_no_monday', label: 'No Monday trades', active: true },
  { id: 'rule_aplus', label: 'A+ setup only (defined)', active: true },
  { id: 'rule_4h', label: '4H confirmation only', active: true },
  { id: 'rule_risk_rr', label: 'Risk 3% for 10% target (≥1:3R)', active: true },
  { id: 'rule_sl_wick', label: 'SL on wick (beyond candle), not body close', active: true },
  { id: 'rule_no_trail_pre_tp', label: 'No trailing SL until TP hit and further favorable move exists', active: true },
  { id: 'rule_cooldown', label: '1-hour cooldown after any trade', active: true },
  { id: 'rule_stop_after_loss', label: 'Stop trading for the day after a loss', active: true },
  { id: 'rule_max_3_losses', label: 'Max 3 losses per week — stop if reached', active: true }
];

const DEFAULT_SETUPS = ['Continuation', 'Correction', 'Trendline'];
const DEFAULT_MISTAKES = ['FOMO', 'Revenge', 'Oversize', 'No setup', 'Moved SL', 'Early exit', 'Late entry', 'Overtrading'];
const DEFAULT_EMOTIONS = ['Calm', 'Confident', 'Anxious', 'Greedy', 'Fearful', 'Frustrated', 'Impatient', 'Bored'];
const OLD_DEFAULT_SETUPS = ['Breakout', 'Pullback', 'Reversal', 'Continuation'];
const OLD_DEFAULT_RULE_IDS = ['rule_setup','rule_risk','rule_sl','rule_plan','rule_no_revenge'];

let dbPromise;

function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function normalizeAccount(account = {}) {
  const now = new Date().toISOString();
  const startingBalance = account.startingBalance ?? account.balance;
  const riskPerTradePct = account.riskPerTradePct ?? account.riskPerTrade;
  return {
    id: account.id || uid('acct'),
    createdAt: account.createdAt || now,
    updatedAt: now,
    name: String(account.name || '').trim() || 'account',
    currency: String(account.currency || 'USD').trim().toUpperCase() || 'USD',
    startingBalance: startingBalance === '' || startingBalance === null || startingBalance === undefined ? null : Number(startingBalance),
    riskPerTradePct: riskPerTradePct === '' || riskPerTradePct === null || riskPerTradePct === undefined ? 1 : Number(riskPerTradePct),
    maxDailyLossPct: account.maxDailyLossPct === '' || account.maxDailyLossPct === null || account.maxDailyLossPct === undefined ? null : Number(account.maxDailyLossPct),
    archived: !!account.archived
  };
}

function normalizeTransaction(txn = {}) {
  const now = new Date().toISOString();
  return {
    id: txn.id || uid('txn'),
    createdAt: txn.createdAt || now,
    updatedAt: now,
    accountId: txn.accountId ? String(txn.accountId) : '',
    type: txn.type === 'withdrawal' ? 'withdrawal' : 'deposit',
    amount: txn.amount === '' || txn.amount === null || txn.amount === undefined ? null : Number(txn.amount),
    timestamp: txn.timestamp || now,
    note: String(txn.note || '').trim()
  };
}

function normalizeRate(rate = {}) {
  return {
    id: rate.id || `${rate.date || ''}|${String(rate.from || '').toUpperCase()}|${String(rate.to || '').toUpperCase()}`,
    date: String(rate.date || '').slice(0, 10),
    from: String(rate.from || '').toUpperCase(),
    to: String(rate.to || '').toUpperCase(),
    rate: rate.rate === '' || rate.rate === null || rate.rate === undefined ? null : Number(rate.rate),
    source: rate.source === 'manual' ? 'manual' : 'ecb',
    fetchedAt: rate.fetchedAt || new Date().toISOString(),
    carriedForwardFrom: rate.carriedForwardFrom || null
  };
}

const JOURNAL_RESULTS = new Set(['unknown','would-win','would-loss','breakeven']);
export function normalizeJournalEntry(entry = {}) {
  const now = new Date().toISOString();
  const pair = normalizeInstrumentPair(entry.pair || '');
  const direction = entry.direction === 'Short' ? 'Short' : 'Long';
  const result = JOURNAL_RESULTS.has(String(entry.result || '').toLowerCase()) ? String(entry.result).toLowerCase() : 'unknown';
  return {
    id: entry.id || uid('journal'),
    createdAt: entry.createdAt || now,
    updatedAt: now,
    date: entry.date || entry.createdAt || now,
    pair: isSupportedInstrument(pair) ? pair : (pair || ''),
    direction,
    session: String(entry.session || '').trim(),
    setup: String(entry.setup || '').trim(),
    trigger: String(entry.trigger || entry.why || '').trim(),
    outcome: String(entry.outcome || '').trim(),
    plannedEntry: parseNum(entry.plannedEntry),
    plannedStopLoss: parseNum(entry.plannedStopLoss),
    plannedTakeProfit: parseNum(entry.plannedTakeProfit),
    result,
    notes: String(entry.notes || '').trim()
  };
}

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      dbPromise = null;
      reject(new Error('database open timed out (close other Trade Debrief tabs and reload)'));
    }, 8000);
    const done = (fn, val) => { if (settled) return; settled = true; clearTimeout(timer); fn(val); };
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onblocked = () => { done(reject, new Error('database upgrade blocked (close other Trade Debrief tabs and reload)')); };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('trades')) {
        const store = db.createObjectStore('trades', { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('pair', 'pair', { unique: false });
        store.createIndex('sourceTicket', 'sourceTicket', { unique: false });
      }
      if (!db.objectStoreNames.contains('rules')) db.createObjectStore('rules', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('tags')) db.createObjectStore('tags', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('accounts')) db.createObjectStore('accounts', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('transactions')) {
        const t = db.createObjectStore('transactions', { keyPath: 'id' });
        t.createIndex('accountId', 'accountId', { unique: false });
        t.createIndex('timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains('rates')) {
        const r = db.createObjectStore('rates', { keyPath: 'id' });
        r.createIndex('date', 'date', { unique: false });
      }
    };
    request.onsuccess = async () => {
      const db = request.result;
      db.onversionchange = () => { try { db.close(); } catch {} };
      try {
        await migrateSchema(db);
        done(resolve, db);
      } catch (err) {
        done(reject, err);
      }
    };
    request.onerror = () => done(reject, request.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

async function readMetaValue(db, key) {
  const tx = db.transaction('meta', 'readonly');
  const row = await req(tx.objectStore('meta').get(key));
  await txDone(tx);
  return row ? row.value : null;
}

async function writeMetaValue(db, key, value) {
  const tx = db.transaction('meta', 'readwrite');
  await req(tx.objectStore('meta').put({ key, value }));
  await txDone(tx);
}

async function readSchemaVersion(db) {
  const stored = Number(await readMetaValue(db, 'schemaVersion'));
  if (Number.isInteger(stored) && stored > 0) return stored;
  const migratedV3 = await readMetaValue(db, 'migrated_v3_accounts');
  return migratedV3 ? 3 : 1;
}

async function migrateSchema(db) {
  await seedDefaults(db);
  let version = await readSchemaVersion(db);
  if (version > SCHEMA_VERSION) {
    console.warn(`[db] database schema ${version} is newer than supported schema ${SCHEMA_VERSION}; skipping migrations.`);
    return;
  }
  while (version < SCHEMA_VERSION) {
    if (version < 3) {
      await migrateV3(db);
      version = 3;
    } else if (version < 4) {
      await migrateV4(db);
      version = 4;
    } else if (version < 5) {
      await migrateV5(db);
      version = 5;
    } else if (version < 6) {
      await migrateV6(db);
      version = 6;
    } else {
      version += 1;
    }
    await writeMetaValue(db, 'schemaVersion', version);
  }
}

async function migrateV4(db) {
  const tx = db.transaction('trades', 'readwrite');
  const store = tx.objectStore('trades');
  const trades = await req(store.getAll());
  const used = await loadUsedDebriefIds(store);
  for (const trade of trades) {
    const next = assignDebriefId(trade, used);
    if (!next) continue;
    const beforeId = String(trade?.debriefId || '');
    const afterId = String(next?.debriefId || '');
    const beforeClosed = trade?.closedAt ?? null;
    const afterClosed = next?.closedAt ?? null;
    const beforeHasScreens = !!(trade?.screenshots && typeof trade.screenshots === 'object');
    const needsWrite = beforeId !== afterId || beforeClosed !== afterClosed || !beforeHasScreens;
    if (needsWrite) await req(store.put(next));
  }
  await txDone(tx);
}

async function migrateV5(db) {
  const tx = db.transaction('trades', 'readwrite');
  const store = tx.objectStore('trades');
  const trades = await req(store.getAll());
  for (const trade of trades) {
    const next = normalizeTradeRecord({ ...trade });
    if (!next) continue;
    const beforePair = String(trade?.pair || '');
    const afterPair = String(next?.pair || '');
    const beforeContract = trade?.contractSize;
    const afterContract = next?.contractSize;
    const changed = beforePair !== afterPair || beforeContract !== afterContract;
    // Safety: only persist supported-instrument contract-size normalization.
    if (changed && isSupportedInstrument(afterPair || beforePair)) {
      await req(store.put(next));
    }
  }
  await txDone(tx);
}

async function migrateV6(db) {
  // v6: journalEntries store created in onupgradeneeded. normalize existing entries if any.
  if (!db.objectStoreNames.contains('journalEntries')) return;
  const tx = db.transaction('journalEntries', 'readwrite');
  const store = tx.objectStore('journalEntries');
  const items = await req(store.getAll());
  for (const item of items) {
    const next = normalizeJournalEntry(item);
    if (JSON.stringify(next) !== JSON.stringify(item)) await req(store.put(next));
  }
  await txDone(tx);
}

async function seedDefaults(db) {
  const tx = db.transaction(['rules', 'tags', 'settings'], 'readwrite');
  const rules = tx.objectStore('rules');
  const tags = tx.objectStore('tags');
  const settings = tx.objectStore('settings');

  const existingRules = await req(rules.getAll());
  const existingIds = existingRules.map((r) => r.id).sort().join(',');
  const oldIds = OLD_DEFAULT_RULE_IDS.slice().sort().join(',');
  if (existingRules.length === 0) {
    DEFAULT_RULES.forEach((rule) => rules.put(rule));
  } else if (existingIds === oldIds) {
    await req(rules.clear());
    DEFAULT_RULES.forEach((rule) => rules.put(rule));
  }

  const setupTag = await req(tags.get('setups'));
  if (!setupTag) tags.put({ id: 'setups', values: DEFAULT_SETUPS });
  else if (Array.isArray(setupTag.values) && setupTag.values.length === OLD_DEFAULT_SETUPS.length && setupTag.values.every((v, i) => v === OLD_DEFAULT_SETUPS[i])) {
    tags.put({ id: 'setups', values: DEFAULT_SETUPS });
  }
  const mistakesTag = await req(tags.get('mistakes'));
  if (!mistakesTag) tags.put({ id: 'mistakes', values: DEFAULT_MISTAKES });
  const emotionsTag = await req(tags.get('emotions'));
  if (!emotionsTag) tags.put({ id: 'emotions', values: DEFAULT_EMOTIONS });

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await req(settings.get(key));
    if (!existing) settings.put({ key, value });
  }
  await txDone(tx);
}

async function migrateV3(db) {
  const metaTx = db.transaction(['meta'], 'readonly');
  const migrated = await req(metaTx.objectStore('meta').get('migrated_v3_accounts'));
  await txDone(metaTx);
  if (migrated?.value) return;

  const tx = db.transaction(['accounts', 'trades', 'settings', 'meta'], 'readwrite');
  const accountsStore = tx.objectStore('accounts');
  const tradesStore = tx.objectStore('trades');
  const settingsStore = tx.objectStore('settings');
  const metaStore = tx.objectStore('meta');

  const accounts = (await req(accountsStore.getAll())).map(normalizeAccount);
  let main = accounts.find((a) => !a.archived) || accounts[0] || null;
  if (!accounts.length) {
    main = normalizeAccount({ id: uid('acct'), name: 'main', currency: 'USD', startingBalance: 0, riskPerTradePct: 1, maxDailyLossPct: null, archived: false, createdAt: new Date().toISOString() });
    await req(accountsStore.put(main));
  } else {
    for (const a of accounts) await req(accountsStore.put(a));
  }

  const trades = await req(tradesStore.getAll());
  for (const t of trades) {
    if (!t.accountId && main) await req(tradesStore.put({ ...t, accountId: main.id }));
  }

  const active = await req(settingsStore.get('activeAccountId'));
  if ((!active || !active.value) && main) await req(settingsStore.put({ key: 'activeAccountId', value: main.id }));
  await req(metaStore.put({ key: 'migrated_v3_accounts', value: { at: new Date().toISOString(), mainAccountId: main?.id || null } }));
  await txDone(tx);
}

export async function getDB() { return openDB(); }

export function migrateTradeRecord(trade) {
  return normalizeTradeRecord(trade);
}

export async function getAllTrades() {
  const db = await getDB();
  const tx = db.transaction('trades', 'readonly');
  const items = await req(tx.objectStore('trades').getAll());
  await txDone(tx);
  return items.map(migrateTradeRecord).sort((a, b) => {
    const at = parseDateValue(a.date || a.createdAt)?.getTime() || 0;
    const bt = parseDateValue(b.date || b.createdAt)?.getTime() || 0;
    return bt - at || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

export async function getTrade(id) {
  const db = await getDB();
  const tx = db.transaction('trades', 'readonly');
  const item = await req(tx.objectStore('trades').get(id));
  await txDone(tx);
  return item ? migrateTradeRecord(item) : null;
}

export async function putTrade(trade) {
  const db = await getDB();
  const tx = db.transaction('trades', 'readwrite');
  const store = tx.objectStore('trades');
  const now = new Date().toISOString();
  const base = { ...migrateTradeRecord(trade), id: trade.id || uid('trade'), createdAt: trade.createdAt || now, updatedAt: now };
  const used = await loadUsedDebriefIds(store);
  const record = assignDebriefId(base, used);
  await req(store.put(record));
  await txDone(tx);
  notifyDataChanged();
  return record;
}

export async function deleteTrade(id) {
  const db = await getDB();
  const tx = db.transaction('trades', 'readwrite');
  await req(tx.objectStore('trades').delete(id));
  await txDone(tx);
  notifyDataChanged();
}

export async function clearTrades() {
  const db = await getDB();
  const tx = db.transaction('trades', 'readwrite');
  await req(tx.objectStore('trades').clear());
  await txDone(tx);
  notifyDataChanged();
}

export async function getAllJournalEntries() {
  const db = await getDB();
  if (!db.objectStoreNames.contains('journalEntries')) return [];
  const tx = db.transaction('journalEntries', 'readonly');
  const items = await req(tx.objectStore('journalEntries').getAll());
  await txDone(tx);
  return items.map(normalizeJournalEntry).sort((a,b) => {
    const at = parseDateValue(a.date || a.createdAt)?.getTime() || 0;
    const bt = parseDateValue(b.date || b.createdAt)?.getTime() || 0;
    return bt - at || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

export async function getJournalEntry(id) {
  const db = await getDB();
  if (!db.objectStoreNames.contains('journalEntries')) return null;
  const tx = db.transaction('journalEntries', 'readonly');
  const item = await req(tx.objectStore('journalEntries').get(id));
  await txDone(tx);
  return item ? normalizeJournalEntry(item) : null;
}

export async function putJournalEntry(entry) {
  const db = await getDB();
  const tx = db.transaction('journalEntries', 'readwrite');
  const store = tx.objectStore('journalEntries');
  const record = normalizeJournalEntry({ ...entry, id: entry?.id || uid('journal'), createdAt: entry?.createdAt || new Date().toISOString() });
  await req(store.put(record));
  await txDone(tx);
  notifyDataChanged();
  return record;
}

export async function deleteJournalEntry(id) {
  const db = await getDB();
  const tx = db.transaction('journalEntries', 'readwrite');
  await req(tx.objectStore('journalEntries').delete(id));
  await txDone(tx);
  notifyDataChanged();
}

export async function bulkPutJournalEntries(entries = []) {
  const db = await getDB();
  const tx = db.transaction('journalEntries', 'readwrite');
  const store = tx.objectStore('journalEntries');
  for (const entry of entries) await req(store.put(normalizeJournalEntry({ ...entry, id: entry?.id || uid('journal') })));
  await txDone(tx);
  notifyDataChanged();
}

export async function getSettings() {
  const db = await getDB();
  const tx = db.transaction('settings', 'readonly');
  const rows = await req(tx.objectStore('settings').getAll());
  await txDone(tx);
  const out = { ...DEFAULT_SETTINGS };
  rows.forEach((row) => { out[row.key] = row.value; });
  out.system = normalizeSystem(out.system);
  return out;
}

export async function setSetting(key, value) {
  const db = await getDB();
  const tx = db.transaction('settings', 'readwrite');
  await req(tx.objectStore('settings').put({ key, value }));
  await txDone(tx);
}

export async function putSettings(patch = {}) {
  const db = await getDB();
  const tx = db.transaction('settings', 'readwrite');
  const store = tx.objectStore('settings');
  for (const [key, value] of Object.entries(patch)) await req(store.put({ key, value }));
  await txDone(tx);
  return getSettings();
}

export async function getRules() {
  const db = await getDB();
  const tx = db.transaction('rules', 'readonly');
  const items = await req(tx.objectStore('rules').getAll());
  await txDone(tx);
  return items.length ? items : DEFAULT_RULES.slice();
}

export async function saveRules(rules) {
  const db = await getDB();
  const tx = db.transaction('rules', 'readwrite');
  const store = tx.objectStore('rules');
  await req(store.clear());
  for (const rule of rules) await req(store.put(rule));
  await txDone(tx);
}

export async function getTags() {
  const db = await getDB();
  const tx = db.transaction('tags', 'readonly');
  const rows = await req(tx.objectStore('tags').getAll());
  await txDone(tx);
  const map = { setups: DEFAULT_SETUPS, mistakes: DEFAULT_MISTAKES, emotions: DEFAULT_EMOTIONS };
  rows.forEach((row) => { map[row.id] = row.values || []; });
  return map;
}

export async function saveTagList(id, values) {
  const db = await getDB();
  const tx = db.transaction('tags', 'readwrite');
  await req(tx.objectStore('tags').put({ id, values }));
  await txDone(tx);
}

export async function getAccounts() {
  const db = await getDB();
  const tx = db.transaction('accounts', 'readonly');
  const items = await req(tx.objectStore('accounts').getAll());
  await txDone(tx);
  return items.map(normalizeAccount).sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || String(a.name || '').localeCompare(String(b.name || '')));
}

export async function putAccount(account) {
  const db = await getDB();
  const tx = db.transaction('accounts', 'readwrite');
  const record = normalizeAccount(account);
  await req(tx.objectStore('accounts').put(record));
  await txDone(tx);
  notifyDataChanged();
  return record;
}

export async function deleteAccount(id) {
  const db = await getDB();
  const tx = db.transaction('accounts', 'readwrite');
  await req(tx.objectStore('accounts').delete(id));
  await txDone(tx);
  notifyDataChanged();
}

export async function getTransactions() {
  const db = await getDB();
  const tx = db.transaction('transactions', 'readonly');
  const items = await req(tx.objectStore('transactions').getAll());
  await txDone(tx);
  return items.map(normalizeTransaction).sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

export async function putTransaction(txn) {
  const db = await getDB();
  const tx = db.transaction('transactions', 'readwrite');
  const record = normalizeTransaction(txn);
  await req(tx.objectStore('transactions').put(record));
  await txDone(tx);
  notifyDataChanged();
  return record;
}

export async function deleteTransaction(id) {
  const db = await getDB();
  const tx = db.transaction('transactions', 'readwrite');
  await req(tx.objectStore('transactions').delete(id));
  await txDone(tx);
  notifyDataChanged();
}

export async function getRates() {
  const db = await getDB();
  const tx = db.transaction('rates', 'readonly');
  const items = await req(tx.objectStore('rates').getAll());
  await txDone(tx);
  return items.map(normalizeRate).sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

export async function putRate(rate) {
  const db = await getDB();
  const tx = db.transaction('rates', 'readwrite');
  const record = normalizeRate(rate);
  if (!record.date || !record.from || !record.to || !Number.isFinite(record.rate) || record.rate <= 0) throw new Error('invalid rate');
  record.id = `${record.date}|${record.from}|${record.to}`;
  const store = tx.objectStore('rates');
  const existing = await req(store.get(record.id));
  // manual takes priority over fetched for same date/pair
  if (existing && existing.source === 'manual' && record.source !== 'manual') {
    await txDone(tx);
    return normalizeRate(existing);
  }
  await req(store.put(record));
  await txDone(tx);
  notifyDataChanged();
  return record;
}

export async function getMeta(key) {
  const db = await getDB();
  const tx = db.transaction('meta', 'readonly');
  const row = await req(tx.objectStore('meta').get(key));
  await txDone(tx);
  return row ? row.value : null;
}

export async function setMeta(key, value) {
  await writeMetaValue(await getDB(), key, value);
}

export async function bulkPutTrades(trades) {
  const db = await getDB();
  const tx = db.transaction('trades', 'readwrite');
  const store = tx.objectStore('trades');
  const used = await loadUsedDebriefIds(store);
  for (const trade of trades) {
    const base = migrateTradeRecord({ ...trade, id: trade.id || uid('trade') });
    const record = assignDebriefId(base, used);
    await req(store.put(record));
  }
  await txDone(tx);
  notifyDataChanged();
}

export async function exportAllData() {
  const [trades, rules, tags, settings, accounts, transactions, rates, journalEntries] = await Promise.all([getAllTrades(), getRules(), getTags(), getSettings(), getAccounts(), getTransactions(), getRates(), getAllJournalEntries()]);
  return { version: 3, exportedAt: new Date().toISOString(), trades, rules, tags, settings, accounts, transactions, rates, journalEntries };
}

function ensureMainAccount(accounts) {
  const list = (accounts || []).map(normalizeAccount);
  if (list.length) return { accounts: list, main: list.find((a) => !a.archived) || list[0] };
  const main = normalizeAccount({ id: uid('acct'), name: 'main', currency: 'USD', startingBalance: 0, riskPerTradePct: 1, maxDailyLossPct: null, archived: false });
  return { accounts: [main], main };
}

export async function importAllData(payload, { mode = 'merge' } = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid backup payload.');
  const replace = mode === 'replace';
  const incomingTrades = Array.isArray(payload.trades) ? payload.trades : [];
  let incomingAccounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  const incomingTransactions = Array.isArray(payload.transactions) ? payload.transactions : [];
  const incomingRates = Array.isArray(payload.rates) ? payload.rates : [];
  const incomingJournal = Array.isArray(payload.journalEntries) ? payload.journalEntries : [];
  const db = await getDB();
  const storeNames = ['trades', 'rules', 'tags', 'settings', 'accounts', 'transactions', 'rates'];
  if (db.objectStoreNames.contains('journalEntries')) storeNames.push('journalEntries');
  const tx = db.transaction(storeNames, 'readwrite');
  const tradesStore = tx.objectStore('trades');
  const rulesStore = tx.objectStore('rules');
  const tagsStore = tx.objectStore('tags');
  const settingsStore = tx.objectStore('settings');
  const accountsStore = tx.objectStore('accounts');
  const txStore = tx.objectStore('transactions');
  const ratesStore = tx.objectStore('rates');
  const journalStore = db.objectStoreNames.contains('journalEntries') ? tx.objectStore('journalEntries') : null;

  if (replace) {
    await req(tradesStore.clear());
    await req(rulesStore.clear());
    await req(tagsStore.clear());
    await req(accountsStore.clear());
    await req(txStore.clear());
    await req(ratesStore.clear());
    if (journalStore) await req(journalStore.clear());
  }

  const used = replace ? new Set() : await loadUsedDebriefIds(tradesStore);
  let main = null;
  if (!incomingAccounts.length && incomingTrades.length) {
    const ensured = ensureMainAccount([]);
    incomingAccounts = ensured.accounts;
    main = ensured.main;
  } else {
    const ensured = ensureMainAccount(incomingAccounts);
    incomingAccounts = ensured.accounts;
    main = ensured.main;
  }
  const existingAccounts = await req(accountsStore.getAll());
  if (!existingAccounts.length && !incomingAccounts.length) {
    const ensured = ensureMainAccount([]);
    incomingAccounts = ensured.accounts;
    main = ensured.main;
  }

  for (const account of incomingAccounts) await req(accountsStore.put(normalizeAccount(account)));
  for (const trade of incomingTrades) {
    const base = migrateTradeRecord({ ...trade, id: trade.id || uid('trade') });
    const t = assignDebriefId(base, used);
    if (!t.accountId && main) t.accountId = main.id;
    await req(tradesStore.put(t));
  }
  for (const txn of incomingTransactions) await req(txStore.put(normalizeTransaction(txn)));
  for (const rate of incomingRates) {
    try { const r = normalizeRate(rate); if (r.date && r.from && r.to && Number.isFinite(r.rate) && r.rate > 0) await req(ratesStore.put(r)); } catch {}
  }
  if (journalStore) {
    for (const entry of incomingJournal) await req(journalStore.put(normalizeJournalEntry(entry)));
  }

  if (Array.isArray(payload.rules) && payload.rules.length) {
    if (!replace) await req(rulesStore.clear());
    for (const rule of payload.rules) await req(rulesStore.put(rule));
  }
  if (payload.tags && typeof payload.tags === 'object') {
    for (const [id, values] of Object.entries(payload.tags)) {
      if (Array.isArray(values)) await req(tagsStore.put({ id, values }));
    }
  }
  if (payload.settings && typeof payload.settings === 'object') {
    for (const [key, value] of Object.entries(payload.settings)) {
      await req(settingsStore.put({ key, value }));
    }
  }
  await txDone(tx);
  notifyDataChanged();
  return { trades: incomingTrades.length, accounts: incomingAccounts.length, transactions: incomingTransactions.length, rates: incomingRates.length, journalEntries: incomingJournal.length };
}

export async function importLegacyBundle({ trades = [], rules = [], tags = {} } = {}) {
  const db = await getDB();
  const tx = db.transaction(['trades', 'rules', 'tags', 'meta'], 'readwrite');
  const tradesStore = tx.objectStore('trades');
  const rulesStore = tx.objectStore('rules');
  const tagsStore = tx.objectStore('tags');
  const metaStore = tx.objectStore('meta');
  const used = await loadUsedDebriefIds(tradesStore);
  for (const trade of trades) {
    const base = migrateTradeRecord({ ...trade, id: trade.id || uid('trade') });
    await req(tradesStore.put(assignDebriefId(base, used)));
  }
  if (Array.isArray(rules) && rules.length) {
    await req(rulesStore.clear());
    for (const rule of rules) await req(rulesStore.put(rule));
  }
  if (tags && typeof tags === 'object') {
    if (Array.isArray(tags.mistakes)) await req(tagsStore.put({ id: 'mistakes', values: tags.mistakes }));
    if (Array.isArray(tags.emotions)) await req(tagsStore.put({ id: 'emotions', values: tags.emotions }));
  }
  await req(metaStore.put({ key: 'legacyImportDone', value: new Date().toISOString() }));
  await txDone(tx);
  notifyDataChanged();
  return { imported: trades.length };
}
