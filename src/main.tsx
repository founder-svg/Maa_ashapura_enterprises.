import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { authService } from './services/authService';
import './index.css';

/**
 * Auto-update check: if GitHub Pages has deployed a newer bundle (different
 * hashed JS file in index.html) than the one this tab is running, reload once
 * so users always see the latest build without a manual hard refresh.
 */
const checkForAppUpdate = async () => {
  try {
    const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV;
    if (isDev) return;
    const res = await fetch(`./index.html?app-update-check=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const html = await res.text();
    const latest = html.match(/index-[A-Za-z0-9_-]+\.js/)?.[0];
    const current = document.documentElement.innerHTML.match(/index-[A-Za-z0-9_-]+\.js/)?.[0];
    if (latest && current && latest !== current) {
      // Show an explicit update popup (handled by App) instead of silently
      // reloading the running tab mid-entry.
      window.dispatchEvent(new CustomEvent('mae-bundle-update-ready', { detail: { bundle: latest } }));
    }
  } catch {
    /* Network check is best-effort only. */
  }
};

void checkForAppUpdate();
window.setInterval(() => void checkForAppUpdate(), 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkForAppUpdate();
});
window.addEventListener('focus', () => void checkForAppUpdate());

// PWA service worker (installable on Android/Windows; production only).
// The worker never intercepts cross-origin API calls (Supabase/GitHub).
// `updateViaCache: 'none'` + an explicit update() ensures a fresh sw.js is
// fetched and old cached bundles cannot keep serving stale bill branding.
try {
  const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  if (!isDev && 'serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadingForNewWorker = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Only reload when an *existing* worker is replaced (not first install).
      if (!hadController || reloadingForNewWorker) return;
      reloadingForNewWorker = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          void reg.update().catch(() => {});
          window.setInterval(() => void reg.update().catch(() => {}), 30 * 60 * 1000);
        })
        .catch(() => {
          // Registration is best-effort (e.g. unsupported contexts).
        });
    });
  }
} catch {
  // Ignore PWA registration errors.
}

try { sessionStorage.removeItem('mae_boot_auto_recovered'); } catch {}

// Restore a valid Supabase Auth session before first paint so auto-updates or
// cleared local session keys never log staff out automatically.
void Promise.race([
  authService.restoreSessionFromSupabase().catch(() => null),
  new Promise(resolve => setTimeout(resolve, 1500))
]).finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
});
