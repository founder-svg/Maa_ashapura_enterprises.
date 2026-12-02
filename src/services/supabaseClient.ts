/**
 * Phase 2 Ready: Zero-Dependency Supabase REST Client
 * Mirrors the exact ?sb_url=...&sb_key=... shareable multi-device sync pattern
 * used in Shashwat Group CRM software. Ready for activation whenever Supabase is connected.
 */

const SB_URL_KEY = 'mae_supabase_url';
const SB_KEY_KEY = 'mae_supabase_anon_key';

if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramUrl = params.get('sb_url');
    const paramKey = params.get('sb_key');
    if (paramUrl && paramUrl.startsWith('https://') && paramKey) {
      localStorage.setItem(SB_URL_KEY, paramUrl.trim());
      localStorage.setItem(SB_KEY_KEY, paramKey.trim());
      params.delete('sb_url');
      params.delete('sb_key');
      const cleanUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '') + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch {
    // Ignore
  }
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  configured: boolean;
}

export function getSupabaseConfig(): SupabaseConfig {
  if (typeof window === 'undefined') return { url: '', anonKey: '', configured: false };
  const url = (localStorage.getItem(SB_URL_KEY) || '').trim();
  const anonKey = (localStorage.getItem(SB_KEY_KEY) || '').trim();
  const configured = Boolean(url.startsWith('https://') && anonKey.length > 15);
  return { url, anonKey, configured };
}

export function saveSupabaseConfig(url: string, anonKey: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(SB_URL_KEY, url.trim());
  localStorage.setItem(SB_KEY_KEY, anonKey.trim());
  window.dispatchEvent(new CustomEvent('mae-backend-config-updated'));
}

export function clearSupabaseConfig(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(SB_URL_KEY);
  localStorage.removeItem(SB_KEY_KEY);
  window.dispatchEvent(new CustomEvent('mae-backend-config-updated'));
}

export const supabaseRestService = {
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, message: 'Supabase URL or Anon Key not configured yet.' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync?select=id&limit=1`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`
        }
      });
      if (res.ok) {
        return { ok: true, message: 'Connected to Supabase PostgreSQL (lpg_crm_sync table live)!' };
      }
      return {
        ok: false,
        message: `Supabase returned HTTP ${res.status}. Run database/supabase_ready_setup.sql in SQL Editor first.`
      };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'Failed to connect to Supabase.' };
    }
  },

  async pushCollection(collectionName: string, payload: unknown): Promise<{ ok: boolean; error?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, error: 'Supabase not configured' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify([{
          id: `mae_${collectionName}`,
          collection_name: collectionName,
          payload,
          updated_at: new Date().toISOString()
        }])
      });
      return { ok: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  },

  async pullCollection<T>(collectionName: string): Promise<{ data: T | null; ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { data: null, ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync?id=eq.mae_${collectionName}&select=payload`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`
        }
      });
      if (!res.ok) return { data: null, ok: false };
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]?.payload !== undefined) {
        return { data: rows[0].payload as T, ok: true };
      }
      return { data: null, ok: false };
    } catch {
      return { data: null, ok: false };
    }
  }
};
