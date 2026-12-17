/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { parseNum, roundCents, localDayKey, parseDateValue } from './utils.js';
import { convertAmount } from './rates.js';

export const INSTRUMENTS = [
  { value: 'BTCUSD', label: 'BTCUSD', contractSize: 1 },
  { value: 'XAUUSD', label: 'XAUUSD', contractSize: 100 },
  { value: 'XAGUSD', label: 'XAGUSD', contractSize: 5000 }
];

const INSTRUMENT_BY_VALUE = new Map(INSTRUMENTS.map((i) => [i.value, i]));

export function normalizeInstrumentPair(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (!raw) return '';
  if (INSTRUMENT_BY_VALUE.has(raw)) return raw;
  if (raw === 'BTC' || raw === 'BTC/USD' || raw.startsWith('BTCUSD')) return 'BTCUSD';
  if (raw === 'XAU' || raw === 'GOLD' || raw === 'XAU/USD' || raw.startsWith('XAUUSD')) return 'XAUUSD';
  if (raw === 'XAG' || raw === 'SILVER' || raw === 'XAG/USD' || raw.startsWith('XAGUSD')) return 'XAGUSD';
  return raw;
}

export function contractSizeForPair(pair, fallback = 100) {
  const normalized = normalizeInstrumentPair(pair);
  const inst = INSTRUMENT_BY_VALUE.get(normalized);
  if (inst) return inst.contractSize;
  const n = parseNum(fallback);
  return n !== null && n > 0 ? n : 100;
}

export function isSupportedInstrument(pair) {
  return INSTRUMENT_BY_VALUE.has(normalizeInstrumentPair(pair));
}

export function detectSession(date, brokerOffsetHours = 0) {
  const d = parseDateValue(date);
  if (!d) return 'London';
  const hour = (d.getUTCHours() + Number(brokerOffsetHours || 0) + 24) % 24;
  if (hour >= 0 && hour < 7) return 'Asian';
  if (hour >= 7 && hour < 12) return 'London';
  if (hour >= 12 && hour < 21) return 'New York';
  return 'Asian';
}

export function calcPnl({ direction, entry, exit, lotSize, contractSize }) {
  const dir = direction === 'Short' ? -1 : 1;
  const entryN = parseNum(entry);
  const exitN = parseNum(exit);
  const lotN = parseNum(lotSize);
  const contractN = parseNum(contractSize);
  if ([entryN, exitN, lotN, contractN].some((v) => v === null)) return null;
  return (exitN - entryN) * dir * lotN * contractN;
}

export function calcR({ direction, entry, stopLoss, exit }) {
  const dir = direction === 'Short' ? -1 : 1;
  const entryN = parseNum(entry);
  const stopN = parseNum(stopLoss);
  const exitN = parseNum(exit);
  if ([entryN, stopN, exitN].some((v) => v === null)) return null;
  const risk = (entryN - stopN) * dir;
  if (risk === 0) return null;
  return ((exitN - entryN) * dir) / risk;
}

export function calcRiskAmount({ direction, entry, stopLoss, lotSize, contractSize }) {
  const entryN = parseNum(entry);
  const stopN = parseNum(stopLoss);
  const lotN = parseNum(lotSize);
  const contractN = parseNum(contractSize);
  if ([entryN, stopN, lotN, contractN].some((v) => v === null)) return null;
  return Math.abs(entryN - stopN) * lotN * contractN;
}

export function calcRiskPct(riskAmount, balanceAtEntry) {
  const r = parseNum(riskAmount);
  const b = parseNum(balanceAtEntry);
  if (r === null || b === null || b === 0) return null;
  return (r / b) * 100;
}

export function isTradeClosed(trade) {
  return trade && trade.exit !== null && trade.exit !== undefined && trade.exit !== '';
}

export function isTradeOpen(trade) {
  return !!trade && !isTradeClosed(trade);
}

export function tradeClosedAt(trade) {
  if (!trade) return null;
  if (isTradeClosed(trade)) return trade.closedAt || trade.date || trade.createdAt || null;
  return null;
}

