# GST Entry & Synced Settings Report — 2026-12-19

## GST details extracted from the provided certificate
Source: `GST CERTIFICATE.pdf` (GST REG-06, issued 24/11/2026). I cannot view PDFs directly, so the text was extracted programmatically.

| Field | Value |
|---|---|
| GSTIN | `24BBEPT3651G2ZN` |
| Legal name | THACKER LAVKUMAR MAHESHBHAI |
| Trade name | MAA ASHAPURA ENTERPRISE |
| Constitution | Proprietorship |
| Address | Ground Floor, Shop No 33, Karmadhara Society, Near Bhuj Bhachau Highway, Anjar, Kachchh, Gujarat 370110 |
| State / code | Gujarat / 24 |
| Registration | Regular, from 24/11/2026, validity Not Applicable |

The certificate itself is bundled at `public/gst-certificate.pdf` (and `docs/gst-certificate.pdf` for the web deploy).

## What was built
1. **Preloaded GST profile:** the certificate details above are seeded as the default profile (`src/data/gstProfiles.ts`). They are re-seeded after any factory reset.
2. **Manual entry:** Settings → **GST Details & Certificate** → *Manual Entry* lets staff type any GSTIN, legal/trade name, full address, state code, dates and certificate URL. GSTIN format is validated.
3. **Select + auto-load:** choose a saved profile in the panel (or the **Supplier GST Details** dropdown in Quick GST Billing) and all GST fields load automatically. Billing also has a separate **Buyer GSTIN (manual entry)** field.
4. **Print / PDF / public bill:** each invoice snapshots the supplier GST identity used at billing time, so old bills stay correct even if settings later change. Falls back to agency details for older bills.
5. **Synced to every user:** GST profiles are a `gst_profiles` collection in `lpg_crm_sync`, included in pull, push, cloud snapshots, vault backup/restore and realtime. Saving once in Settings propagates to all staff accounts, the web app and the installed Windows app within seconds. The initial certificate profile has been seeded into the live cloud collection.
6. **Certificate access:** "View GST Certificate" button in Settings opens the bundled PDF.

## Rebuilt artifacts (v1.0.1)
- Windows: `installer\Maa-Ashapura-CRM-Setup.exe` — 143,129,088 bytes
- Android: `APK\Maa-Ashapura-Sales-Tracker.apk` — 6,878,052 bytes (GitHub Actions run `50449619566`)

## Verification
- `npm test` — **32/32 pass** (5 new GST tests)
- `tsc --noEmit` — clean; production build + Android sync — clean
- Headless Chrome with boss login: Settings panel markers 4/4, billing markers 3/3, **zero runtime errors**
- Live bundle `assets/index-DMnwAugj.js` verified containing the GSTIN and buyer-GSTIN UI
- Cloud `mae_gst_profiles` row verified containing the certificate profile

## Note
The desktop app loads the live website, so the deployed GST changes reach the client PC automatically on next launch; the reinstalled v1.0.1 setup is provided for convenience. The PDF could not be displayed to me as model input, so if any field above differs from the printed certificate, tell me and I will correct the preloaded profile.
