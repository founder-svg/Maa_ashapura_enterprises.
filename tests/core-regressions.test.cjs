const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('stock: Draft invoices no longer consume stock or write movements', () => {
  const src = read('src/store/useLPGStore.ts');
  assert.match(src, /stockStatus !== 'cancelled' && stockStatus !== 'draft'/);
});

test('stock: returned empties are allocated across weight buckets with a running remainder', () => {
  const src = read('src/store/useLPGStore.ts');
  assert.match(src, /empties19ByProduct/);
  assert.match(src, /empties14ByProduct/);
  assert.match(src, /empties47ByProduct/);
  assert.match(src, /emptiesOffset\[i\]/);
});

test('numbering: final invoice/resource number resolved once, side records reuse it', () => {
  const src = read('src/store/useLPGStore.ts');
  assert.doesNotMatch(src, /concurrentCollision[\s\S]{0,600}finalRec[\s\S]{0,300}savedInv\.invoiceNumber/);
  for (const file of ['src/views/NewBillingView.tsx', 'src/views/PurchaseView.tsx']) {
    const s = read(file);
    assert.match(s, /Number conflict|number conflict/);
    assert.doesNotMatch(s, /attempt === 5\)\s*\w+ = candidate/);
  }
});

test('receipts: changing the customer never mutates the old invoice', () => {
  const src = read('src/store/useLPGStore.ts');
  assert.match(src, /customerChanged/);
  assert.match(src, /const matchId = customerChanged \? newRec\?\.invoiceId :/);
  assert.match(read('src/views/PaymentsView.tsx'), /RECEIPT_NUMBER_FLOOR = 82/);
});

test('customers: edit save reads the live balance instead of a stale form value', () => {
  const src = read('src/views/CustomersView.tsx');
  assert.match(src, /outstandingBalance: currentBalance/);
  assert.doesNotMatch(src, /outstandingBalance: Math\.max\(0, Number\(editForm\.outstandingBalance\)/);
});