export function tradeDayKey(trade) {
  const d = isTradeClosed(trade) ? (trade.closedAt || trade.date || trade?.createdAt) : (trade?.date || trade?.createdAt);
  return localDayKey(d);
}

export function isTradeRunningOnDay(trade, dayStr, todayStr = localDayKey(new Date())) {
  if (!trade || !dayStr) return false;
  if (dayStr > todayStr) return false;
  const openDay = localDayKey(trade.date);
  if (!openDay || dayStr < openDay) return false;
  const closeDay = isTradeClosed(trade) ? localDayKey(tradeClosedAt(trade)) : null;
  if (closeDay && dayStr >= closeDay) return false;
  return true;
}

export function holdDays(trade, now = new Date()) {
  const open = parseDateValue(trade?.date || trade?.createdAt);
  if (!open) return null;
  const end = isTradeClosed(trade) ? (parseDateValue(trade.closedAt || trade.date || trade.createdAt) || now) : now;
  if (!end) return null;
  const startDay = new Date(open.getFullYear(), open.getMonth(), open.getDate());
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const diff = Math.round((endDay - startDay) / 86400000);
  return Math.max(1, diff + 1);
}

function toTs(value) {
  const d = parseDateValue(value);
  return d ? d.getTime() : NaN;
}

function closeTs(trade) {
  return toTs(trade?.closedAt || trade?.date || trade?.createdAt);
}

export function realizedPnlForAccount(trades, accountId, beforeTs = Infinity) {
  return roundCents(trades
    .filter((t) => String(t.accountId || '') === String(accountId) && isTradeClosed(t) && closeTs(t) < beforeTs)
    .reduce((s, t) => s + Number(t.pnl || 0), 0)) ?? 0;
}

export function cashflowSum(transactions, accountId, beforeTs = Infinity) {
  let dep = 0; let wd = 0;
  for (const t of transactions || []) {
    if (String(t.accountId || '') !== String(accountId)) continue;
    const ts = toTs(t.timestamp);
    if (!Number.isFinite(ts) || ts >= beforeTs) continue;
    const amt = Number(t.amount);
    if (!Number.isFinite(amt)) continue;
    if (t.type === 'withdrawal') wd += amt; else dep += amt;
  }
  return { deposits: roundCents(dep) ?? 0, withdrawals: roundCents(wd) ?? 0 };
}

export function balanceAtEntry({ account, trades, transactions, entryDate }) {
  const start = Number(account?.startingBalance);
  if (!Number.isFinite(start)) return null;
  const beforeTs = toTs(entryDate);
  const cutoff = Number.isFinite(beforeTs) ? beforeTs : Infinity;
  const realized = realizedPnlForAccount(trades, account?.id, cutoff);
  const cf = cashflowSum(transactions, account?.id, cutoff);
  return roundCents(start + realized + cf.deposits - cf.withdrawals);
}

export function getAccountBalanceAt(account, trades, transactions, atTs) {
  return balanceAtEntry({ account, trades, transactions, entryDate: atTs });
}

export function currentBalance({ account, trades, transactions }) {
  const start = Number(account?.startingBalance);
  if (!Number.isFinite(start)) return null;
  const realized = realizedPnlForAccount(trades, account?.id, Infinity);
  const cf = cashflowSum(transactions, account?.id, Infinity);
  return roundCents(start + realized + cf.deposits - cf.withdrawals);
}

export function suggestedLotSize({ balanceAtEntry: bal, riskPerTradePct, entry, stopLoss, contractSize }) {
  const b = parseNum(bal);
  const pct = parseNum(riskPerTradePct);
  const entryN = parseNum(entry);
  const stopN = parseNum(stopLoss);
  const contractN = parseNum(contractSize);
  if ([b, pct, entryN, stopN, contractN].some((v) => v === null) || b <= 0 || pct <= 0) return null;
  const distance = Math.abs(entryN - stopN);
  if (distance === 0) return null;
  const lots = (b * (pct / 100)) / (distance * contractN);
  if (!Number.isFinite(lots) || lots <= 0) return null;
  return Math.floor(lots * 100) / 100; // conservative 0.01 step
}

