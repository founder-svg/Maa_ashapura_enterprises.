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
async function accessTokenFor(cfg: SupabaseConfig, forceRefresh = false): Promise<string> {
  try {
    const client = supabaseRestService.getRealtimeClient();
    if (client) {
      if (forceRefresh) {
        const { data: refreshed } = await client.auth.refreshSession();
        if (refreshed?.session?.access_token) return refreshed.session.access_token;
      }
      const { data } = await client.auth.getSession();
      const session = data?.session;
      if (session?.access_token) {
        const expiresAtMs = (session.expires_at ?? 0) * 1000;
        if (expiresAtMs > 0 && expiresAtMs < Date.now() + 30_000) {
          const { data: refreshed } = await client.auth.refreshSession();
          if (refreshed?.session?.access_token) return refreshed.session.access_token;
        }
        return session.access_token;
      }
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
    let refreshedAuth = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const token = await accessTokenFor(cfg, refreshedAuth);
        const res = await fetch(`${cfg.url}/rest/v1/lpg_crm_sync`, {
          method: 'POST',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${token}`,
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
        if (res.status === 401 && !refreshedAuth && attempt < MAX_ATTEMPTS) {
          refreshedAuth = true;
          continue;
        }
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
      const token = await accessTokenFor(cfg);
      const res = await fetch(`${cfg.url}/rest/v1/crm_users?email=eq.${clean}`, {
        method: 'DELETE',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${token}`
        }
      });
      // Also deactivate any Supabase Auth profile so RLS policies block JWT writes immediately
      await fetch(`${cfg.url}/rest/v1/profiles?email=eq.${clean}`, {
        method: 'PATCH',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ is_active: false })
      }).catch(() => {});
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
      const res = await fetch(`${cfg.url}/rest/v1/sales_team?on_conflict=id`, {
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

  /** Mirror a salesman booking into the relational `bookings` table. */
  async pushBookingRow(b: {
    id: string;
    bookingNumber: string;
    customerId?: string;
    customerName?: string;
    hotelName?: string;
    customerPhone?: string;
    customerAddress?: string;
    locationLabel?: string;
    latitude?: number;
    longitude?: number;
    productId?: string;
    productName?: string;
    quantity?: number;
    orderDetails?: string;
    bookingDate?: string;
    requestedDate?: string;
    status?: string;
    source?: string;
    assignedDeliveryStaff?: string;
    notes?: string;
  }): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/bookings`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify([{
          id: b.id,
          booking_number: b.bookingNumber,
          customer_id: b.customerId || null,
          customer_name: b.customerName || b.hotelName || '',
          hotel_name: b.hotelName || b.customerName || '',
          customer_phone: b.customerPhone || '',
          customer_address: b.customerAddress || '',
          location_label: b.locationLabel || '',
          latitude: b.latitude ?? null,
          longitude: b.longitude ?? null,
          product_id: b.productId || null,
          product_name: b.productName || '',
          quantity: b.quantity ?? 1,
          order_details: b.orderDetails || '',
          booking_date: b.bookingDate || '',
          requested_date: b.requestedDate || '',
          status: b.status || 'Confirmed',
          source: b.source || 'Sales App',
          assigned_delivery_staff: b.assignedDeliveryStaff || '',
          notes: b.notes || ''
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

  async fetchSalesTeamTable(): Promise<any[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_team?select=*`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      if (!res.ok) return [];
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  },

  async fetchSalesVisitsTable(limit = 200): Promise<any[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_visits?select=*&order=created_at.desc&limit=${limit}`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      if (!res.ok) return [];
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  },

  /** Permanently delete a salesman from `public.sales_team` + `public.sales_pings`. */
  async deleteSalesAgentRow(agentId: string): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !agentId) return { ok: false };
    try {
      const token = await accessTokenFor(cfg);
      const headers = { apikey: cfg.anonKey, Authorization: `Bearer ${token}` };
      const [rTeam, rPings] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/sales_team?id=eq.${encodeURIComponent(agentId)}`, { method: 'DELETE', headers }),
        fetch(`${cfg.url}/rest/v1/sales_pings?sales_agent_id=eq.${encodeURIComponent(agentId)}`, { method: 'DELETE', headers })
      ]);
      return { ok: rTeam.ok || rPings.ok };
    } catch {
      return { ok: false };
    }
  },

  /** Permanently delete a field visit from `public.sales_visits`. */
  async deleteSalesVisitRow(visitId: string): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !visitId) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_visits?id=eq.${encodeURIComponent(visitId)}`, {
        method: 'DELETE',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  async fetchLatestSalesPings(limit = 100): Promise<any[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const res = await fetch(`${cfg.url}/rest/v1/sales_pings?select=*&order=pinged_at.desc&limit=${limit}`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      if (!res.ok) return [];
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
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

  /** Server-side deletion tombstone (Phase 2): a delete on this device stays
   *  deleted on every device, even ones offline past the local 120s TTL. */
  async recordDeletedRecord(collection: string, recordId: string): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !recordId) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/deleted_records`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify([{ collection, record_id: recordId, deleted_by: '' }])
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  /** Deleted record ids for a collection (recent window; merge filter). Empty when table unreachable. */
  async fetchDeletedRecordIds(collection: string): Promise<string[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const since = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
      const res = await fetch(`${cfg.url}/rest/v1/deleted_records?collection=eq.${encodeURIComponent(collection)}&deleted_at=gte.${encodeURIComponent(since)}&select=record_id&limit=2000`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      if (!res.ok) return [];
      const rows = await res.json();
      return Array.isArray(rows) ? rows.map((r: any) => r.record_id).filter(Boolean) : [];
    } catch {
      return [];
    }
  },

  /**
   * Atomically claim a gapless invoice/purchase number (Phase 2).
   * claimed=true: we own it. claimed=false: another device won it — pick next.
   * unavailable=true: table/config unreachable — fall back to local gapless.
   */
  async claimInvoiceNumber(invoiceNumber: string, kind: 'invoice' | 'purchase'): Promise<{ claimed: boolean; unavailable: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !invoiceNumber) return { claimed: false, unavailable: true };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/invoice_numbers`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates,return=representation'
        },
        body: JSON.stringify([{ invoice_number: invoiceNumber, kind }])
      });
      if (!res.ok) return { claimed: false, unavailable: true };
      const rows = await res.json().catch(() => []);
      return { claimed: Array.isArray(rows) && rows.length > 0, unavailable: false };
    } catch {
      return { claimed: false, unavailable: true };
    }
  },

  /** Releases a claimed number (invoice/purchase deleted -> number reusable, gapless). */
  async releaseInvoiceNumber(invoiceNumber: string): Promise<void> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !invoiceNumber) return;
    try {
      await fetch(`${cfg.url}/rest/v1/invoice_numbers?invoice_number=eq.${encodeURIComponent(invoiceNumber)}`, {
        method: 'DELETE',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
    } catch { /* local gapless still guards reuse */ }
  },

  /** All DB-claimed numbers with a prefix (for claim-loop candidate computation). */
  async fetchClaimedInvoiceNumbers(prefix: string): Promise<string[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const res = await fetch(`${cfg.url}/rest/v1/invoice_numbers?invoice_number=like.${encodeURIComponent(prefix + '*')}&select=invoice_number&limit=5000`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      if (!res.ok) return [];
      const rows = await res.json();
      return Array.isArray(rows) ? rows.map((r: any) => r.invoice_number).filter(Boolean) : [];
    } catch {
      return [];
    }
  },

  /**
   * Upserts the caller's profile mapping (Phase-1 schema fields).
   * profiles.id is the Supabase Auth UUID — callers pass the auth uid, never
   * a local usr-* id. RLS allows own-row update; boss can update staff rows.
   */
  async upsertProfileMapping(row: Record<string, unknown>): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !row?.id) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/profiles?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify([row])
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  /**
   * Creates a Boss OTP challenge row in staff_requests (readable only by Boss RLS).
   * Newer SQL generates the OTP server-side and returns { id, code }; older
   * deployments return a bare UUID string. Both shapes are supported.
   */
  async createOtpRequest(row: {
    kind: 'signup' | 'reset';
    first_name?: string;
    last_name?: string;
    email: string;
    phone?: string;
    role_label?: string;
    account_type?: string;
    role_type?: string;
    allowed_platform?: string;
    sales_agent_id?: string | null;
    token_hash: string;
    otp_code: string;
    expires_at: string;
  }): Promise<{ ok: boolean; id?: string; code?: string; error?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, error: 'Supabase is not configured on this device.' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/create_otp_request`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          p_kind: row.kind,
          p_first_name: row.first_name || '',
          p_last_name: row.last_name || '',
          p_email: row.email,
          p_phone: row.phone || '',
          p_role_label: row.role_label || '',
          p_account_type: row.account_type || 'salesman',
          p_role_type: row.role_type || null,
          p_allowed_platform: row.allowed_platform || null,
          p_sales_agent_id: row.sales_agent_id || null,
          p_token_hash: row.token_hash,
          p_otp_code: row.otp_code,
          p_expires_at: row.expires_at
        })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const id = typeof body === 'string' ? body : (body?.id || null);
      // Server-generated code wins; fall back to the locally generated one
      // until the updated SQL is applied in Supabase.
      const code = typeof body === 'object' && typeof body?.code === 'string'
        ? String(body.code).replace(/\D/g, '')
        : undefined;
      return {
        ok: Boolean(id),
        id: id || undefined,
        code: code && code.length === 6 ? code : undefined,
        error: id ? undefined : 'Insert returned no id.'
      };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  },

  async checkStaffOtpRpc(email: string, otp: string): Promise<{ ok: boolean; kind?: string; message?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, message: 'Supabase not configured' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/check_staff_otp`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_email: email, p_otp: otp })
      });
      if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
      const body = await res.json().catch(() => ({}));
      return { ok: Boolean(body?.ok), kind: body?.kind, message: body?.message };
    } catch (err: any) {
      return { ok: false, message: err?.message };
    }
  },

  async completeOtpRequestRpc(params: {
    email: string;
    otp: string;
    kind: 'signup' | 'reset';
    passwordHash: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    roleLabel?: string;
    accountType?: string;
    salesAgentId?: string | null;
  }): Promise<{ ok: boolean; data?: any; message?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, message: 'Supabase not configured' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/complete_otp_request`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_email: params.email,
          p_otp: params.otp,
          p_kind: params.kind,
          p_password_hash: params.passwordHash,
          p_first_name: params.firstName || '',
          p_last_name: params.lastName || '',
          p_phone: params.phone || '',
          p_role_label: params.roleLabel || 'Field Salesman (Android APK)',
          p_account_type: params.accountType || 'salesman',
          p_sales_agent_id: params.salesAgentId || null
        })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.ok) {
        return { ok: false, message: body?.message || `HTTP ${res.status}` };
      }
      return { ok: true, data: body };
    } catch (err: any) {
      return { ok: false, message: err?.message };
    }
  },

  async completeOtpViaServer(params: {
    expressUrl: string;
    email: string;
    otp: string;
    kind: 'signup' | 'reset';
    password: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    role?: string;
    accountType?: string;
    salesAgentId?: string | null;
  }): Promise<{ ok: boolean; userId?: string; message?: string }> {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${params.expressUrl.replace(/\/$/, '')}/api/auth/otp-complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          email: params.email,
          otp: params.otp,
          kind: params.kind,
          password: params.password,
          firstName: params.firstName || '',
          lastName: params.lastName || '',
          phone: params.phone || '',
          role: params.role || '',
          accountType: params.accountType || 'salesman',
          salesAgentId: params.salesAgentId || null
        })
      }).catch(() => null);
      window.clearTimeout(timer);
      if (!res) return { ok: false };
      const json = await res.json().catch(() => ({}));
      return { ok: Boolean(res.ok && json?.success), userId: json?.userId, message: json?.message };
    } catch {
      return { ok: false };
    }
  },

  async confirmOtpAuthUserRpc(email: string, otp: string): Promise<{ ok: boolean; userId?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !email || !otp) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/confirm_otp_auth_user`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_email: email.trim().toLowerCase(), p_otp: otp.replace(/\D/g, '') })
      });
      if (!res.ok) return { ok: false };
      const body = await res.json().catch(() => ({}));
      return { ok: Boolean(body?.ok), userId: body?.userId };
    } catch {
      return { ok: false };
    }
  },

  async hasAuthSession(): Promise<boolean> {
    const client = this.getRealtimeClient();
    if (!client) return false;
    try {
      const { data } = await client.auth.getSession();
      return Boolean(data?.session?.access_token);
    } catch {
      return false;
    }
  },

  async lookupCrmUserForLogin(email: string): Promise<any | null> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !email) return null;
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/lookup_crm_user_for_login`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_email: email })
      });
      if (!res.ok) return null;
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    } catch {
      return null;
    }
  },

  async getMailRelayPublic(): Promise<{ gasUrl?: string; relaySecret?: string } | null> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return null;
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/get_mail_relay_public`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: '{}'
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return data && typeof data === 'object' ? data : null;
    } catch {
      return null;
    }
  },

  async setMailRelayConfig(gasUrl: string, relaySecret: string): Promise<{ ok: boolean }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/set_mail_relay_config`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ p_gas_url: gasUrl, p_relay_secret: relaySecret })
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  /**
   * Creates a pending staff approval request (Phase: email Approve/Reject flow).
   * Only the SHA-256 hash of the decision token is stored; the raw token goes
   * into the boss's email links. Returns the request id.
   */
  async createStaffRequest(row: Record<string, unknown>): Promise<{ ok: boolean; id?: string; error?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, error: 'Supabase is not configured on this device.' };
    try {
      // Via SECURITY DEFINER RPC: direct INSERT…RETURNING would need a SELECT
      // policy on staff_requests (deliberately not granted to anon).
      const res = await fetch(`${cfg.url}/rest/v1/rpc/create_staff_request`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          p_kind: row.kind,
          p_first_name: row.first_name || '',
          p_last_name: row.last_name || '',
          p_email: row.email,
          p_phone: row.phone || '',
          p_role_label: row.role_label || '',
          p_account_type: row.account_type || 'salesman',
          p_role_type: row.role_type || null,
          p_allowed_platform: row.allowed_platform || null,
          p_sales_agent_id: row.sales_agent_id || null,
          p_token_hash: row.token_hash,
          p_expires_at: row.expires_at
        })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const id = typeof body === 'string' ? body : (body?.id || null);
      return { ok: Boolean(id), id: id || undefined, error: id ? undefined : 'Insert returned no id.' };
    } catch (err: any) {
      return { ok: false, error: err?.message };
    }
  },

  /** Token-validated summary for the approval page (RPC; null when invalid/expired). */
  async getStaffRequest(id: string, token: string): Promise<Record<string, any> | null> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return null;
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/get_staff_request`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: id, p_token: token })
      });
      if (!res.ok) return null;
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    } catch {
      return null;
    }
  },

  /** Fallback decision via RPC when the Express server is unreachable. */
  async decideStaffRequestRpc(id: string, token: string, decision: 'approve' | 'reject'): Promise<{ ok: boolean; message?: string; status?: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return { ok: false, message: 'Supabase is not configured on this device.' };
    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/decide_staff_request`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: id, p_token: token, p_decision: decision })
      });
      const body = await res.json().catch(() => ({}));
      return { ok: Boolean(body?.ok), message: body?.message, status: body?.status };
    } catch (err: any) {
      return { ok: false, message: err?.message };
    }
  },

  /** Server-side staff approval decision (provisions account on approve). */
  async decideStaffRequestViaServer(requestId: string, token: string, decision: 'approve' | 'reject'): Promise<{ ok: boolean; status?: number; body?: any }> {
    try {
      const envUrl = ((import.meta as any).env?.VITE_API_URL || '').trim();
      const storedUrl = (typeof localStorage !== 'undefined' ? localStorage.getItem('mae_express_api_url') : '') || '';
      const base = (storedUrl || envUrl || (typeof window !== 'undefined' && window.location.protocol === 'https:' ? '' : 'http://localhost:5000')).trim();
      if (!base || (typeof window !== 'undefined' && window.location.protocol === 'https:' && /^http:\/\//i.test(base))) {
        return { ok: false };
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${base.replace(/\/$/, '')}/api/auth/staff-approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ requestId, token, decision })
      }).catch(() => null);
      window.clearTimeout(timer);
      if (!res) return { ok: false };
      const body = await res.json().catch(() => ({}));
      return { ok: Boolean(res.ok && body?.success), status: res.status, body };
    } catch {
      return { ok: false };
    }
  },

  /** Pending staff approval & OTP requests (boss RLS SELECT). Newest first. */
  async fetchPendingStaffRequests(): Promise<any[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const res = await fetch(`${cfg.url}/rest/v1/staff_requests?status=eq.pending&select=id,kind,first_name,last_name,email,phone,role_label,account_type,otp_code,created_at&order=created_at.desc&limit=50`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${await accessTokenFor(cfg)}` }
      });
      if (!res.ok) return [];
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  },

  /** Boss in-app decision (Settings pending panel): tries Express endpoint, falls back to Supabase Boss RLS update. */
  async decideStaffRequestByBoss(requestId: string, decision: 'approve' | 'reject'): Promise<{ ok: boolean; body?: any }> {
    try {
      const cfg = getSupabaseConfig();
      const client = this.getRealtimeClient();
      const token = client ? (await client.auth.getSession())?.data?.session?.access_token : undefined;
      const envUrl = ((import.meta as any).env?.VITE_API_URL || '').trim();
      const storedUrl = (typeof localStorage !== 'undefined' ? localStorage.getItem('mae_express_api_url') : '') || '';
      const base = (storedUrl || envUrl || (typeof window !== 'undefined' && window.location.protocol === 'https:' ? '' : 'http://localhost:5000')).trim();
      const canTryExpress = Boolean(token && base && !(typeof window !== 'undefined' && window.location.protocol === 'https:' && /^http:\/\//i.test(base)));

      if (canTryExpress) {
        const res = await fetch(`${base.replace(/\/$/, '')}/api/auth/staff-approval-by-boss`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ requestId, decision })
        }).catch(() => null);
        if (res) {
          const body = await res.json().catch(() => ({}));
          if (res.ok && body?.success) return { ok: true, body };
          // Never silently fall through to a status-only "approval".
          return { ok: false, body: { ...body, message: body?.message || `Server returned ${res.status}.` } };
        }
      }

      // Serverless fallback: a direct RLS update can mark a request rejected,
      // but approving MUST go through the server — only it can create the
      // confirmed Supabase Auth user and return the temporary password.
      if (decision === 'approve') {
        return { ok: false, body: { message: 'Backend server is unreachable. Approval needs it to create the login — retry when the server is online, or ask the applicant to complete the OTP flow.' } };
      }
      if (cfg.configured) {
        const nextStatus = 'rejected';
        const rlsRes = await fetch(`${cfg.url}/rest/v1/staff_requests?id=eq.${encodeURIComponent(requestId)}&status=eq.pending`, {
          method: 'PATCH',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${await accessTokenFor(cfg)}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation'
          },
          body: JSON.stringify({ status: nextStatus, decided_at: new Date().toISOString() })
        }).catch(() => null);
        if (rlsRes && rlsRes.ok) {
          const rows = await rlsRes.json().catch(() => []);
          if (Array.isArray(rows) && rows.length > 0) {
            return { ok: true, body: { success: true, directSupabase: true, row: rows[0] } };
          }
        }
      }
      return { ok: false, body: { message: 'Could not update request. Sign in with your Boss cloud account or configure Express API.' } };
    } catch {
      return { ok: false, body: {} };
    }
  },

  /** Realtime INSERT events on staff_requests (boss instant alerts). Returns unsubscribe. */
  subscribeStaffRequests(onInsert: (row: any) => void): () => void {
    const client = this.getRealtimeClient();
    if (!client) return () => {};
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const channel = client
      .channel(`mae-staff-requests-${suffix}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'staff_requests' },
        (payload) => onInsert((payload as any).new)
      )
      .subscribe();
    return () => {
      client.removeChannel(channel).catch(() => {});
    };
  },

  /** All auth-linked profiles — used so active Auth accounts are never pruned locally. */
  async fetchProfiles(): Promise<Record<string, any>[]> {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) return [];
    try {
      const res = await fetch(`${cfg.url}/rest/v1/profiles?select=*&limit=1000`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${await accessTokenFor(cfg)}`
        }
      });
      if (!res.ok) return [];
      const rows = await res.json().catch(() => []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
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
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const channel = client
      .channel(`mae-sales-pings-${suffix}`)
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
        { event: '*', schema: 'public', table: 'crm_users' },
        (payload) => onSyncTrigger(payload)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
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
