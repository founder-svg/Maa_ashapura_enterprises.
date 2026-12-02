# Maa Ashapura Enterprise - Database Architecture Guide

This CRM uses a **two-phase zero-cost database architecture**:

## Phase 1 (Active Now): GitHub Repo as Backend Database & File Vault
- All structured collections live in `database/data/*.json`:
  - `agency.json` — Dealership profile, GSTIN, SBI/HDFC bank & UPI settings
  - `customers.json` — Commercial, Domestic & Industrial LPG customers + credit ledgers
  - `products.json` — Cylinder catalog (19kg, 14.2kg, 47.5kg, 5kg, regulators) + live Filled/Empty/Damaged stock
  - `invoices.json` — GST Tax Invoices with CGST/SGST/IGST & empty cylinder returns
  - `bookings.json` — WhatsApp, Phone & Walk-in cylinder refill bookings
  - `deliveries.json` — Delivery van dispatches & empty return reconciliation
  - `movements.json` — Cylinder movement audit logs
  - `receipts.json` — Payment collection vouchers
  - `expenses.json` — Agency operating expenses & cashbook
  - `drive_files.json` — Multi-Drive (A/B/C/D/E + GitHub Vault) document index
  - `tally_mapping.json` — TallyPrime GOLD XML ledger mappings
- All generated invoice PDFs (`< 10 KB` vector binary) and Tally XML exports can be automatically committed to `archive/invoices/` directly inside the GitHub repository via GitHub REST Contents API!
- **Reading** works globally with zero credentials via `raw.githubusercontent.com`.
- **Writing** works directly from the CRM UI or Express Backend using a fine-grained GitHub Personal Access Token (`repo` / `contents:write`).

## Phase 2 (Future Scale): Supabase PostgreSQL + Netlify
1. Create a free project at [supabase.com](https://supabase.com) (500 MB PostgreSQL, Auth, 1 GB Storage).
2. Open the **SQL Editor** and run `database/supabase_ready_setup.sql` (for instant sync + analytics) or `database/schema.sql` (for full relational schema).
3. Enter your Supabase Project URL and Anon Key inside the CRM's **Cloud & Backend Sync** modal or `.env`.
4. Deploy on Netlify using the included root `netlify.toml`.
