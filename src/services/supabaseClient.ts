/**
 * Phase 2 Ready: Supabase REST + Realtime WebSocket Client
 * Supports real-time Salesman GPS tracking across Android APK & Boss Windows PC
 * alongside zero-config offline fallback and ?sb_url=...&sb_key=... onboarding.
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const SB_URL_KEY = 'mae_supabase_url';
const SB_KEY_KEY = 'mae_supabase_anon_key';

// SECURITY (bugfix): ?sb_url=&sb_key= links previously auto-saved whatever
// Supabase project/key the link contained, silently repointing this CRM at
// an attacker's backend (business data would then sync there). Backend
// config is now only ever set by explicitly pasting values in the Cloud
// Backend modal; URL params are stripped and ignored.
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('sb_url') || params.has('sb_key')) {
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
  // Per-browser saved config wins; otherwise fall back to build-time env
  // (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) so deployed builds can be
  // pre-connected without pasting keys on every device.
  const viteEnv = (import.meta as { env?: { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string } }).env;
  const url = (localStorage.getItem(SB_URL_KEY) || viteEnv?.VITE_SUPABASE_URL || '').trim();
  const anonKey = (localStorage.getItem(SB_KEY_KEY) || viteEnv?.VITE_SUPABASE_ANON_KEY || '').trim();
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

let cachedSupabaseClient: { key: string; client: SupabaseClient } | null = null;

/**
 * Bearer token for REST calls: the signed-in user's JWT when a Supabase Auth
 * session exists (so RLS role policies apply), otherwise the anon key
 * (legacy Phase-1 behaviour for not-yet-migrated projects).
 */
async function accessTokenFor(cfg: SupabaseConfig): Promise<string> {
  try {
    const client = supabaseRestService.getRealtimeClient();
    if (client) {
      const { data } = await client.auth.getSession();
      const token = data?.session?.access_token;
      if (token) return token;
    }
  } catch {
    // fall back to anon key
  }
  return cfg.anonKey;
}

