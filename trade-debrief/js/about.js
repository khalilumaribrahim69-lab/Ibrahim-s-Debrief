/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { appName, tag, version, buildId, copyrightLine, license } from './brand.js';
import { openDrawer } from './ui.js';
import { escapeHtml } from './utils.js';

export function openAbout() {
  openDrawer({
    title: 'about',
    subtitle: appName,
    content: `
      <div class="stack-24">
        <div class="detail-grid">
          <div class="detail-block"><div class="detail-label">app</div><div class="detail-value">${escapeHtml(appName)}</div></div>
          <div class="detail-block"><div class="detail-label">tag</div><div class="detail-value">${escapeHtml(tag)}</div></div>
          <div class="detail-block"><div class="detail-label">version</div><div class="detail-value num">${escapeHtml(version)}</div></div>
          <div class="detail-block"><div class="detail-label">build id</div><div class="detail-value num">${escapeHtml(buildId)}</div></div>
          <div class="detail-block"><div class="detail-label">copyright</div><div class="detail-value">${escapeHtml(copyrightLine())}</div></div>
          <div class="detail-block"><div class="detail-label">license</div><div class="detail-value">${escapeHtml(license)}</div></div>
        </div>
      </div>`
  });
}
