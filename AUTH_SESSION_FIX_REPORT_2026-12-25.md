# Auth / Login Disappearance Investigation & Fix Report — 2026-12-25

## 1. Finding: accounts were NOT deleted from the cloud
Live Supabase check:
- `auth.users`: **10 confirmed accounts** (info@, billing@, godown@, ramesh@, mukesh@, maaashapura.gogas@gmail.com, teamwixfox@gmail.com, akashu069@gmail.com, thackerlove91@gmail.com, dp7777732@gmail.com)
- `profiles`: **10 active & verified rows**
- `crm_users`: was only **5 rows** → backfilled to **10** (the 5 missing got empty legacy passwords so Supabase Auth remains the credential)

## 2. Root causes of "user ID and login details removed automatically"
1. **Local directory pruning (`authService.syncUsersFromCloud`)**: the local registered-user list was pruned to emails present in `crm_users`, ignoring Supabase Auth `profiles`. Five real accounts existed in Auth/profiles but not `crm_users`, so they disappeared from Settings → Staff and from local fallback login.
2. **Automatic session termination (`authService.getActiveUser`)**: a stored session was deleted whenever the email was in `mae_retired_credentials_v1` and the local directory had no password. Staff authenticated through Supabase Auth have no legacy directory password by design — so reloading the page logged them out automatically.
3. **No startup Supabase session restoration**: `mae_active_user_v1` was the only session source. After an auto-update reload or cleared local key, a still-valid Supabase Auth session was ignored and the login screen appeared.
4. **Stale `LOCAL_CREDENTIALS.txt`**: all 5 temp passwords in that local file now return `Invalid login credentials` from Supabase Auth. Staff changed/reset their passwords after those temp credentials were issued — this is stale local data, **not** account deletion.

## 3. Fixes applied
- `syncUsersFromCloud()` merges active `profiles` via new `supabaseRestService.fetchProfiles()`; pruning now happens only when an email is absent from **both** `crm_users` and `profiles`.
- Removed the `wasRetired && (!registered || !registered.password)` session-kill branch; sessions are terminated only on explicit revocation (`getRevokedEmails`, `is_active=false`) or retired shared hashes in the session itself.
- Added `authService.restoreSessionFromSupabase()`, called before first paint in `main.tsx`, restoring/refreshing the Supabase Auth session and profile role on every load (≤1.5 s boot cap).
- Backfilled the 5 missing `crm_users` rows (10 total).
- Fixed Android CI: Gradle wrapper was bumped to 9.7.1 (incompatible with Capacitor 6: `SelfResolvingDependency` error); pinned back to `8.2.1-all.zip`.

## 4. Verification
- `npm test` — **40/40 pass** (3 new auth-session regression tests)
- `tsc --noEmit` — clean; production build + Android sync — clean
- Headless Chrome: boss login → **page reload → still logged in**; Settings shows **all 10 staff emails**; zero runtime errors
- Live bundle `assets/index-CjCoHtDx.js` confirmed serving the fix
- Rebuilt artifacts: `APK\Maa-Ashapura-Sales-Tracker.apk` (6,882,521 bytes) and `installer\Maa-Ashapura-CRM-Setup.exe` (143,133,184 bytes)
- Git clean, pushed (`49f0c76`)

## 5. Owner action
If any staff member cannot sign in, their current password differs from `LOCAL_CREDENTIALS.txt`. Use **Forgot Password → Boss OTP** to set a new one, or tell me which accounts to reset and I will issue fresh temporary passwords via the Supabase Admin API.
