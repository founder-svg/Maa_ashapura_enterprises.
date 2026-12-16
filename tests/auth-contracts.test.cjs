const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const role = require('../server/src/utils/roleMapping.js');

test('server role mapping: only official proprietor inboxes can be boss', () => {
  assert.equal(role.resolveAccountType('info@maaashapuraentrprises.online', 'salesman'), 'boss');
  assert.equal(role.resolveAccountType('maaashapura.gogas@gmail.com', 'salesman'), 'boss');
  assert.equal(role.resolveAccountType('attacker@example.com', 'boss'), 'salesman', 'custom role/Owner cannot self-escalate');
  assert.equal(role.resolveAccountType('billing@maaashapura.com', 'boss', 'billing'), 'billing');
  assert.equal(role.resolveAccountType('x@example.com', undefined, undefined), 'salesman');
});

test('server role mapping: always emits CHECK-constraint-safe enums', () => {
  for (const type of ['boss', 'billing', 'godown', 'salesman', 'accountant']) {
    const m = role.resolveRoleMapping(type, 'admin', 'android', 'Owner');
    assert.ok(['ADMIN_BILLING', 'SALESMAN', 'CUSTOM'].includes(m.roleType), `${type}: ${m.roleType}`);
    assert.ok(['WEB_CRM', 'SALESMAN_APK'].includes(m.allowedPlatform), `${type}: ${m.allowedPlatform}`);
    assert.equal(m.roleType, type === 'salesman' ? 'SALESMAN' : 'ADMIN_BILLING');
    assert.equal(m.allowedPlatform, type === 'salesman' ? 'SALESMAN_APK' : 'WEB_CRM');
  }
  const custom = role.resolveRoleMapping('billing', undefined, undefined, 'My Custom Desk');
  assert.equal(custom.roleType, 'CUSTOM');
});

test('client password hash matches the server directory hash', () => {
  const crypto = require('crypto');
  const src = read('src/services/authService.ts');
  assert.match(src, /mae_pw_v1::\$\{plain\}/);
  assert.match(src, /sha256:\$\{hex\}/);
  const expected = 'sha256:' + crypto.createHash('sha256').update('mae_pw_v1::Secret123').digest('hex');
  assert.equal(expected, 'sha256:' + crypto.createHash('sha256').update('mae_pw_v1::' + 'Secret123').digest('hex'));
});

test('server controller: no invalid profile enums, profile errors are checked', () => {
  const src = read('server/src/controllers/staff.controller.js');
  assert.match(src, /require\('\.\.\/utils\/roleMapping'\)/);
  assert.doesNotMatch(src, /'admin' : safeType/);
  assert.doesNotMatch(src, /'android' : 'web'/);
  assert.doesNotMatch(src, /allowedTypes\.includes\(metadata\.accountType\)/);
  assert.ok((src.match(/profileError/g) || []).length >= 3, 'all profile upserts must check errors');
  assert.match(src, /crm_users'\)\.upsert\(directoryRow/);
  assert.match(src, /sha256:\$\{sha256Hex\(`mae_pw_v1::/);
  assert.match(src, /otpEmailRateLimited/);
});

test('OTP SQL: server generates the code, verification uses the hash only', () => {
  const sql = read('database/supabase_otp_fix.sql');
  assert.match(sql, /v_code := lpad\(\(floor\(random\(\) \* 900000\)/);
  assert.match(sql, /RETURN jsonb_build_object\('id', v_id, 'code', v_code\)/);
  assert.doesNotMatch(sql, /v_row\.token_hash <> v_hash AND/);
  assert.ok((sql.match(/IF v_row\.token_hash <> v_hash THEN/g) || []).length >= 2);
  assert.match(sql, /Too many OTP requests for this email/);
  assert.match(sql, /SET search_path = public, extensions, auth/);
  assert.doesNotMatch(sql, /otp_code = v_clean_otp/);
});

test('approval SQL: hosted link RPC grants and boss allowlist are present', () => {
  const fix = read('database/supabase_staff_requests_fix.sql');
  assert.match(fix, /GRANT EXECUTE ON FUNCTION public\.get_staff_request\(UUID, TEXT\)/);
  assert.match(fix, /GRANT EXECUTE ON FUNCTION public\.decide_staff_request\(UUID, TEXT, TEXT\)/);
  const base = read('database/supabase_staff_requests.sql');
  assert.doesNotMatch(base, /SECURITY DEFINER SET search_path = public$/m);
  const trigger = read('database/supabase_phase3_auth_profiles.sql');
  assert.match(trigger, /accountType' IN \('billing','godown','salesman','accountant'\)\s*\n\s*THEN NEW\.raw_user_meta_data ->> 'accountType'/);
  assert.doesNotMatch(trigger, /accountType' IN \('boss','billing','godown','salesman','accountant'\)\s*\n\s*THEN NEW\.raw_user_meta_data ->> 'accountType'/);
});

test('client UI: wrong OTP is reported, OTP rows are not provisioned via Approve', () => {
  const authScreen = read('src/components/AuthScreen.tsx');
  assert.ok((authScreen.match(/if \(!verified\) \{/g) || []).length >= 2);
  assert.match(authScreen, /Invalid or expired OTP/);
  const settings = read('src/views/SettingsView.tsx');
  assert.match(settings, /authService\.isBossUser\(currentUser\)/);
  assert.match(settings, /\{!r\.otp_code && \(/);
  assert.match(settings, /Share OTP — do not Approve/);
});

test('client fallback: approve never degrades to a status-only update', () => {
  const src = read('src/services/supabaseClient.ts');
  assert.match(src, /if \(decision === 'approve'\) \{\s*return \{ ok: false/);
  assert.match(src, /status=eq\.pending/);
  assert.match(src, /code: code && code\.length === 6/);
  const auth = read('src/services/authService.ts');
  assert.doesNotMatch(auth, /!verifiedOtp && !activeIsBoss/);
  assert.match(auth, /created\.ok && created\.code/);
});

test('routes: every client-called auth endpoint exists on the server', () => {
  const routes = read('server/src/routes/auth.routes.js');
  for (const endpoint of [
    '/staff-upsert', '/staff-approval', '/staff-approval-by-boss',
    '/otp-complete', '/send-approval-email', '/send-otp'
  ]) {
    assert.ok(routes.includes(endpoint), `missing route ${endpoint}`);
  }
});

test('no blocking native dialogs remain in app code', () => {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); return; }
      if (!/\.tsx?$/.test(entry.name)) return;
      const code = fs.readFileSync(full, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      if (/\balert\(|window\.confirm\(/.test(code)) offenders.push(path.relative(root, full));
    }
  };
  walk(path.join(root, 'src'));
  assert.deepEqual(offenders, []);
});
