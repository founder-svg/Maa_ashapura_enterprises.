# Shashwat Group SAAS Study + Maa Ashapura Integration Plan

Studied 08 Dec 2026: repo `github.com/founder-svg/Shashwat-Group-SAAS-software` (cloned locally) and live site `https://www.shashwatgroupcrm.online/`.
Goal (client): database + login + full logic like Shashwat, their cloud storage pattern, **Windows = Admin**, **Android = Salesman** (different interfaces), every salesman activity visible in the Windows admin software, and **live salesman location tracking**.

## 1. What Shashwat actually is (verified from code, not just their README)

| Area | Shashwat implementation |
|---|---|
| Client | React JSX (not TS), Vite, no router/state-lib; `App.jsx` is god-object store; tab state routing; Tailwind |
| Live deployment | Code-split Vite chunks (react/supabase/xlsx), installable **PWA** (`manifest.webmanifest` standalone + `sw.js` cache-first shell), GitHub Pages/Netlify |
| Auth | **Hand-rolled, not Supabase Auth**: `crm_users` table with **plaintext passwords** (do not copy), boss-OTP onboarding (code emailed only to boss via GAS, never to applicant), binary roles `boss`/`worker`, session = localStorage JSON, no expiry |
| Database | PostgreSQL (Supabase/Neon) via `pg` raw SQL on the optional Express server; in production the **client talks directly to Supabase** (PostgREST). 18-table schema + client sync tables: `crm_users`, `work_activity_logs`, `wood_categories`, `pending_orders_sync` (generic JSONB payload) |
| Storage ("different type") | **Dual system:** (1) Supabase Storage bucket `crm-documents` / Cloudinary / local disk behind a provider switch for attachments; (2) **Google Drive** for invoice/voucher PDFs — service-account upload on server **and** a GAS `drive_upload` action used directly by the frontend (anyone-with-link, folders `Shashwat-CRM/<category>/`) |
| Sync model | Local-first: mutate localStorage cache → fire-and-forget Supabase upsert → merge by id on read (tombstones for deletes, `updated_at` race guard on pending orders). Admin refresh = **30 s polling** + focus events. **No Realtime, no offline outbox for main entities** |
| Activity → boss | Every mutation also logs to `work_activity_logs`; `BossWorkMonitor` on Dashboard shows per-worker counts + last-active (from record timestamps) + audit feed |
| Salesman/GPS | **None.** No geolocation, no map, no salesman app. Binary boss/worker in one responsive SPA. Vehicles are manual text status. `APK/` folder is an **Electron Windows app**, not Android |
| Server | Express + JWT/bcrypt (RBAC middleware unused), mock-DB fallback; largely legacy — production client bypasses it |

## 2. Maa Ashapura today (ahead / behind)

| Area | Maa Ashapura now | vs Shashwat |
|---|---|---|
| Client | React **TS**, role-gated tabs (boss/billing/godown/salesman/accountant), ErrorBoundary, update checker | Ahead (roles, TS) |
| Auth | Boss-OTP onboarding (same concept), hashed passwords, fail-closed, retired shared default | Ahead (theirs is plaintext) |
| Database | Phase-1 GitHub JSON files (primary) + Supabase `lpg_crm_sync` JSONB + partial relational tables | Behind (needs canonical Postgres) |
| Storage | GitHub `archive/` PDFs + Google Drive (OAuth token, client-side) + local vault | Partial — needs Shashwat-style provider switch + GAS Drive path |
| Salesman Android | Dedicated salesman interface in Capacitor APK, offline GPS queue, background geolocation | **Ahead** (they have none) |
| Live tracking | Leaflet map in admin, GPS pings to localStorage/GitHub/sales_team table | Ahead locally; needs **Supabase Realtime** for true live |
| Windows admin | Responsive web app only | Behind (add PWA-installable now, Electron shell later like theirs) |
| Sync | GitHub whole-file commits (queued + retry-hardened), localStorage-first | Different; move primary to Supabase tables |

## 3. Target architecture (fusion — adopt Shashwat patterns, keep Maa strengths)

