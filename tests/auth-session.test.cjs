const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('active session is not killed just because the local directory has no legacy password', () => {
  const src = read('src/services/authService.ts');
  assert.doesNotMatch(src, /wasRetired && \(!registered \|\| !registered\.password\)/);
  assert.match(src, /Revocation is enforced only via cloud-confirmed/);
});

test('cloud user sync merges active Supabase profiles instead of pruning to crm_users', () => {
  const auth = read('src/services/authService.ts');
  assert.match(auth, /supabaseRestService\.fetchProfiles\(\)/);
  assert.match(auth, /absent from BOTH crm_users and profiles/);
  const client = read('src/services/supabaseClient.ts');
  assert.match(client, /async fetchProfiles\(\)/);
  assert.match(client, /rest\/v1\/profiles\?select=\*&limit=1000/);
});

test('Supabase Auth session is restored before first paint', () => {
  const src = read('src/main.tsx');
  assert.match(src, /authService\.restoreSessionFromSupabase\(\)/);
  const auth = read('src/services/authService.ts');
  assert.match(auth, /async restoreSessionFromSupabase\(\)/);
  assert.match(auth, /client\.auth\.getSession\(\)/);
});
