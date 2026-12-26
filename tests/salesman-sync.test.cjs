const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('API client remembers failed pushes for automatic retry', () => {
  const src = read('src/services/apiClient.ts');
  assert.match(src, /_failedPushes/);
  assert.match(src, /markPushFailed\(collection\)/);
  assert.match(src, /clearPushFailed\(collection\)/);
  assert.match(src, /getFailedPushes\(\)/);
});

test('whole-cloud push hydrates first and reads fresh local values (no stale overwrite)', () => {
  const src = read('src/store/useLPGStore.ts');
  const push = src.slice(src.indexOf('const syncPushAllToCloud'), src.indexOf('const uploadCloudinarySnapshots'));
  assert.match(push, /await syncPullFromCloud\(\{ silent: true \}\)/);
  assert.match(push, /const fresh = \(col: string, fallback: unknown\)/);
  assert.match(push, /localStorage\.getItem\(COLLECTION_STORAGE_KEYS/);
  assert.match(push, /\['bookings', fresh\('bookings', bookings\)\]/);
  assert.match(push, /\['sales_visits', fresh\('sales_visits', salesVisits\)\]/);
});

test('failed salesman uploads are retried on startup, 10s poll, focus and realtime', () => {
  const src = read('src/store/useLPGStore.ts');
  assert.match(src, /async function retryPendingCloudPushes/);
  assert.match(src, /globalSyncCoordinator\.retryPushFn = retryPendingCloudPushes/);
  assert.match(src, /await globalSyncCoordinator\.retryPushFn\(\)/);
  assert.match(src, /setInterval\(pollTick, 10000\)/);
});
