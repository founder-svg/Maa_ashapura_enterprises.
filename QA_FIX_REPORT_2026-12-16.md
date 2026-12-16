# QA / Bug-Fix Report — 2026-12-16

**Scope:** full read of the current (Antigravity-produced) codebase — React frontend, central store, all services/utils, Express server, Supabase SQL, config/deploy, plus the existing audit reports. PHP/SQL/browser inputs were not used; verification was local tests, `tsc`, production build, server syntax checks, and live Supabase/Express probes.

## Direction confirmed with owner
The 6-digit Boss OTP system restored by Antigravity on 16 Dec is the **intended final design**. Bugs were fixed inside that design; the instant in-app Settings panel was preserved as a second, non-conflicting mechanism (legacy email-link requests only).

## Bugs found & fixed

### Auth / security / provisioning
| # | Severity | Bug | Fix |
|---|----------|-----|-----|
| 1 | Critical | `/api/auth/otp-complete` wrote `role_type='admin'`/`allowed_platform='android'`/`'web'`, violating the Phase-3 CHECK constraints; the upsert error was ignored so the endpoint reported success with the wrong profile mapping. | New shared `server/src/utils/roleMapping.js` emits only `ADMIN_BILLING\|SALESMAN\|CUSTOM` and `WEB_CRM\|SALESMAN_APK`; all three profile upserts now check errors. |
| 2 | Critical | Applicant-controlled `account_type='boss'` (custom role "Owner") was trusted by `provisionApprovedRequest` and `upsertStaffAuthUser` → boss self-escalation. | `resolveAccountType()` allowlists only the two official proprietor inboxes; every provisioning path uses it. |
| 3 | High | Supabase `handle_new_auth_user()` trigger accepted `accountType:'boss'` from public signUp metadata → boss self-escalation. | Trigger metadata CASE no longer includes `boss`. |
| 4 | High | `completeOtpAuth` never wrote `crm_users`; when Express was reachable the competing RPC failed after the row became `approved`, leaving the legacy directory with the **old password**. | Server now upserts `crm_users` with the exact client-compatible `sha256:mae_pw_v1::…` hash. |
| 5 | High | Anon could call `create_otp_request` with a self-chosen `p_otp_code`/`p_token_hash` and then `complete_otp_request` with a chosen password hash → account takeover, plus unlimited request/reset of the attempt lockout. | SQL now generates the OTP + hash **inside** the SECURITY DEFINER function (client params ignored, returned to caller), adds an 8-per-15-min per-email throttle, and verifies the hash only. Client accepts both new `{id,code}` and legacy UUID responses. |
| 6 | High | `confirm_otp_auth_user` was an unlimited 6-digit oracle and blindly re-activated profiles (`is_active=true`). | Bounded to 5 attempts with consumption, hash-based verification, `extensions` in search_path, no `is_active` reactivation. |
| 7 | High | Wrong OTP returned the generic "Verification required" error because `AuthScreen` ignored `verifyOtpAsync()`'s boolean. | Both signup/reset handlers now show "Invalid or expired OTP" and stop. |
| 8 | High | A forged `localStorage` boss session bypassed the OTP gate in `register()`/`resetPassword()`. | Gates now require a verified OTP only; `activeIsBoss` bypass removed. Password changes use the authenticated Supabase `updateUser` form. |
| 9 | High | OTP rows also showed **Approve** in Settings: approving generated a different password and invalidated the OTP; the serverless fallback marked rows `approved` without creating any login and with no temp password. | OTP rows now show OTP hand-off (copy/WhatsApp) and Reject only; Approve is limited to legacy email-link rows; fallback approve returns an explicit error instead of a fake success. |
| 10 | Medium | Hosted approval RPCs lacked explicit EXECUTE grants in the fix SQL, and the base SQL used bare `digest()` without `extensions` in `search_path`. | Grants + `search_path = public, extensions` added to the source SQL. |
| 11 | Medium | Missing per-email throttle on `/api/auth/otp-complete` (IP-only). | Added per-email 15-minute throttle. |