```
Windows Admin (Web app / PWA install, later Electron shell)
  ├─ Supabase Auth session (boss/billing/godown/accountant)
  ├─ Postgres (Supabase): customers, products, invoices+items, bookings,
  │   deliveries, movements, receipts, expenses, sales_team, sales_visits,
  │   sales_pings, audit_logs, drive_files, profiles, lpg_crm_sync (compat)
  ├─ Realtime: sales_pings + sales_team + sales_visits → LiveSalesMap updates instantly
  └─ Boss activity monitor (from audit_logs + visits) — Shashwat BossWorkMonitor pattern

Android Salesman (Capacitor APK + installable PWA)
  ├─ Supabase Auth session (salesman role, own rows only via RLS)
  ├─ Visits/bookings/bills → sales_visits/bookings + work activity rows (sync up)
  ├─ GPS beacon → sales_pings every 30–60 s + on visit; offline queue flushes on reconnect
  └─ Offline-first local cache (existing pattern retained)

Storage (provider switch, Shashwat-style):
  Supabase Storage bucket `lpg-crm-documents` (private, signed URLs)
  → fallback Google Drive via GAS `drive_upload` action (anyone-with-link)
  → fallback GitHub archive / local vault (Phase-1 behaviour)
```

Login system: **Supabase Auth (email + password) is primary when Supabase is configured**; profiles in `profiles`/`crm_users` carry role + `sales_agent_id`; RLS enforces salesman-sees-own-rows. The existing Boss-OTP onboarding stays as the approval gate before an account is created/activated, and the hardened local login remains the offline/Phase-1 fallback when Supabase is not configured.

## 4. Turn-by-turn roadmap

- **Step 1 (done):** this study/plan doc · canonical DB script `database/supabase_lpg_v2_setup.sql` (missing tables + `sales_pings` + `profiles` + storage bucket + RLS + Realtime) · Supabase-Auth-first login in `authService` (migration bridge to local login) · user-JWT bearer tokens for REST · `pushSalesPing`/`subscribeToSalesPings` in the Supabase client · PWA manifest + service worker (installable Android/Windows).
- **Step 2:** Wire live GPS end-to-end — salesman beacon writes `sales_pings` (+ flush offline queue to Supabase), admin `SalesTrackingView` subscribes via Realtime (30 s poll remains as fallback), ping age/freshness + trail on the map.
- **Step 3:** Activity sync parity — every salesman action writes `audit_logs` rows synced to Supabase; admin gets a **Team Activity / Boss Monitor** panel (per-salesman visits, orders, bills, last-active, filterable feed) modelled on Shashwat's `BossWorkMonitor`.
- **Step 4:** Storage provider switch — invoice PDFs/backups upload to Supabase Storage (signed URLs) with GAS-Drive and GitHub fallbacks, driven from `driveService`; `drive_files` rows record provider + URL.
- **Step 5:** Windows shell — Electron wrapper (like Shashwat's `APK/windows`) packaging the admin build with auto-update checks; rebuild Android APK with the new sync/RLS config; signed release notes.
- **Step 6:** Cutover — make Supabase the primary backend (GitHub DB becomes backup/export), data migration script from `database/data/*.json`, RLS role audit, then retire the mock/demo fallbacks.

## 5. Owner prerequisites (external accounts — cannot be done from the repo)

1. Create Supabase project → run `database/supabase_ready_setup.sql` then `database/supabase_lpg_v2_setup.sql` in SQL Editor.
2. Supabase Authentication: enable Email provider; create the boss user (Authentication → Users → Add user, existing practicum) and set its `profiles.account_type='boss'` (SQL script seeds the mapping by email).
3. Rotate the GitHub PAT + set Render env (`JWT_SECRET`, `GITHUB_TOKEN`, `AUTH_*_PIN_HASH`) and GAS `RELAY_SHARED_SECRET` — see `BUGFIX_REPORT.md` §6.

### Step 1 completion record (08 Dec 2026)
- ✅ Supabase project created via Management API: **"maa-ashapura-ent"** (`ikjhpvjzadtqtmdarcjc`, ap-south-1 Mumbai, ACTIVE_HEALTHY) — separate from the existing Shashwat project, untouched.
- ✅ Both SQL scripts executed cleanly; 18 public tables verified (`audit_logs, bookings, crm_users, customers, deliveries, drive_files, expenses, inventory_movements, invoices, lpg_crm_sync, organizations, payment_receipts, products, profiles, sales_pings, sales_team, sales_visits, tally_mapping`).
- ✅ Boss Auth user created + promoted (`profiles.account_type='boss'`); boss password login verified (200, profile read OK, sync read OK). Generated password stored only in git-ignored `server/.env` (`BOSS_PASSWORD`) — owner to copy into password manager.
- ✅ Temporary E2E user proved Auth login + RLS profile read + `lpg_crm_sync` read, then deleted.
- ✅ App rebuilt with `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` from git-ignored root `.env` (bundle contains project host); localStorage config still overrides.
- ⚠️ Owner to revoke the personal access token pasted in chat (dashboard → Account Settings → Access Tokens) and, if needed, generate a fresh one directly into git-ignored `server/.env`.
