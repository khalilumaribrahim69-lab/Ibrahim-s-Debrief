/* Trade Debrief · 1A sync/auth scaffold (Supabase)
   Works only when js/sync-config.js is filled in.
   Local IndexedDB remains the source of truth for offline use.
*/
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './sync-config.js';
import { toast } from './ui.js';

let client = null;
let user = null;
let ready = false;

function configured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && !SUPABASE_URL.includes('YOUR_PROJECT'));
}

async function loadClient() {
  if (client) return client;
  if (!configured()) return null;
  // Lazy-load from CDN so app works fully offline/local without bundling.
  const mod = await import('https://esm.sh/@supabase/supabase-js@2');
  client = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  return client;
}

export function isSyncConfigured() { return configured(); }
export function getSyncUser() { return user; }

function setStatus(text, signedIn = false) {
  const el = document.getElementById('authStatus');
  if (el) el.textContent = text;
  const btn = document.getElementById('authSignInBtn');
  if (btn) btn.textContent = signedIn ? 'sign out' : 'sign in';
}

async function refreshUser() {
  const c = await loadClient();
  if (!c) { setStatus('local only', false); return null; }
  const { data } = await c.auth.getSession();
  user = data?.session?.user || null;
  setStatus(user ? (user.email || 'signed in') : 'sign in to sync', !!user);
  return user;
}

export async function initAuthSync() {
  if (ready) return;
  ready = true;
  const btn = document.getElementById('authSignInBtn');
  if (!configured()) {
    setStatus('local only (sync not configured)', false);
    btn?.addEventListener('click', () => {
      toast('sync not configured. add supabase keys in js/sync-config.js');
      window.location.hash = '#/settings';
      window.__closeMobileNav?.();
    });
    return;
  }
  try {
    const c = await loadClient();
    await refreshUser();
    c.auth.onAuthStateChange((_event, session) => {
      user = session?.user || null;
      setStatus(user ? (user.email || 'signed in') : 'sign in to sync', !!user);
    });
  } catch (err) {
    console.error('[auth-sync] init failed', err);
    setStatus('sync unavailable', false);
  }

  btn?.addEventListener('click', async () => {
    try {
      const c = await loadClient();
      if (!c) return;
      const { data } = await c.auth.getSession();
      if (data?.session?.user) {
        await c.auth.signOut();
        toast('signed out.');
        return;
      }
      const email = window.prompt('Email for sign-in link (magic link):');
      if (!email) return;
      const redirectTo = window.location.origin + window.location.pathname;
      const { error } = await c.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirectTo } });
      if (error) throw error;
      toast('sign-in link sent. check your email.');
    } catch (err) {
      console.error(err);
      toast('sign-in failed.', { error: true });
    }
  });
}