function textValue(value) {
  return String(value ?? '').trim();
}

function uniqueLabels(list) {
  return [...new Set(list.filter(Boolean))];
}

export function normalizeSystemSnapshot(value) {
  const src = value && typeof value === 'object' ? value : {};
  const models = (Array.isArray(src.entryModels) ? src.entryModels : []).map((model) => {
    const criteria = (Array.isArray(model?.criteria) ? model.criteria : []).map((c) => ({
      id: String(c?.id || ''),
      label: textValue(c?.label),
      active: c?.active !== false,
      met: !!c?.met
    })).filter((c) => c.label);
    return {
      id: String(model?.id || ''),
      name: textValue(model?.name),
      description: textValue(model?.description),
      setups: Array.isArray(model?.setups) ? model.setups.filter(Boolean).map((s) => String(s).trim()).filter(Boolean) : [],
      selected: model?.selected !== false,
      criteria
    };
  }).filter((m) => m.name || m.criteria.length);
  const managementChecks = (Array.isArray(src.managementChecks) ? src.managementChecks : []).map((c) => ({
    id: String(c?.id || ''),
    label: textValue(c?.label),
    active: c?.active !== false,
    checked: !!c?.checked
  })).filter((c) => c.label);
  return {
    updatedAt: src.updatedAt || null,
    strategy: textValue(src.strategy),
    lookingFor: textValue(src.lookingFor),
    entryProcess: textValue(src.entryProcess),
    risk: textValue(src.risk),
    targets: textValue(src.targets),
    exitCriteria: textValue(src.exitCriteria),
    notes: textValue(src.notes),
    entryCriteriaNotes: textValue(src.entryCriteriaNotes),
    inTradeManagementNotes: textValue(src.inTradeManagementNotes),
    entryModels: models,
    managementChecks
  };
}

export function systemSnapshotViolations(value) {
  const snapshot = normalizeSystemSnapshot(value);
  const labels = [];
  for (const model of snapshot.entryModels) {
    if (!model.selected) continue;
    for (const criterion of model.criteria) {
      if (criterion.active !== false && !criterion.met) labels.push(`${model.name || 'Entry model'}: ${criterion.label}`);
    }
  }
  for (const check of snapshot.managementChecks) {
    if (check.active !== false && check.checked) labels.push(check.label);
  }
  return uniqueLabels(labels);
}

