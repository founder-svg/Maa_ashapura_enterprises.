const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/ts.cjs');

const gst = require('../src/utils/gstCalculator.ts');
const numbering = require('../src/utils/numbering.ts');
const dates = require('../src/utils/dateUtils.ts');

test('GST: intra-state CGST+SGST reconciles exactly to the taxable slab', () => {
  for (const [qty, rate, slab] of [[1, 1000, 5], [3, 1780, 12], [2, 999.99, 18]]) {
    const r = gst.calculateLineGST(qty, rate, 0, slab, false);
    assert.equal(Math.round((r.cgstAmount + r.sgstAmount) * 100), Math.round((r.taxableAmount * slab / 100) * 100));
    assert.equal(Math.round(r.totalAmount * 100), Math.round((r.taxableAmount + r.totalTax) * 100));
  }
});

test('GST: inter-state uses IGST only and NaN inputs cannot poison totals', () => {
  const a = gst.calculateLineGST(2, 1000, 0, 5, true);
  assert.equal(a.cgstAmount, 0);
  assert.equal(a.sgstAmount, 0);
  assert.ok(a.igstAmount > 0);
  const bad = gst.calculateLineGST(NaN, undefined, NaN, NaN, false);
  assert.equal(bad.totalAmount, 0);
});

test('GST: number-to-words carries paise over to rupees', () => {
  assert.match(gst.numberToWordsINR(9.999), /Ten Rupees/);
  assert.equal(gst.numberToWordsINR(0), 'Zero Rupees Only');
  assert.match(gst.formatINR(145200.5), /1,45,200\.50/);
});

test('numbering: gapless lowest-missing, prefix filter, zero-pad width', () => {
  assert.equal(numbering.getNextAvailableInvoiceNumber(['MAE/2026-27/001', 'MAE/2026-27/002', 'MAE/2026-27/004']), 'MAE/2026-27/003');
  assert.equal(numbering.getNextAvailableInvoiceNumber(['MAE/2025-26/001'], { prefix: 'MAE/2026-27/', width: 5 }), 'MAE/2026-27/00001');
  assert.equal(numbering.trailingNumber('REC-0083'), 83);
  assert.equal(numbering.nextSequentialCode(['BK-090', 'BK-091'], (n) => `BK-${String(n).padStart(3, '0')}`, 91), 'BK-092');
});

test('dates: local ISO date never uses the UTC day', () => {
  const d = new Date(2026, 0, 1, 1, 30, 0); // 01:30 local IST -> UTC is previous day
  assert.equal(dates.toLocalISODate(d), '2026-01-01');
  const bad = new Date('not-a-date');
  assert.equal(dates.toLocalISODate(bad), dates.toLocalISODate(new Date()));
});
