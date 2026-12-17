/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
// Rates: Frankfurter (ECB reference). No API key. Network only when user clicks update.
// Docs checked: https://frankfurter.dev/ (endpoints: /latest, /YYYY-MM-DD, base/symbols params)

export const ISO_CURRENCIES = [
  'USD','EUR','GBP','NGN','JPY','CHF','CAD','AUD','NZD','SEK','NOK','DKK','PLN','CZK','HUF','ZAR','MXN','BRL','INR','CNY','HKD','SGD','AED','SAR','TRY','KES','GHS','UGX','XAF','XOF'
];

export function normalizeCurrency(code) {
  return String(code || '').trim().toUpperCase().slice(0, 3);
}

export function rateKey(date, from, to) {
  return `${String(date).slice(0,10)}|${normalizeCurrency(from)}|${normalizeCurrency(to)}`;
}

export function getRateRecord(rates, date, from, to) {
  const d = String(date).slice(0,10);
  const f = normalizeCurrency(from);
  const t = normalizeCurrency(to);
  if (!d || !f || !t) return null;
  if (f === t) return { date: d, from: f, to: t, rate: 1, source: 'identity', carriedForward: false, missing: false };
  const exact = rates.find((r) => r.date === d && r.from === f && r.to === t && Number.isFinite(Number(r.rate)) && Number(r.rate) > 0);
  if (exact) return { ...exact, rate: Number(exact.rate), carriedForward: false, missing: false };
  // nearest earlier
  const earlier = rates
    .filter((r) => r.from === f && r.to === t && r.date < d && Number.isFinite(Number(r.rate)) && Number(r.rate) > 0)
    .sort((a,b) => b.date.localeCompare(a.date))[0];
  if (earlier) return { ...earlier, rate: Number(earlier.rate), carriedForward: true, carriedForwardFrom: earlier.date, missing: false, requestedDate: d };
  // try inverse
  const invExact = rates.find((r) => r.date === d && r.from === t && r.to === f && Number.isFinite(Number(r.rate)) && Number(r.rate) > 0);
  if (invExact) return { date:d, from:f, to:t, rate: 1 / Number(invExact.rate), source: invExact.source, carriedForward:false, missing:false, inverted:true };
  const invEarlier = rates
    .filter((r) => r.from === t && r.to === f && r.date < d && Number.isFinite(Number(r.rate)) && Number(r.rate) > 0)
    .sort((a,b) => b.date.localeCompare(a.date))[0];
  if (invEarlier) return { date:d, from:f, to:t, rate: 1 / Number(invEarlier.rate), source: invEarlier.source, carriedForward:true, carriedForwardFrom: invEarlier.date, missing:false, inverted:true, requestedDate:d };
  return { date: d, from: f, to: t, rate: null, missing: true, carriedForward: false };
}

export function convertAmount(amount, from, to, date, rates) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return { value: null, missing: false, rateRecord: null };
  const rec = getRateRecord(rates, date, from, to);
  if (!rec || rec.missing || !Number.isFinite(Number(rec.rate))) return { value: null, missing: true, rateRecord: rec };
  return { value: n * Number(rec.rate), missing: false, rateRecord: rec };
}

export function latestRateDate(rates, from, to) {
  const f = normalizeCurrency(from); const t = normalizeCurrency(to);
  const rec = rates.filter((r) => r.from === f && r.to === t && Number.isFinite(Number(r.rate))).sort((a,b)=>b.date.localeCompare(a.date))[0];
  return rec?.date || null;
}

async function fetchFrankfurter(date, base, symbols) {
  // date = 'latest' or YYYY-MM-DD
  const d = date || 'latest';
  const url = new URL(`https://api.frankfurter.dev/v1/${d}`);
  url.searchParams.set('base', normalizeCurrency(base));
  url.searchParams.set('symbols', symbols.map(normalizeCurrency).filter(Boolean).join(','));
  const res = await fetch(url.toString(), { method: 'GET', headers: { 'accept': 'application/json' } });
  if (!res.ok) throw new Error(`rates fetch failed (${res.status})`);
  return res.json();
}

async function fetchWithFallback(date, base, symbols) {
  // For weekends/holidays ECB has no rate; step back up to 7 days.
  const d0 = String(date).slice(0,10);
  for (let i = 0; i < 7; i++) {
    const dt = new Date(d0 + 'T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() - i);
    const d = dt.toISOString().slice(0,10);
    try {
      const data = await fetchFrankfurter(d, base, symbols);
      return { data, requestedDate: d0, actualDate: String(data.date || d).slice(0,10) };
    } catch (err) {
      // try previous day
      if (i === 6) throw err;
    }
  }
  throw new Error('rates unavailable');
}

export async function fetchRatesForPairs({ pairs, startDate, endDate }) {
  // pairs: [{from,to}] same-base grouping. Frankfurter supports base+symbols and date or range.
  // We use per-date requests only for missing dates to avoid over-fetching; for simplicity use /latest when no date.
  const out = [];
  const byBase = new Map();
  for (const p of pairs) {
    const from = normalizeCurrency(p.from); const to = normalizeCurrency(p.to);
    if (!from || !to || from === to) continue;
    const arr = byBase.get(from) || new Set();
    arr.add(to);
    byBase.set(from, arr);
  }
  for (const [base, symbolsSet] of byBase.entries()) {
    const symbols = [...symbolsSet];
    const dates = [...new Set((pairs.filter(p=>normalizeCurrency(p.from)===base).flatMap(p=>p.dates||[])).filter(Boolean))].sort();
    const targets = dates.length ? dates : ['latest'];
    for (const date of targets) {
      try {
        if (date === 'latest') {
          const data = await fetchFrankfurter('latest', base, symbols);
          const actualDate = String(data.date || '').slice(0,10);
          const rates = data.rates || {};
          for (const sym of symbols) {
            const rate = Number(rates[sym]);
            if (Number.isFinite(rate) && rate > 0) out.push({ date: actualDate, from: base, to: sym, rate, source: 'ecb', fetchedAt: new Date().toISOString() });
          }
        } else {
          const { data, requestedDate, actualDate } = await fetchWithFallback(date, base, symbols);
          const rates = data.rates || {};
          for (const sym of symbols) {
            const rate = Number(rates[sym]);
            if (Number.isFinite(rate) && rate > 0) out.push({ date: requestedDate, from: base, to: sym, rate, source: 'ecb', fetchedAt: new Date().toISOString(), carriedForwardFrom: actualDate !== requestedDate ? actualDate : null });
          }
        }
      } catch (err) {
        out.push({ error: String(err?.message || err), base, symbols, date });
      }
    }
  }
  return out;
}
