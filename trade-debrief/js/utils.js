/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nowLocalInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function toLocalInputValue(iso) {
  const d = parseDateValue(iso);
  if (!d) return '';
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function localInputToISO(localValue) {
  if (!localValue) return new Date().toISOString();
  const d = parseDateValue(localValue);
  if (!d) return new Date().toISOString();
  return d.toISOString();
}

export function parseNum(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function roundCents(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function fmtMoney(value) {
  const n = roundCents(value);
  if (n === null) return 'n/a';
  const abs = Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n > 0) return `+$${abs}`;
  if (n < 0) return `-$${abs}`;
  return '+$0.00';
}

function formatCurrencyAbs(value, currency) {
  const code = /^[A-Za-z]{3}$/.test(String(currency || '')) ? String(currency).toUpperCase() : 'USD';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value));
  } catch {
    return `$${Math.abs(value).toFixed(2)}`;
  }
}

export function fmtMoneyCurrency(value, currency = 'USD', { prefix = '' } = {}) {
  const n = roundCents(value);
  if (n === null) return 'n/a';
  const sign = n < 0 ? '-' : '+';
  return `${prefix}${sign}${formatCurrencyAbs(n, currency)}`;
}

export function fmtMoneyCurrencyPlain(value, currency = 'USD', { prefix = '' } = {}) {
  const n = roundCents(value);
  if (n === null) return 'n/a';
  const sign = n < 0 ? '-' : '';
  return `${prefix}${sign}${formatCurrencyAbs(n, currency)}`;
}

export function fmtMoneyPlain(value) {
  const n = roundCents(value);
  if (n === null) return 'n/a';
  const abs = Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `-$${abs}` : `$${abs}`;
}

export function fmtMoneyCompact(value, currency = 'USD') {
  const n = roundCents(value);
  if (n === null) return 'n/a';
  const sign = n < 0 ? '-' : '+';
  const abs = Math.abs(n);
  let num;
  if (abs >= 1000000) num = (abs / 1000000).toFixed(abs >= 10000000 ? 0 : 1).replace(/\.0$/, '') + 'm';
  else if (abs >= 1000) num = (abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k';
  else num = abs.toFixed(abs % 1 === 0 ? 0 : 2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  let sym = '$';
  try { const parts = new Intl.NumberFormat('en-US',{style:'currency',currency:currency||'USD'}).formatToParts(0); sym = parts.find(p=>p.type==='currency')?.value || currency || '$'; } catch { sym = currency || '$'; }
  return `${sign}${sym}${num}`;
}

export function fmtNum(value, digits = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtPrice(value) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const digits = Math.abs(n) >= 1000 ? 2 : Math.abs(n) >= 10 ? 2 : 4;
  return n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function parseDateValue(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).trim();
  if (!s) return null;
  const dateOnly = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (dateOnly) {
    const d = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12);
    if (Number.isNaN(d.getTime())) return null;
    if (d.getFullYear() !== Number(dateOnly[1]) || d.getMonth() !== Number(dateOnly[2]) - 1 || d.getDate() !== Number(dateOnly[3])) return null;
    return d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtDate(iso, options) {
  const d = parseDateValue(iso);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, options || { year: 'numeric', month: 'short', day: 'numeric' });
}

export function fmtDateTime(iso) {
  const d = parseDateValue(iso);
  if (!d) return '—';
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

export function debounce(fn, wait = 150) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function localDayKey(isoOrDate) {
  const d = parseDateValue(isoOrDate);
  if (!d) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function startOfWeekISO(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfWeekISO(date = new Date()) {
  const start = startOfWeekISO(date);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return end;
}

export function sortByDateDesc(items) {
  return items.slice().sort((a, b) => new Date(b.date) - new Date(a.date) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function isBackupStale({ tradesCount = 0, lastBackupAt = null, lastBackupTradeCount = null, now = Date.now(), maxDays = 7, maxNewTrades = 20 } = {}) {
  const count = Number(tradesCount) || 0;
  if (count <= 0) return false;
  if (!lastBackupAt) return true;
  const t = new Date(lastBackupAt).getTime();
  if (!Number.isFinite(t)) return true;
  const days = (now - t) / (24 * 60 * 60 * 1000);
  if (days >= maxDays) return true;
  const prev = Number(lastBackupTradeCount);
  if (Number.isFinite(prev) && prev >= 0 && (count - prev) >= maxNewTrades) return true;
  return false;
}
