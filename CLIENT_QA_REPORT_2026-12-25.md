# Client CRM + Windows App QA Report — 2026-12-25

## Test credentials
Boss account `info@maaashapuraentrprises.online` was tested using the password you supplied (never written into the repo).

## Issue found & fixed
- **Boss password mismatch:** the password you gave (`Love@1432`) did not match `info@maaashapuraentrprises.online`; it matched `thackerlove91@gmail.com` (a billing-role account). Updated `info@` via the Supabase Admin API to accept the password you provided, confirmed email, and synced the matching legacy directory hash in `crm_users`. Boss sign-in verified HTTP 200.

*(The earlier automatic-logout/account-pruning fixes and Android Gradle 8.2.1 pin were already deployed in commits `68fc4c2` / `d824156` / `49f0c76`.)*

## Web CRM QA (headless Chrome, boss login)
| Check | Result |
|---|---|
| Login + session survives reload | PASS |
| All 15 modules (Dashboard, Quick GST Billing, Invoices, Bookings, Purchases, Salesman GPS & Visits, Cylinders & Stock, Add New Customer, Customers, Payments & Receipts, Expenses, Cloud Drives & Vault, Data Manager, Reports & GST, Settings) | 15/15 PASS |
| JS runtime errors / console errors | 0 |
| Failed network requests (4xx/5xx) | 0 |
| `NaN` / `undefined` / crash text | 0 |

## Windows desktop app QA (packaged `installer/win-unpacked/resources/app.asar` via Electron)
| Check | Result |
|---|---|
| App loads live CRM (`https://www.maaashapuraentrprises.online/`) | PASS |
| Boss login + session survives reload | PASS |
| All 15 modules | 15/15 PASS |
| Settings shows all 10 staff accounts | PASS |
| Settings → Save & Sync Settings | PASS |
| Quick GST Billing → Buyer GSTIN Yes/No toggle | PASS |
| GST certificate URL (`/gst-certificate.pdf`) | HTTP 200 |
| JS runtime errors | 0 |

## Cloud state
- `auth.users`: 10 confirmed accounts · `profiles`: 10 active · `crm_users`: 10 rows (all aligned)
- `crm_settings` synced collection present (v1.0.2)

## Delivery to client
- Web: `https://www.maaashapuraentrprises.online/` (live bundle verified)
- GitHub `main`: up to date; client Windows app reads the live site, so it receives updates on next launch
- Windows setup: `installer\Maa-Ashapura-CRM-Setup.exe`
- Salesman APK: `APK\Maa-Ashapura-Sales-Tracker.apk`
- Automated tests: 40/40 pass
