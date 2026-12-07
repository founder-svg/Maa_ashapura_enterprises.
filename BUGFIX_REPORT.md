# Maa Ashapura Enterprises LPG CRM — Bug Analysis & Fix Report

**Date:** 08 Dec 2026
**Scope:** Full project audit (React frontend, central store, all services/utils, Express server, Supabase SQL, cloud helpers, build/deploy config), then fixes.
**Result:** 4 critical, 9 high, and ~15 medium/low bugs fixed. TypeScript clean, production build passes, server verified with live HTTP tests, money/date/numbering logic unit-tested.

> ⚠️ **Read "Action required by owner" (section 6) before deploying.** A few fixes intentionally change behaviour (Express login now required, sync links no longer carry tokens, shared default passwords must be rotated).

---

## 1. Verification performed

| Check | Result |
|---|---|
| `npx tsc --noEmit` (strict) | ✅ Pass, 0 errors |
| `npm run build` (tsc + Vite) | ✅ Pass; bundle synced to `dist/`, root `index.html`, `docs/` for GitHub Pages |
| Vite preview smoke test | ✅ HTTP 200, serves new bundle |
| Server live HTTP tests (14 checks) | ✅ All pass: 401 without token, OR-login bypass closed, correct login works, path-traversal & bad-extension uploads rejected, poisoned-collection PUT rejected, login throttling 429, `/archive` gated |
| Pure-logic unit tests (GST, words, numbering, dates) | ✅ 16/16 pass |
| Vault checksum round-trip | ✅ Good vault verifies, tampered vault rejected, legacy vault accepted |
| `npm audit` | 9 → **6 vulnerabilities** (see §5) |

---

## 2. Critical bugs fixed

### C1. Billing saved quantity/rate as strings → invoice preview crash
`NewBillingView.handleItemChange` stored the raw input string on the invoice row. Opening that invoice in the print modal/PDF (or Reports) threw `item.rate.toFixed is not a function` / corrupted totals by string concatenation.
**Fix:** numeric fields are coerced and written back in `handleItemChange`; totals in the billing view are `Number()`-guarded; `InvoicePrintModal` defensively formats with a safe `amt()` helper for legacy invoices already stored with strings.

### C2. Editing/deleting invoices & receipts never reconciled stock, balances, or ledgers
`updateInvoice`/`deleteInvoice`/`updatePaymentReceipt`/`deletePaymentReceipt` only replaced/filtered the row. Stock, customer outstanding balance, auto-receipts, and inventory movements kept the old values forever.
**Fix (store):** delta-based reconciliation —
- Invoice edit/delete: stock restored/re-applied per product (grouped), customer balance adjusted by old/new due amounts, auto-generated "Direct Billing" receipt regenerated/removed, movement ledger entries for that invoice rebuilt.
- Receipt edit/delete: customer balance, linked-invoice paid/due/status, empty-cylinder godown stock and movements are reversed and re-applied (auto-billing receipts excluded from balance reversal since they never deducted it).
- Deleting a Sales Dispatch / Empty Return movement now reverses its stock effect.

### C3. Express server auth was a no-op — every route was public
`optionalAuth` assigned a fake "owner" when no token was sent and never rejected anything. Anyone on the internet could read all CRM data, overwrite GitHub DB collections, sync-all, and fetch invoice PDFs.
**Fix:** new `requireAuth` (401 on missing/invalid token) on all CRM/drive routes, `/api/auth/staff`, and the `/archive` static mount. Frontend Express mode now has a real login flow (email + PIN → token) in the Cloud Backend modal. Health endpoint stays public.

### C4. Server login accepted any email OR any PIN
`DEMO_USERS.find(u => emailMatch || pinMatch)` — the proprietor's email with any PIN, or any email with a known PIN, authenticated as that user.
**Fix:** lookup by email, then bcrypt-compare against the PIN hash (hashes only in source; overridable via `AUTH_*_PIN_HASH` env). Constant-ish timing via dummy-hash compare, generic 401, in-memory throttle (10 failures / 15 min → 429).

