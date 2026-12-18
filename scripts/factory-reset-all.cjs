/**
 * Complete CRM data reset (owner-approved 2026-12-18).
 * Wipes every business record and configuration collection from Supabase;
 * keeps staff auth accounts, profiles, directory and approval requests.
 *
 * Guard: requires --confirm-full-reset and an existing complete backup.
 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const env = loadEnv(path.join(root, 'server', '.env'));
const prod = loadEnv(path.join(root, '.env.production'));
const url = (prod.VITE_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const KEEP_FROM_SYNC = 'mae_email_gateway_config';

const TABLES_TO_CLEAR = [
  'invoices', 'customers', 'payment_receipts', 'bookings', 'expenses',
  'inventory_movements', 'sales_visits', 'drive_files', 'audit_logs',
  'deliveries', 'deleted_records', 'invoice_numbers', 'sales_pings', 'tally_mapping', 'sales_team'
];
const TABLES_TO_KEEP = ['profiles', 'crm_users', 'staff_requests', 'organizations'];

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0 && !line.startsWith('#')) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, '');
  }
  return out;
}
function headers(extra = {}) {
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra };
}
function latestBackup() {
  const dir = path.join(root, 'backups');
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir)
    .filter((d) => d.startsWith('full-backup-') && fs.existsSync(path.join(dir, d, 'crm-complete-backup.json')))
    .sort().pop() || null;
}

(async () => {
  if (!process.argv.includes('--confirm-full-reset')) {
    console.error('REFUSED: pass --confirm-full-reset to execute the complete data reset.');
    process.exit(2);
  }
  if (!url || !key) throw new Error('Supabase URL / service role key missing');
  const backup = latestBackup();
  if (!backup) throw new Error('No complete backup found — aborting.');
  console.log('BACKUP VERIFIED:', backup);
  console.log('KEEPING: Supabase Auth users, profiles, crm_users, staff_requests, organizations, mail relay config');

  const sync = await (await fetch(`${url}/rest/v1/lpg_crm_sync?select=id`, { headers: headers() })).json();
  for (const row of sync) {
    if (row.id === KEEP_FROM_SYNC) { console.log(' kept sync row', row.id); continue; }
    const res = await fetch(`${url}/rest/v1/lpg_crm_sync?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH', headers: headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ payload: [], updated_at: new Date().toISOString() })
    });
    console.log(` sync ${row.id}: ${res.ok ? 'emptied' : 'HTTP ' + res.status}`);
    if (!res.ok) throw new Error(`Failed to clear sync row ${row.id}`);
  }

  for (const table of TABLES_TO_CLEAR) {
    const filterCol = table === 'invoice_numbers' ? 'invoice_number'
      : table === 'deleted_records' ? 'deleted_at' : 'id';
    const res = await fetch(`${url}/rest/v1/${table}?${filterCol}=not.is.null`, {
      method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
    }).catch(() => null);
    if (!res || !res.ok) throw new Error(`Failed to clear ${table}: ${res ? 'HTTP ' + res.status : 'network error'}`);
    console.log(` table ${table}: cleared`);
  }

  // Report final state.
  const syncAfter = await (await fetch(`${url}/rest/v1/lpg_crm_sync?select=id,payload`, { headers: headers() })).json();
  for (const r of syncAfter) {
    const n = Array.isArray(r.payload) ? r.payload.length : (r.payload ? 1 : 0);
    console.log(' AFTER sync', r.id, n);
  }
  for (const t of TABLES_TO_KEEP) {
    const r = await fetch(`${url}/rest/v1/${t}?select=id&limit=0`, { headers: headers({ Prefer: 'count=exact' }) });
    console.log(' KEPT table', t, r.headers.get('content-range'));
  }
  console.log('COMPLETE DATA RESET DONE');
})().catch((e) => { console.error('RESET FAILED', e.message); process.exit(1); });
