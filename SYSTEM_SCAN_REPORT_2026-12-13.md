# Maa Ashapura Enterprises — Full System Scan Report
**Date:** 2026-12-13 · **Scope:** entire codebase (frontend billing/inventory/purchases/bookings/GPS/dashboard/reports/tally, store sync layer, Express server, Supabase schema files) · **Method:** TypeScript compiler, production build, server syntax check, static audits of sync/print/numbering/stock/GPS paths, unit/simulation tests for numbering + stock algebra, live Supabase read/heartbeat round-trip tests (previous turns, restored after test).

---

## Issues found & fixed in this scan

| # | Severity | Issue | Fix |
|---|----------|-------|-----|
| 1 | **Medium** | Purchase edit could silently flip a fully-paid Credit purchase to UNPAID (paid-amount field only prefilled for partial payments) | Prefill paid amount whenever > 0 |
| 2 | **Medium** | GPS profile self-link ran once at mount; if the Supabase session wasn't restored yet it failed silently and `sales_pings` stayed RLS-blocked (42501) | Link retried on every tracking start |
| 3 | Low | Purchase edits (even notes-only) wrote reversal + re-apply movement pairs into the stock ledger | Skip stock movements when quantities/status unchanged |
| 4 | Low | Editing an invoice-born stock movement gave no warning that the printed invoice wouldn't change | Warning banner in the edit modal for `MAE/…` references |
| 5 | Low | Reports print used whole-page `window.print()` (sidebar/header included) | Isolated via the single-copy print portal (`#report-print-root`) |

## Verified healthy (no action needed)

- **Type safety:** `tsc --noEmit` clean across the app.
- **Server:** every `server/src/**/*.js` passes `node --check`; Cloudinary proxy remains auth-guarded.
- **Sync/persistence:** cloud pull merges by ID with deletion tombstones (120s) — stale payloads cannot erase local bills; empty remote payloads never wipe non-empty local data; app-wide Realtime subscription + 10s poll + focus/online pulls.
- **Numbering:** gapless lowest-missing helper unit-tested (reuses deleted numbers, preserves existing zero-pad width, custom prefixes).
- **Stock algebra:** purchase create/edit/delete and movement edit reconciliation simulated end-to-end (create +10F/−3E, edit net +4, delete full reversal, cancelled = no movements).
- **Tally/Reports:** both already exclude Cancelled/Draft invoices; Dashboard quick-export now also uses active invoices only.
- **Cancelled filtering:** dashboard bookings, cylinder totals, today's sales and tally sums exclude cancelled (case-insensitive) records.
- **Print:** invoice, public bill, purchase bill and reports all print via the isolated portal — exactly 1 copy.
- **WhatsApp:** real PDF attachment flow (Web Share files; desktop download + attach prompt), filename `Invoice_<number>_<customer>.pdf`.
- **GPS:** spec options (15s timeout / 10s max-age), coded error messages, Acquiring/Locked/Retry states; coordinates persist on visits/bookings with Google Maps links; failures never block entry submission.
- **Delivery Runs:** zero UI references (nav/routes/dashboard/salesman). Historical delivery records remain only in the backup/sync data layer — nothing was deleted from data.
- **Data safety:** no migrations/resets in this work; factory-reset epoch unchanged; all new fields/collections are additive.
- **Secrets scan:** no service-role keys or server secrets in client code. `.env.production` contains only the publishable Supabase anon key + Phase-1 demo credentials (accepted Phase-1 posture — rotate/remove at final login cutover, and revoke the previously pasted PAT).

## Known limitations / accepted risks (not fixed here — need decision or a future phase)

| # | Severity | Item |
|---|----------|------|
| 1 | Medium | **Cross-device delete resurrection window:** merge-by-id keeps local-only records; a record deleted on device A can reappear on device B if B was offline past the 120s tombstone TTL and B's copy is still local. Deleting device pushes the full collection, so in normal online use the delete propagates correctly. A server-side tombstone table (Phase 2) removes this entirely. |
| 2 | Low | **Simultaneous numbering race:** two devices saving bills in the same second could both compute the same gapless number (final number is recomputed from latest persisted state at save, which makes this very unlikely). A DB unique constraint/sequence per FY is the Phase-2 hardening. |
| 3 | Low | **Browser GPS ceiling:** salesman on browser/PWA can't track with tab closed or screen locked — mitigated by auto-start + watchdog + fresh-fix-on-return; full background tracking arrives with the final Android build (assets already synced). |
| 4 | Low | **Bundle size:** single ~1.5 MB JS chunk (gzip ~410 KB) — works, but code-splitting per module would improve first load on low-end phones (Phase-2 optimisation, deliberately not risked now). |
| 5 | Low | **UX debt:** ~30 `alert()`/`confirm()` dialogs remain (validation/errors). Functional, but toasts would be nicer. |
| 6 | Info | **`sales_pings` growth:** one trail row per heartbeat (~25s while tracking). At final login, add a retention/pruning job (e.g. keep 90 days). |
| 7 | Info | **Owner actions still pending** (from earlier reports): run `database/supabase_gps_rls_fix.sql` once in the SQL Editor; redeploy the Express backend for the server-side PDF branding; rebuild/install the Android APK at final cutover; set Render secrets; revoke the pasted PAT. |

## Test evidence
- `npx tsc --noEmit` — clean
- `npm run build` — passes (single-chunk size warning only)
- Server `node --check` on all files — clean
- Task suite (numbering compiled-helper tests + static audits) — **44/44 pass**
- Stock/purchase algebra simulation — **pass** (create/edit/delete/cancelled)
- GPS audit suite — **31/31 pass**
- Live production bundle verified after deploy
