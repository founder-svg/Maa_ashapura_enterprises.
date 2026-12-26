const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('bookings are mirrored into the relational bookings table', () => {
  const client = read('src/services/supabaseClient.ts');
  assert.match(client, /async pushBookingRow\(/);
  assert.match(client, /rest\/v1\/bookings/);
  const store = read('src/store/useLPGStore.ts');
  assert.match(store, /supabaseRestService\.pushBookingRow\(bookingToStore\)/);
});

test('salesman app waits for cloud upload and reports failures honestly', () => {
  const store = read('src/store/useLPGStore.ts');
  const booking = store.slice(store.indexOf('const addBooking'), store.indexOf('const updateBookingStatus'));
  const visit = store.slice(store.indexOf('const addSalesVisit'), store.indexOf('const updateSalesVisit'));
  assert.match(booking, /const addBooking = \(b: Booking\): Promise<boolean>/);
  assert.match(booking, /return uploadPromise;/);
  assert.match(visit, /const addSalesVisit = \(visit: SalesVisitOrder\): Promise<boolean>/);
  assert.match(visit, /return uploadPromise;/);
  const app = read('src/views/SalesmanMobileApp.tsx');
  assert.match(app, /await Promise\.all\(\[\s*addSalesVisit\(newVisit\),/);
  assert.match(app, /Cloud upload will auto-retry when online/);
});
