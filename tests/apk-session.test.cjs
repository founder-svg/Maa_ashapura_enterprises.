const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('only cloud-confirmed revocation can terminate an active session', () => {
  const src = read('src/services/authService.ts');
  assert.match(src, /const confirmedRevocations = new Set<string>\(\)/);
  const active = src.slice(src.indexOf('getActiveUser():'), src.indexOf('setActiveUser(user:'));
  assert.doesNotMatch(active, /getRevokedEmails\(\)/);
  assert.match(active, /!confirmedRevocations\.has\(parsed\.email\.toLowerCase\(\)\)/);
  const restore = src.slice(src.indexOf('async restoreSessionFromSupabase'), src.indexOf('const meta = session.user.user_metadata'));
  assert.doesNotMatch(restore, /getRevokedEmails\(\)/);
  assert.match(restore, /confirmedRevocations\.has\(email\)/);
  const sync = src.slice(src.indexOf('async syncUsersFromCloud'), src.indexOf('async saveUserToCloud'));
  assert.match(sync, /confirmedRevocations\.add\(emailKey\)/);
  assert.match(sync, /confirmedRevocations\.delete\(emailKey\)/);
  assert.doesNotMatch(sync, /revoked\.has\(active\.email\.toLowerCase\(\)\)/);
});

test('Android APK rejects non-salesman logins with a clear message', () => {
  const src = read('src/components/AuthScreen.tsx');
  assert.match(src, /isSalesmanApk && user\.accountType !== 'salesman'/);
  assert.match(src, /exclusively for Field Salesmen/);
  assert.match(src, /ramesh@maaashapura\.com/);
});
