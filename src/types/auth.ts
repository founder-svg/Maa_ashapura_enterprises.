// Authentication, Role-Based Access Control (RBAC) & Protected Route Types

export type AccountType = 'boss' | 'billing' | 'godown' | 'salesman' | 'accountant';

export type NavTab =
  | 'dashboard'
  | 'billing'
  | 'invoices'
  | 'bookings'
  | 'deliveries'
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
  salesAgentId?: string | null;
  approvedByEmail?: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
  loggedInAt?: string;
  /** Phase-1 demo session marker (set only by demoLoginByEmail). */
  demoLogin?: boolean;
}

export const OFFICIAL_BOSS_EMAIL = 'maaashapura.gogas@gmail.com';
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
    'deliveries',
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
    'deliveries',
    'sales_tracking',
    'inventory',
    'customers',
    'add_customer',
    'payments',
    'tally',
    'data'
  ],
  godown: [
    'dashboard',
    'bookings',
    'deliveries',
    'inventory',
    'sales_tracking',
    'customers',
    'add_customer'
  ],
  salesman: [
    'sales_tracking',
    'bookings',
    'customers',
    'add_customer',
    'deliveries'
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
    'add_customer'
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
