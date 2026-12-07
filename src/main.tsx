import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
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
      const key = `mae_app_bundle_${latest}`;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        window.location.reload();
      }
    }
  } catch {
    /* Network check is best-effort only. */
  }
};

void checkForAppUpdate();
window.setInterval(() => void checkForAppUpdate(), 5 * 60 * 1000);

// PWA service worker (installable on Android/Windows; production only).
// The worker never intercepts cross-origin API calls (Supabase/GitHub).
try {
  const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV;
  if (!isDev && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // Registration is best-effort (e.g. unsupported contexts).
      });
    });
  }
} catch {
  // Ignore PWA registration errors.
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
