/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { exportAllData, importAllData, getAllTrades, setMeta, migrateTradeRecord } from './db.js';
import { normalizeSystemSnapshot } from './calc.js';
import { uid } from './utils.js';
import { appName, tag, exportMeta, newExportId } from './brand.js';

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

async function serializeScreenshot(shot, includeImages) {
  if (!shot) return null;
  if (!includeImages) {
    return {
      ...(shot.id ? { id: shot.id } : {}),
      name: shot.name || '',
      type: shot.type || '',
      ...(Number.isFinite(Number(shot.width)) ? { width: shot.width } : {}),
      ...(Number.isFinite(Number(shot.height)) ? { height: shot.height } : {}),
      ...(Number.isFinite(Number(shot.size)) ? { size: shot.size } : {}),
      ...(shot.createdAt ? { createdAt: shot.createdAt } : {}),
      omitted: true
    };
  }
  const copy = { ...shot };
  delete copy.blob;
  return { ...copy, dataUrl: await blobToDataUrl(shot.blob) };
}

async function serializeTrade(trade, includeImages) {
  const copy = { ...trade };
  copy.screenshots = {
    before: await serializeScreenshot(trade.screenshots?.before || null, includeImages),
    after: await serializeScreenshot(trade.screenshots?.after || null, includeImages)
  };
  return copy;
}

async function deserializeScreenshot(shot) {
  if (!shot || typeof shot !== 'object') return null;
  if (shot.dataUrl) {
    const blob = await dataUrlToBlob(shot.dataUrl);
    if (!blob) return null;
    const { dataUrl, omitted, ...rest } = shot;
    return { ...rest, blob };
  }
  if (shot.blob) return { ...shot };
  return null;
}

async function deserializeTrade(trade) {
  const copy = migrateTradeRecord({ ...trade, id: trade.id || uid('trade') });
  copy.screenshots = {
    before: await deserializeScreenshot(trade.screenshots?.before),
    after: await deserializeScreenshot(trade.screenshots?.after)
  };
  return copy;
}

export async function exportJSON({ includeImages = true } = {}) {
  const data = await exportAllData();
  data.version = 3;
  data.trades = await Promise.all(data.trades.map((t) => serializeTrade(migrateTradeRecord(t), includeImages)));
  data.journalEntries = Array.isArray(data.journalEntries) ? data.journalEntries : [];
  data.includeImages = includeImages;
  data.exportedAt = new Date().toISOString();
  data.meta = exportMeta(newExportId('json'), data.exportedAt);
  download(`trade-debrief-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
  await setMeta('lastBackupAt', data.exportedAt);
  await setMeta('lastBackupTradeCount', data.trades.length);
  return data.trades.length;
}

export async function importJSONFile(file, { mode = 'merge' } = {}) {
  const text = await file.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Invalid backup file: JSON parse failed.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid backup file.');
  if (payload.version !== undefined && payload.version !== 1 && payload.version !== 2 && payload.version !== 3) {
    throw new Error(`Unsupported backup version: ${payload.version}`);
  }
  const trades = Array.isArray(payload.trades) ? payload.trades : [];
  const journalEntries = Array.isArray(payload.journalEntries) ? payload.journalEntries : [];
  const next = { ...payload, trades: await Promise.all(trades.map(deserializeTrade)), journalEntries };
  const result = await importAllData(next, { mode });
  return result;
}

function entryModelsCsvText(snapshot) {
  return snapshot.entryModels.map((model) => {
    const state = model.selected ? 'selected' : 'skipped';
    const criteria = model.criteria.map((c) => `${c.label}:${c.met ? 'met' : 'missed'}`).join('; ') || 'no criteria';
    return `${model.name} (${state}) [${criteria}]`;
  }).join(' | ');
}

function managementChecksCsvText(snapshot) {
  return snapshot.managementChecks.map((c) => `${c.label}:${c.checked ? 'yes' : 'no'}`).join(' | ');
}

function unmetCriteriaCsvText(snapshot) {
  const labels = [];
  for (const model of snapshot.entryModels) {
    if (!model.selected) continue;
    for (const criterion of model.criteria) {
      if (criterion.active !== false && !criterion.met) labels.push(`${model.name}: ${criterion.label}`);
    }
  }
  return labels.join(' | ');
}

function managementViolationsCsvText(snapshot) {
  return snapshot.managementChecks.filter((c) => c.active !== false && c.checked).map((c) => c.label).join(' | ');
}

export function exportTradesCSV(trades) {
  const exportId = newExportId('csv');
  const header = [`# Exported from ${appName} by ${tag}`, `# exportId: ${exportId}`];
  const rows = [['date','closedAt','debriefId','pair','direction','lotSize','entry','stopLoss','takeProfit','exit','pnl','rMultiple','session','newsFlag','setup','emotions','mistakes','ruleViolations','entryModels','unmetEntryCriteria','managementChecks','managementViolations','systemStrategy','systemLookingFor','systemEntryProcess','systemRisk','systemTargets','entryCriteriaNotes','managementNotes','exitCriteria','systemNotes','notes','source','ticket','accountId']];
  trades.forEach((t) => {
    const snapshot = normalizeSystemSnapshot(t.systemSnapshot);
    rows.push([t.date || '', t.closedAt || '', t.debriefId || '', t.pair || '', t.direction || '', t.lotSize ?? '', t.entry ?? '', t.stopLoss ?? '', t.takeProfit ?? '', t.exit ?? '', t.pnl ?? '', t.rMultiple ?? '', t.session || '', t.newsFlag || '', t.setup || '', (t.emotions || []).join('|'), (t.mistakes || []).join('|'), (t.ruleViolations || []).join('|'), entryModelsCsvText(snapshot), unmetCriteriaCsvText(snapshot), managementChecksCsvText(snapshot), managementViolationsCsvText(snapshot), snapshot.strategy, snapshot.lookingFor, snapshot.entryProcess, snapshot.risk, snapshot.targets, snapshot.entryCriteriaNotes, snapshot.inTradeManagementNotes, snapshot.exitCriteria, snapshot.notes, (t.notes || '').replace(/\n/g, ' '), t.source || '', t.sourceTicket || '', t.accountId || '']);
  });
  const csv = [...header, ...rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  download(`trade-debrief-trades-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv');
}
