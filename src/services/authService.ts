// ==============================================================================
// MAA ASHAPURA ENTERPRISE CRM - AUTHENTICATION, BOSS EMAIL OTP & RBAC ENGINE
// Mirrors Shashwat Group SaaS Auth Architecture + Supabase Cloud User Sync
// Staff registrations & password resets verify a 6-digit OTP sent to Boss Email
// ==============================================================================
import {
  AccountType,
  AuthUser,
  OFFICIAL_BOSS_EMAIL,
  LEGACY_BOSS_EMAIL,
  OTP_APPROVAL_EMAIL,
  OFFICIAL_BOSS_PHONE,
  deriveRoleType,
  deriveAllowedPlatform
} from '../types/auth';
import { getSupabaseConfig, supabaseRestService } from './supabaseClient';
import { emailGatewayService } from './emailGatewayService';
import { getExpressApiUrl } from './apiClient';

const REGISTERED_USERS_KEY = 'mae_registered_users_v1';
const LAST_LOGIN_EMAIL_KEY = 'mae_last_login_email';
const OTP_CHALLENGE_KEY = 'mae_otp_challenges_v1';
const OTP_VERIFIED_KEY = 'mae_otp_verified_v1';

interface OtpChallenge {
  email: string;
  codeHash: string;
  purpose: 'signup' | 'reset';
  expiresAt: number;
  attempts: number;
}

function readStoredOtpChallenges(): OtpChallenge[] {
  try {
    const raw = sessionStorage.getItem(OTP_CHALLENGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((c) => c && Number(c.expiresAt) > Date.now()) : [];
  } catch {
    return [];
  }
}

function writeStoredOtpChallenges(list: OtpChallenge[]): void {
  try {
    sessionStorage.setItem(OTP_CHALLENGE_KEY, JSON.stringify(list));
  } catch {}
}

async function sha256HexClient(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return hashPasswordSync(input);
}

function hashOtpSync(email: string, code: string): string {
  return hashPasswordSync(`${email.trim().toLowerCase()}:${code.trim()}`);
}

function markOtpVerified(email: string, otpCode: string): void {
  try {
    const clean = email.trim().toLowerCase();
    const raw = sessionStorage.getItem(OTP_VERIFIED_KEY);
    const map: Record<string, { code: string; exp: number }> = raw ? JSON.parse(raw) : {};
    map[clean] = { code: otpCode.replace(/\D/g, ''), exp: Date.now() + 15 * 60 * 1000 };
    sessionStorage.setItem(OTP_VERIFIED_KEY, JSON.stringify(map));
  } catch {}
}

function consumeOtpVerified(email: string): string | null {
  try {
    const clean = email.trim().toLowerCase();
    const raw = sessionStorage.getItem(OTP_VERIFIED_KEY);
    const map: Record<string, { code: string; exp: number }> = raw ? JSON.parse(raw) : {};
    const entry = map[clean];
    delete map[clean];
    sessionStorage.setItem(OTP_VERIFIED_KEY, JSON.stringify(map));
    if (entry && entry.exp > Date.now() && entry.code) return entry.code;
  } catch {}
  return null;
}

function peekOtpVerified(email: string): string | null {
  try {
    const clean = email.trim().toLowerCase();
    const raw = sessionStorage.getItem(OTP_VERIFIED_KEY);
    const map: Record<string, { code: string; exp: number }> = raw ? JSON.parse(raw) : {};
    const entry = map[clean];
    if (entry && entry.exp > Date.now() && entry.code) return entry.code;
  } catch {}
  return null;
}

/** Remembers the last successful login email for prefill (cleared manually in the UI). */
function rememberLastLoginEmail(email: string): void {
  try {
    const clean = (email || '').trim().toLowerCase();
    if (clean) localStorage.setItem(LAST_LOGIN_EMAIL_KEY, clean);
  } catch {}
}
const ACTIVE_SESSION_USER_KEY = 'mae_active_user_v1';
const REVOKED_USERS_KEY = 'mae_revoked_users_v1';
/**
 * Revocations confirmed by Supabase (crm_users/profiles.is_active === false).
 * A stale device-local revoked flag must NEVER force a logout loop — only a
 * cloud-confirmed revocation or an explicit local account deletion does.
 */
const confirmedRevocations = new Set<string>();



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
 * can edit localStorage) â€” server-side Supabase Auth is the Phase-2 fix.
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
// kept in source â€” never the retired plaintext.
const RETIRED_SHARED_PASSWORD_HASHES = new Set([
  'fnv:196212b3_94b841b8',
  'sha256:9164e45a07f5d6b85eb48e0cf216497aa393f2f8b50b9a744809930a8ae9adcf'
]);

