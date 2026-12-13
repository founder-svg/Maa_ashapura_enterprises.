// ==============================================================================
// MAA ASHAPURA ENTERPRISE CRM - AUTHENTICATION, BOSS OTP APPROVAL & RBAC ENGINE
// Mirrors Shashwat Group SaaS Auth Architecture + Supabase Cloud User Sync
// Confirmation OTP dispatches strictly to Official Boss Inbox (maaashapura.gogas@gmail.com)
// ==============================================================================
import {
  AccountType,
  AuthUser,
  OFFICIAL_BOSS_EMAIL,
  OFFICIAL_BOSS_PHONE,
  deriveRoleType,
  deriveAllowedPlatform
} from '../types/auth';
import { getSupabaseConfig, supabaseRestService } from './supabaseClient';
import { emailGatewayService } from './emailGatewayService';
import { getExpressApiUrl } from './apiClient';
import { showToast } from '../utils/toast';

const REGISTERED_USERS_KEY = 'mae_registered_users_v1';
const LAST_LOGIN_EMAIL_KEY = 'mae_last_login_email';

/** Remembers the last successful login email for prefill (cleared manually in the UI). */
function rememberLastLoginEmail(email: string): void {
  try {
    const clean = (email || '').trim().toLowerCase();
    if (clean) localStorage.setItem(LAST_LOGIN_EMAIL_KEY, clean);
  } catch {}
}
const ACTIVE_SESSION_USER_KEY = 'mae_active_user_v1';
const PENDING_OTP_CHALLENGES_KEY = 'mae_pending_otp_challenges_v1';
const REVOKED_USERS_KEY = 'mae_revoked_users_v1';

interface OtpChallenge {
  email: string;
  codeHash: string;
  purpose: 'signup' | 'reset';
  expiresAt: number;
  attempts?: number;
}

const OTP_VERIFIED_PREFIX = 'mae_otp_verified:';

/**
 * Password storage (bugfix): passwords were stored PLAINTEXT in localStorage
 * and in the session object, a shared default password was seeded for
 * every user, and a missing/empty stored password silently let ANY password
 * log in. Now:
 *  - stored values are hashed (`sha256:...` preferred, `fnv:...` fallback);
 *    legacy plaintext rows are transparently upgraded on read/login;
 *  - verification FAILS CLOSED when no credential is on file;
 *  - the session object never carries the password.
 * NOTE: client-side auth can never be fully secure (anyone with the device
 * can edit localStorage) — server-side Supabase Auth is the Phase-2 fix.
 */
const PASSWORD_HASH_PREFIXES = ['sha256:', 'fnv:'];

function isHashedPassword(stored: string | undefined | null): boolean {
  return !!stored && PASSWORD_HASH_PREFIXES.some(p => stored.startsWith(p));
}

