// Shared role/profile mapping for server-provisioned staff accounts.
// Keeps Supabase CHECK constraints and the boss allowlist in one testable place.

const OFFICIAL_BOSS_EMAILS = new Set([
  'info@maaashapuraentrprises.online',
  'maaashapura.gogas@gmail.com'
]);

const STAFF_ACCOUNT_TYPES = new Set(['boss', 'billing', 'godown', 'salesman', 'accountant']);
const ROLE_TYPES = new Set(['ADMIN_BILLING', 'SALESMAN', 'CUSTOM']);
const PLATFORMS = new Set(['WEB_CRM', 'SALESMAN_APK']);

const KNOWN_ROLE_LABELS = new Set([
  'Boss / Proprietor (Full Access)', 'Office Billing Operator', 'Godown & Inventory Manager',
  'Field Salesman (Android APK)', 'Delivery & Sales Rider', 'Accountant / CA Desk',
  'Owner', 'Billing Operator', 'Inventory Manager', 'Delivery Staff', 'Admin / Billing', 'Salesman'
]);

function isOfficialBossEmail(email) {
  return OFFICIAL_BOSS_EMAILS.has(String(email || '').trim().toLowerCase());
}

/**
 * Never let an applicant (or a tampered staff_requests.account_type) create a
 * boss account. Only the two official proprietor inboxes may be boss.
 */
function resolveAccountType(email, requested, existing) {
  if (isOfficialBossEmail(email)) return 'boss';
  if (STAFF_ACCOUNT_TYPES.has(existing) && existing !== 'boss') return existing;
  if (STAFF_ACCOUNT_TYPES.has(requested) && requested !== 'boss') return requested;
  return 'salesman';
}

/** Values accepted by public.profiles.role_type / allowed_platform CHECKs. */
function resolveRoleMapping(accountType, requestedRoleType, requestedPlatform, roleLabel) {
  let roleType;
  if (ROLE_TYPES.has(requestedRoleType)) {
    roleType = requestedRoleType;
  } else if (roleLabel && !KNOWN_ROLE_LABELS.has(roleLabel)) {
    roleType = 'CUSTOM';
  } else {
    roleType = accountType === 'salesman' ? 'SALESMAN' : 'ADMIN_BILLING';
  }
  const allowedPlatform = PLATFORMS.has(requestedPlatform)
    ? requestedPlatform
    : (accountType === 'salesman' ? 'SALESMAN_APK' : 'WEB_CRM');
  return { roleType, allowedPlatform };
}

module.exports = {
  isOfficialBossEmail,
  resolveAccountType,
  resolveRoleMapping,
  OFFICIAL_BOSS_EMAILS,
  STAFF_ACCOUNT_TYPES
};
