# Settings Module & All-Account Update Report — 2026-12-19

## 1. Update delivered to every account
- The manual buyer-GSTIN **Yes/No** toggle and the new Settings module are in the live web bundle (`assets/index-DuVgbn0b.js`, lazy chunk `assets/SettingsView-B4ECn_rQ.js`) — verified by fetching both from the live site.
- `crm_settings` was seeded in the live `lpg_crm_sync` cloud collection with `version 1.0.2` and a "What's new" note. Every account/device shows a one-time toast about the update and receives future changes through the same collection.
- **All five roles** (boss, billing, godown, salesman, accountant) now have the **Settings** tab.
- The Windows app loads the live website, so it picks changes up on next launch; both installers were rebuilt at v1.0.1 with the new assets.

## 2. Settings module features
| Section | What it controls | Who can edit |
|---|---|---|
| Billing Style | Invoice title, invoice/receipt prefixes, default GST %, font scale, show/hide logo, GSTIN, terms, signature, bank details by default, round-off | All users; synced globally |
| Print Style | Paper size (A4/Letter/80 mm), font size, margin, print header, footer, watermark | All users; synced globally |
| App version & announcement | Version string + "What's new" shown as a toast on all accounts | All users; synced globally |
| GST Details & Certificate | Saved GST profiles, certificate preload, manual GSTIN entry, default profile, certificate viewer | Proprietor only |
| Agency profile / staff access / approvals | Business identity, roles, pending staff requests | Proprietor only |
| Password | Change own password after first login | All users |
| Data reset | Demo reset and full factory reset | Proprietor only |

Billing Style and Print Style are applied in the invoice print view **and** the generated PDF: title, logo/GSTIN/terms/signature visibility, font size scaling, footer and watermark.

## 3. Verification
- `npm test` — **37/37 pass** (5 new settings tests)
- `tsc --noEmit` — clean; production build + Android sync — clean
- Headless Chrome with **boss** login: 6/6 Settings markers, zero runtime errors
- Headless Chrome with **billing staff** login: 4/4 module markers, master/reset controls correctly hidden, zero runtime errors
- Live site: main bundle and Settings chunk both confirmed serving the new code

## 4. Artifacts (v1.0.1)
- `installer\Maa-Ashapura-CRM-Setup.exe` — 143,130,624 bytes
- `APK\Maa-Ashapura-Sales-Tracker.apk` — 6,880,867 bytes (Actions run `50466218191`)

Git: committed and pushed (`35fc49d`, plus this report).

## 5. Note
Settings edits are shared across the whole CRM by design: any user's save updates the single `crm_settings` collection, and all devices pull it via realtime + the 10-second poll. If you want billing/print style changes to be proprietor-only, tell me and I will gate those fields too.
