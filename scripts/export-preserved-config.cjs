/**
 * Export what survived the 2026-12-17 business-data reset: products, sales
 * team, saved banks, staff accounts/profiles/requests, and agency/Tally/mail
 * configuration. Secrets are redacted in the PDF, retained in the JSON.
 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const env = loadEnv(path.join(root, 'server', '.env'));
const prod = loadEnv(path.join(root, '.env.production'));
const url = (prod.VITE_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Supabase URL / service role key missing');
const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const now = new Date();
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
const outDir = path.join(root, 'backups', `preserved-config-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });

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
async function rows(table) {
  const r = await fetch(`${url}/rest/v1/${table}?select=*&limit=10000`, { headers: H });
  return r.ok ? r.json().catch(() => []) : [];
}

(async () => {
  const sync = await rows('lpg_crm_sync');
  const pick = (name) => sync.find((r) => r.collection_name === name)?.payload;
  const data = {
    meta: {
      title: 'Preserved configuration after business-data reset',
      capturedAt: now.toISOString(),
      note: 'Business entries were cleared on 2026-12-17. These records were deliberately kept. Password hashes, OTP codes and relay secrets are redacted in the PDF only.'
    },
    collections: {
      products: pick('products') || [],
      sales_team: pick('sales_team') || [],
      saved_bank_accounts: pick('saved_bank_accounts') || [],
      email_gateway_config: pick('email_gateway_config') || null
    },
    tables: {
      profiles: await rows('profiles'),
      crm_users: await rows('crm_users'),
      staff_requests: await rows('staff_requests'),
      organizations: await rows('organizations'),
      tally_mapping: await rows('tally_mapping')
    },
    localConfig: {}
  };
  const dataDir = path.join(root, 'database', 'data');
  if (fs.existsSync(dataDir)) {
    for (const f of ['agency.json', 'tally_mapping.json', 'meta.json']) {
      const p = path.join(dataDir, f);
      if (fs.existsSync(p)) data.localConfig[f] = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }
  const auth = await fetch(`${url}/auth/v1/admin/users?page=1&perPage=200`, { headers: H });
  data.authUsers = auth.ok ? ((await auth.json()).users || []) : [];

  const jsonPath = path.join(outDir, 'preserved-config.json');
  fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));
  renderPdf(path.join(outDir, 'PRESERVED_CONFIG_AFTER_RESET.pdf'), data, now);
  console.log('EXPORT_DIR', outDir);
  console.log('products', data.collections.products.length, 'sales_team', data.collections.sales_team.length,
    'banks', data.collections.saved_bank_accounts.length, 'profiles', data.tables.profiles.length,
    'directory', data.tables.crm_users.length, 'requests', data.tables.staff_requests.length,
    'authUsers', data.authUsers.length);
})().catch((e) => { console.error('EXPORT FAILED', e.message); process.exit(1); });

const PW = 595.28, PH = 841.89, ML = 42, MR = 42, TOP = 52, BOT = 48;
const REDACT = /password|token_hash|otp_code|relaysecret|relay_secret|secret|api_key|apikey|access_token|service_role|private_key/i;

function renderPdf(file, data, now) {
  const doc = new MiniPdf();
  const line = (t, font = 'F3', size = 8, color = null) => doc.textLine(t, font, size, color);
  doc.band('Preserved Configuration — Maa Ashapura CRM');
  line('Exported: ' + now.toLocaleString('en-IN'), 'F2', 11);
  line('After business-data reset on 2026-12-17. Business entries are intentionally absent.', 'F3', 9);
  doc.space(12);

  const sections = [
    ['Agency Profile (local repo config)', [data.localConfig['agency.json'] || {}]],
    ['Tally Mapping', [data.localConfig['tally_mapping.json'] || {}, ...data.tables.tally_mapping]],
    ['Post-reset Summary', [{ products: data.collections.products.length, sales_agents: data.collections.sales_team.length,
      saved_bank_accounts: data.collections.saved_bank_accounts.length, staff_profiles: data.tables.profiles.length,
      legacy_directory_users: data.tables.crm_users.length, 'pending/all_requests': data.tables.staff_requests.length,
      supabase_auth_accounts: data.authUsers.length }]],
    ['Products / Catalogue', data.collections.products],
    ['Sales Team', data.collections.sales_team],
    ['Saved Bank Accounts', data.collections.saved_bank_accounts],
    ['Staff Profiles', data.tables.profiles],
    ['Legacy Staff Directory', data.tables.crm_users],
    ['Staff Approval Requests', data.tables.staff_requests],
    ['Organizations', data.tables.organizations],
    ['Supabase Auth Accounts', data.authUsers]
  ];
  if (data.collections.email_gateway_config) {
    sections.push(['Mail Relay Configuration (secrets redacted)', [data.collections.email_gateway_config]]);
  }

  for (const [title, records] of sections) {
    doc.newPage();
    doc.band(title);
    line(`${records.length} record(s)`, 'F3', 8, '0.35 0.35 0.35');
    doc.space(8);
    if (!records.length) { line('(none)', 'F3', 9, '0.4 0.4 0.4'); continue; }
    records.forEach((r, i) => {
      doc.newPageIf(14);
      line(`#${i + 1}  ${label(r)}`, 'F2', 9, '0.10 0.30 0.55');
      emit(r, '', line);
      doc.space(6);
    });
  }
  doc.finish(file);
}

function label(r) {
  if (!r || typeof r !== 'object') return String(r);
  for (const k of ['name', 'email', 'firstName', 'productName', 'bankName', 'id']) {
    if (r[k] != null && String(r[k]).trim()) return String(r[k]).slice(0, 90);
  }
  return 'record';
}
function emit(v, indent, line) {
  if (Array.isArray(v)) {
    if (!v.length) { line(indent + '(empty)', 'F3', 7, '0.4 0.4 0.4'); return; }
    v.forEach((x, i) => {
      if (x && typeof x === 'object') { line(`${indent}[${i + 1}]`, 'F4', 8); emit(x, indent + '   ', line); }
      else line(`${indent}[${i + 1}] ${inline(x)}`, 'F3', 8);
    });
    return;
  }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (REDACT.test(k)) { line(`${indent}${k}: [REDACTED]`, 'F3', 8, '0.6 0.2 0.2'); continue; }
      if (x && typeof x === 'object') { line(`${indent}${k}:`, 'F4', 8); emit(x, indent + '   ', line); }
      else line(`${indent}${k}: ${inline(x)}`, 'F3', 8);
    }
    return;
  }
  line(indent + inline(v), 'F3', 8);
}
function inline(v) {
  if (v == null) return '-';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v).replace(/\s+/g, ' ');
}

class MiniPdf {
  constructor() { this.pages = []; this.ops = []; this.y = PH - TOP; this.pageNo = 0; this.newPage(); }
  newPage() {
    if (this.ops.length) this.pages.push(this.ops.join('\n'));
    this.ops = []; this.pageNo++;
    this.y = PH - TOP;
    this.text('Maa Ashapura CRM — Preserved Configuration', 'F2', 8, '0.35 0.35 0.35', ML, PH - 28);
    this.ops.push(`0.75 0.80 0.88 RG 0.6 w ${ML} ${PH - 34} m ${PW - MR} ${PH - 34} l S`);
  }
  newPageIf(need) { if (this.y - need < BOT) this.newPage(); }
  space(h) { this.y -= h; }
  text(str, font, size, color, x, y) {
    const s = clean(str);
    const safe = s.length > 150 ? s.slice(0, 147) + '...' : s;
    this.ops.push(`BT ${color || '0 0 0'} rg /${font} ${size} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm (${esc(safe)}) Tj ET`);
  }
  textLine(str, font, size, color) {
    const max = Math.max(12, Math.floor((PW - ML - MR) / (0.6 * size)));
    let rest = clean(str);
    do {
      this.newPageIf(size + 3);
      let take = Math.min(rest.length, max);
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
    this.text(clean(title).slice(0, 95), 'F2', 13, '1 1 1', ML + 8, this.y);
    this.y -= 30;
  }
  finish(file) {
    if (this.ops.length) this.pages.push(this.ops.join('\n'));
    const objs = [], add = (s) => { objs.push(s); return objs.length; };
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const pgId = add('__PAGES__');
    const contents = this.pages.map((p) => add(`<< /Length ${Buffer.byteLength(p, 'latin1')} >>\nstream\n${p}\nendstream`));
    const ids = contents.map((cid) => add(`<< /Type /Page /Parent ${pgId} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f1} 0 R /F4 ${f2} 0 R >> >> /Contents ${cid} 0 R >>`));
    objs[pgId - 1] = `<< /Type /Pages /Kids [${ids.map((i) => `${i} 0 R`).join(' ')}] /Count ${ids.length} >>`;
    const info = add('<< /Title (Preserved CRM Configuration After Reset) /Author (WixFox CRM Export) >>');
    const cat = add(`<< /Type /Catalog /Pages ${pgId} 0 R >>`);
    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const off = [0];
    objs.forEach((b, i) => { off.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i++) out += `${String(off[i]).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    fs.writeFileSync(file, Buffer.from(out, 'latin1'));
  }
}
function fmt(n) { return String(Math.round(n * 100) / 100); }
function clean(s) {
  return String(s || '').replace(/₹/g, 'Rs.').replace(/[—–]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, '?');
}
function esc(s) { return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }
