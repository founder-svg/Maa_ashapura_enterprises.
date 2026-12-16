const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('../config');
const {
  isOfficialBossEmail,
  resolveAccountType,
  resolveRoleMapping
} = require('../utils/roleMapping');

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

const approvalHits = new Map();
function approvalRateLimited(ip) {
  const now = Date.now();
  const rec = approvalHits.get(ip);
  if (!rec || now - rec.since > 15 * 60 * 1000) {
    approvalHits.set(ip, { since: now, count: 1 });
    return false;
  }
  rec.count += 1;
  return rec.count > 20;
}

// Per-email throttle: an attacker must not be able to reset the 5-attempt OTP
// lockout simply by requesting a fresh challenge for the same victim email.
const otpEmailHits = new Map();
function otpEmailRateLimited(email) {
  const key = String(email || '').trim().toLowerCase();
  const now = Date.now();
  const rec = otpEmailHits.get(key);
  if (!rec || now - rec.since > 15 * 60 * 1000) {
    otpEmailHits.set(key, { since: now, count: 1 });
    return false;
  }
  rec.count += 1;
  return rec.count > 8;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

/** Same algorithm as authService.hashPassword so the legacy directory and Supabase Auth never drift. */
function clientPasswordHash(plain) {
  return `sha256:${sha256Hex(`mae_pw_v1::${String(plain || '')}`)}`;
}

function tempPassword() {
  return crypto.randomBytes(18).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
}

/**
 * POST /api/auth/staff-approval { requestId, token, decision }
 * Token-guarded decision endpoint for the email Approve/Reject links.
 * Reject: marks the request rejected.
 * Approve: provisions/confirms the Supabase Auth user with a generated
 * temporary password (returned ONCE here for the boss to hand over securely)
 * and writes the Phase-1 profile mapping. Password resets follow the same path.
 */
async function provisionApprovedRequest(svc, row) {
  const pw = tempPassword();
  // The applicant supplies role/accountType in the OTP request. Never trust it
  // for boss privileges or for the Phase-3 CHECK-constrained columns.
  const accountType = resolveAccountType(row.email, row.account_type);
  const { roleType, allowedPlatform } = resolveRoleMapping(
    accountType, row.role_type, row.allowed_platform, row.role_label || ''
  );
  const metadata = {
    fullName: `${row.first_name} ${row.last_name}`.trim() || row.email,
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    role: row.role_label || '',
    accountType,
    roleType,
    roleLabel: row.role_label || undefined,
    allowedPlatform,
    salesAgentId: row.sales_agent_id || null,
    phone: row.phone || ''
  };
  const existing = await findAuthUserByEmail(svc, row.email);
  let user = existing;
  if (existing) {
    const { data, error: updErr } = await svc.auth.admin.updateUserById(existing.id, {
      password: pw,
      email_confirm: true,
      user_metadata: { ...(existing.user_metadata || {}), ...metadata }
    });
    if (updErr) { const e = new Error(updErr.message); e.status = 400; throw e; }
    user = data.user;
  } else {
    const { data, error: createErr } = await svc.auth.admin.createUser({
      email: row.email,
      password: pw,
      email_confirm: true,
      user_metadata: metadata
    });
    if (createErr) { const e = new Error(createErr.message); e.status = 400; throw e; }
    user = data.user;
  }
  if (user) {
    const { error: profileError } = await svc.from('profiles').upsert({
      id: user.id,
      email: row.email,
      first_name: row.first_name || '',
      last_name: row.last_name || '',
      name: metadata.fullName,
      phone: row.phone || '',
      role: row.role_label || '',
      account_type: accountType,
      sales_agent_id: row.sales_agent_id || null,
      role_type: roleType,
      role_label: row.role_label || undefined,
      allowed_platform: allowedPlatform,
      is_verified: true,
      is_active: true
    }, { onConflict: 'id' });
    if (profileError) {
      const e = new Error(profileError.message || 'Could not save the staff profile.');
      e.status = 400;
      throw e;
    }
  }
  await svc.from('staff_requests').update({ status: 'approved', decided_at: new Date().toISOString() }).eq('id', row.id);
  return { pw, metadata };
}

exports.decideStaffRequest = async (req, res) => {
  try {
    if (approvalRateLimited(req.ip || 'unknown')) {
      return res.status(429).json({ success: false, message: 'Too many attempts. Please wait a few minutes.' });
    }
    const svc = getServiceClient();
    if (!svc) {
      return res.status(503).json({ success: false, message: 'Server Supabase service is not configured.', unavailable: true });
    }
    const { requestId, token, decision } = req.body || {};
    if (!requestId || !token || !['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'requestId, token and decision (approve|reject) are required.' });
    }
    const { data: row, error } = await svc.from('staff_requests').select('*').eq('id', requestId).maybeSingle();
    if (error || !row) {
      return res.status(404).json({ success: false, message: 'Approval request not found.' });
    }
    if (row.token_hash !== sha256Hex(token)) {
      return res.status(403).json({ success: false, message: 'This approval link is invalid.' });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      if (row.status === 'pending') await svc.from('staff_requests').update({ status: 'expired' }).eq('id', row.id);
      return res.status(410).json({ success: false, message: 'This approval link has expired. Ask the applicant to submit a fresh request.' });
    }
    if (row.status !== 'pending') {
      return res.status(409).json({ success: false, message: `This request was already ${row.status}.`, status: row.status });
    }

    if (decision === 'reject') {
      await svc.from('staff_requests').update({ status: 'rejected', decided_at: new Date().toISOString() }).eq('id', row.id);
      return res.json({ success: true, decision: 'reject', kind: row.kind, email: row.email });
    }

    // --- Approve ---
    const { pw, metadata } = await provisionApprovedRequest(svc, row).catch((e) => { throw e; });
    return res.json({
      success: true,
      decision: 'approve',
      kind: row.kind,
      email: row.email,
      name: metadata.fullName,
      phone: row.phone || '',
      tempPassword: pw
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Approval failed.' });
  }
};


/**
 * POST /api/auth/staff-approval-by-boss { requestId, decision }
 * In-app boss decision (Settings pending panel): same provisioning as the
 * email-link path, guarded by the boss's Supabase/server JWT instead of a link token.
 */
exports.decideStaffRequestByBoss = async (req, res) => {
  try {
    const boss = await requireBoss(req);
    if (!boss) {
      return res.status(401).json({ success: false, message: 'Boss authentication required.' });
    }
    const svc = getServiceClient();
    if (!svc) {
      return res.status(503).json({ success: false, message: 'Supabase service role is not configured on the server.', unavailable: true });
    }
    const { requestId, decision } = req.body || {};
    if (!requestId || !['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'requestId and decision (approve|reject) are required.' });
    }
    const { data: row, error } = await svc.from('staff_requests').select('*').eq('id', requestId).maybeSingle();
    if (error || !row) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      if (row.status === 'pending') await svc.from('staff_requests').update({ status: 'expired' }).eq('id', row.id);
      return res.status(410).json({ success: false, message: 'This request has expired.' });
    }
    if (row.status !== 'pending') {
      return res.status(409).json({ success: false, message: `This request was already ${row.status}.`, status: row.status });
    }
    if (decision === 'reject') {
      await svc.from('staff_requests').update({ status: 'rejected', decided_at: new Date().toISOString() }).eq('id', row.id);
      return res.json({ success: true, decision: 'reject', kind: row.kind, email: row.email });
    }
    const { pw, metadata } = await provisionApprovedRequest(svc, row);
    return res.json({
      success: true,
      decision: 'approve',
      kind: row.kind,
      email: row.email,
      name: metadata.fullName,
      phone: row.phone || '',
      tempPassword: pw
    });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message || 'Approval failed.' });
  }
};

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
      const accountType = resolveAccountType(cleanEmail, metadata.accountType);
      const roleLabel = String(metadata.roleLabel || metadata.role || '');
      const { roleType, allowedPlatform } = resolveRoleMapping(
        accountType, metadata.roleType, metadata.allowedPlatform, roleLabel
      );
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
      profilePatch.role_type = roleType;
      profilePatch.allowed_platform = allowedPlatform;
      // Boss-provisioned/confirmed accounts count as verified.
      profilePatch.is_verified = metadata.isVerified !== undefined ? Boolean(metadata.isVerified) : true;
      profilePatch.is_active = true;
      const { error: profileError } = await svc.from('profiles').upsert(profilePatch, { onConflict: 'id' });
      if (profileError) return res.status(400).json({ success: false, message: profileError.message || 'Could not save the staff profile.' });
    }

    return res.json({ success: true, userId: user?.id || null, action });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Staff upsert failed.' });
  }
};