function hashPasswordSync(plain: string): string {
  const input = `mae_pw_v1::${plain}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `fnv:${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

async function hashPassword(plain: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mae_pw_v1::${plain}`));
      const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
      return `sha256:${hex}`;
    }
  } catch {
    // fall through to sync hash
  }
  return hashPasswordSync(plain);
}

async function verifyPassword(stored: string | undefined | null, candidate: string): Promise<boolean> {
  if (!stored) return false; // fail closed: no credential on file, no login
  if (stored.startsWith('sha256:')) return stored === (await hashPassword(candidate));
  if (stored.startsWith('fnv:')) return stored === hashPasswordSync(candidate);
  return stored === candidate; // legacy plaintext row (upgraded on login)
}

// Hashes of the retired shared default password (fnv + sha256 forms produced
// by the helpers above). Matching stored values are invalidated on sight so
// the old shared credential stops working on every updated device, including
// rows already saved in localStorage or the cloud directory. Only hashes are
// kept in source — never the retired plaintext.
const RETIRED_SHARED_PASSWORD_HASHES = new Set([
  'fnv:196212b3_94b841b8',
  'sha256:9164e45a07f5d6b85eb48e0cf216497aa393f2f8b50b9a744809930a8ae9adcf'
]);

function isRetiredSharedCredential(stored: string | undefined | null): boolean {
  return !!stored && RETIRED_SHARED_PASSWORD_HASHES.has(stored);
}

function markOtpVerified(email: string): void {
  try { sessionStorage.setItem(OTP_VERIFIED_PREFIX + email, String(Date.now())); } catch {}
}

function consumeOtpVerified(email: string): boolean {
  try {
    const raw = sessionStorage.getItem(OTP_VERIFIED_PREFIX + email);
    if (!raw) return false;
    sessionStorage.removeItem(OTP_VERIFIED_PREFIX + email);
    return Date.now() - Number(raw) < 15 * 60 * 1000;
  } catch {
    return false;
  }
}

// Seeded directory entries intentionally carry NO usable password. Each
// account must set its own unique password via Forgot Password (Boss OTP)
// or registration before first sign-in; the old shared default is retired.

export const DEFAULT_AUTHORIZED_USERS: AuthUser[] = [
  {
    id: 'usr-boss-001',
    email: OFFICIAL_BOSS_EMAIL,
    firstName: 'Bharatbhai',
    lastName: 'Patel',
    name: 'Bharatbhai K. Patel (Proprietor)',
    phone: OFFICIAL_BOSS_PHONE,
    role: 'Boss / Proprietor (Full Access)',
    accountType: 'boss',
    salesAgentId: null,
    approvedByEmail: OFFICIAL_BOSS_EMAIL,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'usr-billing-002',
    email: 'billing@maaashapura.com',
    firstName: 'Office',
    lastName: 'Billing Desk',
    name: 'Office Billing Operator',
    phone: '7801921515',
    role: 'Office Billing Operator',
    accountType: 'billing',
    salesAgentId: null,
    approvedByEmail: OFFICIAL_BOSS_EMAIL,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'usr-godown-003',
    email: 'godown@maaashapura.com',
    firstName: 'Godown',
    lastName: 'Incharge',
    name: 'Godown & Stock Manager',
    phone: '7801921516',
    role: 'Godown & Inventory Manager',
    accountType: 'godown',
    salesAgentId: null,
    approvedByEmail: OFFICIAL_BOSS_EMAIL,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'usr-sales-004',
    email: 'ramesh@maaashapura.com',
    firstName: 'Ramesh',
    lastName: 'Patel',
    name: 'Ramesh Patel (Sales APK)',
    phone: '+91 98251 11223',
    role: 'Field Salesman (Android APK)',
    accountType: 'salesman',
    salesAgentId: 'sa-01',
    approvedByEmail: OFFICIAL_BOSS_EMAIL,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'usr-sales-005',
    email: 'mukesh@maaashapura.com',
    firstName: 'Mukesh',
    lastName: 'Ahir',
    name: 'Mukesh Ahir (Delivery & Sales)',
    phone: '+91 98790 44556',
    role: 'Delivery & Sales Rider',
    accountType: 'salesman',
    salesAgentId: 'sa-02',
    approvedByEmail: OFFICIAL_BOSS_EMAIL,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

const SEEDED_DEFAULT_EMAILS = new Set(DEFAULT_AUTHORIZED_USERS.map((u) => u.email.toLowerCase()));

function isSeededDefaultEmail(email: string | undefined | null): boolean {
  return !!email && SEEDED_DEFAULT_EMAILS.has(email.trim().toLowerCase());
}

/**
 * One-time credential hygiene for a loaded user record:
 *  - retired shared-default hashes are stripped (password must be reset);
 *  - plaintext passwords on seeded default accounts are stripped (they were
 *    the shared default) — reset via Forgot Password;
 *  - plaintext passwords on other accounts are hashed at rest.
 * Returns true when the record changed.
 */
function sanitizeStoredPassword(u: AuthUser): boolean {
  if (!u.password) return false;
  if (isRetiredSharedCredential(u.password) || (!isHashedPassword(u.password) && isSeededDefaultEmail(u.email))) {
    u.password = undefined;
    markRetiredCredential(u.email);
    return true;
  }
  if (!isHashedPassword(u.password)) {
    u.password = hashPasswordSync(u.password);
    clearRetiredCredential(u.email);
    return true;
  }
  clearRetiredCredential(u.email);
  return false;
}

function findStoredRegisteredUser(email: string): AuthUser | undefined {
  try {
    const raw = localStorage.getItem(REGISTERED_USERS_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const found = parsed.find((u: AuthUser) => String(u?.email || '').toLowerCase() === email.toLowerCase());
    if (found) sanitizeStoredPassword(found);
    return found;
  } catch {
    return undefined;
  }
}

export function determineAccountType(email: string, role: string): AccountType {
  const e = (email || '').trim().toLowerCase();
  const r = (role || '').trim().toLowerCase();
  if (e === OFFICIAL_BOSS_EMAIL || r.includes('boss') || r.includes('proprietor') || r.includes('owner')) {
    return 'boss';
  }
  if (r.includes('billing') || r.includes('cashier') || r.includes('office')) {
    return 'billing';
  }
  if (r.includes('godown') || r.includes('inventory') || r.includes('stock')) {
    return 'godown';
  }
  if (r.includes('accountant') || r.includes('ca')) {
    return 'accountant';
  }
  return 'salesman';
}

function getRevokedEmails(): string[] {
  try {
    const raw = localStorage.getItem(REVOKED_USERS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.map((e) => String(e).toLowerCase()) : [];
  } catch {
    return [];
  }
}

function addRevokedEmail(email: string): void {
  const clean = email.trim().toLowerCase();
  if (!clean) return;
  const set = new Set(getRevokedEmails());
  set.add(clean);
  localStorage.setItem(REVOKED_USERS_KEY, JSON.stringify(Array.from(set)));
}

function removeRevokedEmail(email: string): void {
  const clean = email.trim().toLowerCase();
  if (!clean) return;
  const filtered = getRevokedEmails().filter((e) => e !== clean);
  localStorage.setItem(REVOKED_USERS_KEY, JSON.stringify(filtered));
}

const RETIRED_CREDENTIALS_KEY = 'mae_retired_credentials_v1';

function getRetiredCredentialEmails(): Set<string> {
  try {
    const raw = localStorage.getItem(RETIRED_CREDENTIALS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.map((e) => String(e).toLowerCase()) : []);
  } catch {
    return new Set();
  }
}

function markRetiredCredential(email: string): void {
  try {
    const clean = (email || '').trim().toLowerCase();
    if (!clean) return;
    const set = getRetiredCredentialEmails();
    set.add(clean);
    localStorage.setItem(RETIRED_CREDENTIALS_KEY, JSON.stringify(Array.from(set).slice(-50)));
  } catch {}
}

function clearRetiredCredential(email: string): void {
  try {
    const clean = (email || '').trim().toLowerCase();
    const set = getRetiredCredentialEmails();
    if (set.delete(clean)) {
      localStorage.setItem(RETIRED_CREDENTIALS_KEY, JSON.stringify(Array.from(set)));
    }
  } catch {}
}

function hashOtpChallenge(email: string, code: string): string {
  const input = `${email.trim().toLowerCase()}::${code.replace(/\D/g, '')}::mae_otp_v1`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

function readStoredOtpChallenges(): OtpChallenge[] {
  const now = Date.now();
  const merged: OtpChallenge[] = [];
  const seen = new Set<string>();
  for (const storage of [
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
    typeof localStorage !== 'undefined' ? localStorage : null
  ]) {
    if (!storage) continue;
    try {
      const raw = storage.getItem(PENDING_OTP_CHALLENGES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((entry: OtpChallenge) => {
            if (entry?.email && entry?.codeHash && entry.expiresAt > now && !seen.has(entry.codeHash)) {
              seen.add(entry.codeHash);
              merged.push(entry);
            }
          });
        }
      }
    } catch {
      // Ignore
    }
  }
  return merged.slice(0, 5);
}

function writeStoredOtpChallenges(list: OtpChallenge[]): void {
  const clean = list.filter((e) => e && e.expiresAt > Date.now()).slice(0, 5);
  for (const storage of [
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
    typeof localStorage !== 'undefined' ? localStorage : null
  ]) {
    if (!storage) continue;
    try {
      if (clean.length === 0) storage.removeItem(PENDING_OTP_CHALLENGES_KEY);
      else storage.setItem(PENDING_OTP_CHALLENGES_KEY, JSON.stringify(clean));
    } catch {
      // Ignore
    }
  }
}

function notifyAuthChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mae-auth-changed'));
  }
}

/**
 * Phase-1 demo access (client continuity): one-tap demo sign-in for the
 * seeded demo accounts while real per-user passwords are rolled out.
 * Enabled by default in this phase; disable with VITE_DEMO_LOGIN=false.
 * Remove/gate off before the production auth cutover (Step 6).
 */
export function isDemoLoginEnabled(): boolean {
  try {
    const v = (import.meta as { env?: { VITE_DEMO_LOGIN?: string } }).env?.VITE_DEMO_LOGIN;
    return v !== 'false';
  } catch {
    return true;
  }
}

export const authService = {
  isBossUser(user: AuthUser | null): boolean {
    if (!user) return false;
    return user.accountType === 'boss' || determineAccountType(user.email, user.role) === 'boss';
  },

  /** Last successful login email for AuthScreen prefill (user-clearable). */
  getLastLoginEmail(): string {
    try { return localStorage.getItem(LAST_LOGIN_EMAIL_KEY) || ''; } catch { return ''; }
  },

  clearLastLoginEmail(): void {
    try { localStorage.removeItem(LAST_LOGIN_EMAIL_KEY); } catch {}
  },

  /**
   * Mirrors the Phase-1 profile mapping (role_type/role_label/allowed_platform/
   * is_verified) into Supabase `profiles` for a Supabase Auth uid.
   * Best-effort: profiles self-heal on next Supabase login (step 0).
   */
  async syncProfileMapping(user: AuthUser, supabaseUid?: string | null): Promise<void> {
    const uid = supabaseUid || (/^[0-9a-f]{8}-[0-9a-f]{4}/i.test(user.id || '') ? user.id : null);
    if (!uid || !getSupabaseConfig().configured) return;
    const roleLabel = user.roleLabel || user.role;
    await supabaseRestService.upsertProfileMapping({
      id: uid,
      email: user.email.trim().toLowerCase(),
      first_name: user.firstName || '',
      last_name: user.lastName || '',
      name: user.name || user.email,
      phone: user.phone || '',
      role: roleLabel,
      account_type: user.accountType,
      sales_agent_id: user.salesAgentId || null,
      role_type: user.roleType || deriveRoleType(user.accountType, roleLabel),
      role_label: roleLabel,
      allowed_platform: user.allowedPlatform || deriveAllowedPlatform(user.accountType),
      is_verified: user.isVerified ?? true,
      is_active: user.isActive !== false
    }).catch(() => {});
  },

  getActiveUser(): AuthUser | null {
    try {
      for (const storage of [
        typeof localStorage !== 'undefined' ? localStorage : null,
        typeof sessionStorage !== 'undefined' ? sessionStorage : null
      ]) {
        if (!storage) continue;
        const raw = storage.getItem(ACTIVE_SESSION_USER_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as AuthUser;
          if (parsed?.email && !getRevokedEmails().includes(parsed.email.toLowerCase())) {
            // Retired shared-default sessions are terminated immediately.
            const clearStoredSession = () => {
              try { localStorage.removeItem(ACTIVE_SESSION_USER_KEY); sessionStorage.removeItem(ACTIVE_SESSION_USER_KEY); } catch {}
            };
            if (isRetiredSharedCredential(parsed.password)) {
              clearStoredSession();
              return null;
            }
            // Terminate stale real sessions whose credential was retired.
            // Demo sessions (demoLogin flag) are exempt — otherwise the
            // Phase-1 demo login would be killed on reload/background sync
            // whenever a cloud row still carries the old shared hash.
            if (!parsed.demoLogin) {
              const registered = findStoredRegisteredUser(parsed.email);
              const wasRetired = getRetiredCredentialEmails().has(parsed.email.toLowerCase());
              if (wasRetired && (!registered || !registered.password)) {
                clearStoredSession();
                return null;
              }
            }
            // Never expose a stored password through the session object.
            const { password: _storedPassword, ...safeUser } = parsed;
            return safeUser;
          }
        }
      }
    } catch {
      // Ignore
    }
    return null;
  },

  setActiveUser(user: AuthUser | null, rememberMe = true): void {
    try {
      if (!user) {
        localStorage.removeItem(ACTIVE_SESSION_USER_KEY);
        sessionStorage.removeItem(ACTIVE_SESSION_USER_KEY);
      } else {
        rememberLastLoginEmail(user.email);
        // The session must never persist a password (hash or plaintext).
        const { password: _sessionPassword, ...safeUser } = user;
        if (rememberMe) {
          localStorage.setItem(ACTIVE_SESSION_USER_KEY, JSON.stringify(safeUser));
          sessionStorage.removeItem(ACTIVE_SESSION_USER_KEY);
        } else {
          sessionStorage.setItem(ACTIVE_SESSION_USER_KEY, JSON.stringify(safeUser));
          localStorage.removeItem(ACTIVE_SESSION_USER_KEY);
        }
      }
      notifyAuthChange();
    } catch {
      // Ignore
    }
  },

  async signOut(): Promise<void> {
    const client = supabaseRestService.getRealtimeClient();
    if (client) {
      await client.auth.signOut().catch(() => {});
    }
    this.setActiveUser(null);
  },

  getRegisteredUsers(): AuthUser[] {
    const revoked = new Set(getRevokedEmails());
    try {
      const stored = localStorage.getItem(REGISTERED_USERS_KEY);
      if (stored) {
        const users: AuthUser[] = JSON.parse(stored).filter(
          (u: AuthUser) => u && !revoked.has(String(u.email || '').toLowerCase())
        );
        let updated = false;
        // Credential hygiene: retire the shared default, hash other legacy
        // plaintext passwords at rest.
        users.forEach((u) => {
          if (sanitizeStoredPassword(u)) updated = true;
        });
        DEFAULT_AUTHORIZED_USERS.forEach((defUser) => {
          const defEmail = defUser.email.toLowerCase();
          if (!revoked.has(defEmail) && !users.some((u) => u.email.toLowerCase() === defEmail)) {
            users.push(defUser);
            updated = true;
          }
        });
        if (updated || users.length > 0) {
          localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(users));
          return users;
        }
      }
    } catch {
      // Ignore
    }

    const seeded = DEFAULT_AUTHORIZED_USERS.filter((u) => !revoked.has(u.email.toLowerCase()));
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(seeded));
    return seeded;
  },

  async syncUsersFromCloud(): Promise<AuthUser[]> {
    const local = this.getRegisteredUsers();
    if (!getSupabaseConfig().configured) return local;
    const res = await supabaseRestService.fetchCrmUsers();
    if (!res.ok || !res.data) return local;

    const cloudEmails = new Set<string>();
    const map = new Map<string, AuthUser>();
    local.forEach((u) => map.set(u.email.toLowerCase(), u));
    res.data.forEach((ru: any) => {
      if (!ru?.email) return;
      const emailKey = String(ru.email).trim().toLowerCase();
      cloudEmails.add(emailKey);
      const mapped: AuthUser = {
        id: ru.id,
        email: ru.email,
        // Hash legacy plaintext cloud passwords before persisting locally.
        password: ru.password ? String(ru.password) : ru.password,
        firstName: ru.first_name || ru.firstName || '',
        lastName: ru.last_name || ru.lastName || '',
        name: ru.name || ru.email,
        phone: ru.phone || '',
        role: ru.role || 'Field Salesman (Android APK)',
        accountType: (ru.account_type as AccountType) || determineAccountType(ru.email, ru.role),
        salesAgentId: ru.sales_agent_id || null,
        approvedByEmail: ru.approved_by_email || OFFICIAL_BOSS_EMAIL,
        isActive: ru.is_active !== false,
        createdAt: ru.created_at,
        updatedAt: ru.updated_at
      };
      sanitizeStoredPassword(mapped);
      if (mapped.isActive === false) {
        addRevokedEmail(mapped.email);
      } else {
        removeRevokedEmail(mapped.email);
        map.set(emailKey, mapped);
      }
    });

    const defaultEmails = new Set(DEFAULT_AUTHORIZED_USERS.map((d) => d.email.toLowerCase()));
    const revoked = new Set(getRevokedEmails());
    const merged = Array.from(map.values()).filter((u) => {
      const k = u.email.toLowerCase();
      if (revoked.has(k)) return false;
      // Prune non-default accounts deleted from cloud crm_users so revocations propagate cleanly
      if (cloudEmails.size > 0 && !cloudEmails.has(k) && !defaultEmails.has(k)) return false;
      return true;
    });
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(merged));

    // If currently signed in user was revoked on another device, force logout
    const active = this.getActiveUser();
    if (active && revoked.has(active.email.toLowerCase())) {
      this.setActiveUser(null);
    }

    return merged;
  },

  async saveUserToCloud(u: AuthUser): Promise<void> {
    if (!getSupabaseConfig().configured) return;
    await supabaseRestService.upsertCrmUser({
      id: u.id,
      email: u.email.trim().toLowerCase(),
      password: u.password ? (isHashedPassword(u.password) ? u.password : hashPasswordSync(u.password)) : undefined,
      first_name: u.firstName,
      last_name: u.lastName,
      name: u.name,
      phone: u.phone,
      role: u.role,
      account_type: u.accountType || determineAccountType(u.email, u.role),
      sales_agent_id: u.salesAgentId || null,
      approved_by_email: u.approvedByEmail || OFFICIAL_BOSS_EMAIL,
      is_active: u.isActive !== false,
      created_at: u.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
  },

  /**
   * Boss-guarded server upsert of a CONFIRMED Supabase Auth user
   * (POST /api/auth/staff-upsert). Browser signUp alone leaves users
   * unconfirmed (project requires email confirmation), which then blocks
   * RLS-authenticated sync. Best-effort: returns false when the Express
   * server is unreachable/not configured — callers fall back gracefully.
   */
  async upsertStaffAuthUserViaServer(params: {
    action: 'create' | 'reset' | 'confirm';
    email: string;
    password?: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ ok: boolean; userId?: string }> {
    try {
      const sbClient = supabaseRestService.getRealtimeClient();
      if (!sbClient) return { ok: false };
      const { data } = await sbClient.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) return { ok: false };
      const res = await fetch(`${getExpressApiUrl()}/api/auth/staff-upsert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(params)
      });
      const json = await res.json().catch(() => ({}));
      return { ok: Boolean(res.ok && json?.success), userId: json?.userId || undefined };
    } catch {
      return { ok: false };
    }
  },

  async authenticate(email: string, password: string, rememberMe = true): Promise<AuthUser> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();
    if (!cleanEmail || !cleanPass) {
      throw new Error('Please enter both your email address and password.');
    }

    // 0. Supabase Auth FIRST when configured (canonical login, Step 1):
    // real credential verification server-side + profile-driven role.
    // Falls through to the legacy local directory only when Supabase Auth
    // is not configured/available (migration bridge for Phase-1 devices).
    if (getSupabaseConfig().configured) {
      const sbClient = supabaseRestService.getRealtimeClient();
      if (sbClient) {
        const authRes = await sbClient.auth
          .signInWithPassword({ email: cleanEmail, password: cleanPass })
          .catch(() => null);
        if (authRes && !authRes.error && authRes.data?.user) {
          const sbUser = authRes.data.user;
          const profile = await supabaseRestService.fetchProfileByEmail(cleanEmail).catch(() => null);
          if (profile && profile.is_active === false) {
            await sbClient.auth.signOut().catch(() => {});
            throw new Error('This staff account has been revoked by the Proprietor.');
          }
          const meta = sbUser.user_metadata || {};
          const role = String(profile?.role || meta.role || 'Field Salesman (Android APK)');
          const accountType = ((profile?.account_type as AccountType) || determineAccountType(cleanEmail, role));
          const sessionUser: AuthUser = {
            id: String(profile?.id || sbUser.id),
            email: cleanEmail,
            firstName: String(profile?.first_name || meta.firstName || cleanEmail.split('@')[0]),
            lastName: String(profile?.last_name || meta.lastName || ''),
            name: String(profile?.name || meta.fullName || cleanEmail.split('@')[0]),
            phone: String(profile?.phone || meta.phone || ''),
            role,
            accountType,
            roleType: (profile?.role_type as AuthUser['roleType']) || deriveRoleType(accountType, String(profile?.role_label || role)),
            roleLabel: String(profile?.role_label || role),
            allowedPlatform: (profile?.allowed_platform as AuthUser['allowedPlatform']) || deriveAllowedPlatform(accountType),
            isVerified: profile?.is_verified ?? true,
            salesAgentId: (profile?.sales_agent_id as string) || meta.salesAgentId || null,
            approvedByEmail: OFFICIAL_BOSS_EMAIL,
            isActive: profile?.is_active !== false,
            loggedInAt: new Date().toISOString()
          };
          this.setActiveUser(sessionUser, rememberMe);
          // Self-heal Phase-1 mapping columns for profiles created before the migration.
          void this.syncProfileMapping(sessionUser, sbUser.id);
          return sessionUser;
        }
        // Supabase Auth rejected the credentials — continue to the legacy
        // local directory check below ONLY as a migration bridge for
        // accounts that exist solely in crm_users/localStorage so far.
      }
    }

    // 1. Check Supabase `crm_users` + local multi-device directory
    const users = await this.syncUsersFromCloud();
    const matched = users.find((u) => u.email.toLowerCase() === cleanEmail);

    if (matched) {
      if (!matched.password || isRetiredSharedCredential(matched.password)) {
        throw new Error('This account\'s old shared default password has been retired. Use Forgot Password to set a new unique password (Boss OTP required).');
      }
      // FAIL CLOSED: no stored credential (empty/missing) means NO password
      // authenticates. Previously the check was skipped in that case, so any
      // non-empty password worked.
      const passwordOk = await verifyPassword(matched.password, cleanPass);
      if (!passwordOk) {
        throw new Error('Incorrect password. Verify your password or use "Forgot Password".');
      }
      if (matched.isActive === false) {
        throw new Error('This staff account has been revoked by the Proprietor.');
      }

      // Transparent upgrade: rewrite legacy/sha256-weaker stored values to a
      // strong hash locally and in the cloud directory.
      if (matched.password && !matched.password.startsWith('sha256:')) {
        const upgradedHash = await hashPassword(cleanPass);
        try {
          const rawUsers = JSON.parse(localStorage.getItem(REGISTERED_USERS_KEY) || '[]') as AuthUser[];
          const upgradedList = rawUsers.map((u) =>
            String(u.email || '').toLowerCase() === cleanEmail ? { ...u, password: upgradedHash } : u
          );
          localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(upgradedList));
        } catch {}
        await this.saveUserToCloud({ ...matched, password: upgradedHash }).catch(() => {});
      }

      // Optionally establish native Supabase Auth session quietly when configured
      const sbClient = supabaseRestService.getRealtimeClient();
      if (sbClient) {
        await sbClient.auth.signInWithPassword({ email: cleanEmail, password: cleanPass }).catch(() => {});
      }

      const { password: _matchedPassword, ...safeMatched } = matched;
      const sessionUser: AuthUser = {
        ...safeMatched,
        accountType: matched.accountType || determineAccountType(matched.email, matched.role),
        roleType: matched.roleType || deriveRoleType(matched.accountType || determineAccountType(matched.email, matched.role), matched.roleLabel || matched.role),
        roleLabel: matched.roleLabel || matched.role,
        allowedPlatform: matched.allowedPlatform || deriveAllowedPlatform(matched.accountType || determineAccountType(matched.email, matched.role)),
        isVerified: matched.isVerified ?? true,
        loggedInAt: new Date().toISOString()
      };
      this.setActiveUser(sessionUser, rememberMe);
      return sessionUser;
    }

    // 2. Fallback: Try direct Supabase Auth if user was created directly inside Supabase Dashboard
    const sbClient = supabaseRestService.getRealtimeClient();
    if (sbClient) {
      const { data, error } = await sbClient.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPass
      });
      if (!error && data?.user) {
        const meta = data.user.user_metadata || {};
        const role = String(meta.role || 'Field Salesman (Android APK)');
        const accountType = determineAccountType(cleanEmail, role);
        const newUser: AuthUser = {
          id: data.user.id,
          email: cleanEmail,
          // Never persist the just-used password in the session/profile.
          password: undefined,
          firstName: String(meta.firstName || cleanEmail.split('@')[0]),
          lastName: String(meta.lastName || ''),
          name: String(meta.fullName || cleanEmail.split('@')[0]),
          phone: String(meta.phone || ''),
          role,
          accountType,
          salesAgentId: meta.salesAgentId || null,
          approvedByEmail: OFFICIAL_BOSS_EMAIL,
          isActive: true,
          loggedInAt: new Date().toISOString()
        };
        this.setActiveUser(newUser, rememberMe);
        return newUser;
      }
    }

    throw new Error('Account not registered yet. Click "Create Account" and verify with Boss OTP first.');
  },

  /** One-tap demo sign-in for a seeded demo account (Phase 1 only). */
  demoLoginByEmail(email: string, rememberMe = true): AuthUser {
    if (!isDemoLoginEnabled()) {
      throw new Error('Demo login is disabled on this build (VITE_DEMO_LOGIN=false). Sign in with your account password.');
    }
    const cleanEmail = email.trim().toLowerCase();
    if (getRevokedEmails().includes(cleanEmail)) {
      throw new Error('This demo account has been revoked by the Proprietor.');
    }
    const found = DEFAULT_AUTHORIZED_USERS.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!found) throw new Error('Demo account not found.');
    const { password: _demoPassword, ...safeUser } = found;
    clearRetiredCredential(cleanEmail);
    const sessionUser: AuthUser = {
      ...safeUser,
      accountType: found.accountType,
      roleType: deriveRoleType(found.accountType, found.role),
      roleLabel: found.role,
      allowedPlatform: deriveAllowedPlatform(found.accountType),
      isVerified: true,
      demoLogin: true,
      loggedInAt: new Date().toISOString()
    };
    this.setActiveUser(sessionUser, rememberMe);
    // Phase-1 live sync: quietly establish a real Supabase Auth session
    // (demo account) so RLS-authenticated sync reads/writes actually pass
    // on this device. Fire-and-forget; local session above already works.
    try {
      if (getSupabaseConfig().configured) {
        // Role-split demo identities (Phase 2): the BOSS demo button signs
        // into a real boss-profile Supabase user and the SALESMAN demo into a
        // salesman-profile user, so RLS role policies apply correctly per
        // role (previously every demo login shared one salesman JWT).
        // Falls back to the legacy shared pair when role vars are absent.
        const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
        const isBossDemo = found.accountType === 'boss';
        const isSalesmanDemo = found.accountType === 'salesman';
        const demoEmail = (isBossDemo ? viteEnv?.VITE_DEMO_BOSS_SUPABASE_EMAIL : undefined)
          || (isSalesmanDemo ? viteEnv?.VITE_DEMO_SALESMAN_SUPABASE_EMAIL : undefined)
          || viteEnv?.VITE_DEMO_SUPABASE_EMAIL;
        const demoPassword = (isBossDemo ? viteEnv?.VITE_DEMO_BOSS_SUPABASE_PASSWORD : undefined)
          || (isSalesmanDemo ? viteEnv?.VITE_DEMO_SALESMAN_SUPABASE_PASSWORD : undefined)
          || viteEnv?.VITE_DEMO_SUPABASE_PASSWORD;
        const sbClient = supabaseRestService.getRealtimeClient();
        if (sbClient && demoEmail && demoPassword) {
          void sbClient.auth.signInWithPassword({ email: demoEmail, password: demoPassword }).catch(() => {});
        }
      }
    } catch {}
    return sessionUser;
  },

  async dispatchOtp(params: {
    email: string;
    firstName?: string;
    lastName?: string;
    role?: string;
    phone?: string;
    purpose: 'signup' | 'reset';
  }): Promise<{
    success: boolean;
    targetEmail: string;
    provider: string;
    sentAt: string;
    whatsappNotifyUrl: string;
  }> {
    const cleanEmail = params.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Valid email address is required.');
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const challengeHash = hashOtpChallenge(cleanEmail, code);
    const expiresAt = Date.now() + 15 * 60 * 1000;

    writeStoredOtpChallenges([
      { email: cleanEmail, codeHash: challengeHash, purpose: params.purpose, expiresAt },
      ...readStoredOtpChallenges()
    ]);

    const applicantFullName = `${params.firstName || ''} ${params.lastName || ''}`.trim() || cleanEmail;
    const actionLabel = params.purpose === 'reset' ? 'Password Reset Approval' : 'New Staff Account Approval';

    const res = await emailGatewayService.sendOtpEmail({
      targetEmail: OFFICIAL_BOSS_EMAIL,
      code,
      actionLabel,
      applicantFullName,
      applicantEmail: cleanEmail,
      phone: params.phone,
      role: params.role || 'Field Salesman (Android APK)'
    });

    if (!res.ok) {
      writeStoredOtpChallenges(readStoredOtpChallenges().filter((c) => c.codeHash !== challengeHash));
      throw new Error(
        res.error ||
          `OTP email failed to deliver. Connect Google Apps Script OTP below or activate FormSubmit on ${OFFICIAL_BOSS_EMAIL}.`
      );
    }

    const whatsappText = encodeURIComponent(
      `|| Jay Shree Ashapura Maa ||\n` +
        `*Maa Ashapura Enterprise CRM - ${actionLabel}*\n\n` +
        `Namaste Bharatbhai Sir,\n` +
        `I submitted my ${params.purpose === 'reset' ? 'password reset' : 'staff account'} request.\n\n` +
        `Name: ${applicantFullName}\n` +
        `Email: ${cleanEmail}\n` +
        `Role: ${params.role || 'Staff'}\n` +
        `OTP sent to: ${OFFICIAL_BOSS_EMAIL}\n\n` +
        `Kindly share the 6-digit OTP to activate my device access.`
    );

    return {
      success: true,
      targetEmail: OFFICIAL_BOSS_EMAIL,
      provider: res.provider,
      sentAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      whatsappNotifyUrl: `https://api.whatsapp.com/send?phone=91${OFFICIAL_BOSS_PHONE}&text=${whatsappText}`
    };
  },

  verifyOtp(applicantEmail: string, inputCode: string): boolean {
    const cleanInput = String(inputCode || '').replace(/\D/g, '');
    const cleanEmail = applicantEmail.trim().toLowerCase();
    if (cleanInput.length !== 6 || !cleanEmail) return false;
    const expectedHash = hashOtpChallenge(cleanEmail, cleanInput);
    const challenges = readStoredOtpChallenges();
    const matched = challenges.find(
      (c) => c.email === cleanEmail && c.codeHash === expectedHash && Date.now() < c.expiresAt
    );
    if (matched) {
      writeStoredOtpChallenges(challenges.filter((c) => c.email !== cleanEmail));
      // Remember (this session only) that the OTP was verified so register /
      // resetPassword can require it instead of trusting any direct call.
      markOtpVerified(cleanEmail);
      return true;
    }
    // Attempt cap: 5 wrong codes burn the challenge (the applicant must
    // request a fresh OTP — which goes to the Proprietor's inbox again).
    const forEmail = challenges.filter((c) => c.email === cleanEmail);
    if (forEmail.length > 0) {
      const updated = challenges.map((c) =>
        c.email === cleanEmail ? { ...c, attempts: (c.attempts || 0) + 1 } : c
      );
      const exhausted = updated.some((c) => c.email === cleanEmail && (c.attempts || 0) >= 5);
      writeStoredOtpChallenges(
        exhausted ? updated.filter((c) => c.email !== cleanEmail) : updated
      );
    }
    return false;
  },

  async register(params: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone: string;
    role: string;
    salesAgentId?: string | null;
    autoLogin?: boolean;
  }): Promise<AuthUser> {
    const cleanEmail = params.email.trim().toLowerCase();
    if (!cleanEmail.includes('@')) throw new Error('Enter a valid email address.');
    if (!params.password || params.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    const users = await this.syncUsersFromCloud();

    // Every registration (new or previously revoked) requires either a Boss OTP
    // verification in this session or an already signed-in Boss performing the action.
    const wasRevoked = getRevokedEmails().includes(cleanEmail);
    const activeUser = this.getActiveUser();
    const activeIsBoss = !!activeUser && this.isBossUser(activeUser);
    const otpVerified = consumeOtpVerified(cleanEmail);
    if (!otpVerified && !activeIsBoss) {
      throw new Error(
        wasRevoked
          ? 'This account was revoked by the Proprietor. Ask the Proprietor to reinstate it before registering again.'
          : 'Registration requires Boss Approval OTP verification in this session.'
      );
    }
    if (wasRevoked) removeRevokedEmail(cleanEmail);

    // Privilege-escalation guard (bugfix): privilege used to be derived from
    // the role string the applicant typed, so anyone could register as
    // "Boss". Only the official Proprietor email may hold the boss account
    // once a boss already exists; everyone else is downgraded to salesman.
    const bossExists = users.some(
      (u) => u.accountType === 'boss' || determineAccountType(u.email, u.role) === 'boss'
    );
    let accountType = determineAccountType(cleanEmail, params.role);
    let roleLabel = params.role.trim();
    if (accountType === 'boss' && bossExists && cleanEmail !== OFFICIAL_BOSS_EMAIL) {
      accountType = 'salesman';
      roleLabel = 'Field Salesman (Android APK)';
    }
    const fullName = `${params.firstName.trim()} ${params.lastName.trim()}`.trim();

    const existing = users.find((u) => u.email.toLowerCase() === cleanEmail);
    const savedUser: AuthUser = {
      id: existing?.id || `usr-${Date.now()}`,
      email: cleanEmail,
      password: await hashPassword(params.password.trim()),
      firstName: params.firstName.trim(),
      lastName: params.lastName.trim(),
      name: fullName,
      phone: params.phone.trim(),
      role: roleLabel,
      accountType,
      roleType: deriveRoleType(accountType, roleLabel),
      roleLabel,
      allowedPlatform: deriveAllowedPlatform(accountType),
      isVerified: true,
      salesAgentId: params.salesAgentId ?? existing?.salesAgentId ?? null,
      approvedByEmail: OFFICIAL_BOSS_EMAIL,
      isActive: true,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      loggedInAt: new Date().toISOString()
    };

    const nextUsers = existing
      ? users.map((u) => (u.email.toLowerCase() === cleanEmail ? savedUser : u))
      : [...users, savedUser];

    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(nextUsers));
    await this.saveUserToCloud(savedUser);

    // Native Supabase Auth sync: when the Proprietor creates the account,
    // provision a CONFIRMED auth user via the boss-guarded server endpoint
    // (browser signUp alone stays unconfirmed and cannot pass RLS).
    // Self-registrations (OTP path) fall back to signUp best-effort.
    const staffMetadata = {
      fullName,
      firstName: params.firstName.trim(),
      lastName: params.lastName.trim(),
      role: roleLabel,
      accountType,
      roleType: savedUser.roleType,
      roleLabel,
      allowedPlatform: savedUser.allowedPlatform,
      isVerified: true,
      salesAgentId: params.salesAgentId ?? existing?.salesAgentId ?? null,
      phone: params.phone
    };
    let provisionedUserId: string | undefined;
    if (activeIsBoss) {
      const provisioned = await this.upsertStaffAuthUserViaServer({
        action: 'create',
        email: cleanEmail,
        password: params.password.trim(),
        metadata: staffMetadata
      }).catch(() => ({ ok: false, userId: undefined as string | undefined }));
      if (provisioned.ok) provisionedUserId = provisioned.userId;
    }
    if (!provisionedUserId) {
      const sbClient = supabaseRestService.getRealtimeClient();
      if (sbClient) {
        const signUpRes = await sbClient.auth
          .signUp({
            email: cleanEmail,
            password: params.password.trim(),
            options: { data: staffMetadata }
          })
          .catch(() => null);
        provisionedUserId = signUpRes?.data?.user?.id || undefined;
      }
    }
    // Mirror the Phase-1 mapping into profiles (best-effort; step-0 login self-heals).
    if (provisionedUserId) {
      await this.syncProfileMapping(savedUser, provisionedUserId).catch(() => {});
    }

    if (params.autoLogin !== false) {
      this.setActiveUser(savedUser, true);
    }
    return savedUser;
  },

  async resetPassword(email: string, newPassword: string): Promise<AuthUser> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !newPassword || newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    if (getRevokedEmails().includes(cleanEmail)) {
      throw new Error('This account was revoked by the Proprietor and cannot be reset. Contact the Proprietor.');
    }
    const activeForReset = this.getActiveUser();
    const activeIsBossForReset = !!activeForReset && this.isBossUser(activeForReset);
    if (!consumeOtpVerified(cleanEmail) && !activeIsBossForReset) {
      throw new Error('Password reset requires a verified Boss OTP in this session. Use Forgot Password first.');
    }
    const users = await this.syncUsersFromCloud();
    const target = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!target) {
      throw new Error('No registered account found for this email.');
    }
    const updated: AuthUser = {
      ...target,
      password: await hashPassword(newPassword.trim()),
      updatedAt: new Date().toISOString()
    };
    const next = users.map((u) => (u.email.toLowerCase() === cleanEmail ? updated : u));
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(next));
    await this.saveUserToCloud(updated);

    // Keep the Supabase Auth password in step (directory-only resets diverge:
    // Supabase sign-in keeps rejecting the new password and RLS sync stalls).
    if (activeIsBossForReset) {
      await this.upsertStaffAuthUserViaServer({
        action: 'reset',
        email: cleanEmail,
        password: newPassword.trim(),
        metadata: {
          fullName: target.name,
          firstName: target.firstName,
          lastName: target.lastName,
          role: target.role,
          accountType: target.accountType,
          salesAgentId: target.salesAgentId ?? null,
          phone: target.phone
        }
      }).catch(() => false);
    } else if (getSupabaseConfig().configured) {
      const sbClient = supabaseRestService.getRealtimeClient();
      if (sbClient) {
        const attempt = await sbClient.auth.signInWithPassword({ email: cleanEmail, password: newPassword.trim() }).catch(() => null);
        if (!attempt || attempt.error) {
          showToast('Password updated on this device. If cloud sign-in still rejects it, ask the Proprietor to activate/reset your cloud login from Settings → Staff.', 'info');
        }
      }
    }
    return updated;
  },

  async deleteUserAccount(targetEmail: string): Promise<{ remaining: AuthUser[]; cloudDeleted: boolean; cloudError?: string }> {
    const cleanEmail = targetEmail.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Email required.');
    if (cleanEmail === OFFICIAL_BOSS_EMAIL) {
      throw new Error(`Primary Proprietor account (${OFFICIAL_BOSS_EMAIL}) cannot be revoked.`);
    }
    addRevokedEmail(cleanEmail);
    const remaining = this.getRegisteredUsers().filter(
      (u) => u.email.toLowerCase() !== cleanEmail
    );
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(remaining));

    const active = this.getActiveUser();
    if (active && active.email.toLowerCase() === cleanEmail) {
      this.setActiveUser(null);
    }

    let cloudDeleted = true;
    let cloudError: string | undefined;
    if (getSupabaseConfig().configured) {
      const res = await supabaseRestService.deleteCrmUserByEmail(cleanEmail);
      cloudDeleted = res.ok;
      cloudError = res.error;
    }
    notifyAuthChange();
    return { remaining, cloudDeleted, cloudError };
  },

  buildOnboardingShareLink(): string {
    if (typeof window === 'undefined') return '';
    // SECURITY (bugfix): share links previously embedded the Supabase anon
    // key and the GAS relay URL (a capability credential that receives
    // OTPs). Links now carry no credentials at all — recipients paste the
    // backend values themselves in the Cloud Backend modal.
    return `${window.location.origin}${window.location.pathname}`;
  }
};
