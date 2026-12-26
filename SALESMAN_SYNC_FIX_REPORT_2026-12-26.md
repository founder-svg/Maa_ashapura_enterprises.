# Salesman → Desktop/Web Sync Fix Report — 2026-12-26

## Data found in database (nothing was lost)
- **25 Dec:** 4 salesman entries by Dhaval Parmar — `SV-0101`–`SV-0104` / `BK-SV-0101`–`BK-SV-0104` (Rajvadi tee hause, China town, Blue berry the cafe & restro, Ramada hotel) plus 4 new customers `MAE-C-119`–`MAE-C-122`. Present in both `sales_visits` table and `lpg_crm_sync` (`bookings`, `sales_visits`, `customers`, `audit_logs`).
- **26 Dec:** no additional entries in the database at check time (if the salesman recorded any offline on the phone, the new retry logic below uploads them automatically once online).
- Live web CRM already displays all 4 entries in Dashboard, Bookings & Refills, and Salesman GPS & Visits.

## Root cause
1. **Stale whole-collection overwrite:** auto-backup / "Upload All" pushed the desktop's cached arrays to `lpg_crm_sync` without hydrating from cloud first, so an older desktop cache could wipe bookings/customers/visits uploaded by the salesman APK.
2. **No retry for failed uploads:** if a salesman saved an entry during a network drop, `apiClient.syncCollection` failed silently and never retried until another action occurred.

## Fixes
- `syncPushAllToCloud()` now performs a silent cloud pull **first** and pushes the freshest values read from `localStorage` (not stale React render state).
- `apiClient` tracks failed pushes; the singleton sync hub retries only failed collections on startup, every **10-second** poll, window focus, online event, and Realtime events.
- Synced settings bumped to **v1.0.4** so the client desktop shows the update popup; clicking **Update Now** clears stale caches and hydrates from cloud.

## Verification
- `npm test`: **45/45 pass** (3 new sync regression tests); `tsc`, build, Android sync clean.
- **Live E2E:** injected a new cloud booking while the CRM was open — it appeared in Bookings within **5 seconds** (10s poll/Realtime). Cloud restored to original 4 bookings afterwards; probe removed from cloud.
- Rebuilt `installer\Maa-Ashapura-CRM-Setup.exe` and `APK\Maa-Ashapura-Sales-Tracker.apk`; refreshed both on GitHub Release `v1.0.3` (public download HTTP 200).
- Live bundle `assets/index-MRze4LiN.js` verified. Git `main` pushed (`42aaada`).

## Second-pass hardening (same day)
- **Relational `bookings` table was empty** while `lpg_crm_sync` held the 4 bookings (salesman app only wrote `sales_visits` directly). Added `supabaseClient.pushBookingRow()` and called it from `addBooking`; backfilled the 4 existing 25-Dec bookings into the SQL `bookings` table (`BK-SV-0101`–`BK-SV-0104` verified).
- **False "Uploaded" message:** `addSalesVisit` and `addBooking` now return the real cloud-upload result. The Salesman APK awaits both and only says "Uploaded" when cloud save succeeded; otherwise it shows a clear retry warning while the failed-push retry uploads automatically.
- Synced settings bumped to **v1.0.5**; live bundle `assets/index-2LJVMb7O.js` confirmed; desktop setup and salesman APK refreshed on GitHub Release `v1.0.3`; 47/47 tests pass.

## Client action
Open the CRM on the client PC and tap **Update Now** in the update popup. All 4 salesman entries will be visible in Dashboard, Bookings & Refills, Salesman GPS & Visits, and outgoing sync will no longer overwrite newer salesman entries.
