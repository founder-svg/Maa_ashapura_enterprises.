import { useState, useEffect, useCallback, useRef } from 'react';
import { authService } from '../services/authService';
import {
  AgencyProfile,
  AuditLogEntry,
  Booking,
  CrmSettings,
  Customer,
  Delivery,
  DriveFileRecord,
  DriveId,
  Expense,
  GstProfile,
  InventoryMovement,
  Invoice,
  PaymentReceipt,
  Product,
  PurchaseBill,
  SavedBankAccount,
  InvoiceBankDetails,
  SalesAgentLocation,
  SalesVisitOrder,
  TallyMapping
} from '../types';
import {
  initialAgencyProfile,
  initialBookings,
  initialCustomers,
  initialDeliveries,
  initialExpenses,
  initialInvoices,
  initialMovements,
  initialProducts,
  initialReceipts,
  initialSalesTeam,
  initialSalesVisits
} from '../data/seedData';
import { defaultTallyMapping } from '../utils/tallyExporter';
import { DEFAULT_GST_PROFILES } from '../data/gstProfiles';
import { DEFAULT_CRM_SETTINGS } from '../data/crmSettings';
import { driveService, initialDriveFiles } from '../services/driveService';
import { apiClient } from '../services/apiClient';
import { supabaseRestService, getSupabaseConfig } from '../services/supabaseClient';
import { uploadMicroJson, isCloudinaryConfigured } from '../services/cloudinaryService';
import { githubDbService } from '../services/githubDbService';
import { MasterVaultPayload, verifyVaultChecksum } from '../utils/disasterRecovery';
import { nextSequentialCode, getNextAvailableInvoiceNumber } from '../utils/numbering';

const STORAGE_KEYS = {
  AGENCY: 'mae_lpg_agency',
  CUSTOMERS: 'mae_lpg_customers',
  PRODUCTS: 'mae_lpg_products',
  INVOICES: 'mae_lpg_invoices',
  BOOKINGS: 'mae_lpg_bookings',
  DELIVERIES: 'mae_lpg_deliveries',
  MOVEMENTS: 'mae_lpg_movements',
  RECEIPTS: 'mae_lpg_receipts',
  EXPENSES: 'mae_lpg_expenses',
  SALES_TEAM: 'mae_lpg_sales_team',
  SALES_VISITS: 'mae_lpg_sales_visits',
  TALLY_MAP: 'mae_lpg_tally_map',
  DRIVE_FILES: 'mae_lpg_drive_files',
  AUDIT_LOGS: 'mae_lpg_audit_logs',
  BANK_ACCOUNTS: 'mae_lpg_saved_banks',
  GST_PROFILES: 'mae_lpg_gst_profiles',
  CRM_SETTINGS: 'mae_crm_settings',
  PURCHASES: 'mae_lpg_purchases',
  LAST_SYNCED: 'mae_lpg_last_synced'
};

/** Cloud collection name -> local storage key (used by failed-push retry). */
const COLLECTION_STORAGE_KEYS: Record<string, string> = {
  agency: STORAGE_KEYS.AGENCY,
  customers: STORAGE_KEYS.CUSTOMERS,
  products: STORAGE_KEYS.PRODUCTS,
  invoices: STORAGE_KEYS.INVOICES,
  bookings: STORAGE_KEYS.BOOKINGS,
  deliveries: STORAGE_KEYS.DELIVERIES,
  movements: STORAGE_KEYS.MOVEMENTS,
  receipts: STORAGE_KEYS.RECEIPTS,
  expenses: STORAGE_KEYS.EXPENSES,
  sales_team: STORAGE_KEYS.SALES_TEAM,
  sales_visits: STORAGE_KEYS.SALES_VISITS,
  tally_mapping: STORAGE_KEYS.TALLY_MAP,
  drive_files: STORAGE_KEYS.DRIVE_FILES,
  audit_logs: STORAGE_KEYS.AUDIT_LOGS,
  saved_bank_accounts: STORAGE_KEYS.BANK_ACCOUNTS,
  gst_profiles: STORAGE_KEYS.GST_PROFILES,
  crm_settings: STORAGE_KEYS.CRM_SETTINGS,
  purchases: STORAGE_KEYS.PURCHASES
};

/** Normalise a bank account number/IFSC for duplicate detection. */
const bankKey = (d: Pick<InvoiceBankDetails, 'accountNo' | 'ifsc'>) =>
  `${(d.accountNo || '').replace(/\s+/g, '')}|${(d.ifsc || '').replace(/\s+/g, '').toUpperCase()}`;

const makeBankLabel = (d: InvoiceBankDetails) => {
  const last4 = (d.accountNo || '').replace(/\D/g, '').slice(-4);
  const bank = (d.bankName || 'Bank').trim();
  return last4 ? `${bank} ··${last4}` : bank;
};

/**
 * Initial saved-bank list: whatever is already stored, else seed ONE default
 * entry from the agency profile bank (additive only — never removes data).
 */
function initialSavedBankAccounts(): SavedBankAccount[] {
  try {
    const stored = getStored<SavedBankAccount[]>(STORAGE_KEYS.BANK_ACCOUNTS, []);
    if (Array.isArray(stored) && stored.length > 0) return stored;
  } catch {}
  try {
    const ag = getStored<AgencyProfile>(STORAGE_KEYS.AGENCY, initialAgencyProfile);
    if (ag && (ag.bankAccountNo || '').trim() && (ag.bankIfsc || '').trim()) {
      const details: InvoiceBankDetails = {
        accountName: ag.name || '',
        bankName: ag.bankName || '',
        accountNo: ag.bankAccountNo || '',
        ifsc: ag.bankIfsc || '',
        upiId: ag.upiId || undefined
      };
      return [{
        ...details,
        id: 'bank-agency-default',
        label: makeBankLabel(details) || 'Agency Bank (Settings)',
        isDefault: true,
        createdAt: new Date().toISOString().slice(0, 10)
      }];
    }
  } catch {}
  return [];
}

function readSavedBankAccounts(): SavedBankAccount[] {
  try {
    const v = getStored<SavedBankAccount[]>(STORAGE_KEYS.BANK_ACCOUNTS, []);
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

/** GST profiles: stored user edits win; certificate profile is added if missing. */
function initialGstProfiles(): GstProfile[] {
  let stored: GstProfile[] = [];
  try {
    const v = getStored<GstProfile[]>(STORAGE_KEYS.GST_PROFILES, []);
    if (Array.isArray(v)) stored = v;
  } catch {}
  const merged = [...stored];
  for (const preset of DEFAULT_GST_PROFILES) {
    if (!merged.some((p) => p.id === preset.id || p.gstin === preset.gstin)) merged.push({ ...preset });
  }
  return merged;
}

function readGstProfiles(): GstProfile[] {
  try {
    const v = getStored<GstProfile[]>(STORAGE_KEYS.GST_PROFILES, []);
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

/** Union two salesman rosters by id; the row with the newest lastUpdatedAt wins per agent. */
function mergeSalesRoster(
  local: SalesAgentLocation[],
  remote: SalesAgentLocation[],
  tombstones?: Set<string>
): SalesAgentLocation[] {
  const byId = new Map<string, SalesAgentLocation>();
  (Array.isArray(local) ? local : []).forEach(a => {
    if (a?.id && !tombstones?.has(a.id)) byId.set(a.id, a);
  });
  (Array.isArray(remote) ? remote : []).forEach(a => {
    if (!a?.id || tombstones?.has(a.id)) return;
    const prev = byId.get(a.id);
    if (!prev || String(a.lastUpdatedAt || '') >= String(prev.lastUpdatedAt || '')) byId.set(a.id, a);
  });
  return Array.from(byId.values());
}

/** Map SQL `sales_visits` rows into `SalesVisitOrder` objects. */
function mapSqlVisits(rows: any[]): SalesVisitOrder[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((r: any) => r?.id)
    .map((r: any) => ({
      id: String(r.id),
      visitNumber: String(r.visit_number || r.id),
      salesmanId: String(r.salesman_id || ''),
      salesmanName: String(r.salesman_name || 'Field Salesman'),
      salesmanPhone: String(r.salesman_phone || ''),
      hotelName: String(r.hotel_name || ''),
      address: String(r.address || ''),
      mobileNumber: String(r.mobile_number || ''),
      locationText: String(r.location_text || ''),
      latitude: r.latitude != null ? Number(r.latitude) : undefined,
      longitude: r.longitude != null ? Number(r.longitude) : undefined,
      orderDetails: String(r.order_details || ''),
      visitOutcome: (r.visit_outcome || 'Order Confirmed') as SalesVisitOrder['visitOutcome'],
      visitTime: String(r.visit_time || r.created_at || '')
    }));
}

/** Ensure every active registered salesman account appears in the CRM roster. */
function mergeRegisteredSalesmen(roster: SalesAgentLocation[], tombstones?: Set<string>): SalesAgentLocation[] {
  try {
    const users = authService.getRegisteredUsers().filter(
      (u) => u && u.isActive !== false && u.accountType === 'salesman'
    );
    if (users.length === 0) return roster;
    const next = [...roster];
    for (const u of users) {
      const candidateId = u.salesAgentId || `sa-${u.id}`;
      const userTombKey = `user:${u.email.toLowerCase()}`;
      if (
        tombstones?.has(candidateId) ||
        tombstones?.has(`sa-${u.id}`) ||
        (u.salesAgentId && tombstones?.has(u.salesAgentId)) ||
        tombstones?.has(userTombKey)
      ) continue;
      const uPhone = (u.phone || '').replace(/\D/g, '').slice(-8);
      const uName = (u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email).trim();
      const exists = next.some((a) => {
        if (a.id === candidateId || (u.salesAgentId && a.id === u.salesAgentId)) return true;
        const aPhone = (a.phone || '').replace(/\D/g, '').slice(-8);
        if (uPhone.length >= 8 && aPhone === uPhone) return true;
        return (a.name || '').trim().toLowerCase() === uName.toLowerCase();
      });
      if (!exists) {
        next.push({
          id: candidateId,
          name: uName,
          phone: u.phone || '',
          role: 'Field Salesman',
          vehicleNo: 'GJ-12-SALES',
          status: 'Offline',
          latitude: 0,
          longitude: 0,
          accuracyMeters: 0,
          areaName: 'Registered Salesman (Awaiting GPS Ping)',
          lastUpdatedAt: '',
          ordersBookedToday: 0,
          visitsToday: 0,
          apkLinked: true,
          deviceLabel: 'Android Sales APK'
        });
      }
    }
    return next;
  } catch {
    return roster;
  }
}

type StockBucketKey = 'stockFilled' | 'stockEmpty' | 'stockInTransit' | 'stockDamaged';

function bucketKeyFor(statusType: InventoryMovement['statusType']): StockBucketKey {
  switch (statusType) {
    case 'Empty': return 'stockEmpty';
    case 'In-Transit': return 'stockInTransit';
    case 'Damaged': return 'stockDamaged';
    default: return 'stockFilled';
  }
}

/**
 * Signed stock effect of a movement AT CREATION, per bucket.
 * Unambiguous types derive direction from the type (Sales Dispatch removes
 * from its bucket; Empty Return / Purchase Receipt / Defective Tagged add).
 * Adjustment + manual entries carry an explicit signed stockDelta.
 * Legacy Adjustment/Refill-Sent movements (no stockDelta) have NO reconcilable
 * effect (sign was never recorded) — editing/deleting them is row-only, as before.
 */
function movementStockEffect(m: InventoryMovement): Partial<Record<StockBucketKey, number>> {
  const qty = Math.abs(Number(m.quantity) || 0);
  if (!qty) return {};
  const bucket = bucketKeyFor(m.statusType);
  if (typeof m.stockDelta === 'number' && Number.isFinite(m.stockDelta)) {
    return { [bucket]: m.stockDelta };
  }
  switch (m.type) {
    case 'Sales Dispatch':
      return { [bucket]: -qty };
    case 'Refill Sent':
      return m.statusType === 'In-Transit' ? { stockInTransit: qty } : { [bucket]: -qty };
    case 'Empty Return':
    case 'Purchase Receipt':
    case 'Defective Tagged':
      return { [bucket]: qty };
    default:
      return {};
  }
}

/**
 * Local deletion tombstones (120s TTL): prevents an older Supabase/GitHub pull
 * arriving mid-sync from resurrecting a deleted invoice, booking, or purchase
 * (preserving gapless numbering after deletion across all tabs/devices).
 */
const DELETED_TOMBSTONES_KEY = 'mae_deleted_tombstones';
const LOCAL_TOMBSTONE_TTL_MS = 90 * 24 * 3600 * 1000;
const serverTombstoneCache = new Map<string, { at: number; ids: string[] }>();

function recordDeletedTombstone(collection: string, id?: string): void {
  if (!id || typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(DELETED_TOMBSTONES_KEY);
    const map: Record<string, Record<string, number>> = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    const bucket = map[collection] || {};
    Object.keys(bucket).forEach(k => { if (bucket[k] <= now) delete bucket[k]; });
    bucket[id] = now + LOCAL_TOMBSTONE_TTL_MS;
    map[collection] = bucket;
    localStorage.setItem(DELETED_TOMBSTONES_KEY, JSON.stringify(map));
  } catch {}
  // Keep in-memory server tombstone cache immediately up to date so any
  // syncPull running within the 60s cache window still blocks resurrection.
  const cached = serverTombstoneCache.get(collection);
  if (cached && !cached.ids.includes(id)) {
    cached.ids.push(id);
  }
  // Phase 2: mirror to the server-side deleted_records table so the delete
  // survives on every device permanently.
  try { supabaseRestService.recordDeletedRecord(collection, id).catch(() => {}); } catch {}
}

/** Server tombstones cached 60s per collection (pull runs every 10s). */
async function fetchMergedTombstones(collection: string): Promise<Set<string>> {
  const merged = getDeletedTombstones(collection);
  try {
    const cached = serverTombstoneCache.get(collection);
    if (!cached || Date.now() - cached.at > 60000) {
      const ids = await supabaseRestService.fetchDeletedRecordIds(collection);
      serverTombstoneCache.set(collection, { at: Date.now(), ids });
      ids.forEach(id => merged.add(id));
    } else {
      cached.ids.forEach(id => merged.add(id));
    }
  } catch { /* local tombstones still apply */ }
  return merged;
}

function getDeletedTombstones(collection: string): Set<string> {
  const result = new Set<string>();
  if (typeof window === 'undefined') return result;
  try {
    const raw = localStorage.getItem(DELETED_TOMBSTONES_KEY);
    if (!raw) return result;
    const map: Record<string, Record<string, number>> = JSON.parse(raw);
    const bucket = map[collection] || {};
    const now = Date.now();
    Object.entries(bucket).forEach(([k, exp]) => {
      if (Number(exp) > now) result.add(k);
    });
  } catch {}
  return result;
}

function clearDeletedTombstones(): void {
  try { if (typeof window !== 'undefined') localStorage.removeItem(DELETED_TOMBSTONES_KEY); } catch {}
}

/**
 * Merge local + remote arrays by unique id (persistence fix): a stale remote
 * payload must NEVER erase records that exist only locally (e.g. a bill just
 * created on this device before its push landed), and tombstones block
 * resurrection of freshly deleted records.
 */
function mergeArrayById<T extends { id?: string }>(local: T[], remote: T[], tombstones?: Set<string>): T[] {
  const stamp = (r: any) => String(r?.updatedAt || r?.createdAt || r?.lastUpdatedAt || r?.visitTime || r?.date || '');
  const byId = new Map<string, T>();
  const orphans: T[] = [];
  (Array.isArray(local) ? local : []).forEach(r => {
    if (r?.id) {
      if (!tombstones?.has(r.id)) byId.set(r.id, r);
    } else {
      orphans.push(r);
    }
  });
  (Array.isArray(remote) ? remote : []).forEach(r => {
    if (!r?.id) { orphans.push(r); return; }
    if (tombstones?.has(r.id)) return;
    const prev = byId.get(r.id);
    if (!prev || stamp(r) >= stamp(prev)) byId.set(r.id, r);
  });
  return [...byId.values(), ...orphans];
}

// Singleton coordinator so multiple components calling useLPGStore() share ONE
// Supabase Realtime channel and ONE 10s poll loop instead of tearing each other down.
const globalSyncCoordinator: {
  hooksCount: number;
  startupPulled: boolean;
  lastDirectorySyncAt: number;
  teardown: (() => void) | null;
  autoBackupHooksCount: number;
  autoBackupTimerId: number | null;
  pullFn: (opts?: { silent?: boolean }) => Promise<unknown>;
  pullGpsFn: () => Promise<unknown>;
  retryPushFn: () => Promise<void>;
} = {
  hooksCount: 0,
  startupPulled: false,
  lastDirectorySyncAt: 0,
  teardown: null,
  autoBackupHooksCount: 0,
  autoBackupTimerId: null,
  pullFn: async () => undefined,
  pullGpsFn: async () => undefined,
  retryPushFn: async () => {}
};

async function syncCloudDirectoryIfDue(force = false): Promise<void> {
  if (!getSupabaseConfig().configured) return;
  const now = Date.now();
  if (!force && now - globalSyncCoordinator.lastDirectorySyncAt < 15000) return;
  globalSyncCoordinator.lastDirectorySyncAt = now;
  await authService.syncUsersFromCloud().catch(() => []);
}

/** Re-upload only collections whose previous cloud push failed (e.g. offline salesman entry). */
async function retryPendingCloudPushes(): Promise<void> {
  const failed = apiClient.getFailedPushes();
  for (const col of failed) {
    const key = COLLECTION_STORAGE_KEYS[col];
    if (!key) continue;
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      await apiClient.syncCollection(col, JSON.parse(raw), `Retry pending cloud sync: ${col}`);
    } catch {}
  }
}

function readSalesRoster(): SalesAgentLocation[] {
  try {
    const v = getStored<SalesAgentLocation[]>(STORAGE_KEYS.SALES_TEAM, []);
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function getStored<T>(key: string, fallback: T): T {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : fallback;
  } catch {
    return fallback;
  }
}

function saveAndBroadcast<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    if (typeof window !== 'undefined') {
      const dispatch = () => window.dispatchEvent(new CustomEvent('mae-store-updated', { detail: { key } }));
      if (typeof queueMicrotask === 'function') queueMicrotask(dispatch);
      else setTimeout(dispatch, 0);
    }
  } catch (err) {
    // Previously swallowed silently — a full localStorage quota meant the
    // change lived only in memory and vanished on reload, with sibling
    // views never notified. Surface it at least in the console.
    console.warn(`[store] Failed to persist "${key}" (localStorage quota?):`, err);
  }
}

/**
 * PHASE 1 GO-LIVE FACTORY RESET (runs exactly once, on first load after deploy):
 * clears all demo/test business data, keeps the agency profile, the product
 * catalog (opening stock) and all cloud backend connection keys
 * (GitHub DB / Supabase tokens), then writes a clean empty go-live state so
 * the app starts fresh for the client (first invoice = MAE/2026-27/00001).
 */
const FACTORY_EPOCH_KEY = 'mae_factory_epoch';
// 2026-12-18 full reset: every device (browser, Windows desktop app and the
// salesman APK) clears its cached CRM data on next launch. Keep auth/session
// keys untouched so staff can still sign in after the reset.
const FACTORY_EPOCH = 'full-reset-2026-12-18-v1';

function applyPhase1FactoryResetIfNeeded(): void {
  try {
    if (typeof window === 'undefined') return;
    if (localStorage.getItem(FACTORY_EPOCH_KEY) === FACTORY_EPOCH) return;

    let preservedAgency: AgencyProfile | null = null;
    try {
      const rawAgency = localStorage.getItem(STORAGE_KEYS.AGENCY);
      if (rawAgency) preservedAgency = JSON.parse(rawAgency) as AgencyProfile;
    } catch {}

    // Safety backup BEFORE wiping: a module-load reset (epoch bump, cleared
    // flag, second device/profile) must never be able to destroy live data
    // irrecoverably. Snapshot whatever business data exists right now.
    try {
      const snapshot: Record<string, string> = {};
      let hasBusinessData = false;
      Object.values(STORAGE_KEYS).forEach((k) => {
        const raw = localStorage.getItem(k);
        if (raw && raw !== '[]' && raw !== '{}' && raw !== 'null') {
          snapshot[k] = raw;
          if (k !== STORAGE_KEYS.AGENCY) hasBusinessData = true;
        }
      });
      if (hasBusinessData) {
        localStorage.setItem('mae_pre_factory_reset_backup', JSON.stringify({
          created_at: new Date().toISOString(),
          note: 'Automatic snapshot taken before the Phase-1 factory reset. Import via restore if needed.',
          data: snapshot
        }));
      }
    } catch {}

    Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
    const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

    void preservedAgency; // full reset: configuration is zeroed, not carried over
    write(STORAGE_KEYS.AGENCY, initialAgencyProfile);
    write(STORAGE_KEYS.CUSTOMERS, []);
    write(STORAGE_KEYS.PRODUCTS, []);
    write(STORAGE_KEYS.INVOICES, []);
    write(STORAGE_KEYS.BOOKINGS, []);
    write(STORAGE_KEYS.DELIVERIES, []);
    write(STORAGE_KEYS.MOVEMENTS, []);
    write(STORAGE_KEYS.RECEIPTS, []);
    write(STORAGE_KEYS.EXPENSES, []);
    write(STORAGE_KEYS.SALES_TEAM, []);
    write(STORAGE_KEYS.SALES_VISITS, []);
    write(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping);
    write(STORAGE_KEYS.DRIVE_FILES, []);
    write(STORAGE_KEYS.AUDIT_LOGS, []);
    write(STORAGE_KEYS.BANK_ACCOUNTS, []);
    // GST details come from the uploaded registration certificate — reseed them.
    write(STORAGE_KEYS.GST_PROFILES, DEFAULT_GST_PROFILES);
    write(STORAGE_KEYS.CRM_SETTINGS, DEFAULT_CRM_SETTINGS);
    write(STORAGE_KEYS.PURCHASES, []);
    write(STORAGE_KEYS.LAST_SYNCED, '');
    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('mae_number_counter:') || key.startsWith('mae_deleted')) localStorage.removeItem(key);
      });
    } catch {}

    localStorage.setItem(FACTORY_EPOCH_KEY, FACTORY_EPOCH);
  } catch {}
}

