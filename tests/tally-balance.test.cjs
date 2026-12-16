const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/ts.cjs');

const { generateTallyXML, formatTallyDate } = require('../src/utils/tallyExporter.ts');

// Only ledger entries and accounting allocations post to ledgers. The
// inventory-level <AMOUNT> is the stock-item value, not an extra credit.
function amounts(xml) {
  const blocks = [
    ...xml.matchAll(/<ALLLEDGERENTRIES\.LIST>([\s\S]*?)<\/ALLLEDGERENTRIES\.LIST>/g),
    ...xml.matchAll(/<ACCOUNTINGALLOCATIONS\.LIST>([\s\S]*?)<\/ACCOUNTINGALLOCATIONS\.LIST>/g)
  ];
  return blocks.map((m) => Number(m[1].match(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/)[1]));
}

test('Tally XML: a sales voucher balances (debits equal credits)', () => {
  const inv = {
    id: 'inv-test',
    invoiceNumber: 'MAE/2026-27/001',
    date: '2026-12-16',
    customerName: 'Test Customer',
    paymentMode: 'Credit',
    taxableTotal: 2000,
    cgstTotal: 50,
    sgstTotal: 50,
    igstTotal: 0,
    roundOff: 0,
    grandTotal: 2100,
    items: [
      { productName: '19kg Cylinder', quantity: 1, rate: 1000, taxableAmount: 1000 },
      { productName: '14kg Cylinder', quantity: 1, rate: 1000, taxableAmount: 1000 }
    ]
  };
  const xml = generateTallyXML([inv]);
  const sum = amounts(xml).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum) < 0.01, `voucher is out of balance by ${sum}`);
  const salesCredits = [...xml.matchAll(/<ACCOUNTINGALLOCATIONS\.LIST>[\s\S]*?<LEDGERNAME>LPG Sales Account<\/LEDGERNAME>[\s\S]*?<AMOUNT>([\d.]+)<\/AMOUNT>/g)];
  assert.equal(salesCredits.length, 2, 'sales must be credited once per item, never via a second standalone entry');
});

test('Tally XML: invalid dates are rejected loudly instead of silently backdated', () => {
  assert.equal(formatTallyDate('20261216'), '20261216');
  assert.equal(formatTallyDate('16-12-2026'), '20261216');
  assert.throws(() => formatTallyDate('garbage'), /Cannot export to Tally/);
});
