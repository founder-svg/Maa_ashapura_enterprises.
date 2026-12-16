# Pending Owner Actions — DO LAST (saved 2026-12-13 at client's request)

These three steps are deferred to the very end of the project. Everything else
(Phase-1 live system + Phase-2 tombstones/claims/code-splitting/toasts) is live.

## 0. Re-apply corrected Supabase SQL (security — do first)
The 2026-12-16 QA pass fixed SQL-only security bugs (server-generated OTP codes,
hash-only verification, bounded OTP confirmation, boss-self-escalation block in
the auth trigger, RPC grants). The Management API token in `server/.env` is now
invalid (401), so these could not be applied from the dev machine. In Supabase
SQL Editor, run (in this order):
1. `database/supabase_staff_requests.sql`
2. `database/supabase_staff_requests_fix.sql`
3. `database/supabase_phase3_auth_profiles.sql`
4. `database/supabase_otp_fix.sql`

All are idempotent. Code-side fixes are already deployed in the web bundle.
Details: `QA_FIX_REPORT_2026-12-16.md`.

## 1. Android APK (salesman phone)
- GitHub repo → **Actions** tab → **Build Android APK (Salesman)** → **Run workflow**
- When it finishes, download the `maa-ashapura-salesman-apk` artifact (`app-debug.apk`)
- Install on the salesman's phone (allow install from browser/files if prompted)
- Result: true background GPS with screen locked (replaces temporary browser GPS mode)
- Workflow definition: `.github/workflows/build-android.yml` (Java 17 + Android SDK + `npm run build:android` + `assembleDebug`)

## 2. Render backend deploy + secrets
- Open the Render dashboard for the `maa-ashapura-api` service
- Confirm it shows the latest deploy from `main` (if GitHub-connected it auto-deploys on push; otherwise **Manual Deploy → Deploy latest commit**)
- Environment tab must contain:
  - `JWT_SECRET`
  - `BOSS_PASSWORD`
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `CLOUDINARY_CLOUD_NAME`
  - `CLOUDINARY_API_KEY`
  - `CLOUDINARY_API_SECRET`
- Blueprint reference: `render.yaml` (secrets are `sync: false` — values are only entered in the dashboard, never committed)

## 3. Revoke old pasted Supabase PAT
- supabase.com (signed in) → avatar (top-right) → **Account Settings → Access Tokens**
- Revoke the old pasted token (`sbp_…`, the one copied into the local `server/.env` during setup)
- Note: the app itself does not need this PAT at runtime (it uses the anon key + user JWTs; the service-role key lives only in `server/.env` / Render secrets)

---
Cross-reference: `SYSTEM_SCAN_REPORT_2026-12-13.md` (Phase-2 addendum, item 8) and
`database/supabase_phase2.sql` (already applied live — no need to re-run).
