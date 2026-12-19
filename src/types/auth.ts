// Authentication, Role-Based Access Control (RBAC) & Protected Route Types

export type AccountType = 'boss' | 'billing' | 'godown' | 'salesman' | 'accountant';

export type NavTab =
  | 'dashboard'
  | 'billing'
  | 'invoices'
  | 'bookings'
  | 'purchases'
  | 'sales_tracking'
  | 'inventory'
  | 'customers'
  | 'add_customer'
  | 'payments'
  | 'expenses'
  | 'tally'
  | 'drives'
  | 'data'
  | 'reports'
  | 'settings';

export type RoleType = 'ADMIN_BILLING' | 'SALESMAN' | 'CUSTOM';
export type AllowedPlatform = 'WEB_CRM' | 'SALESMAN_APK';

/** Known preset role labels (anything else typed by the user is CUSTOM). */
export const KNOWN_ROLE_LABELS = [
  'Boss / Proprietor (Full Access)',
  'Office Billing Operator',
  'Godown & Inventory Manager',
  'Field Salesman (Android APK)',
  'Delivery & Sales Rider',
  'Accountant / CA Desk',
  'Owner',
  'Billing Operator',
  'Inventory Manager',
  'Delivery Staff',
  'Admin / Billing',
  'Salesman'
] as const;

export function deriveRoleType(accountType: AccountType, roleLabel: string): RoleType {
  const label = (roleLabel || '').trim();
  if (label && !(KNOWN_ROLE_LABELS as readonly string[]).includes(label)) return 'CUSTOM';
  return accountType === 'salesman' ? 'SALESMAN' : 'ADMIN_BILLING';
}

export function deriveAllowedPlatform(accountType: AccountType): AllowedPlatform {
  return accountType === 'salesman' ? 'SALESMAN_APK' : 'WEB_CRM';
}

export interface AuthUser {
  id: string;
  email: string;
  password?: string;
  firstName: string;
  lastName: string;
  name: string;
  phone: string;
  role: string;
  accountType: AccountType;
  /** Phase-1 (Master Prompt) profile mapping, mirrored to/from Supabase profiles. */
  roleType?: RoleType;
  roleLabel?: string;
  allowedPlatform?: AllowedPlatform;
  isVerified?: boolean;
  salesAgentId?: string | null;
  approvedByEmail?: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
  loggedInAt?: string;
  /** Phase-1 demo session marker (set only by demoLoginByEmail). */
  demoLogin?: boolean;
}

/** Primary proprietor + OTP-approval inbox (switched from the legacy Gmail 2026-12-14). */
export const OFFICIAL_BOSS_EMAIL = 'info@maaashapuraentrprises.online';
/** Direct Boss Gmail inbox — also CC'd on OTPs so Namecheap forwarding never delays delivery. */
export const BOSS_BACKUP_GMAIL = 'maaashapura670@gmail.com';
/** Legacy proprietor Gmail — still recognized as boss for existing accounts/sessions. */
export const LEGACY_BOSS_EMAIL = 'maaashapura.gogas@gmail.com';
/** All staff approval emails (Approve/Reject) dispatch ONLY to this inbox. */
export const OTP_APPROVAL_EMAIL = OFFICIAL_BOSS_EMAIL;
export const OFFICIAL_BOSS_PHONE = '7801921514';

export const EMPLOYEE_ROLES = [
  'Field Salesman (Android APK)',
  'Delivery & Sales Rider',
  'Office Billing Operator',
  'Godown & Inventory Manager',
  'Accountant / CA Desk',
  'Boss / Proprietor (Full Access)'
] as const;

export const ROLE_ALLOWED_TABS: Record<AccountType, NavTab[]> = {
  boss: [
    'dashboard',
    'billing',
    'invoices',
    'bookings',
    'purchases',
    'sales_tracking',
    'inventory',
    'customers',
    'add_customer',
    'payments',
    'expenses',
    'tally',
    'drives',
    'data',
    'reports',
    'settings'
  ],
  billing: [
    'dashboard',
    'billing',
    'invoices',
    'bookings',
    'purchases',
    'sales_tracking',
    'inventory',
    'customers',
    'add_customer',
    'payments',
    'tally',
    'data',
    'settings'
  ],
  godown: [
    'dashboard',
    'bookings',
    'purchases',
    'inventory',
    'sales_tracking',
    'customers',
    'add_customer',
    'settings'
  ],
  salesman: [
    'sales_tracking',
    'bookings',
    'customers',
    'add_customer',
    'settings'
  ],
  accountant: [
    'dashboard',
    'invoices',
    'payments',
    'expenses',
    'tally',
    'reports',
    'data',
    'customers',
    'add_customer',
    'settings'
  ]
};

export function getDefaultLandingTab(user: AuthUser | null): NavTab {
  if (!user) return 'dashboard';
  if (user.accountType === 'salesman') return 'sales_tracking';
  return ROLE_ALLOWED_TABS[user.accountType]?.[0] || 'dashboard';
}

export function canUserAccessTab(user: AuthUser | null, tab: NavTab): boolean {
  if (!user) return false;
  if (user.accountType === 'boss') return true;
  const allowed = ROLE_ALLOWED_TABS[user.accountType] || ['dashboard'];
  return allowed.includes(tab);
}
