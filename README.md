# Maa Ashapura Enterprise — LPG Agency SaaS CRM, GST Billing, Tally & Cloud DB

**Authorized Dealer for Go Gas** · *Shop No. 33, Karmdhara, Bhuj–Bhachau Highway, Near Bharat Petroleum Pump, Anjar – Kutch, Gujarat*  
Engineered by **Wixfox Technologies** ([www.wixfox.com](https://www.wixfox.com))

---

## Live Deployment & Architecture
- **Live App (GitHub Pages):** [https://founder-svg.github.io/Maa_ashapura_enterprises./](https://founder-svg.github.io/Maa_ashapura_enterprises./)
- **GitHub Backend Database:** [`database/data/*.json`](./database/data) + [`archive/invoices/`](./archive/invoices)
- **Express Backend Server:** [`server/src/index.js`](./server/src/index.js)
- **PostgreSQL / Supabase SQL (Phase 2):** [`database/supabase_ready_setup.sql`](./database/supabase_ready_setup.sql) & [`database/schema.sql`](./database/schema.sql)
- **Multi-Drive Storage & Email Relay:** [`cloud/`](./cloud)
- **Netlify Config (Phase 2):** [`netlify.toml`](./netlify.toml)

---

## Two-Phase Cloud Backend & Database Flow

### Phase 1 (Active Now): GitHub as Backend Server, Database & Invoice PDF Archive
- **Zero Server Cost:** Uses the GitHub repository itself to store live JSON collections (`customers.json`, `products.json`, `invoices.json`, `bookings.json`, `deliveries.json`, `movements.json`, `receipts.json`, `expenses.json`, `drive_files.json`, `audit_logs.json`) and archived `< 10 KB` PDF bills (`archive/invoices/`).
- **Read Anywhere:** Any authorized browser/device pulls live data from `raw.githubusercontent.com` with zero credentials.
- **Write From Any Device:** Open **GitHub DB (Read)** in the top bar (or **Cloud Drives & Vault**) and add your fine-grained GitHub Token (`Contents: Read & Write`). Every invoice, stock update, and PDF bill commits directly to GitHub, and you can copy a **1-Click Multi-Device Sync Link** for your Android phone or office PC.

### Phase 2 (Ready Whenever You Want): Netlify + Supabase + Render
1. Run [`database/supabase_ready_setup.sql`](./database/supabase_ready_setup.sql) in [Supabase](https://supabase.com).
2. Switch mode inside the **Cloud Backend & GitHub Database Center** modal by pasting your Supabase URL & Anon Key.
3. Deploy frontend directly to [Netlify](https://www.netlify.com) using [`netlify.toml`](./netlify.toml) and backend API (`server/`) to [Render.com](https://render.com) using [`cloud/deployment/render.yaml`](./cloud/deployment/render.yaml).

---

## Running Locally
1. **Frontend (Vite + React + Tailwind):**
   ```bash
   npm install
   npm run dev
   ```
2. **Backend API (`server/`):**
   ```bash
   cd server
   npm install
   npm start
   ```
