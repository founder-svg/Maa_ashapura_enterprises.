const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('no shared godown fallback coordinates are assigned to salesmen without GPS', () => {
  const store = read('src/store/useLPGStore.ts');
  const merge = store.slice(store.indexOf('function mergeRegisteredSalesmen'), store.indexOf('type StockBucketKey'));
  assert.match(merge, /latitude: 0,\s*longitude: 0/);
  const gpsPull = store.slice(store.indexOf('const pullSalesGpsFromCloud'), store.indexOf('// Keep the latest pull implementations reachable'));
  assert.doesNotMatch(gpsPull, /Number\((r|p)\.latitude\) \|\| 23\.1182/);
  assert.match(gpsPull, /latitude: Number\(r\.latitude\) \|\| 0/);
  assert.match(gpsPull, /latitude: Number\(p\.latitude\) \|\| 0/);
  const apk = read('src/views/SalesmanMobileApp.tsx');
  assert.doesNotMatch(apk, /matchedAgent\.latitude \|\| 23\.1182/);
});

test('live map skips zero/awaiting-GPS pins and GPS rows upsert per agent id', () => {
  const map = read('src/components/LiveSalesMap.tsx');
  assert.match(map, /!\(nLat === 0 && nLng === 0\)/);
  const client = read('src/services/supabaseClient.ts');
  assert.match(client, /rest\/v1\/sales_team\?on_conflict=id/);
  assert.match(client, /id: agent\.id/);
  const apk = read('src/views/SalesmanMobileApp.tsx');
  assert.match(apk, /salesAgentId: agent\.id/);
});
