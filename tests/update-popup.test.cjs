const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
require('./helpers/ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const { DEFAULT_CRM_SETTINGS, UPDATE_DOWNLOAD_LINKS } = require('../src/data/crmSettings.ts');

test('update popup is wired to bundle checks and one-tap refresh', () => {
  const app = read('src/App.tsx');
  assert.match(app, /<UpdateModal/);
  assert.match(app, /mae-bundle-update-ready/);
  assert.match(app, /__maeHardReset/);
  assert.match(app, /mae_seen_crm_version/);
  const main = read('src/main.tsx');
  assert.match(main, /mae-bundle-update-ready/);
  const check = main.slice(main.indexOf('const checkForAppUpdate'), main.indexOf('void checkForAppUpdate()'));
  assert.doesNotMatch(check, /window\.location\.reload/);
  const modal = read('src/components/UpdateModal.tsx');
  assert.match(modal, /Update Now/);
  assert.match(modal, /Windows Setup \(\.exe\)/);
  assert.match(modal, /Salesman APK/);
});

test('release download links point to GitHub v1.0.3 assets', () => {
  assert.match(UPDATE_DOWNLOAD_LINKS.installer, /releases\/latest\/download\/Maa-Ashapura-CRM-Setup\.exe$/);
  assert.match(UPDATE_DOWNLOAD_LINKS.apk, /releases\/latest\/download\/Maa-Ashapura-Sales-Tracker\.apk$/);
  assert.equal(DEFAULT_CRM_SETTINGS.version, '1.0.3');
});