export function normalizeTrade(input, settings = {}, account = null, context = {}) {
  const trade = { ...input };
  const normalizedPair = normalizeInstrumentPair(trade.pair || settings.defaultPair || 'XAUUSD');
  trade.pair = normalizedPair || 'XAUUSD';
  trade.direction = trade.direction === 'Short' ? 'Short' : 'Long';
  trade.lotSize = parseNum(trade.lotSize);
  trade.entry = parseNum(trade.entry);
  trade.stopLoss = parseNum(trade.stopLoss);
  trade.takeProfit = parseNum(trade.takeProfit);
  trade.exit = parseNum(trade.exit);
  const explicitContract = parseNum(trade.contractSize ?? input?.contractSize);
  const mapped = contractSizeForPair(trade.pair, NaN);
  const supported = isSupportedInstrument(trade.pair);
  trade.contractSize = supported && Number.isFinite(mapped)
    ? mapped
    : (explicitContract !== null && explicitContract > 0
      ? explicitContract
      : (Number.isFinite(mapped) ? mapped : (parseNum(settings.contractSize) ?? 100)));
  const computedPnl = calcPnl(trade);
  const explicitPnl = parseNum(trade.pnl);
  const hasExit = trade.exit !== null && trade.exit !== undefined && trade.exit !== '';
  trade.pnl = hasExit ? (explicitPnl !== null ? explicitPnl : computedPnl) : null;
  const computedR = calcR(trade);
  const explicitR = parseNum(trade.rMultiple);
  trade.rMultiple = hasExit ? (explicitR !== null ? explicitR : computedR) : null;
  trade.closedAt = hasExit ? (trade.closedAt || trade.date || trade.createdAt || null) : null;
  trade.mistakes = Array.isArray(trade.mistakes) ? trade.mistakes.filter(Boolean) : [];
  trade.emotions = Array.isArray(trade.emotions) ? trade.emotions.filter(Boolean) : [];
  const snapshot = normalizeSystemSnapshot(trade.systemSnapshot);
  trade.systemSnapshot = snapshot;
  const existingViolations = Array.isArray(trade.ruleViolations) ? trade.ruleViolations.filter(Boolean) : [];
  const entryViolations = [];
  for (const model of snapshot.entryModels) {
    if (!model.selected) continue;
    for (const criterion of model.criteria) {
      if (criterion.active !== false && !criterion.met) entryViolations.push(`${model.name || 'Entry model'}: ${criterion.label}`);
    }
  }
  const managementViolations = snapshot.managementChecks
    .filter((c) => c.active !== false && c.checked)
    .map((c) => c.label);
  trade.ruleViolations = snapshot.entryModels.length
    ? uniqueLabels([...entryViolations, ...managementViolations, ...existingViolations.filter((v) => v === 'risk limit exceeded')])
    : uniqueLabels([...existingViolations, ...managementViolations]);
  trade.checklist = trade.checklist && typeof trade.checklist === 'object' ? trade.checklist : {};
  trade.session = trade.session || detectSession(trade.date, settings.brokerOffsetHours ?? 0);
  trade.newsFlag = trade.newsFlag || 'None';
  trade.setup = String(trade.setup || '').trim();
  trade.notes = String(trade.notes || '').trim();
  trade.source = trade.source || 'Manual';
  trade.accountId = trade.accountId ? String(trade.accountId) : '';

  const riskAmount = calcRiskAmount(trade);
  trade.riskAmount = riskAmount === null ? null : roundCents(riskAmount);
  let balAtEntry = parseNum(trade.balanceAtEntry);
  if (balAtEntry === null && account && Array.isArray(context.trades)) {
    balAtEntry = balanceAtEntry({ account, trades: context.trades.filter((t) => t.id !== trade.id), transactions: context.transactions || [], entryDate: trade.date });
  }
  trade.balanceAtEntry = balAtEntry === null ? null : roundCents(balAtEntry);
  const riskPct = calcRiskPct(trade.riskAmount, trade.balanceAtEntry);
  trade.riskPct = riskPct === null ? null : Math.round(riskPct * 100) / 100;
  trade.riskLimitPct = account ? parseNum(account.riskPerTradePct) : parseNum(trade.riskLimitPct);
  trade.riskLimitBreached = Number.isFinite(trade.riskPct) && Number.isFinite(trade.riskLimitPct) ? trade.riskPct > Number(trade.riskLimitPct) + 1e-9 : !!trade.riskLimitBreached;
  if (trade.riskLimitBreached) {
    const label = 'risk limit exceeded';
    if (!trade.ruleViolations.includes(label)) trade.ruleViolations.push(label);
  } else {
    trade.ruleViolations = trade.ruleViolations.filter((v) => v !== 'risk limit exceeded');
  }
  return trade;
}

