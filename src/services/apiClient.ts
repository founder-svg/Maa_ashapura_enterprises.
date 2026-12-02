import { githubDbService } from './githubDbService';
import { getSupabaseConfig, supabaseRestService } from './supabaseClient';
import { BackendMode } from '../types';

const BACKEND_MODE_KEY = 'mae_backend_mode';
const EXPRESS_URL_KEY = 'mae_express_api_url';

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
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: payload, commitMessage })
        });
        if (res.ok) return { ok: true, target: 'express' };
        return { ok: false, target: 'express', error: `HTTP ${res.status}` };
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

    return { ok: true, target: 'local_cache' };
  },

  /**
   * Pull collection from remote backend (GitHub Raw/API, Express, or Supabase)
   */
  async pullCollection<T>(collection: string): Promise<{ data: T | null; source: string }> {
    const mode = getBackendMode();

    if (mode === 'express') {
      try {
        const res = await fetch(`${getExpressApiUrl()}/api/crm/collections/${collection}`);
        if (res.ok) {
          const json = await res.json();
          return { data: json.data as T, source: 'express_api' };
        }
      } catch {}
    }

    if (mode === 'supabase' && getSupabaseConfig().configured) {
      const sb = await supabaseRestService.pullCollection<T>(collection);
      if (sb.ok && sb.data !== null) return { data: sb.data, source: 'supabase' };
    }

    // Pull from GitHub Repo DB
    const gh = await githubDbService.readCollection<T>(collection);
    return { data: gh.data, source: gh.source };
  }
};