### C5. Path traversal in drive upload → arbitrary file overwrite
`fileName` was interpolated into `archive/<folder>/<fileName>` unsanitized: `"../../.env"` or `"../../server/src/index.js"` would overwrite config/source.
**Fix:** basename sanitization + document-extension allowlist in the drive controller, an inside-`archive/` assertion in the GitHub adapter (defense in depth), and the same basename fix in `cloud/drive/googleDriveService.js`.

### C6. Credentials were accepted from URLs and embedded in share links
`?gh_token=`, `?sb_url=&sb_key=`, `?gas_url=` links silently repointed the victim's CRM at an attacker's repo/project/relay (the GAS relay receives OTP codes!). Share-link generators embedded the GitHub PAT, Supabase key, and GAS URL.
**Fix:** tokens/keys/relay URLs are **never** ingested from URLs and **never** generated into links (params are stripped). Non-secret routing (`gh_owner/repo/branch`) still works; tokens are pasted in the Cloud Backend modal. Onboarding share link is now a plain app URL.

### C7. Supabase setup exposed everything to `anon` with shared plaintext passwords
`supabase_ready_setup.sql` granted full anon access with `USING(true)` policies on all tables (including `crm_users` passwords) and seeded every user — including the proprietor — with the same plaintext password.
**Fix:** grants/policies restricted to `authenticated`, plaintext seeds removed (commented bcrypt template provided), `crm_users` removed from Realtime publication. ⚠️ If this script was ever run, rotate those passwords (see §6).

### C8. Empty-password login bypass + plaintext passwords in browser storage
Client auth skipped the password check entirely when the stored password was empty/missing (any password worked), stored plaintext passwords in `localStorage`, copied them into the session object, and upserted them plaintext to Supabase.
**Fix:** fail-closed verification; passwords hashed at rest (`sha256:` preferred, legacy rows transparently upgraded on read/login and in cloud sync); session object never carries a password; cloud upsert sends only the hash (or omits it). **Follow-up (same day):** seeded accounts now carry *no usable password at all* — the retired shared credential (both stored hash forms) is invalidated on sight in local/cloud records, its sessions are terminated, the login screen's password autofill is removed, and each account must set a unique password via Forgot Password (Boss OTP). The Express server's embedded demo PINs were likewise removed: PIN login is fail-closed until per-role bcrypt hashes are configured via env.

### C9. GitHub whole-collection writes raced and silently lost updates
Every mutation fetched the blob SHA then PUT; two rapid writes used the same SHA, one failed and was discarded — local and GitHub diverged silently.
**Fix:** per-collection write queue in `githubDbService` + SHA-refetch retry (3 attempts on 409/422) in both the frontend and the server adapter.

---

## 3. High-severity bugs fixed