export function accountStats({ account, trades, transactions, rates, baseCurrency }) {
  const acctTrades = trades.filter((t) => String(t.accountId || '') === String(account.id));
  const closed = acctTrades.filter(isTradeClosed);
  const openCount = acctTrades.length - closed.length;
  const realizedNative = roundCents(closed.reduce((s, t) => s + Number(t.pnl || 0), 0)) ?? 0;
  const wins = closed.filter((t) => Number(t.pnl) > 0);
  const losses = closed.filter((t) => Number(t.pnl) < 0);
  const grossProfit = wins.reduce((s,t)=>s+Number(t.pnl||0),0);
  const grossLossAbs = Math.abs(losses.reduce((s,t)=>s+Number(t.pnl||0),0));
  const winRate = closed.length ? (wins.length / closed.length) * 100 : null;
  const profitFactor = grossLossAbs > 0 ? grossProfit / grossLossAbs : (grossProfit > 0 ? Infinity : null);
  const rVals = closed.map((t)=>Number(t.rMultiple)).filter(Number.isFinite);
  const avgR = rVals.length ? rVals.reduce((a,b)=>a+b,0)/rVals.length : null;
  const holds = closed.map((t)=>holdDays(t)).filter(Number.isFinite);
  const avgHoldDays = holds.length ? holds.reduce((a,b)=>a+b,0)/holds.length : null;
  const riskPcts = closed.map((t)=>Number(t.riskPct)).filter(Number.isFinite);
  const avgRiskPct = riskPcts.length ? riskPcts.reduce((a,b)=>a+b,0)/riskPcts.length : null;
  const maxRiskPct = riskPcts.length ? Math.max(...riskPcts) : null;
  const riskBreaches = closed.filter((t)=>t.riskLimitBreached || (Number.isFinite(Number(t.riskPct)) && Number.isFinite(Number(t.riskLimitPct)) && Number(t.riskPct) > Number(t.riskLimitPct)+1e-9)).length;
  const curBalNative = currentBalance({ account, trades, transactions });
  // conversion
  const from = account.currency || 'USD';
  const to = baseCurrency || from;
  let missing = 0;
  const conv = (amount, date) => {
    const r = convertAmount(amount, from, to, date, rates || []);
    if (r.missing) { missing++; return null; }
    return r.value;
  };
  // realized converted by trade close local date
  let realizedConv = 0; let realizedConvMissing = false;
  for (const t of closed) {
    const v = conv(Number(t.pnl||0), localDayKey(t.closedAt || t.date));
    if (v === null) realizedConvMissing = true; else realizedConv += v;
  }
  realizedConv = realizedConvMissing ? null : roundCents(realizedConv);
  // current balance converted at most recent rate
  let currentConv = null;
  if (curBalNative !== null) {
    const latestDate = (rates||[]).filter(r=>r.from===from && r.to===to).map(r=>r.date).sort().pop() || localDayKey(new Date());
    const v = conv(curBalNative, latestDate);
    currentConv = v === null ? null : roundCents(v);
  }
  // daily loss breach (native) by local close day
  const maxDailyLossPct = parseNum(account.maxDailyLossPct);
  const dayLossBreaches = new Set();
  if (Number.isFinite(maxDailyLossPct) && maxDailyLossPct > 0) {
    const byDay = new Map();
    for (const t of closed) {
      const day = localDayKey(t.closedAt || t.date); if (!day) continue;
      byDay.set(day, (byDay.get(day)||0) + Number(t.pnl||0));
    }
    for (const [day, pnl] of byDay.entries()) {
      // balance at start of day approximation: starting + prior realized + cashflows before day start
      const dayStart = parseDateValue(`${day}T00:00:00`);
      if (!dayStart) continue;
      const balStart = balanceAtEntry({ account, trades, transactions, entryDate: dayStart.toISOString() });
      if (Number.isFinite(balStart) && balStart > 0) {
        const lossPct = pnl < 0 ? (Math.abs(pnl) / balStart) * 100 : 0;
        if (lossPct > maxDailyLossPct + 1e-9) dayLossBreaches.add(day);
      }
    }
  }
  return { accountId: account.id, currency: from, tradeCount: closed.length, openCount, realizedNative, realizedConv, realizedConvMissing, currentBalanceNative: curBalNative, currentBalanceConv: currentConv, winRate, profitFactor, avgR, avgHoldDays, avgRiskPct, maxRiskPct, riskBreaches, dayLossBreaches: [...dayLossBreaches], missingConversions: missing };
}

export function normalizeDebrief(debrief) {
  const src = debrief && typeof debrief === 'object' ? debrief : {};
  return {
    planVsExecution: String(src.planVsExecution || '').trim().slice(0, 2000),
    lesson: String(src.lesson || '').trim().slice(0, 2000),
    nextFix: String(src.nextFix || '').trim().slice(0, 2000)
  };
}

export function hasDebriefContent(trade) {
  const d = normalizeDebrief(trade?.debrief);
  return !!(d.planVsExecution || d.lesson || d.nextFix);
}

export function isDebriefed(trade) {
  return hasDebriefContent(trade);
}

export function needsDebrief(trade) {
  return isTradeClosed(trade) && !isDebriefed(trade);
}
