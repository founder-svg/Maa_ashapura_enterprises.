const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
require('./helpers/ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const { DEFAULT_GST_PROFILES } = require('../src/data/gstProfiles.ts');

test('GST certificate profile is preloaded with the registered details', () => {
  const p = DEFAULT_GST_PROFILES[0];
  assert.equal(p.gstin, '24BBEPT3651G2ZN');
  assert.equal(p.legalName, 'THACKER LAVKUMAR MAHESHBHAI');
  assert.equal(p.tradeName, 'MAA ASHAPURA ENTERPRISE');
  assert.equal(p.stateCode, '24');
  assert.equal(p.pinCode, '370110');
  assert.match(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(p.gstin) ? 'ok' : 'bad', /ok/);
  assert.equal(p.isDefault, true);
  assert.ok(fs.existsSync(path.join(root, 'public', 'gst-certificate.pdf')));
});

test('GST profiles are synced to every user (pull, push, snapshots, vault)', () => {
  const store = read('src/store/useLPGStore.ts');
  assert.match(store, /GST_PROFILES: 'mae_lpg_gst_profiles'/);
  assert.match(store, /apiClient\.syncCollection\('gst_profiles', next/);
  assert.match(store, /\['gst_profiles', setGstProfiles, STORAGE_KEYS\.GST_PROFILES\]/);
  assert.match(store, /\['gst_profiles', gstProfiles\]/);
  assert.match(store, /\['gstProfiles', \(vault as any\)\.gstProfiles\]/);
  const data = read('src/views/DataView.tsx');
  assert.match(data, /gstProfiles, crmSettings, purchases/);
});

test('Settings exposes saved-profile selection, manual entry and certificate link', () => {
  const s = read('src/views/SettingsView.tsx');
  assert.match(s, /GST Details &amp; Certificate/);
  assert.match(s, /\+ Manual Entry/);
  assert.match(s, /View GST Certificate/);
  assert.match(s, /saveGstProfile\(\{/);
  assert.match(s, /synced to all users, web app and desktop app/);
});

test('Billing auto-loads a supplier GST profile and allows manual buyer GSTIN', () => {
  const b = read('src/views/NewBillingView.tsx');
  assert.match(b, /Supplier GST Details \(auto-load\)/);
  assert.match(b, /Buyer GSTIN \(manual entry\)/);
  assert.match(b, /manualGstinEnabled \? 'yes' : 'no'/);
  assert.match(b, /disabled=\{!manualGstinEnabled\}/);
  assert.match(b, /manualGstinEnabled && manualCustomerGstin\.trim\(\)/);
  assert.match(b, /supplierGstProfileId: selectedGstProfile\?\.id/);
  assert.match(b, /supplierGstin: selectedGstProfile\?\.gstin/);
  assert.match(b, /selectedCustomer\.gstin/);
});

test('Printed invoice and PDF use the supplier GST identity with agency fallback', () => {
  const print = read('src/components/InvoicePrintModal.tsx');
  assert.match(print, /invoice\.supplierGstin \|\| agency\.gstin/);
  const pub = read('src/components/PublicBillView.tsx');
  assert.match(pub, /invoice\.supplierGstin \|\| agency\.gstin/);
  const pdf = read('src/utils/lpgPdfGenerator.ts');
  assert.match(pdf, /supplierGstin \|\| agency\?\.gstin \|\| '24BBEPT3651G2ZN'/);
});