function isRetiredSharedCredential(stored: string | undefined | null): boolean {
  return !!stored && RETIRED_SHARED_PASSWORD_HASHES.has(stored);
}

// Seeded directory entries intentionally carry NO usable password. Each
// account must set its own unique password via Forgot Password (boss email approval)
// or registration before first sign-in; the old shared default is retired.

export const DEFAULT_AUTHORIZED_USERS: AuthUser[] = [
  {
    id: 'usr-boss-001',
    email: OFFICIAL_BOSS_EMAIL,
    firstName: 'Love',
    lastName: 'Thacker',
    name: 'Love Thacker (Proprietor)',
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
 *    the shared default) â€” reset via Forgot Password;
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
  if (e === OFFICIAL_BOSS_EMAIL || e === LEGACY_BOSS_EMAIL || r.includes('boss') || r.includes('proprietor') || r.includes('owner')) {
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

function notifyAuthChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mae-auth-changed'));
  }
}

// NOTE: Phase-1 demo login was REMOVED at go-live cutover (2026-12-14).
// All accounts are real staff logins (Supabase Auth + profiles, or the
// approval-gated directory). Existing demo sessions are terminated in
// getActiveUser() above; business data on the device is untouched.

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
          if (parsed?.email && !confirmedRevocations.has(parsed.email.toLowerCase())) {
            // Retired shared-default sessions are terminated immediately.
            const clearStoredSession = () => {
              try { localStorage.removeItem(ACTIVE_SESSION_USER_KEY); sessionStorage.removeItem(ACTIVE_SESSION_USER_KEY); } catch {}
            };
            if (isRetiredSharedCredential(parsed.password)) {
              clearStoredSession();
              return null;
            }
            // Demo sessions are terminated on sight (demo login removed at
            // go-live cutover 2026-12-14): devices must sign in with a real
            // staff account. Local business data is untouched by this.
            if (parsed.demoLogin) {
              clearStoredSession();
              return null;
            }
            // NOTE: do NOT terminate a session merely because the local
            // directory currently has no password for this email. Accounts
            // created/authenticated through Supabase Auth intentionally carry
            // no legacy directory password — that used to log staff out on
            // every reload. Revocation is enforced only via cloud-confirmed
            // crm_users/profiles.is_active === false in syncUsersFromCloud().
            // Never expose a stored password through the session object.
            const { password: _storedPassword, ...safeUser } = parsed;
            const emailLower = String(safeUser.email || '').trim().toLowerCase();
            if (
              (emailLower === OFFICIAL_BOSS_EMAIL || emailLower === LEGACY_BOSS_EMAIL) &&
              (/bharat/i.test(safeUser.firstName || '') || /bharat/i.test(safeUser.name || ''))
            ) {
              safeUser.firstName = 'Love';
              safeUser.lastName = 'Thacker';
              safeUser.name = 'Love Thacker (Proprietor)';
              try { storage.setItem(ACTIVE_SESSION_USER_KEY, JSON.stringify(safeUser)); } catch {}
            }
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

  /**
   * Restore the signed-in user from the Supabase Auth session on app start.
   * Previously, a cleared/expired local session key logged staff out even
   * though Supabase still held a valid session; this reconciles both stores
   * and refreshes the JWT so cloud sync/RLS keep working.
   */
  async restoreSessionFromSupabase(): Promise<AuthUser | null> {
    const current = this.getActiveUser();
    if (!getSupabaseConfig().configured) return current;
    const client = supabaseRestService.getRealtimeClient();
    if (!client) return current;
    const { data } = await client.auth.getSession().catch(() => ({ data: { session: null } }));
    const session = data?.session;
    if (!session?.user?.email) return current;
    const email = String(session.user.email).trim().toLowerCase();
    if (confirmedRevocations.has(email)) {
      await client.auth.signOut().catch(() => {});
      this.setActiveUser(null);
      return null;
    }
    const profile = await supabaseRestService.fetchProfileByEmail(email).catch(() => null);
    if (profile?.is_active === false) {
      await client.auth.signOut().catch(() => {});
      this.setActiveUser(null);
      return null;
    }
    const meta = session.user.user_metadata || {};
    const role = String(profile?.role || meta.role || 'Field Salesman (Android APK)');
    const accountType = ((profile?.account_type as AccountType) || determineAccountType(email, role));
    const isOfficialBoss = email === OFFICIAL_BOSS_EMAIL || email === LEGACY_BOSS_EMAIL;
    const rawFirst = String(profile?.first_name || meta.firstName || email.split('@')[0]);
    const rawLast = String(profile?.last_name || meta.lastName || '');
    const rawName = String(profile?.name || meta.fullName || email.split('@')[0]);
    const cleanFirst = isOfficialBoss && /bharat/i.test(rawFirst) ? 'Love' : rawFirst;
    const cleanLast = isOfficialBoss && /patel/i.test(rawLast) && /bharat/i.test(rawFirst) ? 'Thacker' : rawLast;
    const cleanName = isOfficialBoss && /bharat/i.test(rawName) ? 'Love Thacker (Proprietor)' : rawName;
    const user: AuthUser = {
      id: String(profile?.id || session.user.id),
      email,
      firstName: cleanFirst,
      lastName: cleanLast,
      name: cleanName,
      phone: String(profile?.phone || meta.phone || ''),
      role,
      accountType,
      roleType: (profile?.role_type as AuthUser['roleType']) || deriveRoleType(accountType, profile?.role_label || role),
      roleLabel: String(profile?.role_label || role),
      allowedPlatform: (profile?.allowed_platform as AuthUser['allowedPlatform']) || deriveAllowedPlatform(accountType),
      isVerified: profile?.is_verified ?? true,
      salesAgentId: (profile?.sales_agent_id as string) || meta.salesAgentId || null,
      approvedByEmail: OFFICIAL_BOSS_EMAIL,
      isActive: true,
      loggedInAt: current?.loggedInAt || new Date().toISOString()
    };
    const hasLocalSession = typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(ACTIVE_SESSION_USER_KEY));
    const hasTempSession = typeof sessionStorage !== 'undefined' && Boolean(sessionStorage.getItem(ACTIVE_SESSION_USER_KEY));
    const rememberMe = hasLocalSession || !hasTempSession;
    rememberLastLoginEmail(email);
    if (
      !current ||
      current.email.toLowerCase() !== email ||
      current.accountType !== user.accountType ||
      current.role !== user.role ||
      current.name !== user.name ||
      current.firstName !== user.firstName ||
      (rememberMe && !hasLocalSession)
    ) {
      this.setActiveUser(user, rememberMe);
    }
    return user;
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
      const prevLocal = map.get(emailKey);
      const mapped: AuthUser = {
        id: ru.id,
        email: ru.email,
        // Hash legacy plaintext cloud passwords before persisting locally;
        // preserve a valid local hash if the cloud row has no password yet.
        password: ru.password ? String(ru.password) : (prevLocal?.password || ru.password),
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
        confirmedRevocations.add(emailKey);
      } else {
        confirmedRevocations.delete(emailKey);
        removeRevokedEmail(mapped.email);
        map.set(emailKey, mapped);
      }
    });

    // BUGFIX: crm_users is only the legacy directory. Staff created/confirmed
    // through Supabase Auth live in auth.users + profiles, so pruning to
    // crm_users emails deleted 5 real accounts from Settings and from local
    // fallback login. Merge active profiles so every confirmed account stays.
    const profiles = await supabaseRestService.fetchProfiles().catch(() => []);
    for (const pr of profiles) {
      const emailKey = String(pr?.email || '').trim().toLowerCase();
      if (!emailKey || !emailKey.includes('@')) continue;
      cloudEmails.add(emailKey);
      if (pr.is_active === false) {
        addRevokedEmail(emailKey);
        confirmedRevocations.add(emailKey);
        map.delete(emailKey);
        continue;
      }
      confirmedRevocations.delete(emailKey);
      const existing = map.get(emailKey);
      const role = String(pr.role || existing?.role || 'Field Salesman (Android APK)');
      const accountType = (pr.account_type as AccountType) || existing?.accountType || determineAccountType(emailKey, role);
      map.set(emailKey, {
        id: existing?.id || String(pr.id),
        email: existing?.email || emailKey,
        // No legacy directory password (leave undefined/empty): Supabase Auth
        // is the credential. Never copy the retired shared hash here.
        password: existing?.password || '',
        firstName: pr.first_name || existing?.firstName || '',
        lastName: pr.last_name || existing?.lastName || '',
        name: pr.name || existing?.name || emailKey,
        phone: pr.phone || existing?.phone || '',
        role,
        accountType,
        roleType: (pr.role_type as AuthUser['roleType']) || existing?.roleType || deriveRoleType(accountType, pr.role_label || role),
        roleLabel: String(pr.role_label || role),
        allowedPlatform: (pr.allowed_platform as AuthUser['allowedPlatform']) || existing?.allowedPlatform || deriveAllowedPlatform(accountType),
        isVerified: pr.is_verified ?? existing?.isVerified ?? true,
        salesAgentId: pr.sales_agent_id || existing?.salesAgentId || null,
        approvedByEmail: existing?.approvedByEmail || OFFICIAL_BOSS_EMAIL,
        isActive: true,
        createdAt: existing?.createdAt || pr.created_at,
        updatedAt: pr.updated_at || existing?.updatedAt
      });
      removeRevokedEmail(emailKey);
    }

    const defaultEmails = new Set(DEFAULT_AUTHORIZED_USERS.map((d) => d.email.toLowerCase()));
    const merged = Array.from(map.values()).filter((u) => {
      const k = u.email.toLowerCase();
      if (confirmedRevocations.has(k)) return false;
      // Prune only non-default accounts absent from BOTH crm_users and profiles.
      if (cloudEmails.size > 0 && !cloudEmails.has(k) && !defaultEmails.has(k)) return false;
      return true;
    });
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(merged));
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mae-staff-directory-updated', { detail: { count: merged.length } }));
      }
    } catch {}

    // Force logout ONLY when the cloud explicitly marked this account inactive.
    const active = this.getActiveUser();
    if (active && confirmedRevocations.has(active.email.toLowerCase())) {
      this.setActiveUser(null);
    }

    return merged;
  },

  async saveUserToCloud(u: AuthUser): Promise<void> {
    if (!getSupabaseConfig().configured) return;
    const cleanEmail = u.email.trim().toLowerCase();
    const existingLocal = this.getRegisteredUsers().find((x) => x.email.toLowerCase() === cleanEmail);
    const rawPw = u.password || existingLocal?.password;
    if (!rawPw) return; // crm_users.password is NOT NULL; avoid Postgres 23502 violation
    await supabaseRestService.upsertCrmUser({
      id: u.id,
      email: cleanEmail,
      password: isHashedPassword(rawPw) ? rawPw : hashPasswordSync(rawPw),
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
   * server is unreachable/not configured â€” callers fall back gracefully.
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
        // Supabase Auth rejected the credentials â€” continue to the legacy
        // local directory check below ONLY as a migration bridge for
        // accounts that exist solely in crm_users/localStorage so far.
      }
    }

    // 1. Check Supabase `crm_users` directory (via authenticated fetch + targeted anon lookup RPC)
    const users = await this.syncUsersFromCloud();
    let matched = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!matched && getSupabaseConfig().configured) {
      const remoteRow = await supabaseRestService.lookupCrmUserForLogin(cleanEmail).catch(() => null);
      if (remoteRow?.email) {
        matched = {
          id: String(remoteRow.id),
          email: String(remoteRow.email),
          password: remoteRow.password ? String(remoteRow.password) : undefined,
          firstName: String(remoteRow.first_name || ''),
          lastName: String(remoteRow.last_name || ''),
          name: String(remoteRow.name || remoteRow.email),
          phone: String(remoteRow.phone || ''),
          role: String(remoteRow.role || 'Field Salesman (Android APK)'),
          accountType: (remoteRow.account_type as AccountType) || determineAccountType(remoteRow.email, remoteRow.role || ''),
          salesAgentId: remoteRow.sales_agent_id || null,
          approvedByEmail: remoteRow.approved_by_email || OFFICIAL_BOSS_EMAIL,
          isActive: remoteRow.is_active !== false,
          createdAt: remoteRow.created_at,
          updatedAt: remoteRow.updated_at
        };
        sanitizeStoredPassword(matched);
      }
    }

    if (matched) {
      if (isRetiredSharedCredential(matched.password)) {
        throw new Error('This account\'s old shared default password has been retired. Use Forgot Password (Boss OTP sent to info@) to set a new password.');
      }
      if (!matched.password) {
        throw new Error('No password is set for this account yet, or the entered password does not match your cloud account. Use "Forgot Password" (Boss OTP sent to info@) to set a new password.');
      }
      const passwordOk = await verifyPassword(matched.password, cleanPass);
      if (!passwordOk) {
        throw new Error('Incorrect password. Verify your password or use "Forgot Password".');
      }
      if (matched.isActive === false) {
        throw new Error('This staff account has been revoked by the Proprietor.');
      }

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
      const acctType = matched.accountType || determineAccountType(matched.email, matched.role);
      const sessionUser: AuthUser = {
        ...safeMatched,
        accountType: acctType,
        roleType: matched.roleType || deriveRoleType(acctType, matched.roleLabel || matched.role),
        roleLabel: matched.roleLabel || matched.role,
        allowedPlatform: matched.allowedPlatform || deriveAllowedPlatform(acctType),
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

    throw new Error('Account not registered yet. Tap "Create Account" and verify with the Boss Approval OTP sent to Love Thacker.');
  },

  async dispatchOtp(params: {
    email: string;
    firstName?: string;
    lastName?: string;
    role?: string;
    phone?: string;
    purpose: 'signup' | 'reset';
    onEmailStatus?: (res: { ok: boolean; provider: string; error?: string; needsActivation?: boolean }) => void;
  }): Promise<{
    success: boolean;
    targetEmail: string;
    provider: string;
    pendingDelivery?: boolean;
    sentAt: string;
    whatsappNotifyUrl: string;
  }> {
    const cleanEmail = params.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid Email address.');
    }
    if (getRevokedEmails().includes(cleanEmail)) {
      throw new Error('This account was revoked by the Proprietor. Ask Love Thacker to reinstate access first.');
    }

    // Cryptographically random 6-digit OTP (100000 - 999999)
    let codeNum = 100000;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      codeNum = 100000 + (arr[0] % 900000);
    } else {
      codeNum = 100000 + Math.floor(Math.random() * 900000);
    }
    let code = String(codeNum);
    const expiresAtMs = Date.now() + 15 * 60 * 1000;
    const serverHash = await sha256HexClient(`${cleanEmail}:${code}`);

    const applicantFullName = `${params.firstName || ''} ${params.lastName || ''}`.trim() || cleanEmail;
    const roleLabel = (params.role || 'Field Salesman (Android APK)').trim();
    const accountType = determineAccountType(cleanEmail, roleLabel);

    // Record OTP challenge in Supabase (visible ONLY to authenticated Boss via RLS)
    // so Boss sees the OTP live in CRM Settings in <0.3s AND verification works across tabs.
    const existingUsers = this.getRegisteredUsers();
    const existing = existingUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    const created = await supabaseRestService.createOtpRequest({
      kind: params.purpose,
      first_name: params.firstName || existing?.firstName || '',
      last_name: params.lastName || existing?.lastName || '',
      email: cleanEmail,
      phone: params.phone || existing?.phone || '',
      role_label: roleLabel,
      account_type: accountType,
      role_type: deriveRoleType(accountType, roleLabel),
      allowed_platform: deriveAllowedPlatform(accountType),
      sales_agent_id: existing?.salesAgentId || null,
      token_hash: serverHash,
      otp_code: code,
      expires_at: new Date(expiresAtMs).toISOString()
    }).catch(() => ({ ok: false, code: undefined as string | undefined }));

    // Updated SQL generates the OTP server-side so an anon caller cannot pick
    // a known code/hash. Email and verify whatever code the server accepted.
    if (created.ok && created.code && created.code !== code) {
      code = created.code;
    }
    const challengeHash = hashOtpSync(cleanEmail, code);
    const remaining = readStoredOtpChallenges().filter((c) => c.email !== cleanEmail);
    writeStoredOtpChallenges([
      ...remaining,
      { email: cleanEmail, codeHash: challengeHash, purpose: params.purpose, expiresAt: expiresAtMs, attempts: 0 }
    ]);

    const actionLabel = params.purpose === 'reset' ? 'Password Reset Verification' : 'New Staff Account Approval';
    const res = await emailGatewayService.sendOtpEmail({
      targetEmail: OTP_APPROVAL_EMAIL,
      code,
      actionLabel,
      applicantFullName,
      applicantEmail: cleanEmail,
      phone: params.phone,
      role: roleLabel,
      onFormSubmitComplete: params.onEmailStatus
    });

    if (!res.ok) {
      writeStoredOtpChallenges(readStoredOtpChallenges().filter((c) => c.codeHash !== challengeHash));
      throw new Error(
        res.error ||
          `OTP email failed to deliver. Connect Google Apps Script or activate FormSubmit on ${OTP_APPROVAL_EMAIL}.`
      );
    }

    const whatsappText = encodeURIComponent(
      `|| Jay Shree Ashapura Maa ||\n` +
        `*Maa Ashapura Enterprise CRM - ${actionLabel}*\n\n` +
        `Namaste Love Thacker Sir,\n` +
        `I submitted my ${params.purpose === 'reset' ? 'password reset' : 'staff account'} request.\n\n` +
        `Name: ${applicantFullName}\n` +
        `Email: ${cleanEmail}\n` +
        `Role: ${roleLabel}\n` +
        `OTP sent to: ${OTP_APPROVAL_EMAIL}\n\n` +
        `Kindly share the 6-digit OTP to activate my device access.`
    );

    return {
      success: true,
      targetEmail: OTP_APPROVAL_EMAIL,
      provider: res.provider,
      pendingDelivery: res.pendingDelivery,
      sentAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      whatsappNotifyUrl: `https://api.whatsapp.com/send?phone=91${OFFICIAL_BOSS_PHONE}&text=${whatsappText}`
    };
  },

  verifyOtp(applicantEmail: string, inputCode: string): boolean {
    const cleanInput = String(inputCode || '').replace(/\D/g, '');
    const cleanEmail = applicantEmail.trim().toLowerCase();
    if (cleanInput.length !== 6 || !cleanEmail) return false;
    const expectedHash = hashOtpSync(cleanEmail, cleanInput);
    const challenges = readStoredOtpChallenges();
    const matched = challenges.find(
      (c) => c.email === cleanEmail && c.codeHash === expectedHash && Date.now() < c.expiresAt
    );
    if (matched) {
      writeStoredOtpChallenges(challenges.filter((c) => c.email !== cleanEmail));
      markOtpVerified(cleanEmail, cleanInput);
      return true;
    }
    const forEmail = challenges.filter((c) => c.email === cleanEmail);
    if (forEmail.length > 0) {
      const updated = challenges.map((c) =>
        c.email === cleanEmail ? { ...c, attempts: (c.attempts || 0) + 1 } : c
      );
      const exhausted = updated.some((c) => c.email === cleanEmail && (c.attempts || 0) >= 5);
      writeStoredOtpChallenges(exhausted ? updated.filter((c) => c.email !== cleanEmail) : updated);
    }
    return false;
  },

  async verifyOtpAsync(applicantEmail: string, inputCode: string): Promise<boolean> {
    const cleanInput = String(inputCode || '').replace(/\D/g, '');
    const cleanEmail = applicantEmail.trim().toLowerCase();
    if (cleanInput.length !== 6 || !cleanEmail) return false;
    if (this.verifyOtp(cleanEmail, cleanInput)) return true;
    const rpcRes = await supabaseRestService.checkStaffOtpRpc(cleanEmail, cleanInput).catch(() => ({ ok: false }));
    if (rpcRes.ok) {
      markOtpVerified(cleanEmail, cleanInput);
      return true;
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

    const wasRevoked = getRevokedEmails().includes(cleanEmail);
    // A client-side session is editable in devtools — it is NOT an approval
    // credential. Only a verified Boss OTP may create an account here.
    const verifiedOtp = consumeOtpVerified(cleanEmail);
    if (!verifiedOtp) {
      throw new Error(
        wasRevoked
          ? 'This account was revoked by the Proprietor. Ask the Proprietor to reinstate it before registering again.'
          : 'Registration requires Boss Approval OTP verification in this session.'
      );
    }
    if (wasRevoked) removeRevokedEmail(cleanEmail);

    const bossExists = users.some(
      (u) => u.accountType === 'boss' || determineAccountType(u.email, u.role) === 'boss'
    );
    let accountType = determineAccountType(cleanEmail, params.role);
    let roleLabel = params.role.trim();
    if (accountType === 'boss' && bossExists && cleanEmail !== OFFICIAL_BOSS_EMAIL && cleanEmail !== LEGACY_BOSS_EMAIL) {
      accountType = 'salesman';
      roleLabel = 'Field Salesman (Android APK)';
    }
    const fullName = `${params.firstName.trim()} ${params.lastName.trim()}`.trim();

    const existing = users.find((u) => u.email.toLowerCase() === cleanEmail);
    const passwordHash = await hashPassword(params.password.trim());
    const userId = existing?.id || `usr-${Date.now()}`;
    const resolvedSalesAgentId =
      params.salesAgentId ??
      existing?.salesAgentId ??
      (accountType === 'salesman' ? `sa-${userId}` : null);
    const savedUser: AuthUser = {
      id: userId,
      email: cleanEmail,
      password: passwordHash,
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
      salesAgentId: resolvedSalesAgentId,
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
      salesAgentId: resolvedSalesAgentId,
      phone: params.phone
    };
    let provisionedUserId: string | undefined;
    const expressUrl = getExpressApiUrl();
    const isLocalDefault = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(expressUrl);
    const canTryExpress = !isLocalDefault || (typeof window !== 'undefined' && window.location.protocol !== 'https:');

    // Run Express OTP provisioning BEFORE completeOtpRequestRpc (Express checks status='pending').
    if (verifiedOtp && canTryExpress) {
      const otpServer = await supabaseRestService.completeOtpViaServer({
        expressUrl,
        email: cleanEmail,
        otp: verifiedOtp,
        kind: 'signup',
        password: params.password.trim(),
        firstName: savedUser.firstName,
        lastName: savedUser.lastName,
        phone: savedUser.phone,
        role: roleLabel,
        accountType,
        salesAgentId: savedUser.salesAgentId
      });
      if (otpServer.ok) provisionedUserId = otpServer.userId;
    }

    // Complete server-side OTP verification + directory upsert via SECURITY DEFINER RPC (works even when anon)
    if (verifiedOtp && getSupabaseConfig().configured) {
      const rpcRes = await supabaseRestService.completeOtpRequestRpc({
        email: cleanEmail,
        otp: verifiedOtp,
        kind: 'signup',
        passwordHash,
        firstName: savedUser.firstName,
        lastName: savedUser.lastName,
        phone: savedUser.phone,
        roleLabel,
        accountType,
        salesAgentId: savedUser.salesAgentId
      }).catch(() => ({ ok: false }));
      if (!rpcRes.ok) {
        await this.saveUserToCloud(savedUser).catch(() => {});
      }
    } else {
      await this.saveUserToCloud(savedUser).catch(() => {});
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
        // If Boss OTP was verified and email confirmation blocked an immediate session,
        // confirm via SECURITY DEFINER RPC and sign in so RLS-protected sync works right away.
        if (verifiedOtp && !signUpRes?.data?.session) {
          await supabaseRestService.confirmOtpAuthUserRpc(cleanEmail, verifiedOtp).catch(() => {});
          const signInRes = await sbClient.auth
            .signInWithPassword({ email: cleanEmail, password: params.password.trim() })
            .catch(() => null);
          if (signInRes?.data?.user?.id) provisionedUserId = signInRes.data.user.id;
        }
      }
    }
    if (provisionedUserId) {
      await this.syncProfileMapping(savedUser, provisionedUserId).catch(() => {});
    }
    // Ensure crm_users also holds the updated name, phone, role & sales_agent_id
    // (complete_otp_request updates password on conflict without touching name/sales_agent_id).
    await this.saveUserToCloud(savedUser).catch(() => {});

    // When a Field Salesman registers (e.g. from the Android APK), push them
    // straight into Supabase `sales_team` so Boss CRM receives their name, phone
    // and profile in real time without waiting for their first GPS ping.
    if (savedUser.accountType === 'salesman' && resolvedSalesAgentId && getSupabaseConfig().configured) {
      await supabaseRestService.pushSalesLocationRow({
        id: resolvedSalesAgentId,
        name: savedUser.name,
        phone: savedUser.phone,
        role: 'Field Salesman',
        vehicleNo: 'GJ-12-SALES',
        status: 'Offline',
        latitude: 0,
        longitude: 0,
        accuracyMeters: 0,
        areaName: 'Registered Salesman (Awaiting GPS Ping)',
        lastUpdatedAt: ''
      }).catch(() => {});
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
    // Only a verified Boss OTP authorizes a reset; an editable local session
    // must never be treated as boss approval.
    const verifiedOtp = consumeOtpVerified(cleanEmail);
    if (!verifiedOtp) {
      throw new Error('Password reset requires a verified Boss OTP in this session. Use Forgot Password first.');
    }

    const passwordHash = await hashPassword(newPassword.trim());

    // Run Express password update BEFORE completeOtpRequestRpc marks staff_requests.status = 'approved'
    if (verifiedOtp) {
      const expressUrl = getExpressApiUrl();
      const isLocalDefault = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(expressUrl);
      if (!isLocalDefault || (typeof window !== 'undefined' && window.location.protocol !== 'https:')) {
        await supabaseRestService.completeOtpViaServer({
          expressUrl,
          email: cleanEmail,
          otp: verifiedOtp,
          kind: 'reset',
          password: newPassword.trim()
        }).catch(() => {});
      }
    }

    let cloudResetData: any = null;
    if (verifiedOtp && getSupabaseConfig().configured) {
      const rpcRes = await supabaseRestService.completeOtpRequestRpc({
        email: cleanEmail,
        otp: verifiedOtp,
        kind: 'reset',
        passwordHash
      });
      if (rpcRes.ok) cloudResetData = rpcRes.data;
    }

    const users = await this.syncUsersFromCloud();
    let target = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!target && cloudResetData) {
      target = {
        id: String(cloudResetData.id),
        email: cleanEmail,
        firstName: String(cloudResetData.first_name || cleanEmail.split('@')[0]),
        lastName: String(cloudResetData.last_name || ''),
        name: String(cloudResetData.name || cleanEmail),
        phone: String(cloudResetData.phone || ''),
        role: String(cloudResetData.role || 'Field Salesman (Android APK)'),
        accountType: (cloudResetData.account_type as AccountType) || determineAccountType(cleanEmail, ''),
        salesAgentId: cloudResetData.sales_agent_id || null,
        approvedByEmail: OFFICIAL_BOSS_EMAIL,
        isActive: true
      };
    }
    if (!target) {
      throw new Error('No registered account found for this email.');
    }

    const updated: AuthUser = {
      ...target,
      password: passwordHash,
      updatedAt: new Date().toISOString()
    };
    const next = users.some((u) => u.email.toLowerCase() === cleanEmail)
      ? users.map((u) => (u.email.toLowerCase() === cleanEmail ? updated : u))
      : [...users, updated];
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(next));

    if (!cloudResetData) {
      await this.saveUserToCloud(updated).catch(() => {});
    }

    return updated;
  },

  async deleteUserAccount(targetEmail: string): Promise<{ remaining: AuthUser[]; cloudDeleted: boolean; cloudError?: string }> {
    const cleanEmail = targetEmail.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Email required.');
    if (cleanEmail === OFFICIAL_BOSS_EMAIL || cleanEmail === LEGACY_BOSS_EMAIL) {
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
    // approval links). Links now carry no credentials at all â€” recipients paste the
    // backend values themselves in the Cloud Backend modal.
    return `${window.location.origin}${window.location.pathname}`;
  }
};
