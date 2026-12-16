/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { parseNum, uid, parseDateValue } from '../utils.js';
import { normalizeTrade, contractSizeForPair, normalizeInstrumentPair } from '../calc.js';
import { getAllTrades, bulkPutTrades } from '../db.js';

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (q) {
      if (c === '"' && n === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else {
      if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

function detectDelim(text) {
  const first = (text.split(/\r?\n/).find((l) => l.trim().length) || '');
  let best = ','; let bestCount = -1;
  for (const c of [',', ';', '\t']) {
    const count = first.split(c).length;
    if (count > bestCount) { bestCount = count; best = c; }
  }
  return best;
}

function rowsFromText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  if (/<table/i.test(clean)) {
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    return Array.from(doc.querySelectorAll('tr')).map((tr) => Array.from(tr.querySelectorAll('th,td')).map((td) => td.textContent.trim())).filter((r) => r.length);
  }
  const delim = detectDelim(clean);
  if (delim !== ',') {
    return clean.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(delim).map((x) => x.trim().replace(/^"|"$/g, '')));
  }
  return parseCSV(clean).filter((r) => r.some((c) => String(c).trim() !== ''));
}

function headerMap(headers) {
  const map = {};
  headers.forEach((h, i) => { const k = String(h || '').toLowerCase().trim(); if (k) map[k] = i; });
  function find(keys) {
    for (const key of keys) if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
    for (let j = 0; j < headers.length; j++) {
      const h = String(headers[j] || '').toLowerCase();
      for (const key of keys) if (h.includes(key)) return j;
    }
    return -1;
  }
  return {
    ticket: find(['ticket', 'deal', 'order', 'position', '#']),
    time: find(['time', 'close time', 'closing time', 'date']),
    openTime: find(['open time', 'time open']),
    closeTime: find(['close time', 'closing time', 'time close']),
    symbol: find(['symbol', 'instrument', 'item', 'pair']),
    type: find(['type', 'direction', 'side', 'action']),
    lots: find(['volume', 'lots', 'qty', 'quantity']),
    open: find(['open price', 'price open', 'open', 'entry']),
    close: find(['close price', 'price close', 'close', 'exit', 'price']),
    profit: find(['profit', 'p/l', 'pl', 'net profit']),
    commission: find(['commission', 'fee']),
    swap: find(['swap']),
    comment: find(['comment', 'note', 'notes', 'tag'])
  };
}

function parseReportDate(value, brokerOffsetHours = 0) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  let m = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    if (m[4] === undefined) {
      const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const utcMs = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +(m[5] || 0), +(m[6] || 0)) - (Number(brokerOffsetHours) * 3600000);
    return new Date(utcMs).toISOString();
  }
  m = s.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    if (m[4] === undefined) {
      const d = new Date(+m[3], +m[2] - 1, +m[1], 12);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const utcMs = Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +(m[5] || 0), +(m[6] || 0)) - (Number(brokerOffsetHours) * 3600000);
    return new Date(utcMs).toISOString();
  }
  const d = parseDateValue(s);
  return d ? d.toISOString() : null;
}

function normDirection(value) {
  const s = String(value || '').toLowerCase();
  if (s.includes('sell') || s.includes('short')) return 'Short';
  return 'Long';
}

export async function importMT5Report(file, settings) {
  const text = await file.text();
  const rows = rowsFromText(text);
  if (!rows.length) return { added: 0, seen: 0, skipped: 0 };

  let headIdx = 0;
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const joined = rows[i].join(' ').toLowerCase();
    if ((joined.includes('symbol') || joined.includes('ticket') || joined.includes('deal')) && (joined.includes('profit') || joined.includes('price') || joined.includes('volume') || joined.includes('type'))) {
      headIdx = i;
      break;
    }
  }

  const headers = rows[headIdx];
  const map = headerMap(headers);
  const out = [];
  let skipped = 0;
  const offset = Number(settings.brokerOffsetHours ?? 0);

  for (let r = headIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 2) continue;
    const typeStr = map.type > -1 ? String(row[map.type] || '') : '';
    const typeL = typeStr.toLowerCase();
    if (typeL.includes('balance') || typeL.includes('credit') || typeL.includes('deposit') || typeL.includes('withdrawal')) { skipped++; continue; }
    const sym = map.symbol > -1 ? String(row[map.symbol] || '').trim() : '';
    if (!sym) { skipped++; continue; }
    const closeRaw = map.closeTime > -1 ? row[map.closeTime] : (map.time > -1 ? row[map.time] : null);
    const openRaw = map.openTime > -1 ? row[map.openTime] : null;
    const date = parseReportDate(closeRaw, offset) || parseReportDate(openRaw, offset) || new Date().toISOString();
    const lots = map.lots > -1 ? parseNum(row[map.lots]) : null;
    const entry = map.open > -1 ? parseNum(row[map.open]) : null;
    const exit = map.close > -1 ? parseNum(row[map.close]) : null;
    const profit = map.profit > -1 ? parseNum(row[map.profit]) || 0 : 0;
    const commission = map.commission > -1 ? parseNum(row[map.commission]) || 0 : 0;
    const swap = map.swap > -1 ? parseNum(row[map.swap]) || 0 : 0;
    const pnl = Math.round((profit + commission + swap) * 100) / 100;
    const ticket = map.ticket > -1 ? String(row[map.ticket] || '').trim() : '';
    const comment = map.comment > -1 ? String(row[map.comment] || '').trim() : '';
    if (!ticket && !lots && !entry && !exit && !profit) { skipped++; continue; }

    const pair = normalizeInstrumentPair(sym.toUpperCase());
    out.push(normalizeTrade({
      id: uid('trade'),
      date,
      accountId: settings.activeAccountId && settings.activeAccountId !== 'all' ? settings.activeAccountId : (settings.accounts?.[0]?.id || 'acct-main'),
      pair,
      direction: normDirection(typeStr),
      lotSize: lots,
      entry,
      stopLoss: null,
      takeProfit: null,
      exit,
      pnl,
      rMultiple: null,
      session: null,
      newsFlag: 'None',
      setup: comment ? comment.slice(0, 32) : '',
      emotions: [],
      mistakes: [],
      ruleViolations: [],
      checklist: {},
      screenshots: { before: null, after: null },
      notes: comment,
      source: 'MT5 import',
      sourceTicket: ticket,
      contractSize: contractSizeForPair(pair, 100),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }, settings));
  }

  const existing = await getAllTrades();
  const seen = new Set(existing.map((t) => t.sourceTicket).filter(Boolean).map(String));
  const fresh = out.filter((t) => !t.sourceTicket || !seen.has(String(t.sourceTicket)));
  if (fresh.length) await bulkPutTrades(fresh);
  return { added: fresh.length, seen: out.length, skipped };
}
