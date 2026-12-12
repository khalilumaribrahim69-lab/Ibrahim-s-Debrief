import { getSettings, setSetting } from './db.js';

const THEME_KEY = 'debrief_theme';

export function readThemePreference() {
  try { return localStorage.getItem(THEME_KEY) || null; } catch { return null; }
}

export function writeThemePreference(theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
}

export function resolveTheme(theme) {
  if (theme === 'light' || theme === 'dark') return theme;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applyTheme(theme, persist = true) {
  const root = document.documentElement;
  const pref = (theme === 'light' || theme === 'dark' || theme === 'system') ? theme : 'dark';
  const resolved = resolveTheme(pref);
  root.setAttribute('data-theme', resolved);
  root.dataset.themePreference = pref;
  root.dataset.themeMode = pref;
  writeThemePreference(pref);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#F4F5F7' : '#0B0D11');
  if (persist) setSetting('theme', pref);
}

export async function initTheme() {
  const settings = await getSettings();
  const dbTheme = settings.theme || 'dark';
  const local = readThemePreference();
  // DB is source of truth; reconcile local mirror on startup.
  if (local !== dbTheme) writeThemePreference(dbTheme);
  applyTheme(dbTheme, false);
}

export function watchSystemTheme() {
  const media = window.matchMedia('(prefers-color-scheme: light)');
  const handler = () => {
    if (document.documentElement.dataset.themePreference === 'system') {
      const resolved = media.matches ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', resolved);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', resolved === 'light' ? '#F4F5F7' : '#0B0D11');
    }
  };
  media.addEventListener('change', handler);
}
