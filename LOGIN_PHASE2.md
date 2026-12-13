# Login System — Phase 2 Workout (2026-12-13)

> **CUTOVER EXECUTED 2026-12-14:** Demo logins are REMOVED (UI, code, env vars, and the
> three demo Supabase users deleted). Boss OTP now dispatches only to
> `info@maaashapuraentrprises.online` (`OTP_APPROVAL_EMAIL`); the legacy Gmail remains
> recognized as boss for existing sessions/accounts but is no longer the OTP inbox or the
> seeded proprietor email. Real confirmed Auth accounts exist for all 5 staff
> (info@ boss, billing@, godown@, ramesh@ sa-01, mukesh@ sa-02) with temporary passwords
> handed over via the gitignored `LOCAL_CREDENTIALS.txt` on the dev machine — each person
> changes theirs via Forgot Password (Boss OTP to info@). Existing demo sessions are
> terminated on load; business data untouched.

## How login works today (dual system, Supabase-first)
1. **Supabase Auth first** (`authenticate()` step 0): real credential check server-side,
   role from `profiles` table (`account_type`, `sales_agent_id`), revoked profiles refused.
2. **Legacy directory fallback**: `crm_users` table + per-device `localStorage` directory
   with hashed passwords (SHA-256/FNV, fail-closed, retired shared default invalidated).
   Used only when Supabase Auth is not configured or the account exists solely in the directory.
3. **Registration / password reset** require a Boss OTP dispatched to the proprietor inbox
   (or a signed-in boss). Attempt-capped (5), 15-minute expiry.
4. **Demo buttons** (Phase-1 only, `VITE_DEMO_LOGIN`): one-tap local session + a real
   Supabase session so RLS sync works. **Role-split since Phase 2:** BOSS demo → 
   `demo-boss@maaashapura.local` (profile: boss), SALESMAN demo →
   `demo-salesman@maaashapura.local` (profile: salesman, `sales_agent_id=sa-01`;
   the salesman app re-links the profile to the matched roster agent at login).

## Phase-2 fixes applied
- **Demo identity split** (above): boss demo actions now run under a boss JWT/profile.
- **Confirmed staff provisioning:** the Supabase project requires email confirmation
  (`mailer_autoconfirm=false`), so browser `signUp` alone left staff unconfirmed and
  unable to pass RLS. Boss-initiated creation/reset now also calls the boss-guarded
  server endpoint `POST /api/auth/staff-upsert` (Express, service-role key server-side)
  which creates/updates a **confirmed** Auth user + correct profile mapping.
- **Settings → Staff → "Activate Cloud Login"** button per user (boss): confirms the
  Auth user and syncs profile role/`sales_agent_id` without needing the user's password.
- **Reset divergence warning:** self-service (OTP) password resets update the directory;
  if the Supabase Auth password differs, the user now gets a clear toast instead of a
  silent sync stall. Boss-performed resets go through the server endpoint and stay in sync.
- **GPS profile link** retried at every tracking start (session may not be restored at mount).

## Account matrix (seeded directory — `DEFAULT_AUTHORIZED_USERS`)
| Login email | Role | accountType | GPS agent |
|---|---|---|---|
| maaashapura.gogas@gmail.com | Bharatbhai Patel (Proprietor) | boss | — |
| billing@maaashapura.com | Office Billing Operator | billing | — |
| godown@maaashapura.com | Godown & Stock Manager | godown | — |
| ramesh@maaashapura.com | Ramesh Patel | salesman | sa-01 |
| mukesh@maaashapura.com | Mukesh Ahir | salesman | sa-02 |

## Final cutover checklist (do together with PENDING_OWNER_ACTIONS.md)
1. Boss signs in (real boss account preferred; demo-boss works until cutover).
2. Settings → Staff: for each person, **Activate Cloud Login** (needs the Express
   backend deployed/reachable — see `render.yaml`), or create the Auth user in
   Supabase Dashboard → Authentication → Users with "Auto Confirm User".
3. Each person sets their own unique password: Forgot Password (Boss OTP) — boss
   resets via Settings/server endpoint keep Supabase + directory in sync.
4. Verify each role lands on the right screen (salesman → Salesman app with correct
   GPS agent; billing/godown/accountant → their tab sets in `ROLE_ALLOWED_TABS`).
5. Disable demo: set `VITE_DEMO_LOGIN=false` in `.env.production`, remove the
   `VITE_DEMO_*` vars, redeploy; delete/rotate the demo Auth users afterwards.
6. Rotate the demo passwords and revoke the old setup PAT (see PENDING_OWNER_ACTIONS.md).

## Known limitations (accepted until cutover)
- Self-registered (OTP) accounts are directory-first; their Supabase Auth user may stay
  unconfirmed until the boss activates cloud login (step 2). App sync still works via
  the directory → `lpg_crm_sync` staff policies for authenticated demo/real sessions.
- Client-side checks (revoked list, OTP challenges) live in device storage; the server
  is the enforcement point for RLS. Tightening `lpg_crm_sync` policies per-role is the
  final-login hardening step (v2 SQL already scopes pings/visits per salesman).
