const jwt = require('jsonwebtoken');
const config = require('../config');

let serviceClient = null;
function getServiceClient() {
  if (serviceClient) return serviceClient;
  const { url, serviceRoleKey } = config.supabase || {};
  if (!url || !serviceRoleKey) return null;
  const { createClient } = require('@supabase/supabase-js');
  serviceClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return serviceClient;
}

/**
 * Boss-only guard. Accepts either:
 *  - a server JWT from POST /api/auth/login with an Owner/Boss role, or
 *  - a Supabase Auth JWT whose profile is an active boss.
 * Returns a principal object or null.
 */
async function requireBoss(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (decoded && /owner|boss/i.test(String(decoded.role || ''))) {
      return { via: 'server-jwt', email: decoded.email };
    }
  } catch {
    // Not a server JWT — try Supabase below.
  }

  const svc = getServiceClient();
  if (!svc) return null;
  try {
    const { data, error } = await svc.auth.getUser(token);
    if (error || !data?.user) return null;
    const { data: profile } = await svc
      .from('profiles')
      .select('account_type,is_active')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profile && profile.account_type === 'boss' && profile.is_active !== false) {
      return { via: 'supabase', email: data.user.email, id: data.user.id };
    }
  } catch {
    return null;
  }
  return null;
}

async function findAuthUserByEmail(svc, email) {
  const target = String(email || '').trim().toLowerCase();
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await svc.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data) return null;
    const found = (data.users || []).find((u) => String(u.email || '').toLowerCase() === target);
    if (found) return found;
    if (!data.users || data.users.length < 200) break;
  }
  return null;
}

/**
 * POST /api/auth/staff-upsert  (boss only)
 * Body: { action: 'create' | 'reset' | 'confirm', email, password?, metadata? }
 * Creates a CONFIRMED Supabase Auth user (email_confirm: true) so staff can
 * sign in immediately — browser signUp alone leaves users unconfirmed because
 * the project requires email confirmation (mailer_autoconfirm=false).
 */
exports.upsertStaffAuthUser = async (req, res) => {
  try {
    const boss = await requireBoss(req);
    if (!boss) {
      return res.status(401).json({ success: false, message: 'Boss authentication required.' });
    }
    const svc = getServiceClient();
    if (!svc) {
      return res.status(503).json({ success: false, message: 'Supabase service role is not configured on the server.' });
    }
    const { action = 'create', email, password, metadata = {} } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ success: false, message: 'Valid email is required.' });
    }
    if ((action === 'create' || action === 'reset') && (!password || String(password).length < 6)) {
      return res.status(400).json({ success: false, message: 'Password of at least 6 characters is required.' });
    }

    const existing = await findAuthUserByEmail(svc, cleanEmail);
    let user = existing;
    if (existing) {
      const updates = { email_confirm: true, user_metadata: { ...(existing.user_metadata || {}), ...metadata } };
      if (action === 'reset' || action === 'create') updates.password = String(password);
      const { data, error } = await svc.auth.admin.updateUserById(existing.id, updates);
      if (error) return res.status(400).json({ success: false, message: error.message });
      user = data.user;
    } else {
      if (action === 'confirm') {
        return res.status(404).json({ success: false, message: 'No Supabase Auth user exists for this email yet. Use action=create with a password.' });
      }
      const { data, error } = await svc.auth.admin.createUser({
        email: cleanEmail,
        password: String(password),
        email_confirm: true,
        user_metadata: metadata
      });
      if (error) return res.status(400).json({ success: false, message: error.message });
      user = data.user;
    }

    // Ensure the profiles row carries the intended role/agent mapping
    // (the handle_new_auth_user trigger may have created defaults).
    if (user) {
      const allowedTypes = ['boss', 'billing', 'godown', 'salesman', 'accountant'];
      const accountType = allowedTypes.includes(metadata.accountType) ? metadata.accountType : undefined;
      const roleLabel = String(metadata.roleLabel || metadata.role || '');
      const KNOWN_LABELS = [
        'Boss / Proprietor (Full Access)', 'Office Billing Operator', 'Godown & Inventory Manager',
        'Field Salesman (Android APK)', 'Delivery & Sales Rider', 'Accountant / CA Desk',
        'Owner', 'Billing Operator', 'Inventory Manager', 'Delivery Staff', 'Admin / Billing', 'Salesman'
      ];
      const profilePatch = { id: user.id, email: cleanEmail };
      if (accountType) profilePatch.account_type = accountType;
      if (metadata.role) profilePatch.role = String(metadata.role);
      if (metadata.firstName !== undefined) profilePatch.first_name = String(metadata.firstName || '');
      if (metadata.lastName !== undefined) profilePatch.last_name = String(metadata.lastName || '');
      if (metadata.fullName) profilePatch.name = String(metadata.fullName);
      if (metadata.phone !== undefined) profilePatch.phone = String(metadata.phone || '');
      if (metadata.salesAgentId !== undefined) profilePatch.sales_agent_id = metadata.salesAgentId || null;
      // Phase-1 (Master Prompt) mapping columns, derived boss-side.
      profilePatch.role_label = roleLabel || metadata.role || '';
      profilePatch.role_type = ['ADMIN_BILLING', 'SALESMAN', 'CUSTOM'].includes(metadata.roleType)
        ? metadata.roleType
        : (roleLabel && !KNOWN_LABELS.includes(roleLabel)
            ? 'CUSTOM'
            : (accountType === 'salesman' ? 'SALESMAN' : 'ADMIN_BILLING'));
      profilePatch.allowed_platform = ['WEB_CRM', 'SALESMAN_APK'].includes(metadata.allowedPlatform)
        ? metadata.allowedPlatform
        : (accountType === 'salesman' ? 'SALESMAN_APK' : 'WEB_CRM');
      // Boss-provisioned/confirmed accounts count as verified.
      profilePatch.is_verified = metadata.isVerified !== undefined ? Boolean(metadata.isVerified) : true;
      profilePatch.is_active = true;
      await svc.from('profiles').upsert(profilePatch, { onConflict: 'id' });
    }

    return res.json({ success: true, userId: user?.id || null, action });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Staff upsert failed.' });
  }
};
