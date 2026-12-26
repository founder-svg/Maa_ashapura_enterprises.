const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
require('./helpers/ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const { DEFAULT_CRM_SETTINGS } = require('../src/data/crmSettings.ts');

test('CRM settings defaults cover billing style, print style and update notes', () => {
  assert.equal(DEFAULT_CRM_SETTINGS.version, '1.0.5');
  assert.match(DEFAULT_CRM_SETTINGS.whatsNew, /bookings|upload/i);
  assert.equal(DEFAULT_CRM_SETTINGS.billing.invoiceTitle, 'GST TAX INVOICE');
  assert.equal(typeof DEFAULT_CRM_SETTINGS.billing.showLogo, 'boolean');
  assert.equal(typeof DEFAULT_CRM_SETTINGS.billing.bankDetailsByDefault, 'boolean');
  assert.equal(DEFAULT_CRM_SETTINGS.print.paper, 'A4');
  assert.equal(typeof DEFAULT_CRM_SETTINGS.print.fontSize, 'number');
  assert.ok(DEFAULT_CRM_SETTINGS.print.footerText.length > 0);
});

test('CRM settings are synced to every account (pull, push, snapshots, vault)', () => {
  const s = read('src/store/useLPGStore.ts');
  assert.match(s, /CRM_SETTINGS: 'mae_crm_settings'/);
  assert.match(s, /apiClient\.syncCollection\('crm_settings', saved/);
  assert.match(s, /\['crm_settings', setCrmSettings, STORAGE_KEYS\.CRM_SETTINGS\]/);
  assert.match(s, /col === 'crm_settings'/);
  assert.match(s, /\['crm_settings', crmSettings\]/);
  assert.match(s, /\['crmSettings', \(vault as any\)\.crmSettings\]/);
});

test('Settings module is visible to every role but master controls stay boss-only', () => {
  const auth = read('src/types/auth.ts');
  for (const role of ['boss:', 'billing:', 'godown:', 'salesman:', 'accountant:']) {
    const block = auth.slice(auth.indexOf(role), auth.indexOf(role) + 500);
    assert.match(block, /'settings'/, `${role} missing settings tab`);
  }
  const view = read('src/views/SettingsView.tsx');
  assert.match(view, /Billing Style/);
  assert.match(view, /Print Style/);
  assert.match(view, /Save &amp; Sync Settings/);
  assert.match(view, /\{isBossSession && \(\s*<>/);
  assert.match(view, /Master settings.*can only be changed by the proprietor/);
});

test('Billing and print styles actually affect invoice print and PDF', () => {
  const modal = read('src/components/InvoicePrintModal.tsx');
  assert.match(modal, /crmSettings\.billing\.showLogo/);
  assert.match(modal, /crmSettings\.billing\.showGstin/);
  assert.match(modal, /crmSettings\.billing\.showTerms/);
  assert.match(modal, /crmSettings\.billing\.showSignature/);
  assert.match(modal, /crmSettings\.print\.footerText/);
  const pdf = read('src/utils/lpgPdfGenerator.ts');
  assert.match(pdf, /crmSettings\.billing\.invoiceTitle/);
  assert.match(pdf, /fontScale/);
  assert.match(pdf, /crmSettings\.print\.watermarkText/);
});

test('Synced app updates are announced once on every account', () => {
  const app = read('src/App.tsx');
  assert.match(app, /mae_seen_app_update/);
  assert.match(app, /Update \$\{crmSettings\.version\}/);
});