### Core CRM correctness
| # | Severity | Bug | Fix |
|---|----------|-----|-----|
| 12 | High | Tally XML double-posted `taxableTotal` (per-item allocation + standalone sales entry) → out-of-balance voucher. | Standalone credit removed; regression test verifies voucher balance. |
| 13 | High | Invoice number re-resolved inside a React state updater while all side records used the stale number → broken audit references. | Number resolved once; all side records reuse it. |
| 14 | High | Draft invoices consumed physical stock and wrote movements although balances/holdings were skipped. | Draft excluded from stock deduction/movements (case-insensitive). |
| 15 | Medium | Multi-weight invoices dropped returned empties beyond the first non-empty weight bucket. | Empties allocated across weight buckets with a running remainder. |
| 16 | Medium | Edit Customer wrote a stale `outstandingBalance`, clobbering receipts that arrived while the modal was open. | Field is read-only; save reads the live store balance. |
| 17 | Medium | Editing a receipt with a changed customer still mutated the **old** invoice's paid amount. | Reconciliation uses only the new linkage when the customer changed. |
| 18 | Low | After 6 claim conflicts the code reused a number another device had won. | Conflict aborts with a clear retry error; unreachable-Supabase fallback preserved. |
| 19 | Low | `.toFixed(2)` on string-valued legacy money fields crashed Inventory/Dashboard/Tally views. | Guarded with `Number(x ?? 0)`. |
| 20 | Low | Receipt number floor 83 (view) vs 82/80 (store) → gappy series. | Single `RECEIPT_NUMBER_FLOOR = 82` in PaymentsView. |
| 21 | Low | Side effects (broadcast/sync) ran inside state updater callbacks. | Moved outside using precomputed next values. |
| 22 | Low | Tally rejected its own `YYYYMMDD` date format on round-trip. | Compact date format accepted. |

## Verification evidence
- `npm test` — **22/22 pass** (`tests/*.test.cjs`, deterministic, no network): GST/numbering/dates, Tally voucher balance, server role mapping, SQL/client contracts, store/UI regressions, no native dialogs.
- `npx tsc --noEmit` — clean.
- `node --check` on every `server/src/**/*.js` — clean.
- `npm run build` + `npx cap sync android` — success (only the existing chunk-size advisory).
- Live Supabase + Express E2E — **11/11 pass**: boss sign-in → OTP request → in-app approve → temp-password sign-in → Phase-3 enum check → OTP completion → directory hash check → no boss escalation → probe cleanup (0 rows left).

## Must be done by the owner
1. **Re-apply `database/supabase_otp_fix.sql` (and `supabase_staff_requests_fix.sql`, `supabase_phase3_auth_profiles.sql`, `supabase_staff_requests.sql`)** in the Supabase SQL Editor. The Management API token in `server/.env` is now invalid (401 "Invalid access token"), so the SQL source fixes could not be applied from this session. Until then, items 3/5/6 above remain exploitable in the live database (items 1/2/4/7–9 are fixed in code already).
2. **Confirm the proprietor display name.** Hardcoded `"Love Thacker"` appears across seeded data, auth messages, mail templates and WhatsApp text. It is internally consistent, so I left it unchanged — tell me the correct name (or say keep it) and I will make it configurable.
3. **One real pending request remains in `staff_requests`:** `akashu069@gmail.com` (signup, OTP `209159`, from 14 Dec). I did not touch it. Share the OTP after verifying the requester, or reject it in Settings.
4. Previously listed owner actions (Android APK via GitHub Actions, Render deploy/secrets, PAT revocation) are unchanged in `PENDING_OWNER_ACTIONS.md`.

## Known residual risks (design choices, not silently changed)
- `get_mail_relay_public()` is anon-readable and returns the Apps Script relay secret; this is what lets a fresh device send mail before login. If you want the secret hidden, the relay must instead be configured after login — a workflow change I did not make unilaterally.
- `lookup_crm_user_for_login()` exposes the legacy SHA-256/FNV password hash to anon for the directory fallback; removing it requires all staff to have confirmed Supabase Auth accounts first.
- Git is not on PATH in this environment, so nothing was committed/pushed by this session.