applyPhase1FactoryResetIfNeeded();

export function useLPGStore() {
  const [agency, setAgencyState] = useState<AgencyProfile>(() => getStored(STORAGE_KEYS.AGENCY, initialAgencyProfile));
  const [customers, setCustomers] = useState<Customer[]>(() => getStored(STORAGE_KEYS.CUSTOMERS, initialCustomers));
  const [products, setProducts] = useState<Product[]>(() => getStored(STORAGE_KEYS.PRODUCTS, initialProducts));
  const [invoices, setInvoices] = useState<Invoice[]>(() => getStored(STORAGE_KEYS.INVOICES, initialInvoices));
  const [bookings, setBookings] = useState<Booking[]>(() => getStored(STORAGE_KEYS.BOOKINGS, initialBookings));
  const [deliveries, setDeliveries] = useState<Delivery[]>(() => getStored(STORAGE_KEYS.DELIVERIES, initialDeliveries));
  const [movements, setMovements] = useState<InventoryMovement[]>(() => getStored(STORAGE_KEYS.MOVEMENTS, initialMovements));
  const [receipts, setReceipts] = useState<PaymentReceipt[]>(() => getStored(STORAGE_KEYS.RECEIPTS, initialReceipts));
  const [expenses, setExpenses] = useState<Expense[]>(() => getStored(STORAGE_KEYS.EXPENSES, initialExpenses));
  const [salesTeam, setSalesTeam] = useState<SalesAgentLocation[]>(() => getStored(STORAGE_KEYS.SALES_TEAM, initialSalesTeam));
  const [salesVisits, setSalesVisits] = useState<SalesVisitOrder[]>(() => getStored(STORAGE_KEYS.SALES_VISITS, initialSalesVisits));
  const [tallyMapping, setTallyMappingState] = useState<TallyMapping>(() => getStored(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping));
  const [driveFiles, setDriveFiles] = useState<DriveFileRecord[]>(() => getStored(STORAGE_KEYS.DRIVE_FILES, initialDriveFiles));
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => getStored(STORAGE_KEYS.AUDIT_LOGS, []));
  const [savedBankAccounts, setSavedBankAccounts] = useState<SavedBankAccount[]>(() => initialSavedBankAccounts());
  const [gstProfiles, setGstProfiles] = useState<GstProfile[]>(() => initialGstProfiles());
  const [crmSettings, setCrmSettings] = useState<CrmSettings>(() => getStored<CrmSettings>(STORAGE_KEYS.CRM_SETTINGS, DEFAULT_CRM_SETTINGS));
  const [purchases, setPurchases] = useState<PurchaseBill[]>(() => getStored(STORAGE_KEYS.PURCHASES, []));
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const pullInFlightRef = useRef(false);
  const syncPullRef = useRef<(options?: { silent?: boolean }) => Promise<{ ok: boolean; source: string; updatedCount: number }>>(
    async () => ({ ok: false, source: 'uninitialized', updatedCount: 0 })
  );
  const pullGpsRef = useRef<() => Promise<{ ok: boolean; team: number; visits: number }>>(
    async () => ({ ok: false, team: 0, visits: 0 })
  );
  const autoBackupRef = useRef<() => Promise<{ push: { ok: boolean; synced: number; errors: string[] }; snap: { uploaded: number; failed: number; configured: boolean } }>>(
    async () => ({ push: { ok: false, synced: 0, errors: ['uninitialized'] }, snap: { uploaded: 0, failed: 0, configured: false } })
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() => localStorage.getItem(STORAGE_KEYS.LAST_SYNCED) || '');

  // Keep sibling hook consumers synchronized across views & browser tabs
  useEffect(() => {
    const syncKey = (key?: string | null) => {
      if (!key || key === STORAGE_KEYS.AGENCY) setAgencyState(getStored(STORAGE_KEYS.AGENCY, initialAgencyProfile));
      if (!key || key === STORAGE_KEYS.CUSTOMERS) setCustomers(getStored(STORAGE_KEYS.CUSTOMERS, initialCustomers));
      if (!key || key === STORAGE_KEYS.PRODUCTS) setProducts(getStored(STORAGE_KEYS.PRODUCTS, initialProducts));
      if (!key || key === STORAGE_KEYS.INVOICES) setInvoices(getStored(STORAGE_KEYS.INVOICES, initialInvoices));
      if (!key || key === STORAGE_KEYS.BOOKINGS) setBookings(getStored(STORAGE_KEYS.BOOKINGS, initialBookings));
      if (!key || key === STORAGE_KEYS.DELIVERIES) setDeliveries(getStored(STORAGE_KEYS.DELIVERIES, initialDeliveries));
      if (!key || key === STORAGE_KEYS.MOVEMENTS) setMovements(getStored(STORAGE_KEYS.MOVEMENTS, initialMovements));
      if (!key || key === STORAGE_KEYS.RECEIPTS) setReceipts(getStored(STORAGE_KEYS.RECEIPTS, initialReceipts));
      if (!key || key === STORAGE_KEYS.EXPENSES) setExpenses(getStored(STORAGE_KEYS.EXPENSES, initialExpenses));
      if (!key || key === STORAGE_KEYS.SALES_TEAM) setSalesTeam(getStored(STORAGE_KEYS.SALES_TEAM, initialSalesTeam));
      if (!key || key === STORAGE_KEYS.SALES_VISITS) setSalesVisits(getStored(STORAGE_KEYS.SALES_VISITS, initialSalesVisits));
      if (!key || key === STORAGE_KEYS.TALLY_MAP) setTallyMappingState(getStored(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping));
      if (!key || key === STORAGE_KEYS.DRIVE_FILES) setDriveFiles(getStored(STORAGE_KEYS.DRIVE_FILES, initialDriveFiles));
      if (!key || key === STORAGE_KEYS.AUDIT_LOGS) setAuditLogs(getStored(STORAGE_KEYS.AUDIT_LOGS, []));
      if (!key || key === STORAGE_KEYS.BANK_ACCOUNTS) setSavedBankAccounts(readSavedBankAccounts());
      if (!key || key === STORAGE_KEYS.GST_PROFILES) setGstProfiles(initialGstProfiles());
      if (!key || key === STORAGE_KEYS.CRM_SETTINGS) setCrmSettings(getStored(STORAGE_KEYS.CRM_SETTINGS, DEFAULT_CRM_SETTINGS));
      if (!key || key === STORAGE_KEYS.PURCHASES) setPurchases(getStored(STORAGE_KEYS.PURCHASES, []));
    };
    const onStoreEvent = (e: Event) => {
      syncKey((e as CustomEvent).detail?.key);
    };
    const onStorageEvent = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith('mae_lpg_')) syncKey(e.key);
    };
    window.addEventListener('mae-store-updated', onStoreEvent);
    window.addEventListener('storage', onStorageEvent);
    return () => {
      window.removeEventListener('mae-store-updated', onStoreEvent);
      window.removeEventListener('storage', onStorageEvent);
    };
  }, []);

  const recordAudit = useCallback((module: string, action: string, itemTitle: string, details: string) => {
    const entry: AuditLogEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor_name: agency.proprietor || 'Love Thacker',
      actor_role: 'Owner / Operator',
      module,
      action,
      item_title: itemTitle,
      details,
      created_at: new Date().toISOString()
    };
    setAuditLogs(prev => {
      const next = [entry, ...prev].slice(0, 300);
      saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, next);
      apiClient.syncCollection('audit_logs', next, `Audit: ${action} ${itemTitle}`).catch(() => {});
      return next;
    });
  }, [agency.proprietor]);

  const setAgency = (nextAgency: AgencyProfile) => {
    setAgencyState(nextAgency);
    saveAndBroadcast(STORAGE_KEYS.AGENCY, nextAgency);
    apiClient.syncCollection('agency', nextAgency, 'Update agency profile').catch(() => {});
  };

  const setTallyMapping = (nextMap: TallyMapping) => {
    setTallyMappingState(nextMap);
    saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, nextMap);
    apiClient.syncCollection('tally_mapping', nextMap, 'Update Tally ledger mappings').catch(() => {});
  };

  // --- Saved bank accounts (reused on bills; existing invoices keep their snapshot) ---
  const persistSavedBanks = (next: SavedBankAccount[], msg: string) => {
    setSavedBankAccounts(next);
    saveAndBroadcast(STORAGE_KEYS.BANK_ACCOUNTS, next);
    apiClient.syncCollection('saved_bank_accounts', next, msg).catch(() => {});
  };

  /** Adds (or returns the existing duplicate) bank account. Returns the stored record. */
  const addSavedBankAccount = (details: InvoiceBankDetails, opts?: { label?: string; makeDefault?: boolean }): SavedBankAccount => {
    const clean: InvoiceBankDetails = {
      accountName: (details.accountName || '').trim(),
      bankName: (details.bankName || '').trim(),
      accountNo: (details.accountNo || '').replace(/\s+/g, ''),
      ifsc: (details.ifsc || '').replace(/\s+/g, '').toUpperCase(),
      upiId: (details.upiId || '').trim() || undefined
    };
    const current = readSavedBankAccounts();
    const existing = current.find(b => bankKey(b) === bankKey(clean));
    if (existing) {
      const updatedExisting: SavedBankAccount = {
        ...existing,
        accountName: clean.accountName || existing.accountName,
        bankName: clean.bankName || existing.bankName,
        upiId: clean.upiId ?? existing.upiId,
        label: (opts?.label || '').trim() || existing.label,
        isDefault: opts?.makeDefault ? true : existing.isDefault
      };
      const changed =
        updatedExisting.accountName !== existing.accountName ||
        updatedExisting.bankName !== existing.bankName ||
        updatedExisting.upiId !== existing.upiId ||
        updatedExisting.label !== existing.label ||
        updatedExisting.isDefault !== existing.isDefault;
      if (changed) {
        const nextList = current.map(b => {
          if (b.id === existing.id) return updatedExisting;
          return updatedExisting.isDefault ? { ...b, isDefault: false } : b;
        });
        persistSavedBanks(nextList, `Update bank account ${updatedExisting.label}`);
      }
      return updatedExisting;
    }
    const account: SavedBankAccount = {
      ...clean,
      id: `bank-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: (opts?.label || '').trim() || makeBankLabel(clean),
      isDefault: current.length === 0 ? true : Boolean(opts?.makeDefault),
      createdAt: new Date().toISOString().slice(0, 10),
      usageCount: 0
    };
    const next = current.map(b => account.isDefault ? { ...b, isDefault: false } : b);
    next.unshift(account);
    persistSavedBanks(next, `Save bank account ${account.label}`);
    recordAudit('Billing', 'BANK_ACCOUNT_SAVED', account.label, `Saved bank account for reuse on bills${account.isDefault ? ' (default)' : ''}`);
    return account;
  };

  const deleteSavedBankAccount = (id: string) => {
    const current = readSavedBankAccounts();
    const target = current.find(b => b.id === id);
    if (!target) return;
    recordDeletedTombstone('saved_bank_accounts', id);
    let next = current.filter(b => b.id !== id);
    if (target.isDefault && next.length > 0) {
      next = next.map((b, i) => ({ ...b, isDefault: i === 0 }));
    }
    persistSavedBanks(next, `Delete saved bank account ${target.label}`);
    recordAudit('Billing', 'BANK_ACCOUNT_DELETED', target.label, 'Removed saved bank account (past invoices keep their printed details)');
  };

  const setDefaultSavedBankAccount = (id: string) => {
    const current = readSavedBankAccounts();
    if (!current.some(b => b.id === id)) return;
    persistSavedBanks(current.map(b => ({ ...b, isDefault: b.id === id })), 'Set default bank account');
  };

  const markSavedBankUsed = (id?: string) => {
    if (!id) return;
    const current = readSavedBankAccounts();
    const target = current.find(b => b.id === id);
    if (!target) return;
    const next = current.map(b => b.id === id
      ? { ...b, usageCount: (Number(b.usageCount) || 0) + 1, lastUsedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') }
      : b);
    persistSavedBanks(next, `Bank account used on bill (${target.label})`);
  };

  // --- GST profiles (certificate preload + manual entry, synced to every user) ---
  const persistGstProfiles = (next: GstProfile[], msg: string) => {
    setGstProfiles(next);
    saveAndBroadcast(STORAGE_KEYS.GST_PROFILES, next);
    apiClient.syncCollection('gst_profiles', next, msg).catch(() => {});
  };

  /** Keep agency fields in step with the default profile for legacy print/PDF fallbacks. */
  const mirrorDefaultGstToAgency = (profile: GstProfile) => {
    try {
      const ag = getStored<AgencyProfile>(STORAGE_KEYS.AGENCY, initialAgencyProfile);
      setAgency({
        ...ag,
        gstin: profile.gstin || ag.gstin,
        state: profile.state || ag.state,
        stateCode: profile.stateCode || ag.stateCode,
        address: profile.addressLine1 || ag.address,
        city: profile.city || ag.city,
        pincode: profile.pinCode || ag.pincode
      });
    } catch {}
  };

  const saveGstProfile = (profile: GstProfile): GstProfile => {
    const current = readGstProfiles();
    const normalized: GstProfile = {
      ...profile,
      id: profile.id || `gst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      gstin: (profile.gstin || '').trim().toUpperCase(),
      updatedAt: new Date().toISOString()
    };
    const next = normalized.isDefault ? current.map(p => ({ ...p, isDefault: false })) : [...current];
    const idx = next.findIndex(p => p.id === normalized.id);
    if (idx >= 0) next[idx] = normalized;
    else next.unshift(normalized);
    if (!next.some(p => p.isDefault) && next.length) next[0] = { ...next[0], isDefault: true };
    persistGstProfiles(next, `Save GST profile ${normalized.label || normalized.gstin}`);
    const effective = next.find(p => p.isDefault) || normalized;
    if (effective.isDefault) mirrorDefaultGstToAgency(effective);
    recordAudit('Settings', 'GST_PROFILE_SAVED', normalized.label || normalized.gstin,
      `Saved GST details (${normalized.gstin || 'no GSTIN'}) — synced to all users`);
    return normalized;
  };

  const deleteGstProfile = (id: string) => {
    const current = readGstProfiles();
    const target = current.find(p => p.id === id);
    if (!target) return;
    recordDeletedTombstone('gst_profiles', id);
    let next = current.filter(p => p.id !== id);
    if (target.isDefault && next.length) next = next.map((p, i) => ({ ...p, isDefault: i === 0 }));
    persistGstProfiles(next, `Delete GST profile ${target.label || target.gstin}`);
    if (next[0]?.isDefault) mirrorDefaultGstToAgency(next[0]);
  };

  const setDefaultGstProfile = (id: string) => {
    const current = readGstProfiles();
    if (!current.some(p => p.id === id)) return;
    const next = current.map(p => ({ ...p, isDefault: p.id === id }));
    persistGstProfiles(next, 'Set default GST profile');
    const chosen = next.find(p => p.isDefault);
    if (chosen) mirrorDefaultGstToAgency(chosen);
  };

  /** One save pushes CRM-wide preferences to every account and installed app. */
  const saveCrmSettings = (next: CrmSettings) => {
    const saved = { ...next, updatedAt: new Date().toISOString() };
    setCrmSettings(saved);
    saveAndBroadcast(STORAGE_KEYS.CRM_SETTINGS, saved);
    apiClient.syncCollection('crm_settings', saved, 'Update CRM settings (billing/print preferences)').catch(() => {});
    recordAudit('Settings', 'CRM_SETTINGS_UPDATED', saved.version || 'CRM', 'Settings saved and synced to all users');
  };

  // Create new invoice + trigger inventory/ledger updates + auto-archive PDF + sync backend
  const addInvoice = (newInv: Invoice) => {
    const nowIso = new Date().toISOString();
    const currentInvoices = mergeArrayById(getStored<Invoice[]>(STORAGE_KEYS.INVOICES, invoices), invoices);
    const initialCollision = currentInvoices.some(
      i => i.status !== 'Cancelled' && i.invoiceNumber === newInv.invoiceNumber
    );
    // Resolve the final invoice number exactly ONCE. Every side record below
    // (receipt, movements, audit, bookings, Drive/Cloudinary) must use this
    // same number — re-resolving inside the state updater desynchronised them.
    const savedInv: Invoice = {
      ...newInv,
      invoiceNumber: initialCollision
        ? getNextAvailableInvoiceNumber(
            currentInvoices.filter(i => i.status !== 'Cancelled').map(i => i.invoiceNumber)
          )
        : newInv.invoiceNumber,
      updatedAt: nowIso
    };

    // Side effects run OUTSIDE the updater using the already-computed value;
    // the id guard still prevents a duplicate persist/broadcast.
    const nextInvoices = currentInvoices.some(i => i.id === savedInv.id)
      ? currentInvoices
      : [savedInv, ...currentInvoices];
    setInvoices(nextInvoices);
    saveAndBroadcast(STORAGE_KEYS.INVOICES, nextInvoices);
    apiClient.syncCollection('invoices', nextInvoices, `Create GST Invoice ${savedInv.invoiceNumber}`).catch(() => {});

    // 1. Update customer outstanding balance & cylinder holding (skipped for Draft/Cancelled)
    const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    const isActiveBill = savedInv.status !== 'Cancelled' && savedInv.status !== 'Draft';
    const dueDelta = isActiveBill ? (Number(savedInv.amountDue) || 0) : 0;

    let cylWent19 = 0;
    let cylWent14 = 0;
    let cylWent47 = 0;
    let cylWentOther = 0;
    let cylEmptiesReturned = 0;
    // Empties are keyed to the product's weight bucket so that a returned
    // cylinder offsets the bucket it came from before spilling to the others.
    const empties19ByProduct = new Map<string, number>();
    const empties14ByProduct = new Map<string, number>();
    const empties47ByProduct = new Map<string, number>();
    if (isActiveBill) {
      const prods = getStored<Product[]>(STORAGE_KEYS.PRODUCTS, products);
      (Array.isArray(savedInv.items) ? savedInv.items : []).forEach(it => {
        const p = prods.find(x => x.id === it.productId);
        if (!p || p.category !== 'LPG Cylinder') return;
        const q = Number(it.quantity) || 0;
        const emp = Number(it.emptyCylindersReturned) || 0;
        cylEmptiesReturned += emp;
        const label = `${p.cylinderWeight || ''} ${p.name || ''}`.toLowerCase();
        if (label.includes('19')) {
          cylWent19 += q;
          if (emp) empties19ByProduct.set(it.productId, (empties19ByProduct.get(it.productId) || 0) + emp);
        } else if (label.includes('14')) {
          cylWent14 += q;
          if (emp) empties14ByProduct.set(it.productId, (empties14ByProduct.get(it.productId) || 0) + emp);
        } else if (label.includes('47')) {
          cylWent47 += q;
          if (emp) empties47ByProduct.set(it.productId, (empties47ByProduct.get(it.productId) || 0) + emp);
        } else cylWentOther += q;
      });
    }
    const totalCylWent = cylWent19 + cylWent14 + cylWent47 + cylWentOther;

    // Apply ALL returned empties across the held weight buckets using a
    // running remainder. The old chained checks dropped empties whenever an
    // earlier bucket had any "went" count. Godown stock still rises by the
    // full returned count below — only the per-customer allocation changes.
    const emptiesOffset = [0, 0, 0];
    {
      const buckets = [
        { went: cylWent19, empties: [...empties19ByProduct.values()].reduce((a, b) => a + b, 0) },
        { went: cylWent14, empties: [...empties14ByProduct.values()].reduce((a, b) => a + b, 0) },
        { went: cylWent47, empties: [...empties47ByProduct.values()].reduce((a, b) => a + b, 0) },
      ];
      let remainder = cylEmptiesReturned;
      // First let each bucket consume empties returned against its own product.
      buckets.forEach((b, i) => {
        const use = Math.min(remainder, b.empties, b.went);
        emptiesOffset[i] += use;
        remainder -= use;
      });
      // Then spill any remainder across buckets in priority order.
      buckets.forEach((b, i) => {
        if (remainder <= 0) return;
        const use = Math.min(remainder, Math.max(0, b.went - emptiesOffset[i]));
        emptiesOffset[i] += use;
        remainder -= use;
      });
      // Any empties beyond total "went" are ignored here (same clamp as
      // netNewHeld) but are still reflected in godown stockEmpty below.
    }

    if (dueDelta > 0 || totalCylWent > 0 || cylEmptiesReturned > 0) {
      setCustomers(prev => {
        const next = prev.map(c => {
          if (c.id !== savedInv.customerId) return c;
          const prevHold = c.cylinderHolding || { domestic14kg: 0, commercial19kg: 0, commercial47kg: 0 };
          const prevWent = Number(prevHold.wentTotal) || 0;
          const prevEmp = Number(prevHold.emptyWithCustomer) || 0;
          const netNewHeld = Math.max(0, totalCylWent - cylEmptiesReturned);
          return {
            ...c,
            outstandingBalance: round2((Number(c.outstandingBalance) || 0) + dueDelta),
            cylinderHolding: {
              ...prevHold,
              commercial19kg: Math.max(0, (Number(prevHold.commercial19kg) || 0) + Math.max(0, cylWent19 - emptiesOffset[0])),
              domestic14kg: Math.max(0, (Number(prevHold.domestic14kg) || 0) + Math.max(0, cylWent14 - emptiesOffset[1])),
              commercial47kg: Math.max(0, (Number(prevHold.commercial47kg) || 0) + Math.max(0, cylWent47 - emptiesOffset[2])),
              wentTotal: prevWent + totalCylWent,
              emptyWithCustomer: Math.max(0, prevEmp + netNewHeld)
            },
            updatedAt: nowIso
          };
        });
        saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
        apiClient.syncCollection('customers', next, `Update customer ${savedInv.customerName}`).catch(() => {});
        return next;
      });
    }

    // 2. Adjust product inventory & log movements using fresh stored stock snapshot
    // Draft bills must not consume stock either (mirror the balance logic above).
    const stockStatus = String(savedInv.status || '').toLowerCase();
    const groupedLines = new Map<string, { quantity: number; empties: number }>();
    if (stockStatus !== 'cancelled' && stockStatus !== 'draft') {
      (Array.isArray(savedInv.items) ? savedInv.items : []).forEach(item => {
        const g = groupedLines.get(item.productId) || { quantity: 0, empties: 0 };
        g.quantity += Number(item.quantity) || 0;
        g.empties += Number(item.emptyCylindersReturned) || 0;
        groupedLines.set(item.productId, g);
      });
    }
    const baseProducts = getStored<Product[]>(STORAGE_KEYS.PRODUCTS, products);
    const movementStamp = nowIso.replace('T', ' ').substring(0, 16);
    const uniqueMovId = () => `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newMovements: InventoryMovement[] = [];
    baseProducts.forEach(prod => {
      const g = groupedLines.get(prod.id);
      if (!g || !prod.trackInventory) return;
      const availFilled = Math.max(0, Number(prod.stockFilled) || 0);
      const actualDeducted = Math.min(g.quantity, availFilled);
      if (actualDeducted > 0 || g.quantity > 0) {
        newMovements.push({
          id: `${uniqueMovId()}-${prod.id}`,
          date: movementStamp,
          productId: prod.id,
          productName: prod.name,
          type: 'Sales Dispatch',
          quantity: actualDeducted,
          statusType: 'Filled',
          fromLocation: 'Karmdhara Main Godown',
          toLocation: `Customer (${savedInv.customerName})`,
          referenceNo: savedInv.invoiceNumber,
          performedBy: savedInv.createdBy,
          remarks: actualDeducted < g.quantity
            ? `Automated dispatch (ordered ${g.quantity}, stock clamped at ${actualDeducted})`
            : 'Automated dispatch on invoice generation'
        });
      }
      if (g.empties > 0) {
        newMovements.push({
          id: `${uniqueMovId()}-emp-${prod.id}`,
          date: movementStamp,
          productId: prod.id,
          productName: prod.name,
          type: 'Empty Return',
          quantity: g.empties,
          statusType: 'Empty',
          fromLocation: `Customer (${savedInv.customerName})`,
          toLocation: 'Karmdhara Main Godown',
          referenceNo: savedInv.invoiceNumber,
          performedBy: savedInv.createdBy,
          remarks: 'Sound empty cylinders received back'
        });
      }
    });
    if (groupedLines.size > 0) {
      setProducts(prev => {
        const next = prev.map(prod => {
          const g = groupedLines.get(prod.id);
          if (!g || !prod.trackInventory) return prod;
          return {
            ...prod,
            stockFilled: Math.max(0, (Number(prod.stockFilled) || 0) - g.quantity),
            stockEmpty: (Number(prod.stockEmpty) || 0) + g.empties,
            updatedAt: nowIso
          };
        });
        saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
        apiClient.syncCollection('products', next, `Stock dispatch for ${savedInv.invoiceNumber}`).catch(() => {});
        return next;
      });
    }

    if (newMovements.length > 0) {
      const nextMovements = [...newMovements, ...getStored<InventoryMovement[]>(STORAGE_KEYS.MOVEMENTS, movements)];
      setMovements(nextMovements);
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, nextMovements);
      apiClient.syncCollection('movements', nextMovements, `Cylinder movements for ${savedInv.invoiceNumber}`).catch(() => {});
    }

    // 3. Record payment receipt if paid
    if (savedInv.status !== 'Cancelled' && (Number(savedInv.amountPaid) || 0) > 0) {
      const currentReceipts = getStored<PaymentReceipt[]>(STORAGE_KEYS.RECEIPTS, receipts);
      const newRec: PaymentReceipt = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        receiptNumber: nextSequentialCode(currentReceipts.map(r => r.receiptNumber), n => `REC-${String(n).padStart(4, '0')}`, 82),
        date: savedInv.date,
        customerId: savedInv.customerId,
        customerName: savedInv.customerName,
        amount: round2(savedInv.amountPaid),
        paymentMode: savedInv.paymentMode === 'Credit' ? 'Cash' : savedInv.paymentMode,
        referenceNo: savedInv.paymentReference || 'Direct Billing',
        invoiceId: savedInv.id,
        invoiceNumber: savedInv.invoiceNumber,
        receivedBy: savedInv.createdBy,
        isAutoBilling: true,
        updatedAt: nowIso
      };
      const nextReceipts = [newRec, ...currentReceipts];
      setReceipts(nextReceipts);
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, nextReceipts);
      apiClient.syncCollection('receipts', nextReceipts, `Receipt for ${savedInv.invoiceNumber}`).catch(() => {});
    }

    // 4. Auto-archive <10 KB Invoice Vector PDF into Cloud Drive & GitHub `archive/invoices/`
    driveService.archiveInvoicePdfRecord(savedInv, agency).then(driveRec => {
      if (driveRec) {
        setDriveFiles(prev => {
          const next = [driveRec, ...prev];
          saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
          apiClient.syncCollection('drive_files', next, `Drive archive index for ${savedInv.invoiceNumber}`).catch(() => {});
          return next;
        });
      }
    }).catch(() => {});

    // 5. Order confirmation: billing an order CONFIRMS it immediately.
    markSavedBankUsed(savedInv.savedBankAccountId);
    {
      const baseBookings = getStored<Booking[]>(STORAGE_KEYS.BOOKINGS, bookings);
      const digits = (s?: string) => (s || '').replace(/\D/g, '').slice(-10);
      const byId = savedInv.bookingId ? baseBookings.find(b => b.id === savedInv.bookingId) : undefined;
      const candidate = byId || baseBookings.find(b =>
        !b.convertedToInvoiceId &&
        (b.status === 'New' || b.status === 'Assigned') &&
        (b.customerId === savedInv.customerId ||
          (digits(b.customerPhone) && digits(b.customerPhone) === digits(savedInv.customerPhone)))
      );
      if (candidate && candidate.status !== 'Cancelled' && !candidate.convertedToInvoiceId && savedInv.status !== 'Cancelled') {
        const confirmed: Booking = {
          ...candidate,
          status: candidate.status === 'Delivered' ? 'Delivered' : 'Confirmed',
          convertedToInvoiceId: savedInv.id,
          updatedAt: nowIso,
          notes: candidate.notes
            ? `${candidate.notes} | Billed ${savedInv.invoiceNumber} — order confirmed`
            : `Billed ${savedInv.invoiceNumber} — order confirmed`
        };
        setBookings(prev => {
          const next = prev.map(b => (b.id === candidate.id ? confirmed : b));
          saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
          apiClient.syncCollection('bookings', next, `Order ${candidate.bookingNumber} confirmed by bill ${savedInv.invoiceNumber}`).catch(() => {});
          return next;
        });
        uploadMicroJson('orders', confirmed.id, confirmed).catch(() => {});
      }
    }

    uploadMicroJson('invoices', savedInv.id, savedInv).catch(() => {});
    recordAudit('Billing', 'INVOICE_CREATED', savedInv.invoiceNumber, `Billed ₹${(Number(savedInv.grandTotal) || 0).toFixed(2)} to ${savedInv.customerName}`);
  };

  const addPaymentReceipt = (receipt: PaymentReceipt, invoiceId?: string) => {
    const nowIso = new Date().toISOString();
    setReceipts(prev => {
      const next = [receipt, ...prev];
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Receipt ${receipt.receiptNumber}`).catch(() => {});
      return next;
    });

    setCustomers(prev => {
      const next = prev.map(c =>
        c.id === receipt.customerId
          ? { ...c, outstandingBalance: Math.max(0, c.outstandingBalance - receipt.amount), updatedAt: nowIso }
          : c
      );
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Payment received from ${receipt.customerName}`).catch(() => {});
      return next;
    });

    // Update linked invoice if provided
    if (invoiceId) {
      setInvoices(prev => {
        const next = prev.map(inv => {
          if (inv.id === invoiceId) {
            const newPaid = inv.amountPaid + receipt.amount;
            const newDue = Math.max(0, inv.grandTotal - newPaid);
            const newStatus: Invoice['status'] = newDue <= 0 ? 'Paid' : 'Partially Paid';
            const paymentStatus: Invoice['paymentStatus'] = newDue <= 0 ? 'PAID' : (newPaid > 0 ? 'PARTIAL' : 'UNPAID');
            return {
              ...inv,
              amountPaid: newPaid,
              amountDue: newDue,
              status: newStatus,
              paymentStatus,
              paymentDate: receipt.date || inv.paymentDate,
              paymentMode: inv.paymentMode === 'Credit' ? receipt.paymentMode : inv.paymentMode,
              updatedAt: nowIso
            };
          }
          return inv;
        });
        saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
        apiClient.syncCollection('invoices', next, `Update invoice payment ${receipt.receiptNumber}`).catch(() => {});
        return next;
      });
    }

    // Update Godown Empty Cylinder Stock if empty bottles were collected during payment
    const emptiesCollected = Number(receipt.emptyCylindersReturned) || 0;
    if (emptiesCollected > 0) {
      const targetProdId = receipt.cylinderProductId || products.find(p => p.category === 'LPG Cylinder')?.id;
      const targetProd = products.find(p => p.id === targetProdId);
      if (targetProd) {
        setProducts(prev => {
          const next = prev.map(p =>
            p.id === targetProd.id
              ? { ...p, stockEmpty: p.stockEmpty + emptiesCollected, updatedAt: nowIso }
              : p
          );
          saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
          apiClient.syncCollection('products', next, `Empty bottle return during payment ${receipt.receiptNumber}`).catch(() => {});
          return next;
        });

        const emptyMovement: InventoryMovement = {
          id: `mov-${Date.now()}-pay-emp`,
          date: new Date().toISOString().replace('T', ' ').substring(0, 16),
          productId: targetProd.id,
          productName: targetProd.name,
          type: 'Empty Return',
          quantity: emptiesCollected,
          statusType: 'Empty',
          fromLocation: `Customer (${receipt.customerName})`,
          toLocation: 'Karmdhara Main Godown',
          referenceNo: receipt.receiptNumber,
          performedBy: receipt.receivedBy,
          remarks: `Empty bottles collected at payment (${receipt.paymentMode})`
        };
        setMovements(prev => {
          const next = [emptyMovement, ...prev];
          saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
          apiClient.syncCollection('movements', next, `Empty return movement ${receipt.receiptNumber}`).catch(() => {});
          return next;
        });
      }
    }

    recordAudit('Payments', 'RECEIPT_RECORDED', receipt.receiptNumber, `Collected ₹${receipt.amount} from ${receipt.customerName}${emptiesCollected > 0 ? ` + ${emptiesCollected} empty bottle(s)` : ''}`);
  };

  const addCustomer = (customer: Customer) => {
    setCustomers(prev => {
      const next = [customer, ...prev];
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Add customer ${customer.name}`).catch(() => {});
      return next;
    });
    recordAudit('Customers', 'CUSTOMER_ADDED', customer.name, `Registered ${customer.category} customer`);

    // Archive customer record into Drive A->B->C->D cascade (respects full-drive locks)
    const hierarchy = driveService.getChainHierarchy(driveFiles);
    if (!hierarchy.allDrivesFull && hierarchy.primaryDriveId) {
      const driveRecord: DriveFileRecord = {
        id: `df-cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: `Customer Master - ${customer.name}`,
        file_name: `Customer_${customer.code || customer.id}_${customer.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`,
        folder_category: 'Customer Records',
        drive_id: hierarchy.primaryDriveId,
        drive_provider: githubDbService.isWriteEnabled() ? 'github_drive' : 'local_drive',
        file_size_kb: 2,
        uploaded_by: agency.proprietor || 'CRM Operator',
        uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
        is_deleted: false,
        entity_type: 'customer',
        entity_id: customer.id,
        web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/database/data'
      };
      setDriveFiles(prev => {
        const next = [driveRecord, ...prev];
        saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
        apiClient.syncCollection('drive_files', next, `Add drive document ${driveRecord.file_name}`).catch(() => {});
        return next;
      });
    }
  };

  const updateCustomer = (updated: Customer) => {
    const stamped = { ...updated, updatedAt: new Date().toISOString() };
    setCustomers(prev => {
      const next = prev.map(c => c.id === stamped.id ? stamped : c);
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Update customer ${stamped.name}`).catch(() => {});
      return next;
    });
    recordAudit('Customers', 'CUSTOMER_UPDATED', updated.name, `Updated customer profile (${updated.phone})`);
  };

  /**
   * Updates a customer's cylinder holding (went, held, empty) and optionally
   * reconciles the delta against Godown product stock + Stock Movement Ledger.
   */
  const updateCustomerWithCylinderStock = (
    updated: Customer,
    opts?: { syncToStock?: boolean; emptyReturnedNow?: number; remarks?: string }
  ) => {
    const prevCust = customers.find(c => c.id === updated.id);
    const nowIso = new Date().toISOString();
    const stamped: Customer = { ...updated, updatedAt: nowIso };
    setCustomers(prev => {
      const next = prev.map(c => c.id === stamped.id ? stamped : c);
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Update cylinder holding for ${stamped.name}`).catch(() => {});
      return next;
    });

    const syncToStock = opts?.syncToStock !== false;
    const emptyReturnedNow = Math.max(0, Number(opts?.emptyReturnedNow) || 0);
    if (!syncToStock) {
      recordAudit('Customers', 'CUSTOMER_CYLINDER_UPDATED', updated.name, 'Updated customer cylinder record (stock sync off)');
      return;
    }

    const oldHold = prevCust?.cylinderHolding || { domestic14kg: 0, commercial19kg: 0, commercial47kg: 0 };
    const newHold = stamped.cylinderHolding || { domestic14kg: 0, commercial19kg: 0, commercial47kg: 0 };

    const deltas: Array<{ weight: string; delta: number }> = [
      { weight: '19kg', delta: (Number(newHold.commercial19kg) || 0) - (Number(oldHold.commercial19kg) || 0) },
      { weight: '14.2kg', delta: (Number(newHold.domestic14kg) || 0) - (Number(oldHold.domestic14kg) || 0) },
      { weight: '47.5kg', delta: (Number(newHold.commercial47kg) || 0) - (Number(oldHold.commercial47kg) || 0) }
    ].filter(d => d.delta !== 0);

    const findCylProduct = (weight: string) =>
      products.find(p => p.trackInventory && (p.cylinderWeight === weight || p.name.toLowerCase().includes(weight.toLowerCase()))) ||
      products.find(p => p.trackInventory && p.category === 'LPG Cylinder');

    const movementStamp = nowIso.replace('T', ' ').substring(0, 16);
    const createdMovements: InventoryMovement[] = [];
    const filledAdjust = new Map<string, number>();
    const emptyAdjust = new Map<string, number>();

    deltas.forEach(({ weight, delta }) => {
      const prod = findCylProduct(weight);
      if (!prod) return;
      if (delta > 0) {
        filledAdjust.set(prod.id, (filledAdjust.get(prod.id) || 0) - delta);
        createdMovements.push({
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${weight}`,
          date: movementStamp,
          productId: prod.id,
          productName: prod.name,
          type: 'Sales Dispatch',
          quantity: delta,
          statusType: 'Filled',
          fromLocation: 'Karmdhara Main Godown',
          toLocation: `Customer (${stamped.name})`,
          referenceNo: stamped.code,
          performedBy: 'CRM Customer Stock Entry',
          remarks: opts?.remarks || `Customer cylinder entry (${weight} held updated)`
        });
      } else {
        const retQty = Math.abs(delta);
        emptyAdjust.set(prod.id, (emptyAdjust.get(prod.id) || 0) + retQty);
        createdMovements.push({
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-ret-${weight}`,
          date: movementStamp,
          productId: prod.id,
          productName: prod.name,
          type: 'Empty Return',
          quantity: retQty,
          statusType: 'Empty',
          fromLocation: `Customer (${stamped.name})`,
          toLocation: 'Karmdhara Main Godown',
          referenceNo: stamped.code,
          performedBy: 'CRM Customer Stock Entry',
          remarks: opts?.remarks || `Empty/held cylinder returned (${weight})`
        });
      }
    });

    if (emptyReturnedNow > 0) {
      const prod = findCylProduct('19kg') || findCylProduct('14.2kg');
      if (prod) {
        emptyAdjust.set(prod.id, (emptyAdjust.get(prod.id) || 0) + emptyReturnedNow);
        createdMovements.push({
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-emp`,
          date: movementStamp,
          productId: prod.id,
          productName: prod.name,
          type: 'Empty Return',
          quantity: emptyReturnedNow,
          statusType: 'Empty',
          fromLocation: `Customer (${stamped.name})`,
          toLocation: 'Karmdhara Main Godown',
          referenceNo: stamped.code,
          performedBy: 'CRM Customer Stock Entry',
          remarks: opts?.remarks || 'Empty cylinders received from customer into godown stock'
        });
      }
    }

    if (filledAdjust.size > 0 || emptyAdjust.size > 0) {
      setProducts(prev => {
        const next = prev.map(p => {
          const df = filledAdjust.get(p.id) || 0;
          const de = emptyAdjust.get(p.id) || 0;
          if (!df && !de) return p;
          return {
            ...p,
            stockFilled: Math.max(0, (Number(p.stockFilled) || 0) + df),
            stockEmpty: Math.max(0, (Number(p.stockEmpty) || 0) + de),
            updatedAt: nowIso
          };
        });
        saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
        apiClient.syncCollection('products', next, `Customer stock sync for ${stamped.name}`).catch(() => {});
        return next;
      });
    }

    if (createdMovements.length > 0) {
      setMovements(prev => {
        const next = [...createdMovements, ...prev];
        saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
        apiClient.syncCollection('movements', next, `Customer cylinder movements (${stamped.name})`).catch(() => {});
        return next;
      });
    }

    recordAudit('Customers', 'CUSTOMER_STOCK_SYNCED', stamped.name, `Synced customer cylinder holdings & empty returns to Godown stock`);
  };

  const deleteCustomer = (customerId: string) => {
    const target = customers.find(c => c.id === customerId);
    recordDeletedTombstone('customers', customerId);
    setCustomers(prev => {
      const next = prev.filter(c => c.id !== customerId);
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Delete customer ${target?.name || customerId}`).catch(() => {});
      return next;
    });
    recordAudit('Customers', 'CUSTOMER_DELETED', target?.name || customerId, 'Removed customer record');
  };

  // --- Invoice edit/delete reconciliation -----------------------------------
  // Previously updateInvoice/deleteInvoice only replaced/filtered the row:
  // stock, customer balance, auto-receipts and the movement ledger kept the
  // OLD values forever. The helpers below reverse the old invoice's effects
  // and (for edits) apply the new ones.

  const groupInvoiceLines = (inv: Invoice | null | undefined) => {
    const grouped = new Map<string, { quantity: number; empties: number }>();
    (inv && Array.isArray(inv.items) ? inv.items : []).forEach(item => {
      const g = grouped.get(item.productId) || { quantity: 0, empties: 0 };
      g.quantity += Number(item.quantity) || 0;
      g.empties += Number(item.emptyCylindersReturned) || 0;
      grouped.set(item.productId, g);
    });
    return grouped;
  };

  const reconcileInvoiceStockAndMovements = (oldInv: Invoice | null, newInv: Invoice | null) => {
    const oldGrouped = groupInvoiceLines(oldInv);
    const newGrouped = groupInvoiceLines(newInv);
    const productIds = new Set<string>([...oldGrouped.keys(), ...newGrouped.keys()]);

    if (productIds.size > 0) {
      const nowIso = new Date().toISOString();
      setProducts(prev => {
        const next = prev.map(prod => {
          if (!prod.trackInventory || !productIds.has(prod.id)) return prod;
          const oldG = oldGrouped.get(prod.id) || { quantity: 0, empties: 0 };
          const newG = newGrouped.get(prod.id) || { quantity: 0, empties: 0 };
          return {
            ...prod,
            stockFilled: Math.max(0, (Number(prod.stockFilled) || 0) + oldG.quantity - newG.quantity),
            stockEmpty: Math.max(0, (Number(prod.stockEmpty) || 0) - oldG.empties + newG.empties),
            updatedAt: nowIso
          };
        });
        saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
        apiClient.syncCollection('products', next, `Stock reconciliation for ${(oldInv || newInv)?.invoiceNumber}`).catch(() => {});
        return next;
      });
    }

    // Movement ledger: drop this invoice's auto movements, then re-log the
    // new lines (edits) so the ledger always matches the live invoice.
    const stamp = new Date().toISOString().replace('T', ' ').substring(0, 16);
    const freshMovements: InventoryMovement[] = [];
    if (newInv) {
      products.forEach(prod => {
        const g = newGrouped.get(prod.id);
        if (!g || !prod.trackInventory) return;
        freshMovements.push({
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${prod.id}`,
          date: stamp,
          productId: prod.id,
          productName: prod.name,
          type: 'Sales Dispatch',
          quantity: g.quantity,
          statusType: 'Filled',
          fromLocation: 'Karmdhara Main Godown',
          toLocation: `Customer (${newInv.customerName})`,
          referenceNo: newInv.invoiceNumber,
          performedBy: newInv.createdBy,
          remarks: 'Automated dispatch on invoice generation'
        });
        if (g.empties > 0) {
          freshMovements.push({
            id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-emp-${prod.id}`,
            date: stamp,
            productId: prod.id,
            productName: prod.name,
            type: 'Empty Return',
            quantity: g.empties,
            statusType: 'Empty',
            fromLocation: `Customer (${newInv.customerName})`,
            toLocation: 'Karmdhara Main Godown',
            referenceNo: newInv.invoiceNumber,
            performedBy: newInv.createdBy,
            remarks: 'Sound empty cylinders received back'
          });
        }
      });
    }
    setMovements(prev => {
      const kept = oldInv
        ? prev.filter(m => !(m.referenceNo === oldInv.invoiceNumber && (m.type === 'Sales Dispatch' || m.type === 'Empty Return')))
        : prev;
      const next = [...freshMovements, ...kept];
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
      apiClient.syncCollection('movements', next, `Movement ledger reconciliation for ${(oldInv || newInv)?.invoiceNumber}`).catch(() => {});
      return next;
    });
  };

  const reconcileInvoiceBalance = (oldInv: Invoice | null, newInv: Invoice | null) => {
    const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    const oldDue = oldInv && oldInv.status !== 'Draft' ? r2(oldInv.amountDue) : 0;
    const newDue = newInv && newInv.status !== 'Draft' ? r2(newInv.amountDue) : 0;
    if (!oldDue && !newDue) return;
    const nowIso = new Date().toISOString();
    setCustomers(prev => {
      const next = prev.map(c => {
        let balance = Number(c.outstandingBalance) || 0;
        let changed = false;
        if (oldInv && oldDue && c.id === oldInv.customerId) { balance = Math.max(0, r2(balance - oldDue)); changed = true; }
        if (newInv && newDue && c.id === newInv.customerId) { balance = r2(balance + newDue); changed = true; }
        return changed ? { ...c, outstandingBalance: balance, updatedAt: nowIso } : c;
      });
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Balance reconciliation for ${(oldInv || newInv)?.invoiceNumber}`).catch(() => {});
      return next;
    });
  };

  // Keep the auto-generated "Direct Billing" receipt in step with edits:
  // replace it with one matching (newInv.amountPaid - manualReceiptsPaid),
  // leaving manual payment receipts untouched.
  const reconcileInvoiceAutoReceipt = (oldInv: Invoice, newInv: Invoice | null) => {
    const nowIso = new Date().toISOString();
    setReceipts(prev => {
      const isAutoReceipt = (r: PaymentReceipt) =>
        r.invoiceNumber === oldInv.invoiceNumber &&
        (Boolean(r.isAutoBilling) || r.referenceNo === 'Direct Billing' || (!!oldInv.paymentReference && r.referenceNo === oldInv.paymentReference));
      const manualPaid = prev
        .filter(r => !isAutoReceipt(r) && (r.invoiceId === oldInv.id || r.invoiceNumber === oldInv.invoiceNumber))
        .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
      let next = prev.filter(r => !isAutoReceipt(r));
      const totalPaid = newInv ? (Number(newInv.amountPaid) || 0) : 0;
      const autoTarget = Math.max(0, Math.round((totalPaid - manualPaid) * 100) / 100);
      if (newInv && autoTarget > 0) {
        const rec: PaymentReceipt = {
          id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          receiptNumber: nextSequentialCode(next.map(r => r.receiptNumber), n => `REC-${String(n).padStart(4, '0')}`, 82),
          date: newInv.date,
          customerId: newInv.customerId,
          customerName: newInv.customerName,
          amount: autoTarget,
          paymentMode: newInv.paymentMode === 'Credit' ? 'Cash' : newInv.paymentMode,
          referenceNo: newInv.paymentReference || 'Direct Billing',
          invoiceId: newInv.id,
          invoiceNumber: newInv.invoiceNumber,
          receivedBy: newInv.createdBy,
          isAutoBilling: true,
          updatedAt: nowIso
        };
        next = [rec, ...next];
      }
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Auto-receipt reconciliation for ${oldInv.invoiceNumber}`).catch(() => {});
      return next;
    });
  };

  const updateInvoice = (updated: Invoice) => {
    const nowIso = new Date().toISOString();
    const stamped = { ...updated, updatedAt: nowIso };
    const old = invoices.find(i => i.id === stamped.id) || null;
    setInvoices(prev => {
      const next = prev.map(i => i.id === stamped.id ? stamped : i);
      saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
      apiClient.syncCollection('invoices', next, `Update invoice ${stamped.invoiceNumber}`).catch(() => {});
      return next;
    });
    if (old) {
      const effectiveOld = old.status === 'Cancelled' ? null : old;
      const effectiveNew = stamped.status === 'Cancelled' ? null : stamped;
      if (effectiveOld || effectiveNew) {
        reconcileInvoiceStockAndMovements(effectiveOld, effectiveNew);
        reconcileInvoiceBalance(effectiveOld, effectiveNew);
      }
      reconcileInvoiceAutoReceipt(old, effectiveNew);
    }
    if (stamped.status === 'Cancelled') {
      setBookings(prev => {
        if (!prev.some(b => b.convertedToInvoiceId === stamped.id)) return prev;
        const next = prev.map(b =>
          b.convertedToInvoiceId === stamped.id
            ? { ...b, convertedToInvoiceId: undefined, status: b.status === 'Confirmed' ? 'New' : b.status, updatedAt: nowIso }
            : b
        );
        saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
        apiClient.syncCollection('bookings', next, `Unlink cancelled invoice ${stamped.invoiceNumber}`).catch(() => {});
        return next;
      });
    }
    recordAudit('Billing', 'INVOICE_UPDATED', stamped.invoiceNumber, `Edited invoice total ₹${(Number(stamped.grandTotal) || 0).toFixed(2)}`);
  };

  const deleteInvoice = (invoiceId: string) => {
    const nowIso = new Date().toISOString();
    const target = invoices.find(i => i.id === invoiceId) || null;
    recordDeletedTombstone('invoices', invoiceId);
    // Release the DB number claim so the freed number is reusable everywhere (gapless).
    if (target?.invoiceNumber) supabaseRestService.releaseInvoiceNumber(target.invoiceNumber).catch(() => {});
    setInvoices(prev => {
      const next = prev.filter(i => i.id !== invoiceId);
      saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
      apiClient.syncCollection('invoices', next, `Delete invoice ${target?.invoiceNumber || invoiceId}`).catch(() => {});
      return next;
    });
    if (target) {
      if (target.status !== 'Cancelled') {
        reconcileInvoiceStockAndMovements(target, null);
        reconcileInvoiceBalance(target, null);
      }
      reconcileInvoiceAutoReceipt(target, null);
    }
    setBookings(prev => {
      if (!prev.some(b => b.convertedToInvoiceId === invoiceId)) return prev;
      const next = prev.map(b =>
        b.convertedToInvoiceId === invoiceId
          ? { ...b, convertedToInvoiceId: undefined, status: b.status === 'Confirmed' ? 'New' : b.status, updatedAt: nowIso }
          : b
      );
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Unlink deleted invoice ${target?.invoiceNumber || invoiceId}`).catch(() => {});
      return next;
    });
    recordAudit('Billing', 'INVOICE_DELETED', target?.invoiceNumber || invoiceId, 'Deleted GST invoice');
  };

  const addProduct = (product: Product) => {
    setProducts(prev => {
      const next = [product, ...prev];
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Add product ${product.name}`).catch(() => {});
      return next;
    });
    recordAudit('Inventory', 'PRODUCT_ADDED', product.name, `Added ${product.category} (${product.sku})`);
  };

  const updateProduct = (updated: Product) => {
    const stamped = { ...updated, updatedAt: new Date().toISOString() };
    setProducts(prev => {
      const next = prev.map(p => p.id === stamped.id ? stamped : p);
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Update product ${stamped.name}`).catch(() => {});
      return next;
    });
    recordAudit('Inventory', 'PRODUCT_UPDATED', updated.name, `Updated rate ₹${updated.sellingPrice}`);
  };

  const deleteProduct = (productId: string) => {
    const target = products.find(p => p.id === productId);
    recordDeletedTombstone('products', productId);
    setProducts(prev => {
      const next = prev.filter(p => p.id !== productId);
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Delete product ${target?.name || productId}`).catch(() => {});
      return next;
    });
    recordAudit('Inventory', 'PRODUCT_DELETED', target?.name || productId, 'Deleted product SKU');
  };

  /** Applies a signed bucket delta map to one product (clamped at 0). */
  const applyMovementEffect = (productId: string, effect: Partial<Record<StockBucketKey, number>>, msg: string) => {
    if (!Object.keys(effect).length) return;
    const nowIso = new Date().toISOString();
    setProducts(prev => {
      const next = prev.map(p => {
        if (p.id !== productId) return p;
        const updated: Product = { ...p, updatedAt: nowIso };
        (Object.keys(effect) as StockBucketKey[]).forEach(bucket => {
          updated[bucket] = Math.max(0, (Number(updated[bucket]) || 0) + (effect[bucket] || 0));
        });
        return updated;
      });
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, msg).catch(() => {});
      return next;
    });
  };

  /** Manual stock entry (Inventory -> New Entry): records actual clamped movement + applies stock effect. */
  const addMovement = (movement: InventoryMovement) => {
    const rawEffect = movementStockEffect(movement);
    const prod = products.find(p => p.id === movement.productId);
    const bucket = bucketKeyFor(movement.statusType);
    const rawDelta = rawEffect[bucket] || 0;
    let clampedMovement = movement;
    if (prod && rawDelta < 0) {
      const currentVal = Number(prod[bucket]) || 0;
      const actualDelta = -Math.min(currentVal, Math.abs(rawDelta));
      clampedMovement = {
        ...movement,
        quantity: Math.abs(actualDelta),
        ...(typeof movement.stockDelta === 'number' ? { stockDelta: actualDelta } : {})
      };
    }
    setMovements(prev => {
      const next = [clampedMovement, ...prev];
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
      apiClient.syncCollection('movements', next, `Stock entry ${clampedMovement.type} ${clampedMovement.productName}`).catch(() => {});
      return next;
    });
    applyMovementEffect(clampedMovement.productId, movementStockEffect(clampedMovement), `Stock entry effect for ${clampedMovement.productName}`);
    recordAudit('Inventory', 'STOCK_ENTRY', clampedMovement.productName, `${clampedMovement.type} · ${clampedMovement.quantity} Nos ${clampedMovement.statusType}`);
  };

  /**
   * Edit a ledger movement (quantity / bottle type / type / locations / remarks).
   * Preserves legacy un-reconcilable Adjustment rows when quantity/bucket are unchanged
   * so remark edits never conjure phantom stock.
   */
  const updateMovement = (input: InventoryMovement) => {
    const old = movements.find(m => m.id === input.id);
    if (!old) return;
    const updated: InventoryMovement = { ...input };
    const isLegacyAdjustment = old.type === 'Adjustment' && typeof old.stockDelta !== 'number';
    if (updated.type === 'Adjustment') {
      if (isLegacyAdjustment && updated.quantity === old.quantity && updated.statusType === old.statusType) {
        updated.stockDelta = undefined;
      } else {
        const sign = typeof updated.stockDelta === 'number' && updated.stockDelta < 0 ? -1 : 1;
        updated.stockDelta = sign * Math.abs(Number(updated.quantity) || 0);
      }
    } else {
      updated.stockDelta = undefined;
    }
    setMovements(prev => {
      const next = prev.map(m => (m.id === updated.id ? updated : m));
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
      apiClient.syncCollection('movements', next, `Edit stock movement ${updated.productName}`).catch(() => {});
      return next;
    });
    const oldEffect = movementStockEffect(old);
    const newEffect = movementStockEffect(updated);
    const combined: Partial<Record<StockBucketKey, number>> = {};
    (Object.keys(oldEffect) as StockBucketKey[]).forEach(b => { combined[b] = (combined[b] || 0) - (oldEffect[b] || 0); });
    (Object.keys(newEffect) as StockBucketKey[]).forEach(b => { combined[b] = (combined[b] || 0) + (newEffect[b] || 0); });
    applyMovementEffect(updated.productId, combined, `Stock reconciliation for edited movement ${updated.productName}`);
    recordAudit('Inventory', 'STOCK_MOVEMENT_EDITED', updated.productName, `${updated.type} · ${updated.quantity} Nos ${updated.statusType} (was ${old.quantity} Nos ${old.statusType})`);
  };

  const deleteMovement = (movementId: string) => {
    const target = movements.find(m => m.id === movementId);
    recordDeletedTombstone('movements', movementId);
    setMovements(prev => {
      const next = prev.filter(m => m.id !== movementId);
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
      apiClient.syncCollection('movements', next, `Delete stock movement ${movementId}`).catch(() => {});
      return next;
    });
    // Reverse the movement's recorded stock effect so the ledger delete
    // cannot leave phantom stock. (Legacy Adjustment rows carry no
    // reconcilable effect — row-only removal, as before.)
    if (target) {
      const effect = movementStockEffect(target);
      const reversed: Partial<Record<StockBucketKey, number>> = {};
      (Object.keys(effect) as StockBucketKey[]).forEach(b => { reversed[b] = -(effect[b] || 0); });
      applyMovementEffect(target.productId, reversed, `Stock reversal on movement delete ${movementId}`);
    }
  };

  // --- Purchases (incoming stock) -------------------------------------------
  // Stock effects go through addMovement so every purchase quantity lands in
  // the movement ledger: filled received (+) and empties returned to the
  // supplier (−). Edits/deletes/cancels reconcile via corrective Adjustment
  // movements carrying signed stockDelta.
  const purchaseStockMovements = (p: PurchaseBill, sign: 1 | -1): InventoryMovement[] => {
    if (p.status === 'Cancelled') return [];
    const stamp = new Date().toISOString().replace('T', ' ').substring(0, 16);
    const out: InventoryMovement[] = [];
    (Array.isArray(p.items) ? p.items : []).forEach((item, idx) => {
      const filled = Math.abs(Number(item.quantityFilled) || 0);
      const empties = Math.abs(Number(item.emptyReturnedQty) || 0);
      if (filled > 0) {
        out.push({
          id: `mov-pur-${Date.now()}-${idx}-f-${Math.random().toString(36).slice(2, 6)}`,
          date: stamp, productId: item.productId, productName: item.productName,
          type: 'Adjustment', quantity: filled, stockDelta: sign * filled, statusType: 'Filled',
          fromLocation: p.supplierName || 'Plant / Supplier', toLocation: 'Karmdhara Main Godown',
          referenceNo: p.purchaseNumber, performedBy: p.createdBy,
          remarks: `Purchase ${p.purchaseNumber} · filled received`
        });
      }
      if (empties > 0) {
        out.push({
          id: `mov-pur-${Date.now()}-${idx}-e-${Math.random().toString(36).slice(2, 6)}`,
          date: stamp, productId: item.productId, productName: item.productName,
          type: 'Adjustment', quantity: empties, stockDelta: -sign * empties, statusType: 'Empty',
          fromLocation: 'Karmdhara Main Godown', toLocation: p.supplierName || 'Plant / Supplier',
          referenceNo: p.purchaseNumber, performedBy: p.createdBy,
          remarks: `Purchase ${p.purchaseNumber} · empties returned to supplier`
        });
      }
    });
    return out;
  };

  const applyPurchaseStockEffects = (
    oldP: PurchaseBill | null,
    newP: PurchaseBill | null,
    actionLabel: string,
    movOpts?: { reverseSuffix?: string; reverseRemark?: string }
  ) => {
    const deltas = new Map<string, { filled: number; empty: number }>();
    const addSide = (p: PurchaseBill | null, sign: 1 | -1) => {
      if (!p || p.status === 'Cancelled') return;
      (Array.isArray(p.items) ? p.items : []).forEach(it => {
        if (!it.productId) return;
        const cur = deltas.get(it.productId) || { filled: 0, empty: 0 };
        cur.filled += sign * Math.abs(Number(it.quantityFilled) || 0);
        cur.empty += -sign * Math.abs(Number(it.emptyReturnedQty) || 0);
        deltas.set(it.productId, cur);
      });
    };
    addSide(oldP, -1);
    addSide(newP, 1);

    if (deltas.size > 0) {
      const nowIso = new Date().toISOString();
      setProducts(prev => {
        const next = prev.map(prod => {
          const d = deltas.get(prod.id);
          if (!d) return prod;
          return {
            ...prod,
            stockFilled: Math.max(0, (Number(prod.stockFilled) || 0) + d.filled),
            stockEmpty: Math.max(0, (Number(prod.stockEmpty) || 0) + d.empty),
            updatedAt: nowIso
          };
        });
        saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
        apiClient.syncCollection('products', next, `Purchase stock update (${actionLabel})`).catch(() => {});
        return next;
      });
    }

    const revMovs = oldP
      ? purchaseStockMovements(oldP, -1).map(m => ({
          ...m,
          id: `${m.id}${movOpts?.reverseSuffix || '-rev'}`,
          remarks: `${m.remarks}${movOpts?.reverseRemark || ' (reversal)'}`
        }))
      : [];
    const newMovs = newP ? purchaseStockMovements(newP, 1) : [];
    const batch = [...newMovs, ...revMovs];
    if (batch.length > 0) {
      setMovements(prev => {
        const next = [...batch, ...prev];
        saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
        apiClient.syncCollection('movements', next, `Purchase movements (${actionLabel})`).catch(() => {});
        return next;
      });
    }
  };

  const addPurchase = (p: PurchaseBill) => {
    const nowIso = new Date().toISOString();
    const currentPurchases = getStored<PurchaseBill[]>(STORAGE_KEYS.PURCHASES, purchases);
    const activeNums = currentPurchases.filter(x => x.status !== 'Cancelled').map(x => x.purchaseNumber);
    const savedPurchase: PurchaseBill = {
      ...p,
      purchaseNumber: activeNums.includes(p.purchaseNumber)
        ? getNextAvailableInvoiceNumber(activeNums, { prefix: 'PUR/2026-27/' })
        : p.purchaseNumber,
      updatedAt: nowIso
    };
    setPurchases(prev => {
      if (prev.some(x => x.id === savedPurchase.id)) return prev;
      const next = [savedPurchase, ...prev];
      saveAndBroadcast(STORAGE_KEYS.PURCHASES, next);
      apiClient.syncCollection('purchases', next, `Purchase bill ${savedPurchase.purchaseNumber}`).catch(() => {});
      return next;
    });
    applyPurchaseStockEffects(null, savedPurchase, savedPurchase.purchaseNumber);
    recordAudit('Purchases', 'PURCHASE_CREATED', savedPurchase.purchaseNumber, `${savedPurchase.supplierName} · ₹${(Number(savedPurchase.grandTotal) || 0).toFixed(2)}`);
  };

  const updatePurchase = (updated: PurchaseBill) => {
    const old = purchases.find(x => x.id === updated.id);
    if (!old) return;
    const stamped: PurchaseBill = { ...updated, updatedAt: new Date().toISOString() };
    setPurchases(prev => {
      const next = prev.map(x => (x.id === stamped.id ? stamped : x));
      saveAndBroadcast(STORAGE_KEYS.PURCHASES, next);
      apiClient.syncCollection('purchases', next, `Update purchase ${stamped.purchaseNumber}`).catch(() => {});
      return next;
    });
    const qtySignature = (p: PurchaseBill) => (Array.isArray(p.items) ? p.items : [])
      .map(it => `${it.productId}:${Number(it.quantityFilled) || 0}/${Number(it.emptyReturnedQty) || 0}`)
      .sort().join('|');
    if (qtySignature(old) !== qtySignature(stamped) || old.status !== stamped.status) {
      applyPurchaseStockEffects(old, stamped, stamped.purchaseNumber);
    }
    recordAudit('Purchases', 'PURCHASE_UPDATED', stamped.purchaseNumber, `${stamped.supplierName} · ₹${(Number(stamped.grandTotal) || 0).toFixed(2)}`);
  };

  const deletePurchase = (purchaseId: string) => {
    const target = purchases.find(x => x.id === purchaseId);
    if (!target) return;
    recordDeletedTombstone('purchases', purchaseId);
    if (target.purchaseNumber) supabaseRestService.releaseInvoiceNumber(target.purchaseNumber).catch(() => {});
    setPurchases(prev => {
      const next = prev.filter(x => x.id !== purchaseId);
      saveAndBroadcast(STORAGE_KEYS.PURCHASES, next);
      apiClient.syncCollection('purchases', next, `Delete purchase ${target.purchaseNumber}`).catch(() => {});
      return next;
    });
    applyPurchaseStockEffects(target, null, target.purchaseNumber, { reverseSuffix: '-del', reverseRemark: ' (reversal on delete)' });
    recordAudit('Purchases', 'PURCHASE_DELETED', target.purchaseNumber, 'Removed purchase bill (stock reversed)');
  };

  // --- Receipt edit/delete reconciliation ------------------------------------
  // addPaymentReceipt() moves money (customer balance, linked invoice paid
  // amount) and empties (godown stock + movement). Editing/deleting a
  // receipt must reverse the old effects and apply the new ones — previously
  // it only replaced/filtered the receipt row.
  // Auto-receipts created at billing time ("Direct Billing") never went
  // through addPaymentReceipt(), so their paid amount was never deducted
  // from the customer balance; reversing that would corrupt the balance.
  const isAutoBillingReceipt = (r: PaymentReceipt) =>
    Boolean(r.isAutoBilling) || r.referenceNo === 'Direct Billing';

  const reconcileReceiptCustomerBalance = (oldRec: PaymentReceipt | null, newRec: PaymentReceipt | null) => {
    const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    const nowIso = new Date().toISOString();
    const oldAmt = oldRec ? r2(oldRec.amount) : 0;
    const newAmt = newRec ? r2(newRec.amount) : 0;
    if (!oldAmt && !newAmt) return;
    setCustomers(prev => {
      const next = prev.map(c => {
        let balance = Number(c.outstandingBalance) || 0;
        let changed = false;
        if (oldRec && oldAmt && c.id === oldRec.customerId) { balance = r2(balance + oldAmt); changed = true; }
        if (newRec && newAmt && c.id === newRec.customerId) { balance = Math.max(0, r2(balance - newAmt)); changed = true; }
        return changed ? { ...c, outstandingBalance: balance, updatedAt: nowIso } : c;
      });
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Receipt balance reconciliation ${(oldRec || newRec)?.receiptNumber}`).catch(() => {});
      return next;
    });
  };

  const reconcileReceiptLinkedInvoice = (oldRec: PaymentReceipt | null, newRec: PaymentReceipt | null) => {
    const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    // When a receipt is moved to a different customer, PaymentsView clears the
    // invoice link. Do NOT fall back to the old customer's invoice in that case
    // or the delta corrupts the previous customer's ledger. Same-customer edits
    // (and deletes, where newRec is null) keep the normal fallback behaviour.
    const customerChanged = !!oldRec && !!newRec && (
      (!!oldRec.customerId && !!newRec.customerId && oldRec.customerId !== newRec.customerId) ||
      (!!oldRec.customerName && !!newRec.customerName && oldRec.customerName !== newRec.customerName)
    );
    const matchId = customerChanged ? newRec?.invoiceId : (newRec?.invoiceId || oldRec?.invoiceId);
    const matchNumber = customerChanged ? newRec?.invoiceNumber : (newRec?.invoiceNumber || oldRec?.invoiceNumber);
    if (!matchId && !matchNumber) return;
    const delta = r2((newRec ? (Number(newRec.amount) || 0) : 0) - (oldRec ? (Number(oldRec.amount) || 0) : 0));
    if (!delta) return;
    const nowIso = new Date().toISOString();
    setInvoices(prev => {
      const next = prev.map(inv => {
        const matches = matchId ? inv.id === matchId : inv.invoiceNumber === matchNumber;
        if (!matches) return inv;
        const newPaid = Math.max(0, r2((Number(inv.amountPaid) || 0) + delta));
        const newDue = Math.max(0, r2((Number(inv.grandTotal) || 0) - newPaid));
        const newStatus: Invoice['status'] = inv.status === 'Cancelled' || inv.status === 'Draft'
          ? inv.status
          : newPaid <= 0 ? 'Unpaid' : newDue <= 0 ? 'Paid' : 'Partially Paid';
        const paymentStatus: Invoice['paymentStatus'] = newDue <= 0 ? 'PAID' : (newPaid > 0 ? 'PARTIAL' : 'UNPAID');
        return {
          ...inv,
          amountPaid: newPaid,
          amountDue: newDue,
          status: newStatus,
          paymentStatus,
          paymentDate: newPaid > 0 ? (newRec?.date || inv.paymentDate || inv.date) : undefined,
          updatedAt: nowIso
        };
      });
      saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
      apiClient.syncCollection('invoices', next, `Linked invoice reconciliation ${(oldRec || newRec)?.receiptNumber}`).catch(() => {});
      return next;
    });
  };

  const reconcileReceiptEmpties = (oldRec: PaymentReceipt | null, newRec: PaymentReceipt | null) => {
    const oldEmp = oldRec ? (Number(oldRec.emptyCylindersReturned) || 0) : 0;
    const newEmp = newRec ? (Number(newRec.emptyCylindersReturned) || 0) : 0;
    if (!oldEmp && !newEmp) return;
    const fallbackProdId = products.find(p => p.category === 'LPG Cylinder')?.id;
    const oldProdId = oldRec?.cylinderProductId || fallbackProdId;
    const newProdId = newRec?.cylinderProductId || fallbackProdId;

    if (oldProdId || newProdId) {
      const nowIso = new Date().toISOString();
      setProducts(prev => {
        const next = prev.map(p => {
          let stockEmpty = Number(p.stockEmpty) || 0;
          let changed = false;
          if (oldProdId && p.id === oldProdId) { stockEmpty = Math.max(0, stockEmpty - oldEmp); changed = true; }
          if (newProdId && p.id === newProdId) { stockEmpty = stockEmpty + newEmp; changed = true; }
          return changed ? { ...p, stockEmpty, updatedAt: nowIso } : p;
        });
        saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
        apiClient.syncCollection('products', next, `Empty-stock reconciliation ${(oldRec || newRec)?.receiptNumber}`).catch(() => {});
        return next;
      });
    }

    const stamp = new Date().toISOString().replace('T', ' ').substring(0, 16);
    setMovements(prev => {
      let next = oldRec
        ? prev.filter(m => !(m.referenceNo === oldRec.receiptNumber && m.type === 'Empty Return'))
        : prev;
      if (newRec && newEmp > 0 && newProdId) {
        const prod = products.find(p => p.id === newProdId);
        next = [{
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-pay-emp`,
          date: stamp,
          productId: newProdId,
          productName: prod?.name || newRec.cylinderProductName || 'LPG Cylinder',
          type: 'Empty Return',
          quantity: newEmp,
          statusType: 'Empty',
          fromLocation: `Customer (${newRec.customerName})`,
          toLocation: 'Karmdhara Main Godown',
          referenceNo: newRec.receiptNumber,
          performedBy: newRec.receivedBy,
          remarks: `Empty bottles collected at payment (${newRec.paymentMode})`
        }, ...next];
      }
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
      apiClient.syncCollection('movements', next, `Empty movement reconciliation ${(oldRec || newRec)?.receiptNumber}`).catch(() => {});
      return next;
    });
  };

  const reconcileReceipt = (oldRec: PaymentReceipt | null, newRec: PaymentReceipt | null) => {
    reconcileReceiptCustomerBalance(oldRec, newRec);
    reconcileReceiptLinkedInvoice(oldRec, newRec);
    reconcileReceiptEmpties(oldRec, newRec);
  };

  const updatePaymentReceipt = (updated: PaymentReceipt) => {
    const old = receipts.find(r => r.id === updated.id) || null;
    const stamped = { ...updated, updatedAt: new Date().toISOString() };
    setReceipts(prev => {
      const next = prev.map(r => r.id === stamped.id ? stamped : r);
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Update receipt ${stamped.receiptNumber}`).catch(() => {});
      return next;
    });
    if (old) reconcileReceipt(old, stamped);
    recordAudit('Payments', 'RECEIPT_UPDATED', stamped.receiptNumber, `Updated receipt ₹${stamped.amount} (${stamped.paymentMode})`);
  };

  const deletePaymentReceipt = (receiptId: string) => {
    const target = receipts.find(r => r.id === receiptId) || null;
    recordDeletedTombstone('receipts', receiptId);
    setReceipts(prev => {
      const next = prev.filter(r => r.id !== receiptId);
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Delete receipt ${target?.receiptNumber || receiptId}`).catch(() => {});
      return next;
    });
    if (target) reconcileReceipt(target, null);
    recordAudit('Payments', 'RECEIPT_DELETED', target?.receiptNumber || receiptId, 'Deleted payment receipt');
  };

  const adjustStock = (productId: string, deltaFilled: number, deltaEmpty: number, deltaDamaged: number, remarks: string) => {
    const prod = products.find(p => p.id === productId);
    const actualFilled = prod ? Math.max(0, prod.stockFilled + deltaFilled) - prod.stockFilled : deltaFilled;
    const actualEmpty = prod ? Math.max(0, prod.stockEmpty + deltaEmpty) - prod.stockEmpty : deltaEmpty;
    const actualDamaged = prod ? Math.max(0, prod.stockDamaged + deltaDamaged) - prod.stockDamaged : deltaDamaged;

    let prodName = prod?.name || '';
    const nowIso = new Date().toISOString();
    setProducts(prev => {
      const next = prev.map(p => {
        if (p.id === productId) {
          prodName = p.name;
          return {
            ...p,
            stockFilled: Math.max(0, p.stockFilled + deltaFilled),
            stockEmpty: Math.max(0, p.stockEmpty + deltaEmpty),
            stockDamaged: Math.max(0, p.stockDamaged + deltaDamaged),
            updatedAt: nowIso
          };
        }
        return p;
      });
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Adjust stock for ${prodName || productId}`).catch(() => {});
      return next;
    });

    if (prod) {
      const bucketDeltas: Array<{ delta: number; statusType: InventoryMovement['statusType'] }> = [
        { delta: actualFilled, statusType: 'Filled' as const },
        { delta: actualEmpty, statusType: 'Empty' as const },
        { delta: actualDamaged, statusType: 'Damaged' as const }
      ].filter(b => b.delta !== 0);
      if (bucketDeltas.length > 0) {
        const stamp = new Date().toISOString().replace('T', ' ').substring(0, 16);
        const newMovements: InventoryMovement[] = bucketDeltas.map((b, idx) => ({
          id: `mov-${Date.now()}-${idx}-${b.statusType}`,
          date: stamp,
          productId,
          productName: prod.name,
          type: 'Adjustment',
          quantity: Math.abs(b.delta),
          stockDelta: b.delta,
          statusType: b.statusType,
          fromLocation: 'Godown Stock',
          toLocation: 'Godown Stock',
          performedBy: 'Godown Manager',
          remarks: remarks || 'Stock physical audit & verification'
        }));
        setMovements(prev => {
          const next = [...newMovements, ...prev];
          saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
          apiClient.syncCollection('movements', next, `Stock audit movement for ${prod.name}`).catch(() => {});
          return next;
        });
      }
      recordAudit('Inventory', 'STOCK_ADJUSTED', prod.name, remarks || 'Manual stock adjustment');
    }
  };

  /** Atomically updates product metadata AND applies manual physical stock deltas in one state update. */
  const updateProductWithStock = (
    updated: Product,
    deltaFilled: number,
    deltaEmpty: number,
    deltaDamaged: number,
    remarks: string
  ) => {
    const nowIso = new Date().toISOString();
    const baseProducts = getStored<Product[]>(STORAGE_KEYS.PRODUCTS, products);
    const existing = baseProducts.find(p => p.id === updated.id);
    const actualFilled = existing ? Math.max(0, existing.stockFilled + deltaFilled) - existing.stockFilled : deltaFilled;
    const actualEmpty = existing ? Math.max(0, existing.stockEmpty + deltaEmpty) - existing.stockEmpty : deltaEmpty;
    const actualDamaged = existing ? Math.max(0, existing.stockDamaged + deltaDamaged) - existing.stockDamaged : deltaDamaged;

    setProducts(prev => {
      const next = prev.map(p => {
        if (p.id !== updated.id) return p;
        return {
          ...updated,
          stockFilled: Math.max(0, p.stockFilled + deltaFilled),
          stockEmpty: Math.max(0, p.stockEmpty + deltaEmpty),
          stockDamaged: Math.max(0, p.stockDamaged + deltaDamaged),
          updatedAt: nowIso
        };
      });
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Update product & stock ${updated.name}`).catch(() => {});
      return next;
    });

    const bucketDeltas: Array<{ delta: number; statusType: InventoryMovement['statusType'] }> = [
      { delta: actualFilled, statusType: 'Filled' as const },
      { delta: actualEmpty, statusType: 'Empty' as const },
      { delta: actualDamaged, statusType: 'Damaged' as const }
    ].filter(b => b.delta !== 0);

    if (bucketDeltas.length > 0) {
      const stamp = nowIso.replace('T', ' ').substring(0, 16);
      const newMovements: InventoryMovement[] = bucketDeltas.map((b, idx) => ({
        id: `mov-${Date.now()}-${idx}-${b.statusType}`,
        date: stamp,
        productId: updated.id,
        productName: updated.name,
        type: 'Adjustment',
        quantity: Math.abs(b.delta),
        stockDelta: b.delta,
        statusType: b.statusType,
        fromLocation: 'Godown Stock',
        toLocation: 'Godown Stock',
        performedBy: 'Godown Manager',
        remarks: remarks || 'Stock physical audit & verification'
      }));
      setMovements(prev => {
        const next = [...newMovements, ...prev];
        saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
        apiClient.syncCollection('movements', next, `Stock audit movement for ${updated.name}`).catch(() => {});
        return next;
      });
    }
    recordAudit('Inventory', 'PRODUCT_UPDATED', updated.name, `Updated rate ₹${updated.sellingPrice}${bucketDeltas.length ? ` · ${remarks || 'stock adjusted'}` : ''}`);
  };

  const addBooking = (b: Booking): Promise<boolean> => {
    let bookingToStore = b;
    if (
      (b.customerId || '').startsWith('walkin-') ||
      (b.customerId || '').startsWith('cust-walkin-') ||
      !customers.some((c) => c.id === b.customerId)
    ) {
      const nameKey = (b.customerName || '').trim().toLowerCase();
      const existing = customers.find((c) => (c.name || '').trim().toLowerCase() === nameKey);
      if (existing) {
        bookingToStore = { ...b, customerId: existing.id };
      } else {
        const created: Customer = {
          id: `cust-${Date.now()}`,
          code: nextSequentialCode(customers.map((c) => c.code), (n) => `MAE-C-${String(n).padStart(3, '0')}`, 100),
          name: b.customerName || b.hotelName || 'Walk-in Customer',
          phone: b.customerPhone || '',
          category: 'Walk-in',
          address: b.customerAddress || b.hotelName || '',
          city: 'Anjar',
          state: 'Gujarat',
          stateCode: '24',
          pincode: '370110',
          cylinderHolding: { domestic14kg: 0, commercial19kg: 0, commercial47kg: 0 },
          securityDeposit: 0,
          creditLimit: 30000,
          creditDays: 15,
          outstandingBalance: 0,
          status: 'Active',
          createdAt: new Date().toISOString().replace('T', ' ').slice(0, 10)
        };
        bookingToStore = { ...b, customerId: created.id };
        setCustomers((prev) => {
          const next = [created, ...prev];
          saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
          apiClient.syncCollection('customers', next, `Add customer ${created.name} (from Sales App booking ${b.bookingNumber})`).catch(() => {});
          return next;
        });
      }
    }
    const currentBookings = mergeArrayById(getStored<Booking[]>(STORAGE_KEYS.BOOKINGS, bookings), bookings);
    const next = [bookingToStore, ...currentBookings.filter(x => x.id !== bookingToStore.id)];
    saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
    setBookings(next);
    // Mirror to both the sync collection and the relational bookings table, and
    // return the upload result so the Salesman APK can confirm real cloud save.
    const uploadPromise = apiClient
      .syncCollection('bookings', next, `New booking ${bookingToStore.bookingNumber}`)
      .then(r => r.ok && r.target !== 'local_cache');
    supabaseRestService.pushBookingRow(bookingToStore).catch(() => {});
    recordAudit('Bookings', 'BOOKING_CREATED', bookingToStore.bookingNumber, `${bookingToStore.customerName} (${bookingToStore.quantity}x ${bookingToStore.productName})`);
    uploadMicroJson('orders', bookingToStore.id, bookingToStore).catch(() => {});
    return uploadPromise;
  };

  const updateBookingStatus = (id: string, status: Booking['status']) => {
    const target = bookings.find(b => b.id === id);
    const nowIso = new Date().toISOString();
    setBookings(prev => {
      const next = prev.map(b => b.id === id ? { ...b, status, updatedAt: nowIso } : b);
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Booking ${id} -> ${status}`).catch(() => {});
      return next;
    });
    if (target && status === 'Confirmed') {
      uploadMicroJson('orders', target.id, { ...target, status }).catch(() => {});
      recordAudit('Bookings', 'BOOKING_CONFIRMED', target.bookingNumber, `Order confirmed for ${target.customerName}`);
    }
  };

  const updateBooking = (updated: Booking) => {
    const stamped = { ...updated, updatedAt: new Date().toISOString() };
    setBookings(prev => {
      const next = prev.map(b => b.id === stamped.id ? stamped : b);
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Update booking ${stamped.bookingNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Bookings', 'BOOKING_UPDATED', stamped.bookingNumber, `Updated booking (${stamped.customerName})`);
  };

  const deleteBooking = (bookingId: string) => {
    const nowIso = new Date().toISOString();
    const target = bookings.find(b => b.id === bookingId);
    recordDeletedTombstone('bookings', bookingId);
    setBookings(prev => {
      const next = prev.filter(b => b.id !== bookingId);
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Delete booking ${target?.bookingNumber || bookingId}`).catch(() => {});
      return next;
    });
    setSalesVisits(prev => {
      if (!prev.some(v => v.convertedBookingId === bookingId)) return prev;
      const next = prev.map(v =>
        v.convertedBookingId === bookingId
          ? { ...v, convertedBookingId: undefined, updatedAt: nowIso }
          : v
      );
      saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
      apiClient.syncCollection('sales_visits', next, `Unlink deleted booking ${target?.bookingNumber || bookingId}`).catch(() => {});
      return next;
    });
    recordAudit('Bookings', 'BOOKING_DELETED', target?.bookingNumber || bookingId, 'Deleted booking');
  };

  const addDelivery = (d: Delivery) => {
    setDeliveries(prev => {
      const next = [d, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Delivery ${d.deliveryNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Deliveries', 'DELIVERY_CREATED', d.deliveryNumber, `Assigned ${d.quantity}x ${d.productName} to ${d.assignedStaff}`);
  };

  const updateDelivery = (updated: Delivery) => {
    setDeliveries(prev => {
      const next = prev.map(d => d.id === updated.id ? updated : d);
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Update delivery ${updated.deliveryNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Deliveries', 'DELIVERY_UPDATED', updated.deliveryNumber, `Updated delivery (${updated.status})`);
  };

  const deleteDelivery = (deliveryId: string) => {
    const target = deliveries.find(d => d.id === deliveryId);
    recordDeletedTombstone('deliveries', deliveryId);
    setDeliveries(prev => {
      const next = prev.filter(d => d.id !== deliveryId);
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Delete delivery ${target?.deliveryNumber || deliveryId}`).catch(() => {});
      return next;
    });
    recordAudit('Deliveries', 'DELIVERY_DELETED', target?.deliveryNumber || deliveryId, 'Deleted delivery');
  };

  const completeDelivery = (deliveryId: string, emptyCollected: number, paymentCollected: number) => {
    const target = deliveries.find(d => d.id === deliveryId);
    const safeEmpty = Math.max(0, Number(emptyCollected) || 0);
    const safePayment = Math.max(0, Number(paymentCollected) || 0);
    const nowIso = new Date().toISOString();

    setDeliveries(prev => {
      const next = prev.map(d =>
        d.id === deliveryId
          ? {
              ...d,
              status: 'Delivered' as const,
              filledDelivered: d.quantity,
              emptyCollected: safeEmpty,
              paymentCollected: safePayment,
              deliveredAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              updatedAt: nowIso
            }
          : d
      );
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Complete delivery ${deliveryId}`).catch(() => {});
      return next;
    });

    if (target) {
      if (safeEmpty > 0 && target.status !== 'Delivered') {
        const matchProd =
          products.find(p => p.name.toLowerCase() === (target.productName || '').toLowerCase()) ||
          products.find(p => p.category === 'LPG Cylinder');
        if (matchProd) {
          applyMovementEffect(matchProd.id, { stockEmpty: safeEmpty }, `Delivery empty return ${target.deliveryNumber}`);
          const mov: InventoryMovement = {
            id: `mov-del-${Date.now()}`,
            date: new Date().toISOString().replace('T', ' ').slice(0, 16),
            productId: matchProd.id,
            productName: matchProd.name,
            type: 'Empty Return',
            quantity: safeEmpty,
            statusType: 'Empty',
            fromLocation: target.customerName,
            toLocation: 'Godown Stock',
            referenceNo: target.deliveryNumber,
            performedBy: target.assignedStaff || 'Delivery Rider',
            remarks: `Empty return from ${target.deliveryNumber}`
          };
          setMovements(prev => {
            const next = [mov, ...prev];
            saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
            apiClient.syncCollection('movements', next, `Delivery empty return ${target.deliveryNumber}`).catch(() => {});
            return next;
          });
        }
      }

      if (safePayment > 0 && target.status !== 'Delivered') {
        const recNo = nextSequentialCode(receipts.map(r => r.receiptNumber), n => `REC-${String(n).padStart(4, '0')}`, 80);
        addPaymentReceipt(
          {
            id: `rec-del-${Date.now()}`,
            receiptNumber: recNo,
            date: new Date().toISOString().slice(0, 10),
            customerId: target.customerId,
            customerName: target.customerName,
            amount: safePayment,
            paymentMode: target.paymentMethod === 'Credit' ? 'Cash' : target.paymentMethod,
            referenceNo: target.deliveryNumber,
            invoiceId: target.invoiceId,
            notes: `Collected on delivery ${target.deliveryNumber}`,
            receivedBy: target.assignedStaff || 'Delivery Rider'
          },
          target.invoiceId
        );
      }

      if (target.bookingId) {
        updateBookingStatus(target.bookingId, 'Delivered');
      }
      recordAudit('Deliveries', 'DELIVERY_COMPLETED', target.deliveryNumber, `${target.customerName} • Empties: ${safeEmpty}, Cash: ₹${safePayment}`);
    }
  };

  const addExpense = (e: Expense) => {
    setExpenses(prev => {
      const next = [e, ...prev];
      saveAndBroadcast(STORAGE_KEYS.EXPENSES, next);
      apiClient.syncCollection('expenses', next, `Record expense ${e.category}`).catch(() => {});
      return next;
    });
    recordAudit('Expenses', 'EXPENSE_ADDED', e.voucherNo, `₹${e.amount} - ${e.description}`);
  };

  const updateExpense = (updated: Expense) => {
    const stamped = { ...updated, updatedAt: new Date().toISOString() };
    setExpenses(prev => {
      const next = prev.map(e => e.id === stamped.id ? stamped : e);
      saveAndBroadcast(STORAGE_KEYS.EXPENSES, next);
      apiClient.syncCollection('expenses', next, `Update expense ${stamped.voucherNo}`).catch(() => {});
      return next;
    });
    recordAudit('Expenses', 'EXPENSE_UPDATED', stamped.voucherNo, `Updated expense ₹${stamped.amount}`);
  };

  const deleteExpense = (expenseId: string) => {
    const target = expenses.find(e => e.id === expenseId);
    recordDeletedTombstone('expenses', expenseId);
    setExpenses(prev => {
      const next = prev.filter(e => e.id !== expenseId);
      saveAndBroadcast(STORAGE_KEYS.EXPENSES, next);
      apiClient.syncCollection('expenses', next, `Delete expense ${target?.voucherNo || expenseId}`).catch(() => {});
      return next;
    });
    recordAudit('Expenses', 'EXPENSE_DELETED', target?.voucherNo || expenseId, 'Deleted expense voucher');
  };

  // Salesman Team & Live GPS Field Tracking
  const addSalesAgent = (agent: SalesAgentLocation) => {
    setSalesTeam(prev => {
      const next = [agent, ...prev];
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Add salesman ${agent.name}`).catch(() => {});
      return next;
    });
    recordAudit('Sales Tracking', 'SALESMAN_ADDED', agent.name, `Registered field executive (${agent.phone})`);
  };

  const updateSalesAgent = (updated: SalesAgentLocation) => {
    setSalesTeam(prev => {
      const next = prev.map(a => a.id === updated.id ? updated : a);
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Update salesman ${updated.name}`).catch(() => {});
      return next;
    });
  };

  const updateSalesAgentLocation = (
    agentId: string,
    coords: { latitude: number; longitude: number; accuracyMeters?: number; areaName?: string; status?: SalesAgentLocation['status']; batteryPercent?: number },
    opts?: { syncCloud?: boolean }
  ) => {
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    setSalesTeam(prev => {
      const next = prev.map(a =>
        a.id === agentId
          ? {
              ...a,
              latitude: Number(coords.latitude.toFixed(6)),
              longitude: Number(coords.longitude.toFixed(6)),
              accuracyMeters: coords.accuracyMeters ?? a.accuracyMeters,
              areaName: coords.areaName || a.areaName,
              status: coords.status || 'Live Tracking',
              batteryPercent: coords.batteryPercent ?? a.batteryPercent,
              lastUpdatedAt: timestamp
            }
          : a
      );
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      // GPS beacons fire every few seconds: callers throttle the cloud write
      // (syncCloud:false) between heartbeats so every ping doesn't upsert the
      // full roster + trigger a full pull on every admin device.
      if (opts?.syncCloud !== false) {
        apiClient.syncCollection('sales_team', next, `GPS Ping ${agentId} @ ${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`).catch(() => {});
      }
      return next;
    });
  };

  const deleteSalesAgent = (agentId: string) => {
    const target = salesTeam.find(a => a.id === agentId);
    recordDeletedTombstone('sales_team', agentId);
    // Also tombstone matching registered-user aliases so mergeRegisteredSalesmen
    // never resurrects a deleted salesman (e.g. Ramesh/Mukesh/testing).
    try {
      const targetPhone = (target?.phone || '').replace(/\D/g, '').slice(-8);
      const targetName = (target?.name || '').trim().toLowerCase();
      authService.getRegisteredUsers().forEach((u) => {
        const uPhone = (u.phone || '').replace(/\D/g, '').slice(-8);
        const uName = (u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email).trim().toLowerCase();
        const matches =
          u.salesAgentId === agentId ||
          `sa-${u.id}` === agentId ||
          (targetPhone.length >= 8 && uPhone === targetPhone) ||
          (targetName && uName === targetName);
        if (matches) {
          recordDeletedTombstone('sales_team', `sa-${u.id}`);
          if (u.salesAgentId) recordDeletedTombstone('sales_team', u.salesAgentId);
          recordDeletedTombstone('sales_team', `user:${u.email.toLowerCase()}`);
        }
      });
    } catch {}
    setSalesTeam(prev => {
      const next = prev.filter(a => a.id !== agentId);
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Remove salesman ${target?.name || agentId}`).catch(() => {});
      return next;
    });
    supabaseRestService.deleteSalesAgentRow(agentId).catch(() => {});
    recordAudit('Sales Tracking', 'SALESMAN_DELETED', target?.name || agentId, 'Removed salesman from GPS tracker');
  };

  const addSalesVisit = (visit: SalesVisitOrder): Promise<boolean> => {
    const currentVisits = mergeArrayById(getStored<SalesVisitOrder[]>(STORAGE_KEYS.SALES_VISITS, salesVisits), salesVisits);
    const next = [visit, ...currentVisits.filter(x => x.id !== visit.id)];
    saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
    setSalesVisits(next);
    const uploadPromise = apiClient
      .syncCollection('sales_visits', next, `Field visit ${visit.visitNumber} (${visit.hotelName})`)
      .then(r => r.ok && r.target !== 'local_cache');
    // Increment salesman visit counter + update latest GPS if provided
    setSalesTeam(prev => {
      const next = prev.map(a =>
        a.id === visit.salesmanId
          ? {
              ...a,
              visitsToday: a.visitsToday + 1,
              ordersBookedToday: visit.visitOutcome === 'Order Confirmed' ? a.ordersBookedToday + 1 : a.ordersBookedToday,
              latitude: visit.latitude ?? a.latitude,
              longitude: visit.longitude ?? a.longitude,
              areaName: visit.locationText || a.areaName,
              status: 'On Field Visit' as const,
              lastUpdatedAt: visit.visitTime
            }
          : a
      );
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Check-in by ${visit.salesmanName}`).catch(() => {});
      return next;
    });
    supabaseRestService.pushSalesVisitRow(visit).catch(() => {});
    // Phase 1: micro-JSON activity snapshot to Cloudinary (maa_ashapura/salesman_activities/<id>)
    uploadMicroJson('salesmanActivities', visit.id, visit).catch(() => {});
    recordAudit('Sales Tracking', 'FIELD_VISIT_LOGGED', visit.hotelName, `${visit.salesmanName} • ${visit.orderDetails}`);
    return uploadPromise;
  };

  const updateSalesVisit = (updated: SalesVisitOrder) => {
    const stamped = { ...updated, updatedAt: new Date().toISOString() };
    setSalesVisits(prev => {
      const next = prev.map(v => v.id === stamped.id ? stamped : v);
      saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
      apiClient.syncCollection('sales_visits', next, `Update field visit ${stamped.visitNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Sales Tracking', 'FIELD_VISIT_UPDATED', stamped.visitNumber, `Updated order/location for ${stamped.hotelName}`);
  };

  const deleteSalesVisit = (visitId: string) => {
    const target = salesVisits.find(v => v.id === visitId);
    recordDeletedTombstone('sales_visits', visitId);
    setSalesVisits(prev => {
      const next = prev.filter(v => v.id !== visitId);
      saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
      apiClient.syncCollection('sales_visits', next, `Delete field visit ${target?.visitNumber || visitId}`).catch(() => {});
      return next;
    });
    supabaseRestService.deleteSalesVisitRow(visitId).catch(() => {});
    recordAudit('Sales Tracking', 'FIELD_VISIT_DELETED', target?.visitNumber || visitId, 'Deleted field visit log');
  };

  const updateDriveFile = (fileId: string, updates: Partial<DriveFileRecord>) => {
    setDriveFiles(prev => {
      const next = prev.map(f => f.id === fileId ? { ...f, ...updates } : f);
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Update drive record ${fileId}`).catch(() => {});
      return next;
    });
  };

  // Cloud Drive File Management
  const addDriveFile = (record: DriveFileRecord) => {
    setDriveFiles(prev => {
      const next = [record, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Add drive document ${record.file_name}`).catch(() => {});
      return next;
    });
  };

  const addDriveFilesBatch = (records: DriveFileRecord[]) => {
    if (!records.length) return;
    setDriveFiles(prev => {
      const next = [...records, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Batch archive ${records.length} drive documents`).catch(() => {});
      return next;
    });
  };

  const moveDriveFile = (fileId: string, targetDriveId: DriveId) => {
    setDriveFiles(prev => {
      const next = prev.map(f =>
        f.id === fileId
          ? {
              ...f,
              drive_id: targetDriveId,
              is_deleted: targetDriveId === 'recycle_bin',
              deleted_at: targetDriveId === 'recycle_bin' ? new Date().toISOString().replace('T', ' ').slice(0, 16) : undefined,
              original_drive: targetDriveId === 'recycle_bin' ? (f.drive_id === 'recycle_bin' ? f.original_drive : f.drive_id) : undefined
            }
          : f
      );
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Move file ${fileId} -> ${targetDriveId}`).catch(() => {});
      return next;
    });
  };

  const deleteDriveFile = (fileId: string, permanent = false) => {
    setDriveFiles(prev => {
      const target = prev.find(f => f.id === fileId);
      let next: DriveFileRecord[];
      if (!target) return prev;
      if (permanent || target.is_deleted || target.drive_id === 'recycle_bin') {
        recordDeletedTombstone('drive_files', fileId);
        next = prev.filter(f => f.id !== fileId);
      } else {
        next = prev.map(f =>
          f.id === fileId
            ? {
                ...f,
                is_deleted: true,
                original_drive: f.drive_id,
                drive_id: 'recycle_bin' as DriveId,
                deleted_at: new Date().toISOString().replace('T', ' ').slice(0, 16)
              }
            : f
        );
      }
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Delete file ${target.file_name}`).catch(() => {});
      return next;
    });
  };

  const restoreDriveFile = (fileId: string) => {
    setDriveFiles(prev => {
      const hierarchy = driveService.getChainHierarchy(prev);
      const next = prev.map(f => {
        if (f.id !== fileId) return f;
        const candidateOrig = f.original_drive && f.original_drive !== 'recycle_bin' ? f.original_drive : undefined;
        const origChain = candidateOrig ? hierarchy.chain.find(c => c.id === candidateOrig) : undefined;
        const targetDrive: DriveId =
          origChain && !origChain.is_full
            ? origChain.id
            : hierarchy.primaryDriveId || 'drive_a';
        return {
          ...f,
          is_deleted: false,
          drive_id: targetDrive,
          original_drive: undefined,
          deleted_at: undefined
        };
      });
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Restore file ${fileId}`).catch(() => {});
      return next;
    });
  };

  const emptyRecycleBin = () => {
    setDriveFiles(prev => {
      prev.filter(f => f.is_deleted || f.drive_id === 'recycle_bin').forEach(f => recordDeletedTombstone('drive_files', f.id));
      const next = prev.filter(f => !f.is_deleted && f.drive_id !== 'recycle_bin');
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, 'Empty Recycle Bin').catch(() => {});
      return next;
    });
  };

  // Suppress automatic silent pull briefly right after local restore/reset
  const pullPausedUntilRef = useRef<number>(0);

  // Full Cloud Pull (from GitHub Raw/API, Express, or Supabase)
  const syncPullFromCloud = async (options?: { silent?: boolean }): Promise<{ ok: boolean; source: string; updatedCount: number }> => {
    if (options?.silent && Date.now() < pullPausedUntilRef.current) {
      return { ok: false, source: 'paused-after-restore', updatedCount: 0 };
    }
    if (pullInFlightRef.current) return { ok: false, source: 'already-running', updatedCount: 0 };
    pullInFlightRef.current = true;
    if (!options?.silent) setSyncStatus('syncing');
    try {
      const pairs: Array<[string, (v: any) => void, string]> = [
        ['agency', setAgencyState, STORAGE_KEYS.AGENCY],
        ['customers', setCustomers, STORAGE_KEYS.CUSTOMERS],
        ['products', setProducts, STORAGE_KEYS.PRODUCTS],
        ['invoices', setInvoices, STORAGE_KEYS.INVOICES],
        ['bookings', setBookings, STORAGE_KEYS.BOOKINGS],
        ['deliveries', setDeliveries, STORAGE_KEYS.DELIVERIES],
        ['movements', setMovements, STORAGE_KEYS.MOVEMENTS],
        ['receipts', setReceipts, STORAGE_KEYS.RECEIPTS],
        ['expenses', setExpenses, STORAGE_KEYS.EXPENSES],
        ['sales_team', setSalesTeam, STORAGE_KEYS.SALES_TEAM],
        ['sales_visits', setSalesVisits, STORAGE_KEYS.SALES_VISITS],
        ['tally_mapping', setTallyMappingState, STORAGE_KEYS.TALLY_MAP],
        ['drive_files', setDriveFiles, STORAGE_KEYS.DRIVE_FILES],
        ['audit_logs', setAuditLogs, STORAGE_KEYS.AUDIT_LOGS],
        ['saved_bank_accounts', setSavedBankAccounts, STORAGE_KEYS.BANK_ACCOUNTS],
        ['gst_profiles', setGstProfiles, STORAGE_KEYS.GST_PROFILES],
        ['crm_settings', setCrmSettings, STORAGE_KEYS.CRM_SETTINGS],
        ['purchases', setPurchases, STORAGE_KEYS.PURCHASES]
      ];

      const localLengths: Record<string, number> = {
        customers: customers.length, products: products.length, invoices: invoices.length,
        bookings: bookings.length, deliveries: deliveries.length, movements: movements.length,
        receipts: receipts.length, expenses: expenses.length, sales_team: salesTeam.length,
        sales_visits: salesVisits.length, drive_files: driveFiles.length, audit_logs: auditLogs.length,
        saved_bank_accounts: savedBankAccounts.length, gst_profiles: gstProfiles.length, purchases: purchases.length
      };

      let updatedCount = 0;
      let lastSource = 'none';
      for (const [col, setter, lsKey] of pairs) {
        const res = await apiClient.pullCollection<any>(col);
        if (res.data === null || res.data === undefined) continue;
        const isObjectCollection = col === 'agency' || col === 'tally_mapping' || col === 'crm_settings';
        const shapeOk = isObjectCollection
          ? (typeof res.data === 'object' && !Array.isArray(res.data))
          : Array.isArray(res.data);
        if (!shapeOk) {
          // Never let a malformed remote payload brick local state.
          console.warn(`[sync] Skipping "${col}": unexpected payload shape from ${res.source}.`);
          continue;
        }
        // An empty remote collection must not silently wipe non-empty local
        // data unless the user explicitly deleted items locally too.
        const localNow: any[] = !isObjectCollection
          ? (() => {
              try { const v = getStored<any[]>(lsKey, []); return Array.isArray(v) ? v : []; } catch { return []; }
            })()
          : [];
        if (!isObjectCollection && Array.isArray(res.data) && res.data.length === 0 && localNow.length > 0) {
          const emptyTombstones = await fetchMergedTombstones(col);
          const unTombstonedLocal = localNow.filter((r: any) => !r?.id || !emptyTombstones.has(String(r.id)));
          if (unTombstonedLocal.length === 0) {
            setter([]);
            saveAndBroadcast(lsKey, []);
            updatedCount++;
            lastSource = res.source;
          } else {
            if (unTombstonedLocal.length !== localNow.length) {
              setter(unTombstonedLocal);
              saveAndBroadcast(lsKey, unTombstonedLocal);
            }
            console.warn(`[sync] Skipping empty remote "${col}" — local data (${unTombstonedLocal.length} records) preserved.`);
          }
          continue;
        }
        // sales_team merge (GPS roster): full-array last-writer-wins made one
        // device's roster overwrite another's (seen live: cloud payload had 1
        // agent while the sales_team table had 2). Union by id, newest wins.
        if (col === 'sales_team' && Array.isArray(res.data)) {
          await syncCloudDirectoryIfDue();
          const teamTombstones = await fetchMergedTombstones('sales_team');
          const merged = mergeRegisteredSalesmen(
            mergeSalesRoster(readSalesRoster(), res.data as SalesAgentLocation[], teamTombstones),
            teamTombstones
          );
          (setter as (v: SalesAgentLocation[]) => void)(merged);
          saveAndBroadcast(lsKey, merged);
          updatedCount++;
          lastSource = res.source;
          continue;
        }
        if (col === 'sales_visits' && Array.isArray(res.data)) {
          const visitTombstones = await fetchMergedTombstones('sales_visits');
          const sqlVisits = mapSqlVisits(await supabaseRestService.fetchSalesVisitsTable(200).catch(() => []));
          const merged = mergeArrayById(
            mergeArrayById(localNow as SalesVisitOrder[], res.data as SalesVisitOrder[], visitTombstones),
            sqlVisits,
            visitTombstones
          );
          setter(merged);
          saveAndBroadcast(lsKey, merged);
          updatedCount++;
          lastSource = res.source;
          continue;
        }
        // PERSISTENCE FIX: merge by id instead of blind replacement, so a
        // stale remote payload can never erase locally-created bills/entries
        // that have not been pushed yet (or were pushed to a lagging replica).
        if (!isObjectCollection && Array.isArray(res.data)) {
          const merged = mergeArrayById(localNow, res.data, await fetchMergedTombstones(col));
          setter(merged);
          saveAndBroadcast(lsKey, merged);
          updatedCount++;
          lastSource = res.source;
          continue;
        }
        setter(res.data);
        saveAndBroadcast(lsKey, res.data);
        updatedCount++;
        lastSource = res.source;
      }

      if (updatedCount > 0) {
        const now = new Date().toISOString();
        localStorage.setItem(STORAGE_KEYS.LAST_SYNCED, now);
        setLastSyncedAt(now);
      }
      // Silent background polls must not flip the visible sync status to
      // 'error' just because nothing changed remotely.
      if (!options?.silent || updatedCount > 0) {
        setSyncStatus(updatedCount > 0 ? 'synced' : 'error');
      }
      return { ok: updatedCount > 0, source: lastSource, updatedCount };
    } catch {
      if (!options?.silent) setSyncStatus('error');
      return { ok: false, source: 'error', updatedCount: 0 };
    } finally {
      pullInFlightRef.current = false;
    }
  };

  /**
   * Lightweight GPS-only pull for the admin live map: sales_team (merged
   * roster) + sales_visits only — instead of a full 15-collection pull on
   * every Realtime ping event. Falls back gracefully when offline/unconfigured.
   */
  const pullSalesGpsFromCloud = async (): Promise<{ ok: boolean; team: number; visits: number }> => {
    try {
      let teamCount = 0;
      let visitCount = 0;
      const [teamRes, sqlTeamRows, latestPings, sqlVisitRows] = await Promise.all([
        apiClient.pullCollection<SalesAgentLocation[]>('sales_team'),
        supabaseRestService.fetchSalesTeamTable().catch(() => []),
        supabaseRestService.fetchLatestSalesPings(100).catch(() => []),
        supabaseRestService.fetchSalesVisitsTable(200).catch(() => [])
      ]);

      const remoteFromSql: SalesAgentLocation[] = (Array.isArray(sqlTeamRows) ? sqlTeamRows : [])
        .filter((r: any) => r?.id)
        .map((r: any) => ({
          id: String(r.id),
          name: String(r.name || 'Field Salesman'),
          phone: String(r.phone || ''),
          role: (r.role || 'Field Salesman') as SalesAgentLocation['role'],
          vehicleNo: String(r.vehicle_no || ''),
          status: (r.status || 'Live Tracking') as SalesAgentLocation['status'],
          // Never invent shared godown coordinates for agents without a GPS fix.
          latitude: Number(r.latitude) || 0,
          longitude: Number(r.longitude) || 0,
          accuracyMeters: Number(r.accuracy_meters) || 0,
          areaName: String(r.area_name || ''),
          batteryPercent: r.battery_percent != null ? Number(r.battery_percent) : undefined,
          ordersBookedToday: Number(r.orders_booked_today) || 0,
          visitsToday: Number(r.visits_today) || 0,
          apkLinked: true,
          lastUpdatedAt: String(r.last_updated_at || r.updated_at || '')
        }));

      const latestPingByAgent = new Map<string, SalesAgentLocation>();
      (Array.isArray(latestPings) ? latestPings : []).forEach((p: any) => {
        const aid = String(p?.sales_agent_id || '').trim();
        if (!aid || latestPingByAgent.has(aid)) return;
        latestPingByAgent.set(aid, {
          id: aid,
          name: String(p.salesman_name || 'Field Salesman'),
          phone: '',
          role: 'Field Salesman',
          vehicleNo: '',
          status: 'Live Tracking',
          latitude: Number(p.latitude) || 0,
          longitude: Number(p.longitude) || 0,
          accuracyMeters: p.accuracy_meters != null ? Number(p.accuracy_meters) : 0,
          areaName: String(p.area_name || ''),
          batteryPercent: p.battery_percent != null ? Number(p.battery_percent) : undefined,
          ordersBookedToday: 0,
          visitsToday: 0,
          apkLinked: true,
          lastUpdatedAt: String(p.pinged_at || '')
        });
      });

      const tombstones = await fetchMergedTombstones('sales_team');
      const beforeRoster = readSalesRoster();
      let merged = mergeSalesRoster(beforeRoster, [], tombstones);
      if (Array.isArray(teamRes.data) && teamRes.data.length > 0) {
        merged = mergeSalesRoster(merged, teamRes.data, tombstones);
      }
      if (remoteFromSql.length > 0) {
        merged = mergeSalesRoster(merged, remoteFromSql, tombstones);
      }
      if (latestPingByAgent.size > 0) {
        // Preserve roster metadata (phone/vehicleNo) while updating coords from freshest ping
        const pingUpdates: SalesAgentLocation[] = Array.from(latestPingByAgent.values()).map((pingAgent) => {
          const existing = merged.find(a => a.id === pingAgent.id);
          return existing
            ? {
                ...existing,
                name: pingAgent.name || existing.name,
                latitude: pingAgent.latitude,
                longitude: pingAgent.longitude,
                accuracyMeters: pingAgent.accuracyMeters ?? existing.accuracyMeters,
                areaName: pingAgent.areaName || existing.areaName,
                batteryPercent: pingAgent.batteryPercent ?? existing.batteryPercent,
                status: 'Live Tracking',
                lastUpdatedAt: pingAgent.lastUpdatedAt
              }
            : pingAgent;
        });
        merged = mergeSalesRoster(merged, pingUpdates, tombstones);
      }

      await syncCloudDirectoryIfDue();
      merged = mergeRegisteredSalesmen(merged, tombstones);

      if (merged.length > 0 || merged.length !== beforeRoster.length) {
        setSalesTeam(merged);
        saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, merged);
        teamCount = merged.length;
      }

      const visitsRes = await apiClient.pullCollection<SalesVisitOrder[]>('sales_visits');
      const sqlVisits = mapSqlVisits(sqlVisitRows);
      const visitTombstones = await fetchMergedTombstones('sales_visits');
      const remoteVisits = [
        ...(Array.isArray(visitsRes.data) ? visitsRes.data : []),
        ...sqlVisits
      ];
      const localVisits = getStored<SalesVisitOrder[]>(STORAGE_KEYS.SALES_VISITS, []);
      if (remoteVisits.length > 0 || visitTombstones.size > 0) {
        const mergedVisits = mergeArrayById(localVisits, remoteVisits, visitTombstones);
        setSalesVisits(mergedVisits);
        saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, mergedVisits);
        visitCount = mergedVisits.length;
      }
      return { ok: teamCount > 0 || visitCount > 0, team: teamCount, visits: visitCount };
    } catch {
      return { ok: false, team: 0, visits: 0 };
    }
  };

  // Keep the latest pull implementations reachable from the singleton coordinator below.
  syncPullRef.current = syncPullFromCloud;
  pullGpsRef.current = pullSalesGpsFromCloud;
  globalSyncCoordinator.pullFn = (opts) => syncPullRef.current(opts);
  globalSyncCoordinator.pullGpsFn = () => pullGpsRef.current();
  globalSyncCoordinator.retryPushFn = retryPendingCloudPushes;

  // Singleton cross-device Realtime + background sync hub: shared across all
  // mounted views so switching roles/tabs never destroys the Supabase channel
  // as long as at least one hook subscriber stays mounted.
  useEffect(() => {
    globalSyncCoordinator.hooksCount += 1;

    if (!globalSyncCoordinator.teardown) {
      const hasRemoteBackend = () => getSupabaseConfig().configured || githubDbService.isWriteEnabled();
      const syncTick = async () => {
        await globalSyncCoordinator.pullFn({ silent: true }).catch(() => {});
        await globalSyncCoordinator.retryPushFn().catch(() => {});
      };
      const pollTick = () => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        if (!getSupabaseConfig().configured) return; // 10s cadence only for Supabase
        void syncTick();
      };
      const resumeTick = () => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        if (!hasRemoteBackend()) return;
        void syncTick();
      };
      const onVisibility = () => { if (document.visibilityState === 'visible') resumeTick(); };
      const onBackendChanged = () => { resumeTick(); };
      const onAuthChanged = () => {
        if (authService.getActiveUser() && hasRemoteBackend()) {
          void globalSyncCoordinator.pullFn({ silent: true }).catch(() => {});
        }
      };
      const intervalId = window.setInterval(pollTick, 10000);
      window.addEventListener('focus', resumeTick);
      window.addEventListener('online', resumeTick);
      window.addEventListener('mae-auth-changed', onAuthChanged);
      window.addEventListener('mae-backend-config-updated', onBackendChanged);
      document.addEventListener('visibilitychange', onVisibility);

      // Immediate startup hydration from cloud (once per browser session launch)
      if (!globalSyncCoordinator.startupPulled && hasRemoteBackend()) {
        globalSyncCoordinator.startupPulled = true;
        void syncTick();
      }

      const unsubscribeRealtime = supabaseRestService.subscribeToSalesGps((payload: any) => {
        const table = payload?.table || payload?.new?.collection_name || '';
        if (table === 'crm_users' || table === 'profiles') {
          void syncCloudDirectoryIfDue(true)
            .then(() => globalSyncCoordinator.pullGpsFn())
            .catch(() => {});
        } else if (table === 'sales_team' || table === 'sales_pings' || table === 'sales_visits') {
          void globalSyncCoordinator.pullGpsFn().catch(() => {});
        } else {
          void syncTick();
        }
      });

      globalSyncCoordinator.teardown = () => {
        window.clearInterval(intervalId);
        unsubscribeRealtime();
        window.removeEventListener('focus', resumeTick);
        window.removeEventListener('online', resumeTick);
        window.removeEventListener('mae-auth-changed', onAuthChanged);
        window.removeEventListener('mae-backend-config-updated', onBackendChanged);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }

    return () => {
      globalSyncCoordinator.hooksCount = Math.max(0, globalSyncCoordinator.hooksCount - 1);
      if (globalSyncCoordinator.hooksCount === 0 && globalSyncCoordinator.teardown) {
        globalSyncCoordinator.teardown();
        globalSyncCoordinator.teardown = null;
      }
    };
  }, []);

  // Full Cloud Push (commits all JSON collections to GitHub / Express / Supabase)
  const syncPushAllToCloud = async (): Promise<{ ok: boolean; synced: number; errors: string[] }> => {
    setSyncStatus('syncing');
    // CRITICAL: hydrate from cloud before pushing whole collections. Otherwise
    // a stale desktop cache (e.g. from before a salesman's visit) would
    // overwrite the newer bookings/customers/visits uploaded by the APK.
    await syncPullFromCloud({ silent: true }).catch(() => null);
    const fresh = (col: string, fallback: unknown): unknown => {
      try {
        const raw = localStorage.getItem(COLLECTION_STORAGE_KEYS[col] || '');
        if (raw) return JSON.parse(raw);
      } catch {}
      return fallback;
    };
    const collections: Array<[string, unknown]> = [
      ['agency', fresh('agency', agency)],
      ['customers', fresh('customers', customers)],
      ['products', fresh('products', products)],
      ['invoices', fresh('invoices', invoices)],
      ['bookings', fresh('bookings', bookings)],
      ['deliveries', fresh('deliveries', deliveries)],
      ['movements', fresh('movements', movements)],
      ['receipts', fresh('receipts', receipts)],
      ['expenses', fresh('expenses', expenses)],
      ['sales_team', fresh('sales_team', salesTeam)],
      ['sales_visits', fresh('sales_visits', salesVisits)],
      ['tally_mapping', fresh('tally_mapping', tallyMapping)],
      ['drive_files', fresh('drive_files', driveFiles)],
      ['audit_logs', fresh('audit_logs', auditLogs)],
      ['saved_bank_accounts', fresh('saved_bank_accounts', savedBankAccounts)],
      ['gst_profiles', fresh('gst_profiles', gstProfiles)],
      ['crm_settings', fresh('crm_settings', crmSettings)],
      ['purchases', fresh('purchases', purchases)]
    ];

    let synced = 0;
    const errors: string[] = [];
    for (const [name, payload] of collections) {
      const res = await apiClient.syncCollection(name, payload, `Full CRM Cloud Sync: ${name}`);
      if (res.ok && res.target !== 'local_cache') {
        synced++;
      } else if (res.error) {
        errors.push(`${name}: ${res.error}`);
      }
    }

    // Only claim "synced" (and stamp LAST_SYNCED) when at least one
    // collection was actually written to a remote backend. Previously a
    // local-only push reported success and stamped the sync time.
    if (synced > 0 && errors.length === 0) {
      const now = new Date().toISOString();
      localStorage.setItem(STORAGE_KEYS.LAST_SYNCED, now);
      setLastSyncedAt(now);
      setSyncStatus('synced');
    } else {
      setSyncStatus('error');
    }
    return { ok: errors.length === 0 && synced > 0, synced, errors };
  };

  // Phase 1 Data Manager: upload a minified micro-JSON snapshot of EVERY
  // collection to Cloudinary (maa_ashapura/data/<collection>). Fail-soft per
  // collection; returns counts. Used by manual upload + auto-backup.
  const uploadCloudinarySnapshots = async (): Promise<{ uploaded: number; failed: number; configured: boolean }> => {
    const configured = isCloudinaryConfigured();
    if (!configured) return { uploaded: 0, failed: 0, configured };
    const collections: Array<[string, unknown]> = [
      ['agency', agency], ['customers', customers], ['products', products], ['invoices', invoices],
      ['bookings', bookings], ['deliveries', deliveries], ['movements', movements], ['receipts', receipts],
      ['expenses', expenses], ['sales_team', salesTeam], ['sales_visits', salesVisits],
      ['tally_mapping', tallyMapping], ['drive_files', driveFiles], ['audit_logs', auditLogs],
      ['saved_bank_accounts', savedBankAccounts], ['gst_profiles', gstProfiles],
      ['crm_settings', crmSettings], ['purchases', purchases]
    ];
    let uploaded = 0;
    let failed = 0;
    for (const [name, payload] of collections) {
      const r = await uploadMicroJson('data', name, payload).catch(() => ({ ok: false }));
      if (r.ok) uploaded++;
      else failed++;
    }
    return { uploaded, failed, configured };
  };

  // One full backup cycle: push everything to the cloud backend, then
  // snapshot to Cloudinary, then stamp the auto-backup time.
  const runAutoBackupNow = async (): Promise<{ push: { ok: boolean; synced: number; errors: string[] }; snap: { uploaded: number; failed: number; configured: boolean } }> => {
    const push = await syncPushAllToCloud();
    const snap = await uploadCloudinarySnapshots();
    if (push.ok || snap.uploaded > 0) {
      try { localStorage.setItem('mae_auto_backup_last', new Date().toISOString()); } catch {}
    }
    return { push, snap };
  };
  autoBackupRef.current = runAutoBackupNow;

  // Singleton Auto-backup scheduler (Data Manager setting `mae_auto_backup_config`):
  // checked every minute while at least one view is mounted; runs when due.
  useEffect(() => {
    globalSyncCoordinator.autoBackupHooksCount += 1;
    if (globalSyncCoordinator.autoBackupTimerId === null) {
      const check = () => {
        try {
          const raw = localStorage.getItem('mae_auto_backup_config');
          if (!raw) return;
          const cfg = JSON.parse(raw) as { enabled?: boolean; hours?: number };
          if (!cfg.enabled) return;
          const hours = Number(cfg.hours) || 24;
          const lastRaw = localStorage.getItem('mae_auto_backup_last');
          const last = lastRaw ? Date.parse(lastRaw) : 0;
          if (Date.now() - last >= hours * 3600 * 1000) {
            void autoBackupRef.current().catch(() => {});
          }
        } catch {}
      };
      check();
      globalSyncCoordinator.autoBackupTimerId = window.setInterval(check, 60000);
    }
    return () => {
      globalSyncCoordinator.autoBackupHooksCount = Math.max(0, globalSyncCoordinator.autoBackupHooksCount - 1);
      if (globalSyncCoordinator.autoBackupHooksCount === 0 && globalSyncCoordinator.autoBackupTimerId !== null) {
        window.clearInterval(globalSyncCoordinator.autoBackupTimerId);
        globalSyncCoordinator.autoBackupTimerId = null;
      }
    };
  }, []);

  // Restore full system from Disaster Recovery Vault JSON.
  // Validates BEFORE applying anything: checksum (v2 vaults), array/object
  // shape per collection, and snapshots current data first. Previously any
  // parsed JSON (e.g. {} or invoices:"x") was written straight into state +
  // localStorage, bricking the app on every reload. Throws on invalid
  // input; callers surface the message.
  const restoreFromVault = (vault: Partial<MasterVaultPayload>) => {
    if (!vault || typeof vault !== 'object') {
      throw new Error('Invalid backup file: not a Maa Ashapura vault JSON.');
    }
    const checksumStatus = verifyVaultChecksum(vault);
    if (checksumStatus === false) {
      throw new Error('Backup integrity check failed (checksum mismatch) — the file may be corrupted or tampered. Restore aborted; your current data is untouched.');
    }

    const arrayCollections: Array<[string, unknown]> = [
      ['customers', vault.customers], ['products', vault.products], ['invoices', vault.invoices],
      ['bookings', vault.bookings], ['deliveries', vault.deliveries], ['movements', vault.movements],
      ['receipts', vault.receipts], ['expenses', vault.expenses],
      ['salesTeam', (vault as any).salesTeam], ['salesVisits', (vault as any).salesVisits],
      ['driveFiles', vault.driveFiles], ['auditLogs', (vault as any).auditLogs],
      ['savedBankAccounts', (vault as any).savedBankAccounts],
      ['gstProfiles', (vault as any).gstProfiles],
      ['crmSettings', (vault as any).crmSettings],
      ['purchases', (vault as any).purchases]
    ];
    for (const [name, value] of arrayCollections) {
      if (value !== undefined && !Array.isArray(value)) {
        throw new Error(`Invalid backup: "${name}" must be an array. Restore aborted; your current data is untouched.`);
      }
    }
    if (vault.agency !== undefined && (vault.agency === null || typeof vault.agency !== 'object' || Array.isArray(vault.agency))) {
      throw new Error('Invalid backup: "agency" must be an object. Restore aborted; your current data is untouched.');
    }
    if (vault.tallyMapping !== undefined && (vault.tallyMapping === null || typeof vault.tallyMapping !== 'object' || Array.isArray(vault.tallyMapping))) {
      throw new Error('Invalid backup: "tallyMapping" must be an object. Restore aborted; your current data is untouched.');
    }
    if ((vault as any).crmSettings !== undefined && ((vault as any).crmSettings === null || typeof (vault as any).crmSettings !== 'object' || Array.isArray((vault as any).crmSettings))) {
      throw new Error('Invalid backup: "crmSettings" must be an object. Restore aborted; your current data is untouched.');
    }

    // Snapshot current local data so a bad restore is recoverable.
    try {
      const snapshot: Record<string, string> = {};
      Object.values(STORAGE_KEYS).forEach(k => {
        const raw = localStorage.getItem(k);
        if (raw) snapshot[k] = raw;
      });
      localStorage.setItem('mae_pre_restore_backup', JSON.stringify({ created_at: new Date().toISOString(), data: snapshot }));
    } catch {}

    if (vault.agency) { setAgencyState(vault.agency); saveAndBroadcast(STORAGE_KEYS.AGENCY, vault.agency); }
    if (Array.isArray(vault.customers)) { setCustomers(vault.customers); saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, vault.customers); }
    if (Array.isArray(vault.products)) { setProducts(vault.products); saveAndBroadcast(STORAGE_KEYS.PRODUCTS, vault.products); }
    if (Array.isArray(vault.invoices)) { setInvoices(vault.invoices); saveAndBroadcast(STORAGE_KEYS.INVOICES, vault.invoices); }
    if (Array.isArray(vault.bookings)) { setBookings(vault.bookings); saveAndBroadcast(STORAGE_KEYS.BOOKINGS, vault.bookings); }
    if (Array.isArray(vault.deliveries)) { setDeliveries(vault.deliveries); saveAndBroadcast(STORAGE_KEYS.DELIVERIES, vault.deliveries); }
    if (Array.isArray(vault.movements)) { setMovements(vault.movements); saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, vault.movements); }
    if (Array.isArray(vault.receipts)) { setReceipts(vault.receipts); saveAndBroadcast(STORAGE_KEYS.RECEIPTS, vault.receipts); }
    if (Array.isArray(vault.expenses)) { setExpenses(vault.expenses); saveAndBroadcast(STORAGE_KEYS.EXPENSES, vault.expenses); }
    if (Array.isArray((vault as any).salesTeam)) { setSalesTeam((vault as any).salesTeam); saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, (vault as any).salesTeam); }
    if (Array.isArray((vault as any).salesVisits)) { setSalesVisits((vault as any).salesVisits); saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, (vault as any).salesVisits); }
    if (vault.tallyMapping) { setTallyMappingState(vault.tallyMapping); saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, vault.tallyMapping); }
    if (Array.isArray(vault.driveFiles)) { setDriveFiles(vault.driveFiles); saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, vault.driveFiles); }
    if (Array.isArray((vault as any).auditLogs)) { setAuditLogs((vault as any).auditLogs); saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, (vault as any).auditLogs); }
    if (Array.isArray((vault as any).savedBankAccounts)) { setSavedBankAccounts((vault as any).savedBankAccounts); saveAndBroadcast(STORAGE_KEYS.BANK_ACCOUNTS, (vault as any).savedBankAccounts); }
    if (Array.isArray((vault as any).gstProfiles)) { setGstProfiles((vault as any).gstProfiles); saveAndBroadcast(STORAGE_KEYS.GST_PROFILES, (vault as any).gstProfiles); }
    if ((vault as any).crmSettings) { setCrmSettings((vault as any).crmSettings); saveAndBroadcast(STORAGE_KEYS.CRM_SETTINGS, (vault as any).crmSettings); }
    if (Array.isArray((vault as any).purchases)) { setPurchases((vault as any).purchases); saveAndBroadcast(STORAGE_KEYS.PURCHASES, (vault as any).purchases); }
    pullPausedUntilRef.current = Date.now() + 60000;
    recordAudit('Disaster Recovery', 'VAULT_RESTORED', 'Master Database Backup', `Restored ${vault.invoices?.length || 0} invoices & ${vault.customers?.length || 0} customers`);
  };

  // Reset only demo data keys (preserving cloud backend connection tokens!)
  const resetDemoData = () => {
    pullPausedUntilRef.current = Date.now() + 60000;
    clearDeletedTombstones();
    Object.values(STORAGE_KEYS).forEach(k => localStorage.removeItem(k));
    const initBanks = initialSavedBankAccounts();
    setAgencyState(initialAgencyProfile);
    setCustomers(initialCustomers);
    setProducts(initialProducts);
    setInvoices(initialInvoices);
    setBookings(initialBookings);
    setDeliveries(initialDeliveries);
    setMovements(initialMovements);
    setReceipts(initialReceipts);
    setExpenses(initialExpenses);
    setSalesTeam(initialSalesTeam);
    setSalesVisits(initialSalesVisits);
    setTallyMappingState(defaultTallyMapping);
    setDriveFiles(initialDriveFiles);
    setAuditLogs([]);
    setSavedBankAccounts(initBanks);
    setGstProfiles(DEFAULT_GST_PROFILES.map(p => ({ ...p })));
    setCrmSettings({ ...DEFAULT_CRM_SETTINGS });
    setPurchases([]);
    saveAndBroadcast(STORAGE_KEYS.PURCHASES, []);
    saveAndBroadcast(STORAGE_KEYS.AGENCY, initialAgencyProfile);
    saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, initialCustomers);
    saveAndBroadcast(STORAGE_KEYS.PRODUCTS, initialProducts);
    saveAndBroadcast(STORAGE_KEYS.INVOICES, initialInvoices);
    saveAndBroadcast(STORAGE_KEYS.BOOKINGS, initialBookings);
    saveAndBroadcast(STORAGE_KEYS.DELIVERIES, initialDeliveries);
    saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, initialMovements);
    saveAndBroadcast(STORAGE_KEYS.RECEIPTS, initialReceipts);
    saveAndBroadcast(STORAGE_KEYS.EXPENSES, initialExpenses);
    saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, initialSalesTeam);
    saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, initialSalesVisits);
    saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping);
    saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, initialDriveFiles);
    saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, []);
    saveAndBroadcast(STORAGE_KEYS.BANK_ACCOUNTS, initBanks);
    saveAndBroadcast(STORAGE_KEYS.GST_PROFILES, DEFAULT_GST_PROFILES);
    saveAndBroadcast(STORAGE_KEYS.CRM_SETTINGS, DEFAULT_CRM_SETTINGS);
  };

  // Factory reset for go-live: clears ALL business data (keeps cloud/backend connection keys + product catalog)
  const factoryResetAllData = () => {
    pullPausedUntilRef.current = Date.now() + 60000;
    clearDeletedTombstones();
    // Keep the configuration the owner asked to preserve on a data reset:
    // agency profile, product catalogue, Tally mapping, sales-team roster and
    // saved bank accounts. Only business entries are cleared.
    const keptAgency = agency;
    const keptTallyMapping = tallyMapping;
    const keptSalesTeam = salesTeam;
    const keptBanks = savedBankAccounts;
    const keptGstProfiles = gstProfiles.length ? gstProfiles : DEFAULT_GST_PROFILES.map(p => ({ ...p }));
    const keptCrmSettings = crmSettings;
    Object.values(STORAGE_KEYS).forEach(k => localStorage.removeItem(k));
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('mae_number_counter:')) localStorage.removeItem(k);
      });
    } catch {}
    setAgencyState(keptAgency);
    setCustomers([]);
    setProducts(initialProducts);
    setInvoices([]);
    setBookings([]);
    setDeliveries([]);
    setMovements([]);
    setReceipts([]);
    setExpenses([]);
    setSalesTeam(keptSalesTeam);
    setSalesVisits([]);
    setTallyMappingState(keptTallyMapping);
    setDriveFiles([]);
    setAuditLogs([]);
    setSavedBankAccounts(keptBanks);
    setGstProfiles(keptGstProfiles);
    setCrmSettings(keptCrmSettings);
    setPurchases([]);
    saveAndBroadcast(STORAGE_KEYS.PURCHASES, []);
    saveAndBroadcast(STORAGE_KEYS.AGENCY, keptAgency);
    saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, []);
    saveAndBroadcast(STORAGE_KEYS.PRODUCTS, initialProducts);
    saveAndBroadcast(STORAGE_KEYS.INVOICES, []);
    saveAndBroadcast(STORAGE_KEYS.BOOKINGS, []);
    saveAndBroadcast(STORAGE_KEYS.DELIVERIES, []);
    saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, []);
    saveAndBroadcast(STORAGE_KEYS.RECEIPTS, []);
    saveAndBroadcast(STORAGE_KEYS.EXPENSES, []);
    saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, keptSalesTeam);
    saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, []);
    saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, keptTallyMapping);
    saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, []);
    saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, []);
    saveAndBroadcast(STORAGE_KEYS.BANK_ACCOUNTS, keptBanks);
    saveAndBroadcast(STORAGE_KEYS.GST_PROFILES, keptGstProfiles);
    saveAndBroadcast(STORAGE_KEYS.CRM_SETTINGS, keptCrmSettings);
  };

  return {
    agency,
    setAgency,
    customers,
    addCustomer,
    updateCustomer,
    updateCustomerWithCylinderStock,
    deleteCustomer,
    products,
    addProduct,
    updateProduct,
    updateProductWithStock,
    deleteProduct,
    adjustStock,
    invoices,
    addInvoice,
    updateInvoice,
    deleteInvoice,
    bookings,
    addBooking,
    updateBooking,
    updateBookingStatus,
    deleteBooking,
    deliveries,
    addDelivery,
    updateDelivery,
    deleteDelivery,
    completeDelivery,
    movements,
    deleteMovement,
    addMovement,
    updateMovement,
    receipts,
    addPaymentReceipt,
    updatePaymentReceipt,
    deletePaymentReceipt,
    expenses,
    addExpense,
    updateExpense,
    deleteExpense,
    salesTeam,
    addSalesAgent,
    updateSalesAgent,
    updateSalesAgentLocation,
    deleteSalesAgent,
    salesVisits,
    addSalesVisit,
    updateSalesVisit,
    deleteSalesVisit,
    tallyMapping,
    setTallyMapping,
    purchases,
    addPurchase,
    updatePurchase,
    deletePurchase,
    savedBankAccounts,
    addSavedBankAccount,
    deleteSavedBankAccount,
    setDefaultSavedBankAccount,
    gstProfiles,
    saveGstProfile,
    deleteGstProfile,
    setDefaultGstProfile,
    crmSettings,
    saveCrmSettings,
    driveFiles,
    addDriveFile,
    addDriveFilesBatch,
    updateDriveFile,
    moveDriveFile,
    deleteDriveFile,
    restoreDriveFile,
    emptyRecycleBin,
    auditLogs,
    syncStatus,
    lastSyncedAt,
    syncPullFromCloud,
    pullSalesGpsFromCloud,
    syncPushAllToCloud,
    uploadCloudinarySnapshots,
    runAutoBackupNow,
    restoreFromVault,
    resetDemoData,
    factoryResetAllData
  };
}
