/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
import { getSettings, putSettings } from './db.js';
import { escapeHtml } from './utils.js';

export function getGreetingName(settings) {
  return String(settings?.displayName || '').trim().slice(0, 32);
}

function buildOverlay(name = '') {
  const overlay = document.createElement('div');
  overlay.className = 'welcome-overlay';
  overlay.innerHTML = `
    <div class="welcome-card" role="dialog" aria-modal="true" aria-label="welcome">
      <div class="welcome-kicker">trade debrief</div>
      <div class="welcome-title" aria-label="welcome">
        <span class="welcome-word">welcome<span class="welcome-comma">,</span></span>
        <span class="welcome-name-preview" id="welcomeNamePreview">${escapeHtml(name)}</span>
      </div>
      <p class="welcome-sub">what should we call you?</p>
      <label class="field-label" for="welcomeNameInput">nickname (optional)</label>
      <input class="input welcome-input" id="welcomeNameInput" type="text" maxlength="32" placeholder="e.g. ibrahim" value="${escapeHtml(name)}" autocomplete="nickname">
      <div class="welcome-actions">
        <button type="button" class="btn btn-primary" id="welcomeSave">continue</button>
        <button type="button" class="btn btn-ghost" id="welcomeSkip">skip for now</button>
      </div>
    </div>`;
  return overlay;
}

export async function maybeShowWelcome() {
  let settings;
  try { settings = await getSettings(); } catch { return false; }
  const name = getGreetingName(settings);
  if (name || settings.welcomeSeen) return false;
  if (document.querySelector('.welcome-overlay')) return false;

  const overlay = buildOverlay(name);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-open'));

  const input = overlay.querySelector('#welcomeNameInput');
  const preview = overlay.querySelector('#welcomeNamePreview');
  const saveBtn = overlay.querySelector('#welcomeSave');
  const skipBtn = overlay.querySelector('#welcomeSkip');

  const syncPreview = () => {
    const v = String(input.value || '').trim().slice(0, 32);
    preview.textContent = v;
    preview.classList.toggle('is-empty', !v);
  };
  syncPreview();

  const close = (result) => {
    overlay.classList.remove('is-open');
    overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
    document.removeEventListener('keydown', onKey);
    return result;
  };

  const finish = async (skip = false) => {
    const displayName = String(input.value || '').trim().slice(0, 32);
    try {
      await putSettings({ displayName: skip ? '' : displayName, welcomeSeen: true });
    } catch {
      // fail open
    }
    close();
    window.dispatchEvent(new CustomEvent('debrief:profile-changed', { detail: { displayName: skip ? '' : displayName } }));
  };

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); void finish(true); }
    if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); void finish(false); }
  };

  input.addEventListener('input', syncPreview);
  saveBtn.addEventListener('click', () => void finish(false));
  skipBtn.addEventListener('click', () => void finish(true));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) void finish(true);
  });
  document.addEventListener('keydown', onKey);
  window.setTimeout(() => input?.focus({ preventScroll: true }), 120);
  return true;
}