/**
 * POST /api/auth/otp-complete { email, otp, kind, password, firstName?, lastName?, phone?, role?, accountType?, salesAgentId? }
 * Server-verified Boss OTP completion: validates the 6-digit OTP against
 * `staff_requests`, provisions/updates a CONFIRMED Supabase Auth user + profile,
 * and marks the request approved so sign-in + RLS sync work everywhere cleanly.
 */
exports.completeOtpAuth = async (req, res) => {
  try {
    if (approvalRateLimited(req.ip || 'unknown')) {
      return res.status(429).json({ success: false, message: 'Too many OTP attempts. Please wait a few minutes.' });
    }
    const svc = getServiceClient();
    if (!svc) {
      return res.status(503).json({ success: false, message: 'Supabase service role is not configured on the server.', unavailable: true });
    }
    const { email, otp, kind = 'signup', password, firstName = '', lastName = '', phone = '', role = 'Field Salesman (Android APK)', accountType = 'salesman', salesAgentId = null } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOtp = String(otp || '').replace(/\D/g, '');
    if (!cleanEmail || !cleanEmail.includes('@') || cleanOtp.length !== 6 || !password || String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Valid email, 6-digit OTP, and password (min 6 chars) are required.' });
    }
    if (otpEmailRateLimited(cleanEmail)) {
      return res.status(429).json({ success: false, message: 'Too many attempts for this email. Please wait a few minutes and request a fresh OTP.' });
    }

    const { data: row, error } = await svc
      .from('staff_requests')
      .select('*')
      .eq('email', cleanEmail)
      .eq('status', 'pending')
      .eq('kind', kind === 'reset' ? 'reset' : 'signup')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !row) {
      return res.status(404).json({ success: false, message: 'No active Boss OTP challenge found for this email.' });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      await svc.from('staff_requests').update({ status: 'expired' }).eq('id', row.id);
      return res.status(410).json({ success: false, message: 'Boss OTP has expired. Request a new OTP.' });
    }
    if ((row.otp_attempts || 0) >= 5) {
      await svc.from('staff_requests').update({ status: 'expired' }).eq('id', row.id);
      return res.status(429).json({ success: false, message: 'Too many wrong OTP attempts. Request a fresh OTP.' });
    }

    const expectedHash = sha256Hex(`${cleanEmail}:${cleanOtp}`);
    if (row.token_hash !== expectedHash && String(row.otp_code || '') !== cleanOtp) {
      const nextAttempts = (row.otp_attempts || 0) + 1;
      await svc.from('staff_requests').update({
        otp_attempts: nextAttempts,
        status: nextAttempts >= 5 ? 'expired' : 'pending'
      }).eq('id', row.id);
      return res.status(403).json({ success: false, message: 'Invalid 6-digit Boss Approval OTP.' });
    }

    const existing = await findAuthUserByEmail(svc, cleanEmail);
    const { data: existingProfile } = await svc.from('profiles').select('*').eq('email', cleanEmail).maybeSingle();

    const safeType = resolveAccountType(
      cleanEmail,
      row.account_type || accountType,
      existingProfile?.account_type
    );
    const safeRole = isOfficialBossEmail(cleanEmail)
      ? 'Boss / Proprietor (Full Access)'
      : (existingProfile?.role || row.role_label || role || 'Field Salesman (Android APK)');
    const { roleType, allowedPlatform } = resolveRoleMapping(
      safeType, existingProfile?.role_type, existingProfile?.allowed_platform, safeRole
    );

    const metadata = {
      fullName: (`${firstName || row.first_name || ''} ${lastName || row.last_name || ''}`.trim()) || existingProfile?.name || cleanEmail,
      firstName: firstName || row.first_name || existingProfile?.first_name || '',
      lastName: lastName || row.last_name || existingProfile?.last_name || '',
      role: safeRole,
      accountType: safeType,
      roleType,
      roleLabel: safeRole,
      allowedPlatform,
      salesAgentId: salesAgentId ?? row.sales_agent_id ?? existingProfile?.sales_agent_id ?? null,
      phone: phone || row.phone || existingProfile?.phone || ''
    };

    let user = existing;
    if (existing) {
      const { data, error: updErr } = await svc.auth.admin.updateUserById(existing.id, {
        password: String(password),
        email_confirm: true,
        user_metadata: { ...(existing.user_metadata || {}), ...metadata }
      });
      if (updErr) return res.status(400).json({ success: false, message: updErr.message });
      user = data.user;
    } else {
      const { data, error: createErr } = await svc.auth.admin.createUser({
        email: cleanEmail,
        password: String(password),
        email_confirm: true,
        user_metadata: metadata
      });
      if (createErr) return res.status(400).json({ success: false, message: createErr.message });
      user = data.user;
    }

    if (user) {
      const { error: profileError } = await svc.from('profiles').upsert({
        id: user.id,
        email: cleanEmail,
        first_name: metadata.firstName,
        last_name: metadata.lastName,
        name: metadata.fullName,
        phone: metadata.phone,
        role: safeRole,
        role_label: safeRole,
        account_type: safeType,
        role_type: roleType,
        allowed_platform: allowedPlatform,
        sales_agent_id: metadata.salesAgentId,
        is_verified: true,
        is_active: true
      }, { onConflict: 'id' });
      if (profileError) {
        return res.status(400).json({ success: false, message: profileError.message || 'Could not save the staff profile.' });
      }
    }

    // Keep the legacy directory in step with Supabase Auth. The client also
    // writes this via RPC, but that RPC fails once this endpoint marks the
    // request 'approved' — so the hash must be written server-side here.
    const directoryRow = {
      id: existingProfile?.id || user?.id || `usr-${Date.now()}`,
      email: cleanEmail,
      password: clientPasswordHash(password),
      first_name: metadata.firstName,
      last_name: metadata.lastName,
      name: metadata.fullName,
      phone: metadata.phone,
      role: safeRole,
      account_type: safeType,
      sales_agent_id: metadata.salesAgentId,
      approved_by_email: 'info@maaashapuraentrprises.online',
      is_active: true,
      updated_at: new Date().toISOString()
    };
    const { error: directoryError } = await svc.from('crm_users').upsert(directoryRow, { onConflict: 'email' });
    if (directoryError) {
      return res.status(400).json({ success: false, message: directoryError.message || 'Could not save the staff directory row.' });
    }

    await svc.from('staff_requests').update({ status: 'approved', decided_at: new Date().toISOString() }).eq('id', row.id);
    return res.json({ success: true, userId: user?.id || null, email: cleanEmail, accountType: safeType });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'OTP verification failed.' });
  }
};
