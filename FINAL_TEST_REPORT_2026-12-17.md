# Final QA & Endpoint Report — 2026-12-17

## 0. State of the application
The **business-data factory reset is already executed and verified** (2026-12-17 12:08 UTC).
- Cleared: customers, invoices, receipts, bookings, purchases, deliveries, movements, sales visits, drive files, audit logs, tombstones, invoice claims, GPS pings.
- Kept: 8 products, 2 sales agents, 1 saved bank, 8 profiles / 8 auth accounts / 8 staff requests / 3 directory users, agency/Tally/mail config.
- Backups: `backups\full-backup-2026-12-17-12-08-35\` (185-page PDF, full JSON) and `backups\preserved-config-2026-12-17-14-13-36\` (21-page PDF).
- The in-app **Factory Reset All Data** button was corrected to preserve agency/catalog/Tally/team/banks (commit `f79bffe`). It still must be pressed once on every device to clear `localStorage`.

## 1. Test results (all pass)
| Test | Result |
|---|---|
| `npm test` (27 deterministic tests: GST, numbering, dates, Tally balance, auth/SQL contracts, store, UI/UX, backup tools) | **27/27 pass** |
| `npx tsc --noEmit` | **0 errors** |
| `node --check` every `server/src/**/*.js` | **0 errors** |
| `npm run build` | success (chunk-size advisory only) |
| `npx cap sync android` | success |
| Live Express endpoint suite | **13/13 pass** |
| Headless Chrome: login screen render | pass, no error boundary |
| Headless Chrome: boss sign-in → dashboard | pass, **0 runtime errors** |
| Headless Chrome: all 15 navigation modules | **15/15 pass**, no `NaN`/`undefined`/crashes, **0 runtime errors** |
| Live site `https://www.maaashapuraentrprises.online/` | HTTP 200, current bundle served |
| Post-reset Supabase verification | all business collections `0`, preserved records intact |

### Endpoint suite detail
`GET /health` 200; `POST /api/auth/login` bad body 400; `/api/auth/staff` 401; `/api/auth/staff-upsert` 401; `/api/auth/staff-approval-by-boss` 401; `/api/auth/staff-approval` 400; `/api/auth/otp-complete` 400; CRM collection GET/PUT 401; drive files 401; unknown route 404 JSON; CORS rejects unknown origin and allows the production origin.

### UI modules verified
Dashboard, Quick GST Billing, Invoices & Sales, Bookings & Refills, Purchases, Salesman GPS & Visits, Cylinders & Stock, Add New Customer, Customers, Payments & Receipts, Expenses & Cashbook, Cloud Drives & Vault, Data Manager, Reports & GST (GSTR-1), Agency Settings.

## 2. Issues found & fixed in this pass
1. Stale server comment claiming the OTP endpoint was removed while `/api/auth/send-otp` is still routed — corrected.
2. Added permanent UI/UX contract tests (error boundary, toast host, route guard, Suspense fallbacks, all 15 nav labels, factory-reset preservation, guarded reset script, backup redaction).
3. No functional defects found in the final pass.

## 3. Open items (need owner decision — not silently changed)
1. **Supabase SQL fixes still not applied live.** The Management token in `server/.env` is invalid (401). Run `supabase_staff_requests.sql` → `supabase_staff_requests_fix.sql` → `supabase_phase3_auth_profiles.sql` → `supabase_otp_fix.sql` in the SQL Editor. Until then the anon OTP/RPC hardening from 16 Dec is source-only.
2. **Proprietor name mismatch:** the signed-in profile shows `Bharatbhai K. Patel (Proprietor)` while system messages still hardcode `Love Thacker`. Confirm the correct display name; I will centralise it.
3. **Two Android workflows exist** (`build-android.yml` manual + `build-android-apk.yml` also push-triggered) — pick one to avoid duplicate builds.
4. **Device-local cache:** run Settings → Factory Reset All Data on each device after the cloud reset.

## 4. Planned APK / desktop build locations (NOT built yet — awaiting your go-ahead)
- **Android salesman APK:** GitHub Actions → *Build Android Sales APK* → artifact `Maa-Ashapura-Sales-Tracker-APK`. After download, place in `APK\Maa-Ashapura-Sales-Tracker.apk` (an older 6.7 MB build is already there). Launcher icons exist under `android/app/src/main/res/mipmap-*`.
- **Windows desktop setup:** `installer\Maa-Ashapura-CRM-Setup.exe`, with desktop shortcut + Start Menu entry using `public\logo-cylinders.png` converted to `.ico`. This needs a packaging layer (Electron/Tauri + electron-builder); none is installed in the project today.
- **Zero-install alternative:** Edge/Chrome → "Install app" on the live site produces a desktop shortcut with the CRM logo from `public/manifest.webmanifest` — no `.exe` required.

No Java/JDK or Android SDK is installed locally, so the Android build must run in GitHub Actions. The Windows installer approach (native .exe vs PWA shortcut) needs your choice before I start.
