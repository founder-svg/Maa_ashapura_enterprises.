# Android APK Repeated Auto-Logout Fix — 2026-12-26

## Diagnosis
Cloud check: **all 10 accounts are active** (`crm_users.is_active=true`, `profiles.is_active=true`, all confirmed) — nobody was revoked in the database.

Two causes of repeated logout on the Android APK:
1. **Stale device-local revoked flag:** `App.tsx` calls `syncUsersFromCloud()` on every `focus`/`online` event. That method called `setActiveUser(null)` whenever the email was in the device-local `mae_revoked_users_v1` list — even when cloud said the account was active. `setActiveUser(null)` fires `mae-auth-changed`, which immediately sets `currentUser=null` → login screen → login → focus/online → logout again, continuously.
2. **APK is salesman-only by design:** `AuthScreen` signs out any non-salesman account on the Android APK (`isSalesmanApk && user.accountType !== 'salesman'`). Signing in with `info@` (boss), `billing@`, `thackerlove91@gmail.com`, etc. is rejected on the APK; those accounts belong on the web/Windows CRM.

## Fix (v1.0.7)
- Added `confirmedRevocations` (populated **only** from `crm_users`/`profiles.is_active === false` in Supabase). `getActiveUser()`, `restoreSessionFromSupabase()`, directory filtering and forced logout now consult only cloud-confirmed revocations — a stale local flag can never log a user out again.
- Active cloud rows explicitly clear both `confirmedRevocations` and local revoked flags.
- Clearer APK rejection message listing valid salesman login IDs (`ramesh@maaashapura.com`, `mukesh@maaashapura.com`, or the user's salesman ID).
- Added 2 regression tests; **51/51 pass**.

## Delivered
- Live bundle `assets/index-D8la16Hu.js` confirmed serving v1.0.7.
- **APK:** `APK\Maa-Ashapura-Sales-Tracker.apk` — 6,887,395 bytes, SHA-256 `412B29C5905C77501B12935CF1A970A3498D5A63D03C5A3C41C2AFA52E3DDE1A` (GitHub Actions run `51931613064`), refreshed on GitHub Release `v1.0.3` with SHA match verified.
- Windows setup also refreshed; `main` clean at `ff9e63b`.

## Action
Install the updated APK on the salesman's phone. Sign in with a **salesman** account (boss/office logins stay rejected on the APK by design). If a salesman forgot their password, use **Forgot Password → Boss OTP** on the login screen to set a new one.
