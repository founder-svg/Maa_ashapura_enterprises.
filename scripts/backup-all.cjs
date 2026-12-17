/**
 * Complete CRM backup: pulls every Supabase table + every lpg_crm_sync
 * collection + auth users, adds the local GitHub mirror/legacy vault, writes
 * JSON (full fidelity) and a section-wise PDF (secrets redacted).
 *
 * Usage: npm run backup
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const env = loadEnv(path.join(root, 'server', '.env'));
const prod = loadEnv(path.join(root, '.env.production'));
const url = (prod.VITE_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Supabase URL or service role key missing (server/.env + .env.production)');

const now = new Date();
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
const outDir = path.join(root, 'backups', `full-backup-${stamp}`);
fs.mkdirSync(path.join(outDir, 'collections'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'github-mirror'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'legacy-local'), { recursive: true });

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const SECTION_LABELS = {
  agency: 'Agency & Company Configuration',
  tally_mapping: 'Tally Mapping',
  customers: 'Customers',
  products: 'Products / Catalog',
  invoices: 'GST Invoices',
  receipts: 'Payment Receipts',
  bookings: 'Bookings',
  purchases: 'Purchases',
  deliveries: 'Deliveries',
  movements: 'Inventory Movements',
  expenses: 'Expenses',
  sales_team: 'Sales Team',
  sales_visits: 'Sales Visits / GPS Trails',
  drive_files: 'Cloud Drive Files',
  audit_logs: 'Audit Logs',
  saved_bank_accounts: 'Saved Bank Accounts',
  profiles: 'Staff Profiles',
  crm_users: 'Legacy Staff Directory',
  staff_requests: 'Staff Approval Requests',
  deleted_records: 'Deleted Record Tombstones',
  invoice_numbers: 'Invoice Number Claims',
  sales_pings: 'GPS Pings',
  organizations: 'Organizations'
};

function pad(n) { return String(n).padStart(2, '0'); }
function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0 && !line.startsWith('#')) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, '');
  }
  return out;
}
async function getJson(u, opts = {}) {
  const res = await fetch(u, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

(async () => {
  const backup = {
    meta: {
      application: 'Maa Ashapura Enterprises LPG CRM',
      capturedAt: now.toISOString(),
      source: `${url} (Supabase Postgres, service role)`,
      note: 'Full fidelity: password hashes, OTP codes and relay secrets are retained here. The PDF redacts those fields.'
    },
    collections: {},
    tables: {},
    authUsers: [],
    githubMirror: {},
    legacyVault: []
  };

  // 1) lpg_crm_sync collections — the canonical business data
  const syncRows = await getJson(`${url}/rest/v1/lpg_crm_sync?select=*&limit=10000`) || [];
  for (const row of syncRows) {
    const name = row.collection_name || String(row.id || '').replace(/^mae_/, '');
    backup.collections[name] = { updated_at: row.updated_at, payload: row.payload };
    fs.writeFileSync(path.join(outDir, 'collections', `${name}.json`), JSON.stringify(row.payload, null, 2));
  }

  // 2) every public table (discover via PostgREST OpenAPI)
  let openapi = await getJson(`${url}/rest/v1/`, { headers: { Accept: 'application/openapi+json' } });
  if (!openapi || !openapi.paths) openapi = await getJson(`${url}/rest/v1/`);
  let tables = Object.keys(openapi?.paths || {})
    .filter((p) => p.startsWith('/') && p !== '/' && !p.includes('/rpc/'))
    .map((p) => p.slice(1));
  // PostgREST occasionally serves a reduced root document; never ship a
  // backup missing the auth/profile tables because discovery came back empty.
  if (!tables.length) {
    tables = ['invoices', 'tally_mapping', 'expenses', 'drive_files', 'sales_visits', 'lpg_crm_sync',
      'customers', 'audit_logs', 'products', 'organizations', 'sales_pings', 'crm_users', 'profiles',
      'deleted_records', 'payment_receipts', 'sales_team', 'staff_requests', 'bookings',
      'inventory_movements', 'invoice_numbers', 'deliveries'];
  }
  console.log('DISCOVERED TABLES', tables.length);
  for (const table of tables) {
    const rows = await getJson(`${url}/rest/v1/${table}?select=*&limit=10000`, { headers: { Range: '0-9999' } });
    if (rows !== null) backup.tables[table] = rows;
  }

  // 3) Supabase Auth users (metadata only — no plaintext passwords exist there)
  for (let page = 1; page <= 50; page++) {
    const data = await getJson(`${url}/auth/v1/admin/users?page=${page}&perPage=200`);
    if (!data || !Array.isArray(data.users) || data.users.length === 0) break;
    backup.authUsers.push(...data.users);
    if (data.users.length < 200) break;
  }

  // 4) local GitHub repo mirror (stale by design — kept for completeness)
  const mirrorDir = path.join(root, 'database', 'data');
  if (fs.existsSync(mirrorDir)) {
    for (const f of fs.readdirSync(mirrorDir).filter((f) => f.endsWith('.json'))) {
      backup.githubMirror[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(mirrorDir, f), 'utf8'));
      fs.copyFileSync(path.join(mirrorDir, f), path.join(outDir, 'github-mirror', f));
    }
  }
  // 5) older recovery vault snapshots
  const backupsDir = path.join(root, 'backups');
  for (const d of fs.readdirSync(backupsDir)) {
    const src = path.join(backupsDir, d);
    if (!fs.statSync(src).isDirectory() || d.startsWith('full-backup-')) continue;
    const dest = path.join(outDir, 'legacy-local', d);
    fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.readdirSync(src)) {
      if (f.endsWith('.json')) {
        fs.copyFileSync(path.join(src, f), path.join(dest, f));
        try { backup.legacyVault.push({ snapshot: d, file: f, data: JSON.parse(fs.readFileSync(path.join(src, f), 'utf8')) }); } catch {}
      }
    }
  }

  const jsonPath = path.join(outDir, 'crm-complete-backup.json');
  fs.writeFileSync(jsonPath, JSON.stringify(backup, null, 2));
  const pdfPath = path.join(outDir, 'CRM_COMPLETE_DATA_BACKUP.pdf');
  renderPdf(pdfPath, backup, now, stamp);

  const summary = {
    capturedAt: backup.meta.capturedAt,
    collections: Object.fromEntries(Object.entries(backup.collections).map(([k, v]) => [k, Array.isArray(v.payload) ? v.payload.length : 1])),
    tables: Object.fromEntries(Object.entries(backup.tables).map(([k, v]) => [k, v.length])),
    authUsers: backup.authUsers.length,
    jsonBytes: fs.statSync(jsonPath).size,
    pdfBytes: fs.statSync(pdfPath).size,
    jsonSha256: crypto.createHash('sha256').update(fs.readFileSync(jsonPath)).digest('hex')
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(outDir, 'README.txt'),
    'Complete CRM backup — full fidelity JSON + section-wise PDF.\n' +
    `Captured: ${backup.meta.capturedAt}\n` +
    `JSON: crm-complete-backup.json (sha256 ${summary.jsonSha256})\n` +
    'PDF: CRM_COMPLETE_DATA_BACKUP.pdf (password hashes / OTP codes / secrets redacted)\n' +
    'collections/: one file per CRM module for targeted restores.\n' +
    'github-mirror/: stale local GitHub repo mirror (Dec 6-8), kept for completeness.\n' +
    'legacy-local/: older recovery vault snapshots.\n');
  console.log(`BACKUP_DIR ${outDir}`);
  console.log(`JSON ${summary.jsonBytes} bytes | PDF ${summary.pdfBytes} bytes`);
  console.log('COUNTS', JSON.stringify(summary.collections), JSON.stringify(summary.tables));
})().catch((e) => { console.error('BACKUP FAILED', e); process.exit(1); });

// ---------------- Minimal dependency-free PDF writer ----------------
const PW = 595.28, PH = 841.89, ML = 42, MR = 42, TOP = 52, BOT = 48;
const REDACT = /password|token_hash|otp_code|relaysecret|relay_secret|secret|api_key|apikey|access_token|service_role|private_key/i;

function renderPdf(file, backup, now, stamp) {
  const doc = new PdfDoc();
  const bodyFont = 'F3', headingFont = 'F2';
  const line = (text, font = bodyFont, size = 8, color = null) => doc.line(text, font, size, color);
  const blank = (h = 4) => doc.space(h);

  // Cover
  doc.newPageIf(0);
  doc.band('Maa Ashapura Enterprises — Complete CRM Data Backup');
  blank(24);
  line('Generated: ' + now.toLocaleString('en-IN'), headingFont, 12);
  line('Source: ' + backup.meta.source, bodyFont, 9);
  line('Backup ID: ' + stamp, bodyFont, 9);
  blank(18);
  line('CONTENTS', headingFont, 13, '0.12 0.30 0.60');
  const sections = buildSections(backup);
  sections.forEach((s, i) => line(`${i + 1}. ${s.title} — ${s.rows.length} record(s)`, bodyFont, 9));
  line('Auth Users — ' + backup.authUsers.length + ' account(s)', bodyFont, 9);
  blank(18);
  line('NOTE: Password hashes, OTP codes and mail-relay secrets are REDACTED in this PDF.', headingFont, 9, '0.65 0.15 0.15');
  line('Full values are preserved in crm-complete-backup.json and collections/*.json.', bodyFont, 8);
  line('Keep this document confidential.', bodyFont, 8);

  sections.forEach((s) => {
    doc.newPage();
    doc.band(s.title);
    line(`${s.rows.length} record(s) — section ${ SECTION_LABELS[s.key] ? '' : '' }`, bodyFont, 8, '0.35 0.35 0.35');
    blank(8);
    if (!s.rows.length) { line('(no records in this module)', bodyFont, 9, '0.4 0.4 0.4'); return; }
    s.rows.forEach((row, i) => {
      doc.newPageIf(14);
      line(`#${i + 1}  ${labelFor(row)}`, headingFont, 9, '0.10 0.30 0.55');
      emitValue(row, '', line, blank);
      blank(6);
    });
  });

  // Auth users
  doc.newPage();
  doc.band('Supabase Auth Accounts');
  line(`${backup.authUsers.length} account(s)`, bodyFont, 8, '0.35 0.35 0.35');
  blank(8);
  backup.authUsers.forEach((u, i) => {
    doc.newPageIf(14);
    line(`#${i + 1}  ${u.email || u.id}`, headingFont, 9, '0.10 0.30 0.55');
    emitValue(u, '', line, blank);
    blank(6);
  });

  doc.finish(file);
}

function buildSections(backup) {
  const sections = [];
  const add = (key, rows) => sections.push({ key, title: SECTION_LABELS[key] || key, rows: Array.isArray(rows) ? rows : (rows ? [rows] : []) });
  add('agency', backup.githubMirror.agency || {});
  add('tally_mapping', backup.collections.tally_mapping?.payload ?? backup.githubMirror.tally_mapping ?? backup.tables.tally_mapping ?? []);
  const order = ['customers', 'products', 'invoices', 'receipts', 'bookings', 'purchases', 'deliveries', 'movements', 'expenses',
    'sales_team', 'sales_visits', 'drive_files', 'audit_logs', 'saved_bank_accounts'];
  for (const key of order) {
    let rows = backup.collections[key]?.payload;
    if (!rows || !Array.isArray(rows)) {
      const tableMap = { receipts: 'payment_receipts', movements: 'inventory_movements', sales_team: 'sales_team', sales_visits: 'sales_visits', drive_files: 'drive_files', audit_logs: 'audit_logs', expenses: 'expenses', bookings: 'bookings', customers: 'customers', products: 'products', invoices: 'invoices', deliveries: 'deliveries' };
      rows = backup.tables[tableMap[key]] || [];
    }
    add(key, rows);
  }
  for (const key of ['profiles', 'crm_users', 'staff_requests', 'deleted_records', 'invoice_numbers', 'sales_pings', 'organizations']) {
    add(key, backup.tables[key] || []);
  }
  return sections;
}

function labelFor(row) {
  if (!row || typeof row !== 'object') return String(row);
  for (const k of ['name', 'customerName', 'firstName', 'email', 'productName', 'invoiceNumber', 'title', 'description', 'id']) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim()) return String(row[k]).slice(0, 90);
  }
  return 'record';
}

function emitValue(value, indent, line, blank) {
  if (value === null || value === undefined) { line(`${indent}-`, 'F3', 8); return; }
  if (Array.isArray(value)) {
    if (!value.length) { line(`${indent}(empty list)`, 'F3', 7, '0.4 0.4 0.4'); return; }
    value.forEach((v, i) => {
      if (v && typeof v === 'object') { line(`${indent}[${i + 1}]`, 'F4', 8); emitValue(v, indent + '   ', line, blank); }
      else line(`${indent}[${i + 1}] ${inline(v)}`, 'F3', 8);
    });
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'password' || REDACT.test(k)) { line(`${indent}${k}: [REDACTED]`, 'F3', 8, '0.6 0.2 0.2'); continue; }
      if (v && typeof v === 'object') { line(`${indent}${k}:`, 'F4', 8); emitValue(v, indent + '   ', line, blank); }
      else line(`${indent}${k}: ${inline(v)}`, 'F3', 8);
    }
    return;
  }
  line(`${indent}${inline(value)}`, 'F3', 8);
}

function inline(v) {
  if (v === null || v === undefined) return '-';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v).replace(/\s+/g, ' ');
}

class PdfDoc {
  constructor() { this.pages = []; this.ops = []; this.y = PH - TOP; this.pageNo = 0; this.newPage(); }
  newPage() {
    if (this.ops && this.ops.length) this.pages.push(this.ops.join('\n'));
    this.ops = []; this.pageNo++;
    this.y = PH - TOP;
    this.text('Maa Ashapura Enterprises — Complete CRM Data Backup', 'F2', 8, '0.35 0.35 0.35', ML, PH - 28);
    this.stroke(ML, PH - 34, PW - MR, PH - 34, '0.75 0.80 0.88', 0.6);
  }
  newPageIf(needed) { if (this.y - needed < BOT) this.newPage(); }
  space(h) { this.y -= h; }
  text(str, font, size, color, x, y) {
    const clean = sanitize(String(str));
    const safe = clean.length > 150 ? clean.slice(0, 147) + '...' : clean;
    this.ops.push(`BT ${color || '0 0 0'} rg /${font} ${size} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm (${esc(safe)}) Tj ET`);
  }
  line(str, font = 'F3', size = 8, color = null) {
    const max = Math.max(12, Math.floor((PW - ML - MR) / (0.6 * size)));
    const raw = sanitize(String(str));
    let rest = raw;
    do {
      this.newPageIf(size + 3);
      let take = rest.length > max ? max : rest.length;
      if (take < rest.length) {
        const sp = rest.lastIndexOf(' ', take);
        if (sp > take * 0.5) take = sp;
      }
      this.text(rest.slice(0, take), font, size, color, ML, this.y);
      rest = rest.slice(take).replace(/^ +/, '');
      this.y -= size + 3;
    } while (rest.length);
  }
  band(title) {
    this.newPageIf(40);
    this.ops.push(`0.12 0.30 0.60 rg ${ML} ${fmt(this.y - 8)} ${fmt(PW - ML - MR)} 22 re f`);
    this.text(sanitize(title).slice(0, 95), 'F2', 13, '1 1 1', ML + 8, this.y);
    this.y -= 30;
  }
  stroke(x1, y1, x2, y2, color, width) {
    this.ops.push(`${color} RG ${width} w ${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`);
  }
  finish(file) {
    if (this.ops.length) this.pages.push(this.ops.join('\n'));
    const objects = [];
    const add = (s) => { objects.push(s); return objects.length; };
    const fontRegular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
    const fontBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pagesId = add('__PAGES__');
    const contentIds = [], pageIds = [];
    for (const content of this.pages) {
      const cid = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
      contentIds.push(cid);
    }
    for (let i = 0; i < this.pages.length; i++) {
      pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F3 ${fontRegular} 0 R /F2 ${fontBold} 0 R /F4 ${fontBold} 0 R /F1 ${fontBold} 0 R >> >> /Contents ${contentIds[i]} 0 R >>`));
    }
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
    const infoId = add(`<< /Title (Maa Ashapura Enterprises - Complete CRM Data Backup) /Author (WixFox CRM Backup) /CreationDate (D:${nowPdfDate()}) >>`);
    const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offsets = [0];
    objects.forEach((body, i) => {
      offsets.push(Buffer.byteLength(out, 'latin1'));
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    fs.writeFileSync(file, Buffer.from(out, 'latin1'));
  }
}

function nowPdfDate() {
  const d = new Date();
  return `${String(d.getFullYear()).padStart(4, '0')}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
function fmt(n) { return String(Math.round(n * 100) / 100); }
function sanitize(s) {
  return String(s || '')
    .replace(/₹/g, 'Rs.').replace(/[—–]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, '?');
}
function esc(s) { return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }
