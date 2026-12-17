const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('UI shell: error boundary, toast host, route guard and lazy-loading fallbacks are wired', () => {
  const main = read('src/main.tsx');
  assert.match(main, /<ErrorBoundary>/);
  const app = read('src/App.tsx');
  assert.match(app, /<FeedbackHost\s*\/>/);
  assert.match(app, /<ProtectedRoute/);
  assert.match(app, /lazy\(\(\) => import/);
  assert.ok((app.match(/<Suspense\b/g) || []).length >= 2);
});

test('UX: all 15 navigation modules are present in the sidebar labels', () => {
  const sidebar = read('src/components/Sidebar.tsx');
  const labels = ['Dashboard', 'Quick GST Billing', 'Invoices & Sales', 'Bookings & Refills', 'Purchases',
    'Salesman GPS & Visits', 'Cylinders & Stock', 'Add New Customer', 'Customers', 'Payments & Receipts',
    'Expenses & Cashbook', 'Cloud Drives & Vault', 'Data Manager', 'Reports & GST (GSTR-1)', 'Agency Settings'];
  for (const label of labels) {
    assert.ok(sidebar.includes(label.replace('&', '&amp;')) || sidebar.includes(label), `missing nav label: ${label}`);
  }
});

test('UX: factory reset preserves agency/catalog/team/banks and clears only entries', () => {
  const src = read('src/store/useLPGStore.ts');
  const block = src.slice(src.indexOf('const factoryResetAllData'), src.indexOf('return {', src.indexOf('const factoryResetAllData')));
  assert.match(block, /const keptAgency = agency/);
  assert.match(block, /const keptSalesTeam = salesTeam/);
  assert.match(block, /const keptBanks = savedBankAccounts/);
  assert.match(block, /setCustomers\(\[\]\)/);
  assert.match(block, /setInvoices\(\[\]\)/);
  assert.doesNotMatch(block, /setSavedBankAccounts\(\[\]\)/);
  assert.doesNotMatch(block, /setProducts\(initialProducts\)[\s\S]*setSalesTeam\(\[\]\)/);
});

test('reset script is guarded and never touches staff/auth/config tables', () => {
  const src = read('scripts/reset-business-data.cjs');
  assert.match(src, /--confirm-reset/);
  assert.match(src, /No complete backup found/);
  assert.doesNotMatch(src, /DELETE FROM (profiles|staff_requests|crm_users|auth)/i);
  assert.match(src, /staff_requests\?select=id/);
});

test('backup/export tools exist and redact secrets in PDFs', () => {
  for (const file of ['scripts/backup-all.cjs', 'scripts/export-preserved-config.cjs']) {
    const src = read(file);
    assert.match(src, /\[REDACTED\]/);
    assert.match(src, /WinAnsiEncoding/);
  }
});
