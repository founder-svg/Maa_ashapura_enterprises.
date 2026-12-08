/**
 * App update helpers.
 *
 * Goal: a device must never keep generating bills with an old bundle (which
 * would carry old PDF/branding code). We therefore:
 *  - probe `index.html` with `cache: 'no-store'` (bypasses GitHub Pages'
 *    10-minute HTML cache), and
 *  - navigate to a cache-busted URL (`?v=<bundle>`) instead of a plain reload,
 *    so the browser cannot re-serve the stale document.
 *
 * `reloadLatestVersion()` is a manual, data-safe escape hatch: it clears ONLY
 * service-worker caches, then reloads. It NEVER touches localStorage /
 * IndexedDB, so client data (invoices, customers, stock) is preserved.
 */

const isDev = () => Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
const isLocalHost = () =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname);

/** Bundle file the running page was loaded from, e.g. `assets/index-abc123.js`. */
export function currentBundle(): string | null {
  const scripts = Array.from(document.querySelectorAll('script[src]')) as HTMLScriptElement[];
  for (const script of scripts) {
    const match = (script.src || '').match(/assets\/index-[A-Za-z0-9_-]+\.js/);
    if (match) return match[0];
  }
  const fallback = document.documentElement.innerHTML.match(/assets\/index-[A-Za-z0-9_-]+\.js/);
  return fallback ? fallback[0] : null;
}

function openBundle(bundle: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('v', bundle);
  window.location.replace(url.toString());
}

/**
 * Returns true when a newer bundle was found and a navigation was started.
 * Safe to call repeatedly (focus / visibility / interval).
 */
export async function checkForAppUpdate(): Promise<boolean> {
  if (isDev() || isLocalHost()) return false;
  try {
    const res = await fetch(`./index.html?app-update-check=${Date.now()}`, {
      cache: 'no-store'
    });
    if (!res.ok) return false;
    const html = await res.text();
    const latest = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
    const running = currentBundle();
    if (!latest || !running || latest === running) return false;

    // Avoid a reload storm if the fresh document somehow still points at the
    // old bundle (e.g. slow CDN edge): remember recent attempts in this tab.
    const key = 'mae_app_update_attempt';
    const last = sessionStorage.getItem(key);
    if (last === latest) return false;
    sessionStorage.setItem(key, latest);

    openBundle(latest);
    return true;
  } catch {
    return false;
  }
}

/**
 * Manual "refresh to latest build". Clears service-worker caches only —
 * business data lives in localStorage/IndexedDB and is left untouched.
 */
export function reloadLatestVersion() {
  const url = new URL(window.location.href);
  url.searchParams.set('v', Date.now().toString(36));
  const target = url.toString();

  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    window.location.replace(target);
  };

  try {
    const tasks: Array<Promise<unknown>> = [];

    if ('serviceWorker' in navigator) {
      tasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
          .catch(() => undefined)
      );
    }

    if ('caches' in window) {
      tasks.push(
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
          .catch(() => undefined)
      );
    }

    Promise.all(tasks).finally(go);
    // Safety net if the browser stalls unregistering.
    window.setTimeout(go, 1500);
  } catch {
    go();
  }
}