| # | Bug | Fix |
|---|---|---|
| H1 | Length-based document numbers (`collection.length + offset`) reused after any deletion — duplicate BK/REC/DEL/VCH/customer/SKU codes | New `utils/numbering.ts`: max-suffix + 1 everywhere; GST invoice numbers use a **persisted counter** so deleting the newest invoice can't reuse its number (`NewBillingView`, store auto-receipts, Payments, Bookings, Deliveries, Expenses, Customers, AddCustomer, SalesTracking, Salesman app, Inventory SKU) |
| H2 | Duplicate product lines on one invoice under-deducted stock (only first matching line counted) | Quantities grouped by product (sum) before deduction in `addInvoice` + reconciliation helpers |
| H3 | Movements built *inside* a React state updater could be lost (updater execution isn't ordered) | Movements/stock deltas computed from snapshot before setters run |
| H4 | UTC dates (`toISOString().split('T')[0]`) made bills/bookings/payments "yesterday" before 05:30 IST; Dashboard/Tally presets shifted | New `utils/dateUtils.ts` (local calendar) applied at 22 sites across 13 files |
| H5 | Billing allowed ₹0 / negative-qty / overpaid invoices (consuming GST numbers, losing customer credit) | Validation in `handleGenerateInvoice`: qty ≥ 1, rate ≥ 0, total > 0, `0 ≤ paid ≤ total` |
| H6 | `products[0]` crash in Add-Item when catalog empty | Guard + alert in `addItemRow` |
| H7 | Cloud pull silently fell back across backends (Express/Supabase failure → GitHub data overwrote local) and an empty remote wiped local data | No cross-backend fallback in `apiClient.pullCollection`; store skips malformed payloads and empty remotes when local data exists; `LAST_SYNCED` only stamped on real sync |
| H8 | "Synced" reported when nothing was synced (local-only cache returned ok; quota errors swallowed) | `apiClient` returns explicit failure for local-only; push-all stamps sync time/status only when a remote write succeeded; `saveAndBroadcast` logs quota failures |
| H9 | Module-load factory reset could wipe live data on any device/profile, irrecoverably | Automatic snapshot (`mae_pre_factory_reset_backup`) taken before the one-time reset runs |

Also fixed: stale modal state leaking values onto the wrong record (Deliveries payment amount, Inventory stock-audit deltas now reset on open/cancel); public WhatsApp bill re-downloading on every background sync (parse-once + download-once guards, deprecated `escape()` replaced); visit→booking/bill conversion was repeatable (now marks `convertedBookingId`, buttons disable); salesman identity substring matching (`"Raj"` → "Rajesh", `''` matched everyone) in SalesTracking + Salesman app; Settings & Tally mapping fired a cloud commit **per keystroke** (now local draft + explicit Save); LiveSalesMap crashed on agents with invalid coords and rebuilt all markers every render (finite-coord guards + callback ref).

---

## 4. Medium/low bugs fixed

- **GST calculator:** NaN inputs poisoned totals (now guarded); taxable rounded first so lines reconcile to the paise; CGST/SGST derived by remainder so intra-state total always equals IGST total; `numberToWordsINR(9.999)` said "Nine Rupees and One Hundred Paise" (now carries paise → rupees).
- **PDF generator:** crashed on legacy invoices (`roundOff.toFixed`, missing `items`), printed **NaN** totals, and **fabricated a 19 kg cylinder line at 18% GST** when items were missing (now prints "No line items recorded"); ₹/non-WinAnsi text garbled (now sanitized, ₹→Rs.); >12 items overlapped the totals box (dynamic row spacing now fits the page).
- **WhatsApp helpers:** same `.toFixed` crashes on legacy fields — guarded.
- **OTP email HTML injection:** applicant name/email/phone/role interpolated raw into the boss-inbox HTML — now escaped. GAS relay itself was unauthenticated ("Anyone" could burn the Gmail quota / send phishing) — now requires `RELAY_SHARED_SECRET` (fail-closed), wired through the CRM (AuthScreen secret field + drive alarms).
- **Tally exporter:** ISO datetimes produced `20261206T…`, dd-mm-yyyy produced wrong order, unparsable dates silently posted as 2026-04-01 (now parsed correctly or rejected loudly). **CSV formula injection** (`=`, `+`, `-`, `@` cells) prefixed in Tally CSV and disaster-recovery CSVs.
- **Vault restore:** any JSON was accepted into state (could brick the app). Now validates checksum (v2 payload hash; legacy vaults still accepted), array/object shapes per collection, and snapshots current data first (`mae_pre_restore_backup`). Checksum no longer embeds the generation timestamp (was unverifiable).
- **Search/render crashes** on records missing string fields: guarded in Header search, Invoices filter, CloudDrive search/table, Customers (`cylinderHolding`, money fields), SalesTracking visit filter, Reports slab aggregation.
- **Reports** undercounted cylinders (missed 47.5 kg) and could print NaN — fixed with guards + the missing term.
- **InvoicePrintModal hooks-order violation** (early return before `useState`) fixed.
- **Server hardening:** public default JWT secret removed (production boot now refuses a missing/short `JWT_SECRET`; dev warns and uses an ephemeral secret), CORS was wide-open (now allowlist: configured origins + localhost + GitHub Pages/Netlify hosts), `.env` was **not** git-ignored (now ignored at any level; `server/.env.example` added; dotenv now loads `server/.env` first), poisoned-collection payloads no longer crash all reads (shape validation on write + normalization on read), invoice-create ordering fixed (PDF archived before invoice write — no more half-applied 500s), Google Drive `setClientId` no longer inherits the previous account's folder.
- **Same-millisecond ID collisions** for receipts/bookings/movements: random suffixes added.

---

## 5. Dependencies (`npm audit`: 9 → 6)

`npm audit fix` (lockfile only, no breaking changes) fixed the shipped-code vulnerabilities in `@capacitor/android` (critical) and `@supabase/auth-js`.
Remaining 6 are **not in the shipped bundle**: `tar`/`glob`/`minimatch` come from the `@capacitor/cli` devDependency (build-time toolchain only; fixing needs a breaking CLI major upgrade), and `xlsx` (SheetJS, high) has no npm fix — it is used only to *write* Tally exports, never to parse untrusted files. Both are upgrade-phase items (§7).

---

## 6. Owner actions — status

### Done in code (this follow-up)
- ✅ **Shared default password retired everywhere:** seeded client accounts have no usable password (old credential invalidated on sight, sessions terminated, autofill removed); Express server demo PINs removed (fail-closed). Accounts must set unique passwords/PINs as below.
- ✅ **Sync links carry no tokens** (code + visible Dashboard/Modal guidance): paste the GitHub token on each new device in Cloud Backend settings.
- ✅ Render blueprint declares all secrets `sync: false` (`JWT_SECRET`, `GITHUB_TOKEN`, `CLIENT_URL`, `AUTH_*_PIN_HASH`).

### Must be done in your external accounts (only you hold these logins — ~15 minutes)
Use a password manager; never paste real secrets into chat, WhatsApp, or git.

1. **Per-account client passwords:** deploy the updated app, then on *Forgot Password* for each seeded account (Proprietor first) set a unique password — the OTP goes to the proprietor inbox, so share each code only with that staff member. Custom (non-default) passwords are unaffected. If Supabase is configured, the reset saves the new hash to `crm_users` automatically; the old cloud row is overwritten on reset.
2. **GitHub PAT rotation:** GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate: access only to `Maa_ashapura_enterprises.`, Contents *Read & Write*, expiry ≤ 90 days. Paste it in the CRM (Cloud Backend modal) and confirm a sync works, **then revoke** every old token that was ever placed in a sync link.
3. **Render → `maa-ashapura-lpg-crm-api` → Environment** (generate each value locally; paste only into Render):
   - `JWT_SECRET` — PowerShell: `$b=[byte[]]::new(32); [Security.Cryptography.RandomNumberGenerator]::Fill($b); ($b|ForEach-Object{$_.ToString('x2')}) -join ''` (or `openssl rand -hex 32`)
   - `GITHUB_TOKEN` — the new PAT from step 2
   - `CLIENT_URL` — the live app origin, e.g. `https://founder-svg.github.io`
   - `AUTH_OWNER_PIN_HASH` (required for Express login) + `AUTH_BILLING_PIN_HASH`, `AUTH_GODOWN_PIN_HASH`, `AUTH_DRIVER_PIN_HASH` as needed — choose a fresh ≥6-digit PIN per role (not the old demo PINs), then locally: `node -e "console.log(require('bcryptjs').hashSync('YOUR_PIN', 10))"` from the `server/` folder; paste only the `$2a$10$…` hash into Render.
   Save triggers a deploy; without a 32+ char `JWT_SECRET` the server refuses to boot (check **Logs**).
4. **GAS mail relay:** open the deployed Apps Script project → paste the latest `cloud/email/google-apps-script-otp.gs` → Project Settings → Script Properties → add `RELAY_SHARED_SECRET` = a fresh random hex value (same PowerShell command as above, 24 bytes) → Deploy → *Manage deployments* → edit → Version: **New version** → Deploy (keeps the `/exec` URL). Then in the CRM (login screen → OTP relay settings) paste the same secret + URL and Save. Until then the relay rejects sends and OTP falls back to FormSubmit.
5. **Supabase (only if the old SQL was ever run):** rotate every `crm_users.password` to a unique bcrypt hash (`crypt('…', gen_salt('bf',10))`) — client password resets in step 1 already upsert the new hash when Supabase is configured.

### Behaviour changes to know
Express sync without a login token fails 401 by design (login in Cloud Backend → Express tab). Settings/Tally mapping now need the **Save** button. Empty remote collections no longer overwrite non-empty local data on pull.

---

## 7. Known remaining issues → recommended upgrade backlog (next phase)

Not fixed now (need product/architecture decisions), in priority order:

1. **Real authentication & RBAC on the server** — Supabase Auth (or the Express JWT flow extended to the web client). Removes client-side trust entirely: server-assigned roles, bcrypt/argon2 credentials, no passwords in `localStorage` at all. This also retires the shared default accounts.
2. **One canonical database** — the server JSON collections, `database/schema.sql`, and `supabase_ready_setup.sql` are three incompatible shapes, and server Supabase/Postgres code paths are dead. Pick one (recommended: Supabase Postgres with the JSONB `lpg_crm_sync` pattern the client already uses, or per-record tables) and align or delete the others. Whole-file JSON in git also hits GitHub's 1 MB Contents-API limit as history grows.
3. **Bundle size / code-splitting** — single 1.40 MB JS chunk (378 KB gzip). Lazy-load views (`React.lazy`) + `manualChunks` for vendor (xlsx, leaflet, supabase are heavy).
4. **Tests & lint** — the project has none. Add Vitest for store/utils (the reconciliation + numbering logic especially) and ESLint; wire into the build.
5. **Capacitor CLI major upgrade** to clear the remaining `tar`/`glob` advisories; evaluate replacing `xlsx` with `exceljs` (maintained).
6. **Multi-page PDF** for very long invoices (>~28 lines still cramped despite dynamic spacing) and a single-page-per-statement limit in customer statements.
7. **Oversell policy** — stock still floors at 0 with a low-stock warning in billing (deliberate: factory-reset stock is 0 at go-live). Decide: hard-block vs warn-only per product.
8. **Side-effects in a few store updaters** (`recordAudit`, `adjustStock` name capture) — harmless in production React 18, but moving them out (like `addInvoice` now) is cleaner; also dedupe the queued GitHub writes server-side with a mutex (retry covers it today).
9. **Dead config cleanup** — `BACKEND_MODE`/`STORAGE_PROVIDER`/SMTP settings are read but never branched on in the server; implement or remove to avoid silent no-ops.

---

## 8. Files changed

58 modified + 2 new utilities (`src/utils/dateUtils.ts`, `src/utils/numbering.ts`) + regenerated Pages bundle (`index.html`, `404.html`, `assets/`, `docs/`), `server/.env.example`, and this report. Nothing was committed — review with `git diff` and commit when ready.

**Follow-up (owner-action pass):** retired the shared client password + server demo PINs in code (`authService`, `AuthScreen`, server `auth.controller`, env examples, Render blueprint, Cloud Backend guidance), rebuilt the Pages bundle, and documented the external-account steps in §6. No real secrets were generated into the repo, chat, or git — those must be created inside Render/GitHub/Apps Script by the account owner.
