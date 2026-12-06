# Maa Ashapura Enterprises — Phase 1 Go-Live Handover

**Status:** LIVE & WORKING — ready for client billing
**Live URL:** https://www.maaashapuraentrprises.online/
**GitHub repo:** https://github.com/founder-svg/Maa_ashapura_enterprises.
**Phase marker:** git tag `v1.0-phase1-golive`

## What was completed in Phase 1

1. **GST Billing working**
   - Create GST bills, editable GST %, optional bank details (Yes/No) on the bill
   - Print bill, public bill link, PDF download, WhatsApp PDF dispatch
   - Wixfox branding band on every bill with contact **+91 85110 83277** (Call/WhatsApp booking CTA)

2. **Customers**
   - Add New Customer module (name, phone, address, GSTIN) — saved and visible in Customers list

3. **Tally Module (Dashboard + Tally Center + Invoices page)**
   - Date-wise calendar (current + past data), voucher details, ledger mapping
   - **Export Tally CSV**, **professional Excel (.xlsx) with bordered tables**, and **Tally XML** for TallyPrime

4. **FACTORY RESET DONE (go-live clean start)**
   - All demo/test transactions removed — browser data AND repo GitHub DB (`database/data/*.json`)
   - Kept safely: agency profile (name, GSTIN, bank), product catalog with opening stock, cloud connection keys
   - First new invoice will be **MAE/2026-27/00001**
   - The reset runs automatically once on first load after this deploy (epoch key `phase1-golive-2026-12-06-v2`)
   - Demo seed code removed from the app bundle (2026-12-06 deep clean): invoices/customers/bookings/deliveries/movements/receipts/expenses/sales/demo drive files all start EMPTY; product stock starts at 0 for the client to enter opening stock

## Data storage — where everything is saved

| Layer | Status | Notes |
|---|---|---|
| Browser storage (localStorage) | ✅ Working | Instant offline-first working data on the agency PC |
| GitHub DB (`database/data/*.json` in this repo) | ✅ Working (read + write with token) | Cloud sync/backup; opened from the app via **Configure GitHub DB / Supabase** |
| Supabase | ✅ Coded & ready | Paste Project URL + Anon Key and run `database/supabase_ready_setup.sql` to activate (Phase 2 recommended) |
| Google Drive | ✅ Integrated (one-time connect by owner) | See setup below — backups & invoice PDFs upload to the agency's real Google Drive |
| 5-Drive Vault (A–E tiers) | ✅ Working | Invoice PDFs auto-archived; failover tiers; recycle bin |

### Google Drive one-time setup (owner, 5 minutes)
1. Go to Google Cloud Console → create/select a project → **Enable Google Drive API**
2. **OAuth consent screen** → External → add the agency Google email as test user (or publish app)
3. **Credentials → Create OAuth Client ID (Web application)**
4. Authorized JavaScript origin: `https://www.maaashapuraentrprises.online`
5. In the web app: **Cloud Drives & Vault → Google Drive Storage** → paste Client ID → **Save** → **Connect Google Drive** → sign in
6. Use **Backup Full Data to Google Drive** any time. Folder created: `Maa Ashapura Enterprises ERP`

Until connected, nothing breaks — GitHub DB + local drives keep working.

## Phase roadmap (next steps, turn by turn)

- **Phase 2 — Login system:** separate Admin (Boss) login vs Employee logins, role permissions hardening, security change of default passwords
- **Phase 3 — GPS system:** salesman live GPS tracking, visit routes, geofencing fixes
- **Final Phase —_installers:** Windows setup (desktop app installer) + Android APK for salesman field app

## Support
Wixfox Technologies · Call/WhatsApp **+91 85110 83277** · www.wixfox.com
