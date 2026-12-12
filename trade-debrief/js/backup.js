import { exportAllData, importAllData, getAllTrades, setMeta } from './db.js';
import { uid } from './utils.js';

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function blobToDataUrl(blob) {
  if (!blob) return null;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const res = await fetch(dataUrl);
  return await res.blob();
}

async function serializeTrade(trade, includeImages) {
  const copy = { ...trade };
  if (includeImages) {
    copy.screenshots = {
      before: trade.screenshots?.before ? { ...trade.screenshots.before, dataUrl: await blobToDataUrl(trade.screenshots.before.blob) } : null,
      after: trade.screenshots?.after ? { ...trade.screenshots.after, dataUrl: await blobToDataUrl(trade.screenshots.after.blob) } : null
    };
    if (copy.screenshots.before) delete copy.screenshots.before.blob;
    if (copy.screenshots.after) delete copy.screenshots.after.blob;
  } else {
    copy.screenshots = {
      before: trade.screenshots?.before ? { name: trade.screenshots.before.name || '', type: trade.screenshots.before.type || '', omitted: true } : null,
      after: trade.screenshots?.after ? { name: trade.screenshots.after.name || '', type: trade.screenshots.after.type || '', omitted: true } : null
    };
  }
  return copy;
}

async function deserializeTrade(trade) {
  const copy = { ...trade, id: trade.id || uid('trade') };
  const before = trade.screenshots?.before;
  const after = trade.screenshots?.after;
  copy.screenshots = {
    before: before?.dataUrl ? { name: before.name || 'before', type: before.type || 'image/webp', blob: await dataUrlToBlob(before.dataUrl) } : null,
    after: after?.dataUrl ? { name: after.name || 'after', type: after.type || 'image/webp', blob: await dataUrlToBlob(after.dataUrl) } : null
  };
  return copy;
}

export async function exportJSON({ includeImages = true } = {}) {
  const data = await exportAllData();
  data.trades = await Promise.all(data.trades.map((t) => serializeTrade(t, includeImages)));
  data.includeImages = includeImages;
  data.exportedAt = new Date().toISOString();
  download(`trade-debrief-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
  await setMeta('lastBackupAt', data.exportedAt);
  return data.trades.length;
}

export async function importJSONFile(file, { mode = 'merge' } = {}) {
  const text = await file.text();
  const payload = JSON.parse(text);
  if (!payload || typeof payload !== 'object') throw new Error('Invalid backup file.');
  const trades = Array.isArray(payload.trades) ? payload.trades : [];
  payload.trades = await Promise.all(trades.map(deserializeTrade));
  const result = await importAllData(payload, { mode });
  return result;
}

export function exportTradesCSV(trades) {
  const rows = [['date','pair','direction','lotSize','entry','stopLoss','takeProfit','exit','pnl','rMultiple','session','newsFlag','setup','emotions','mistakes','ruleViolations','notes','source','ticket','accountId']];
  trades.forEach((t) => {
    rows.push([t.date || '', t.pair || '', t.direction || '', t.lotSize ?? '', t.entry ?? '', t.stopLoss ?? '', t.takeProfit ?? '', t.exit ?? '', t.pnl ?? '', t.rMultiple ?? '', t.session || '', t.newsFlag || '', t.setup || '', (t.emotions || []).join('|'), (t.mistakes || []).join('|'), (t.ruleViolations || []).join('|'), (t.notes || '').replace(/\n/g, ' '), t.source || '', t.sourceTicket || '', t.accountId || '']);
  });
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  download(`trade-debrief-trades-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv');
}
