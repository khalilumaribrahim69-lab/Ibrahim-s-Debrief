/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { appName, tag, newExportId } from './brand.js';
import { openDrawer, toast } from './ui.js';
import { isTradeClosed } from './calc.js';

function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function alphaColor(color, alpha) {
  const value = String(color || '').trim();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const match = value.match(/^rgba?\(([^)]+)\)$/);
  if (!match) return value;
  const parts = match[1].split(',').map((p) => p.trim());
  return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
}

function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function summary(trades) {
  const closed = trades.filter(isTradeClosed);
  const wins = closed.filter((t) => Number(t.pnl) > 0).length;
  const winRate = closed.length ? `${((wins / closed.length) * 100).toFixed(1)}%` : '—';
  const rValues = closed.map((t) => Number(t.rMultiple)).filter(Number.isFinite);
  const rTotal = rValues.reduce((a, b) => a + b, 0);
  const totalR = rValues.length ? `${rTotal > 0 ? '+' : ''}${rTotal.toFixed(2)}R` : '—';
  const withRules = closed.filter((t) => Array.isArray(t.ruleViolations));
  const clean = withRules.filter((t) => t.ruleViolations.length === 0).length;
  const adherence = withRules.length ? `${Math.round((clean / withRules.length) * 100)}%` : null;
  const ids = closed.map((t) => String(t.debriefId || '').trim()).filter(Boolean).sort();
  const range = ids.length ? `${ids[0]}${ids.length > 1 ? ` – ${ids[ids.length - 1]}` : ''}` : '—';
  return { count: closed.length, winRate, totalR, adherence, range };
}

function drawMonthlyCard(canvas, { month, netLabel, showAmounts, exportId, data }) {
  const ctx = canvas.getContext('2d');
  const bg = cssVar('--bg', '#0B0D11');
  const surface = cssVar('--surface', '#12151B');
  const text = cssVar('--text', '#E6E9EF');
  const secondary = cssVar('--text-secondary', 'rgba(230, 233, 239, 0.62)');
  const border = cssVar('--border-strong', 'rgba(230, 233, 239, 0.14)');
  const mono = cssVar('--font-mono', 'monospace');
  const sans = cssVar('--font-sans', 'sans-serif');
  const margin = 54;
  const width = canvas.width;
  const height = canvas.height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = surface;
  roundedRect(ctx, margin, margin, width - margin * 2, height - margin * 2, 10);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.fillStyle = text;
  ctx.font = `500 22px ${mono}`;
  ctx.translate(-180, 120);
  ctx.rotate(-Math.PI / 6);
  for (let y = -420; y < height + 420; y += 92) {
    for (let x = -420; x < width + 420; x += 360) {
      ctx.fillText(`${appName} · ${tag}`, x, y);
    }
  }
  ctx.restore();

  ctx.fillStyle = text;
  ctx.font = `500 34px ${mono}`;
  ctx.textAlign = 'left';
  ctx.fillText(appName, 92, 122);
  ctx.fillStyle = secondary;
  ctx.font = `400 20px ${mono}`;
  ctx.fillText(`${tag} · ${month}`, 92, 155);

  const metrics = [
    ['win rate', data.winRate],
    ['total R', data.totalR],
    ['trade count', String(data.count)],
    ['debrief ids', data.range]
  ];
  if (data.adherence !== null) metrics.splice(3, 0, ['system adherence', data.adherence]);

  let y = 226;
  metrics.forEach(([label, value]) => {
    ctx.fillStyle = secondary;
    ctx.font = `400 17px ${mono}`;
    ctx.fillText(label.toUpperCase(), 92, y);
    ctx.fillStyle = text;
    ctx.font = `500 28px ${mono}`;
    ctx.fillText(value, 92, y + 36);
    y += 94;
  });

  ctx.fillStyle = secondary;
  ctx.font = `400 17px ${mono}`;
  ctx.fillText('NET PNL', 92, height - 122);
  ctx.fillStyle = showAmounts ? text : alphaColor(secondary, 0.7);
  ctx.font = `500 28px ${mono}`;
  ctx.fillText(showAmounts ? netLabel : 'hidden', 92, height - 88);

  ctx.fillStyle = secondary;
  ctx.font = `400 16px ${mono}`;
  ctx.textAlign = 'left';
  ctx.fillText(`export ${exportId}`, 92, height - 48);
  ctx.textAlign = 'right';
  ctx.fillText(`${appName} · ${tag}`, width - 92, height - 48);

  ctx.strokeStyle = alphaColor(border, 0.9);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(92, height - 150);
  ctx.lineTo(width - 92, height - 150);
  ctx.stroke();

  ctx.fillStyle = alphaColor(text, 0.9);
  ctx.font = `400 13px ${sans}`;
  ctx.textAlign = 'left';
  ctx.fillText('share card', 92, 190);
}

function downloadCanvas(canvas, filename) {
  canvas.toBlob((blob) => {
    if (!blob) { toast('Card export failed.', { error: true }); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast('Share card downloaded.');
  }, 'image/png');
}

export function openMonthlyShareCard({ month, trades, netLabel }) {
  const exportId = newExportId('card');
  const data = summary(trades);
  let showAmounts = false;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 760;
  canvas.className = 'share-card-canvas';
  const drawer = openDrawer({
    title: 'share card',
    subtitle: `${appName} · ${tag} · ${month}`,
    content: `
      <div class="stack-24">
        <div class="field-hint">amounts hidden by default. toggle to include net pnl.</div>
        <div id="shareCardPreview"></div>
        <div class="row">
          <button type="button" class="btn btn-sm" id="toggleShareAmounts">show amounts</button>
          <button type="button" class="btn btn-primary btn-sm" id="downloadShareCard">download png</button>
          <span class="field-hint num" id="shareExportId">${exportId}</span>
        </div>
      </div>`
  });
  const preview = drawer.root.querySelector('#shareCardPreview');
  preview.appendChild(canvas);
  const draw = () => drawMonthlyCard(canvas, { month, netLabel, showAmounts, exportId, data });
  draw();
  const toggle = drawer.root.querySelector('#toggleShareAmounts');
  toggle.addEventListener('click', () => {
    showAmounts = !showAmounts;
    toggle.textContent = showAmounts ? 'hide amounts' : 'show amounts';
    draw();
  });
  drawer.root.querySelector('#downloadShareCard').addEventListener('click', () => {
    downloadCanvas(canvas, `trade-debrief-${month}-card.png`);
  });
}
