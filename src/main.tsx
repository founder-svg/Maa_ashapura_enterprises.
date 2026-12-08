import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { checkForAppUpdate } from './utils/appUpdate';
import './index.css';

// Auto-update: if a newer bundle is deployed, navigate to a cache-busted URL so
// the device immediately runs the latest code (and thus latest PDF branding).
void checkForAppUpdate();
window.setInterval(() => void checkForAppUpdate(), 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkForAppUpdate();
});
window.addEventListener('focus', () => void checkForAppUpdate());
window.addEventListener('online', () => void checkForAppUpdate());

// PWA service worker (installable on Android/Windows; production only).
// The worker never intercepts cross-origin API calls (Supabase/GitHub) and is
// network-first for assets, so a new deploy always wins over a cached bundle.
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

    const activateWaiting = (worker?: ServiceWorker | null) => {
      if (!worker) return;
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        /* ignore */
      }
    };

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          if (reg.waiting) activateWaiting(reg.waiting);

          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed') {
                activateWaiting(reg.waiting || installing);
              }
            });
          });

          void reg.update().catch(() => {});
          window.setInterval(() => void reg.update().catch(() => {}), 60 * 1000);
        })
        .catch(() => {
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