export const supabaseRestService = {
  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, message: 'Supabase URL or Anon Key not configured yet.' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync?select=id&limit=1`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`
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
    // Retry transient failures (field connectivity drops mid-push) — a lost
    // push previously meant the change existed only on that one device.
    const MAX_ATTEMPTS = 3;
    let lastError = 'Supabase push failed';
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync`, {
          method: 'POST',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${await accessTokenFor(cfg)}`,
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
        if (res.ok) return { ok: true };
        lastError = `HTTP ${res.status}`;
        if (res.status < 500 || attempt === MAX_ATTEMPTS) break;
      } catch (err: any) {
        lastError = err?.message || 'Network error';
        if (attempt === MAX_ATTEMPTS) break;
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
    }
    return { ok: false, error: lastError };
  },

  async pullCollection<T>(collectionName: string): Promise<{ data: T | null; ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { data: null, ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync?id=eq.mae_${collectionName}&select=payload`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`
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
  },

  getRealtimeClient(): SupabaseClient | null {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return null;
    const cacheKey = `${cfg.url}|${cfg.anonKey}`;
    if (cachedSupabaseClient && cachedSupabaseClient.key === cacheKey) {
      return cachedSupabaseClient.client;
    }
    try {
      const client = createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          storageKey: 'mae-supabase-auth-token'
        }
      });
      cachedSupabaseClient = { key: cacheKey, client };
      return client;
    } catch {
      return null;
    }
  },

  async fetchCrmUsers(): Promise<{ data: any[] | null; ok: boolean; error?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { data: null, ok: false, error: 'Supabase not configured' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/crm_users?select=*&order=created_at.asc`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`
        }
      });
      if (!res.ok) return { data: null, ok: false, error: `HTTP ${res.status}` };
      const rows = await res.json();
      return { data: Array.isArray(rows) ? rows : [], ok: true };
    } catch (err: any) {
      return { data: null, ok: false, error: err?.message };
    }
  },

  async upsertCrmUser(row: Record<string, any>): Promise<{ ok: boolean; error?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, error: 'Supabase not configured' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/crm_users?on_conflict=email`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify([row])
      });
      return { ok: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  },

  async deleteCrmUserByEmail(email: string): Promise<{ ok: boolean; error?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, error: 'Supabase not configured' };
    try {
      const clean = encodeURIComponent(email.trim().toLowerCase());
      const res = await fetch(`${cfg.url}/rest/v1/crm_users?email=eq.${clean}`, {
        method: 'DELETE',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`
        }
      });
      return { ok: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  },

  async pushSalesLocationRow(agent: {
    id: string;
    name: string;
    phone: string;
    role: string;
    vehicleNo?: string;
    status: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
    areaName: string;
    lastUpdatedAt: string;
    batteryPercent?: number;
  }): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_team`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify([{
          id: agent.id,
          name: agent.name,
          phone: agent.phone,
          role: agent.role,
          vehicle_no: agent.vehicleNo || '',
          status: agent.status,
          latitude: agent.latitude,
          longitude: agent.longitude,
          accuracy_meters: agent.accuracyMeters || 15,
          area_name: agent.areaName,
          battery_percent: agent.batteryPercent ?? 100,
          last_updated_at: agent.lastUpdatedAt
        }])
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  async pushSalesVisitRow(visit: {
    id: string;
    visitNumber: string;
    salesmanId: string;
    salesmanName: string;
    hotelName: string;
    address: string;
    mobileNumber: string;
    locationText: string;
    latitude?: number;
    longitude?: number;
    orderDetails: string;
    visitOutcome: string;
    visitTime: string;
  }): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_visits`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify([{
          id: visit.id,
          visit_number: visit.visitNumber,
          salesman_id: visit.salesmanId,
          salesman_name: visit.salesmanName,
          hotel_name: visit.hotelName,
          address: visit.address,
          mobile_number: visit.mobileNumber,
          location_text: visit.locationText,
          latitude: visit.latitude ?? null,
          longitude: visit.longitude ?? null,
          order_details: visit.orderDetails,
          visit_outcome: visit.visitOutcome,
          visit_time: visit.visitTime
        }])
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  /** Insert one live GPS ping into `sales_pings` (Step 2 wires the beacon to this). */
  async pushSalesPing(ping: {
    salesAgentId: string;
    salesmanName?: string;
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
    areaName?: string;
    batteryPercent?: number;
  }): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_pings`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify([{
          sales_agent_id: ping.salesAgentId,
          salesman_name: ping.salesmanName || '',
          latitude: ping.latitude,
          longitude: ping.longitude,
          accuracy_meters: ping.accuracyMeters ?? null,
          area_name: ping.areaName || '',
          battery_percent: ping.batteryPercent ?? null
        }])
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  /**
   * Links the signed-in user's profile to their salesman roster id
   * (profiles.sales_agent_id). Required by sales_pings RLS
   * ("boss OR sales_agent_id = auth_own_agent_id()") — salesman/demo
   * profiles ship with sales_agent_id = null, which made every ping insert
   * fail with 42501 (verified live). Own-row update is allowed by policy.
   */
  async linkOwnSalesAgentId(agentId: string): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !agentId) return { ok: false };
    try {
      const client = this.getRealtimeClient();
      if (!client) return { ok: false };
      const { data } = await client.auth.getSession();
      const uid = data?.session?.user?.id;
      const token = data?.session?.access_token;
      if (!uid || !token) return { ok: false };
      const res = await fetch(`${cfg.url}/rest/v1/profiles?id=eq.${uid}`, {
        method: 'PATCH',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify({ sales_agent_id: agentId })
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  /** Fetch the auth-linked profile row for an email (role source of truth). */
  async fetchProfileByEmail(email: string): Promise<Record<string, any> | null> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return null;
    try {
      const clean = encodeURIComponent(email.trim().toLowerCase());
      const res = await fetch(`${cfg.url}/rest/v1/profiles?email=eq.${clean}&select=*`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`
        }
      });
      if (!res.ok) return null;
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    } catch {
      return null;
    }
  },

  /** Realtime INSERT stream for sales_pings (admin live map). Returns unsubscribe. */
  subscribeToSalesPings(onPing: (row: any) => void): () => void {
    const client = this.getRealtimeClient();
    if (!client) return () => {};
    const channel = client
      .channel('mae-sales-pings-live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sales_pings' },
        (payload) => onPing((payload as any).new)
      )
      .subscribe();
    return () => {
      client.removeChannel(channel).catch(() => {});
    };
  },

  subscribeToSalesGps(onSyncTrigger: (payload: any) => void): () => void {
    const client = this.getRealtimeClient();
    if (!client) return () => {};
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const channel = client
      .channel(`mae-crm-live-${suffix}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lpg_crm_sync' },
        (payload) => onSyncTrigger(payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'invoices' },
        (payload) => onSyncTrigger(payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings' },
        (payload) => onSyncTrigger(payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sales_team' },
        (payload) => onSyncTrigger(payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sales_visits' },
        (payload) => onSyncTrigger(payload)
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sales_pings' },
        (payload) => onSyncTrigger(payload)
      )
      .subscribe();

    return () => {
      client.removeChannel(channel).catch(() => {});
    };
  }
};
