# Complete Factory Reset Report — 2026-12-18

## What was done
1. **Fresh backup taken first:** `backups\full-backup-2026-12-18-15-03-40\` (JSON + PDF). This captured data that had reappeared after the desktop app re-synced its local cache.
2. **Auto-clear deployed:** factory epoch bumped to `full-reset-2026-12-18-v1`; live bundle `assets/index-WoKHQ9tI.js` verified carrying it. On next launch, **every device** (browser, Windows desktop app, salesman APK) clears its cached CRM data automatically — auth/session keys are preserved.
3. **Cloud wiped:** all 16 `lpg_crm_sync` collections set to empty; business tables cleared (invoices, customers, receipts, bookings, purchases, deliveries, movements, sales visits, expenses, drive files, audit logs, tombstones, invoice-number claims, GPS pings, Tally mapping, sales team). Mail relay config kept.
4. **Kept (so staff can still sign in):** 8 Supabase Auth accounts, 8 profiles, 3 legacy directory users, 8 staff approval requests, 1 organization.
5. **Verified after reset:** every business collection is `0`; staff tables unchanged; standalone `sales_team` table also cleared (2 → 0).

## Why data had come back
After the 17 Dec reset, the newly installed Windows desktop app loaded the live site with its **old localStorage cache** and re-uploaded the stale records. The epoch bump now prevents that — old caches are cleared before any sync can push them.

## Rebuilt artifacts — version 1.0.1
| Artifact | Location | Size | SHA-256 |
|---|---|---:|---|
| Windows setup | `installer\Maa-Ashapura-CRM-Setup.exe` | 143,062,528 bytes | rebuilt 2026-12-18 15:08 |
| Salesman APK | `APK\Maa-Ashapura-Sales-Tracker.apk` | 6,808,779 bytes | `8574ada54a590b622843eb88ab6f6ca6cebd8348593fe9adb4470134bf40f338` |

Android build: GitHub Actions run [`50267797310`](https://github.com/founder-svg/Maa_ashapura_enterprises./actions/runs/50267797310) (commit `5801498`, success). Android `versionCode 2`, `versionName 1.0.1`; desktop package version `1.0.1`.

## Client steps
1. Run the new `Maa-Ashapura-CRM-Setup.exe` on the client PC (updates to v1.0.1; desktop shortcut is kept).
2. Install the v1.0.1 APK on the salesman phone.
3. Open each app once and sign in — local data clears automatically on first launch after the epoch bump.

## Verification
- `npm test` 27/27 pass, `tsc` clean, production build clean.
- Live bundle verified with the new epoch string.
- Post-reset Supabase read-back: all business collections/tables `0`, staff/auth tables intact.

## Note
The Windows `Setup.exe` cannot be launch-tested in this environment because an Application Control policy blocks executing newly created `.exe` files. It is a valid PE built with asar integrity; install it on the client PC normally.
