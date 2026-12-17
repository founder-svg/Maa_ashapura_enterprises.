/**
 * Business-data reset (owner-approved 2026-12-17): clears CRM entries from
 * Supabase while preserving staff/auth accounts, roles, approval requests,
 * product catalogue, sales-team roster, saved banks, agency/Tally/mail config.
 *
 * Guards: requires `--confirm-reset` AND an existing complete JSON backup.
 * Usage: node scripts/reset-business-data.cjs --confirm-reset
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const env = loadEnv(path.join(root, 'server', '.env'));
const prod = loadEnv(path.join(root, '.env.production'));
const url = (prod.VITE_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
const key = env.SUPABASE_SERVICE_ROLE_KEY;

const COLLECTIONS_TO_CLEAR = [
  'customers', 'invoices', 'receipts', 'bookings', 'purchases', 'deliveries',
  'movements', 'sales_visits', 'drive_files', 'audit_logs', 'expenses'
];
const TABLES_TO_CLEAR = [
  ['deleted_records', 'deleted_at'],
  ['invoice_numbers', 'invoice_number'],
  ['sales_pings', 'id'],
  ['invoices', 'id'], ['customers', 'id'], ['payment_receipts', 'id'],
  ['bookings', 'id'], ['expenses', 'id'], ['inventory_movements', 'id'],
  ['sales_visits', 'id'], ['drive_files', 'id'], ['audit_logs', 'id'], ['deliveries', 'id']
];
const KEEP = ['products', 'sales_team', 'saved_bank_accounts', 'agency', 'tally_mapping', 'email_gateway_config'];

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
async function countOf(table, filter) {
  const res = await fetch(`${url}/rest/v1/${table}?${filter}=not.is.null&select=${filter}`, {
    headers: headers({ Prefer: 'count=exact' })
  });
  const range = res.headers.get('content-range') || '';
  return Number(range.split('/')[1] || 0);
}

(async () => {
  if (!process.argv.includes('--confirm-reset')) {
    console.error('REFUSED: pass --confirm-reset to execute the business-data reset.');
    process.exit(2);
  }
  if (!url || !key) throw new Error('Supabase URL / service role key missing.');
  const backup = latestBackup();
  if (!backup) throw new Error('No complete backup found in backups/full-backup-* — aborting.');
  console.log(`BACKUP VERIFIED: ${backup}`);
  console.log('PRESERVED:', KEEP.join(', '), '+ all auth/profiles/staff_requests/crm_users');

  for (const name of COLLECTIONS_TO_CLEAR) {
    const res = await fetch(`${url}/rest/v1/lpg_crm_sync?id=eq.mae_${name}`, {
      method: 'PATCH', headers: headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ payload: [], updated_at: new Date().toISOString() })
    });
    console.log(` collection ${name}: ${res.ok ? 'cleared' : 'HTTP ' + res.status}`);
    if (!res.ok) throw new Error(`Failed to clear collection ${name}`);
  }

  for (const [table, col] of TABLES_TO_CLEAR) {
    const before = await countOf(table, col);
    const res = await fetch(`${url}/rest/v1/${table}?${col}=not.is.null`, {
      method: 'DELETE', headers: headers({ Prefer: 'return=minimal' })
    });
    console.log(` table ${table}: ${before} row(s) ${res.ok ? 'deleted' : 'HTTP ' + res.status}`);
    if (!res.ok) throw new Error(`Failed to clear table ${table}`);
  }

  const kept = {};
  for (const name of KEEP.filter((n) => !['agency', 'tally_mapping'].includes(n))) {
    const res = await fetch(`${url}/rest/v1/lpg_crm_sync?id=eq.mae_${name}&select=payload`, { headers: headers() });
    const rows = await res.json().catch(() => []);
    kept[name] = Array.isArray(rows[0]?.payload) ? rows[0].payload.length : (rows[0]?.payload ? 1 : 0);
  }
  console.log('PRESERVED COUNTS', JSON.stringify(kept));
  const staff = await fetch(`${url}/rest/v1/staff_requests?select=id`, { headers: headers({ Prefer: 'count=exact' }) });
  const profiles = await fetch(`${url}/rest/v1/profiles?select=id`, { headers: headers({ Prefer: 'count=exact' }) });
  console.log('staff_requests', staff.headers.get('content-range'), 'profiles', profiles.headers.get('content-range'));
  console.log('BUSINESS DATA RESET COMPLETE');
})().catch((e) => { console.error('RESET FAILED', e.message); process.exit(1); });
