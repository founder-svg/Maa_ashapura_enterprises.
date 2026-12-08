import { githubDbService } from './githubDbService';
import { getSupabaseConfig, supabaseRestService } from './supabaseClient';
import { BackendMode } from '../types';

const BACKEND_MODE_KEY = 'mae_backend_mode';
const EXPRESS_URL_KEY = 'mae_express_api_url';
const EXPRESS_TOKEN_KEY = 'mae_express_api_token';

export interface BackendConnectionInfo {
  mode: BackendMode;
  expressUrl: string;
  githubWriteReady: boolean;
  supabaseReady: boolean;
}

export function getBackendMode(): BackendMode {
  if (typeof window === 'undefined') return 'github';
  const saved = localStorage.getItem(BACKEND_MODE_KEY) as BackendMode | null;
  if (saved) return saved;
  // Live-sharing default (Phase 1): when Supabase is configured (env-baked
  // or saved per-browser), sync through it automatically on every device —
  // no manual Cloud Backend mode selection needed for admin↔admin and
  // salesman↔admin sharing to be active.
  if (getSupabaseConfig().configured) return 'supabase';
  return 'github';
}

export function setBackendMode(mode: BackendMode): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(BACKEND_MODE_KEY, mode);
    window.dispatchEvent(new CustomEvent('mae-backend-config-updated'));
  }
}

export function getExpressApiUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:5000';
  return localStorage.getItem(EXPRESS_URL_KEY) || 'http://localhost:5000';
}

export function setExpressApiUrl(url: string): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(EXPRESS_URL_KEY, url.trim().replace(/\/$/, ''));
    window.dispatchEvent(new CustomEvent('mae-backend-config-updated'));
  }
}

/**
 * Express API access token (JWT from POST /api/auth/login on the server).
 * The server now requires authentication on all CRM/drive routes — without
 * a token, Express-mode sync correctly fails with 401 instead of silently
 * writing to an unauthenticated backend.
 */
export function getExpressApiToken(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(EXPRESS_TOKEN_KEY) || '';
}

export function setExpressApiToken(token: string): void {
  if (typeof window !== 'undefined') {
    const clean = token.trim();
    if (clean) localStorage.setItem(EXPRESS_TOKEN_KEY, clean);
    else localStorage.removeItem(EXPRESS_TOKEN_KEY);
    window.dispatchEvent(new CustomEvent('mae-backend-config-updated'));
  }
}

function expressHeaders(): Record<string, string> {
  const token = getExpressApiToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export const apiClient = {
  getConnectionInfo(): BackendConnectionInfo {
    return {
      mode: getBackendMode(),
      expressUrl: getExpressApiUrl(),
      githubWriteReady: githubDbService.isWriteEnabled(),
      supabaseReady: getSupabaseConfig().configured
    };
  },

  async checkExpressHealth(): Promise<{ ok: boolean; data?: any; message: string }> {
    const baseUrl = getExpressApiUrl();
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (!res.ok) return { ok: false, message: `Express API HTTP ${res.status}` };
      const data = await res.json();
      return { ok: true, data, message: `Express Backend Live (${baseUrl})` };
    } catch (err: any) {
      return { ok: false, message: `Express server offline at ${baseUrl} (${err?.message || 'unreachable'})` };
    }
  },

  /**
   * Persist a collection to the currently configured backend (GitHub Repo / Express / Supabase)
   */
  async syncCollection(collection: string, payload: unknown, commitMessage?: string): Promise<{ ok: boolean; target: string; error?: string }> {
    const mode = getBackendMode();

    if (mode === 'express') {
      try {
        const res = await fetch(`${getExpressApiUrl()}/api/crm/collections/${collection}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...expressHeaders() },
          body: JSON.stringify({ data: payload, commitMessage })
        });
        if (res.ok) return { ok: true, target: 'express' };
        return {
          ok: false,
          target: 'express',
          error: `HTTP ${res.status}${res.status === 401 ? ' (Express login token required — paste one in Cloud Backend settings)' : ''}`
        };
      } catch (err: any) {
        return { ok: false, target: 'express', error: err?.message };
      }
    }

    if (mode === 'supabase' && getSupabaseConfig().configured) {
      const sbRes = await supabaseRestService.pushCollection(collection, payload);
      return { ok: sbRes.ok, target: 'supabase', error: sbRes.error };
    }

    // Default Phase 1: GitHub Repo DB (when token configured)
    if (githubDbService.isWriteEnabled()) {
      const ghRes = await githubDbService.writeCollection(collection, payload, commitMessage);
      return { ok: ghRes.ok, target: 'github', error: ghRes.error };
    }

    // Nothing was written anywhere remote. Report failure honestly instead
    // of a fake success — callers that only check `ok` (e.g. the Cloud
    // Backend modal) previously told users "synced" for a local-only write.
    return {
      ok: false,
      target: 'local_cache',
      error: 'No cloud backend configured — saved to this browser only. Add a GitHub token, Supabase keys, or set Express mode.'
    };
  },

  /**
   * Pull collection from remote backend (GitHub Raw/API, Express, or Supabase)
   */
  async pullCollection<T>(collection: string): Promise<{ data: T | null; source: string }> {
    const mode = getBackendMode();

    // NOTE: no silent cross-backend fallback. If the selected backend
    // (Express/Supabase) fails, return null so callers keep their current
    // local data. Previously a failed Express/Supabase pull quietly fell
    // through to GitHub — a DIFFERENT database — and overwrote local state
    // with whichever data happened to be there.
    if (mode === 'express') {
      try {
        const res = await fetch(`${getExpressApiUrl()}/api/crm/collections/${collection}`, {
          headers: { ...expressHeaders() }
        });
        if (res.ok) {
          const json = await res.json();
          return { data: json.data as T, source: 'express_api' };
        }
      } catch {}
      return { data: null, source: 'express_api' };
    }

    if (mode === 'supabase' && getSupabaseConfig().configured) {
      const sb = await supabaseRestService.pullCollection<T>(collection);
      if (sb.ok && sb.data !== null) return { data: sb.data, source: 'supabase' };
      return { data: null, source: 'supabase' };
    }

    // Pull from GitHub Repo DB
    const gh = await githubDbService.readCollection<T>(collection);
    return { data: gh.data, source: gh.source };
  }
};
