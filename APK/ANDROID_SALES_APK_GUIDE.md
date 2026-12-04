# Maa Ashapura Sales — Native Android APK & Background GPS Guide

This repository now includes a full **Capacitor 6 Native Android** project (`android/`) configured for **background GPS tracking**, **multi-pin Leaflet live maps**, **offline GPS ping queueing**, and **Supabase Realtime** live sync across Windows and Android devices.

---

## 1. What Was Added

1. **Capacitor Native Android (`android/`)**
   - App Name: `Maa Ashapura Sales`
   - Package ID: `com.wixfox.maaashapuralpg`
   - Plugins installed:
     - `@capacitor-community/background-geolocation` (Foreground Location Service Notification — keeps GPS streaming when phone screen is locked or app is minimized)
     - `@capacitor/geolocation`
   - Permissions declared in `android/app/src/main/AndroidManifest.xml`:
     - `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`
     - `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `WAKE_LOCK`, `POST_NOTIFICATIONS`
     - `INTERNET`, `ACCESS_NETWORK_STATE`
   - Branded launcher icons generated from `public/logo-cylinders.png` across all Android mipmap densities (`mdpi` through `xxxhdpi`).

2. **Hybrid GPS + Offline Queue (`src/services/nativeGpsService.ts`)**
   - Inside Android APK: uses native `BackgroundGeolocation.addWatcher` with a persistent foreground notification (`Live GPS Active`) and distance filter `25m`.
   - On desktop/mobile web browser: automatically falls back to browser GPS (`navigator.geolocation`).
   - If the salesman enters a highway dead zone, coordinates are stored safely in an offline queue (`lpg_crm_offline_gps_queue_v1`) and automatically flushed to Supabase + CRM state when internet returns.

3. **Live Multi-Pin Map + Supabase Realtime (`src/components/LiveSalesMap.tsx`, `src/services/supabaseClient.ts`)**
   - Interactive Leaflet + OpenStreetMap map showing:
     - **HQ Godown** (Anjar, Gujarat)
     - **Every Salesman Live Pin** with status colors (`On Route`, `At Customer`, `Idle`, `Offline`) and speed
     - **Every Field Visit / Hotel Pin** (`Hotel Name`, `Address`, `Mobile`, `Order Details`)
   - Live sync via Supabase Realtime channels (`lpg_crm_sync` & `sales_team`).

---

## 2. How to Download the Built `.apk` from GitHub Actions

Because local Windows does not require Android Studio installed, GitHub Actions builds the `.apk` automatically on every push to `main`:

1. Open your GitHub repository: **Actions** tab -> **Build Android Sales APK**.
2. Open the latest workflow run.
3. Under **Artifacts**, download **`Maa-Ashapura-Sales-Tracker-APK`**.
4. Extract the zip and install **`Maa-Ashapura-Sales-Tracker.apk`** on the salesman's Android phone.

---

## 3. First-Time Setup on Salesman Android Phone

1. Enable **Install Unknown Apps** when opening `Maa-Ashapura-Sales-Tracker.apk`.
2. Sign in to the **Maa Ashapura Sales** app with the salesman/staff credentials.
3. Go to **Salesman GPS** tab, choose the salesman profile, and tap **Start Live GPS (Background APK)**.
4. When Android asks for permissions:
   - Choose **Allow all the time** (for Location) so GPS continues when the screen is off.
   - Allow **Notifications** (Android 13+) so the foreground GPS indicator works reliably.
5. In phone **Settings -> Battery -> App Battery Usage**, set **Maa Ashapura Sales** to **Unrestricted** so Android battery optimization does not pause highway GPS tracking.

---

## 4. Supabase Database Setup (1-Time SQL Run)

Run `database/supabase_ready_setup.sql` inside your Supabase SQL Editor so the `sales_team`, `sales_visits`, and `lpg_crm_sync` tables and `supabase_realtime` publication are enabled. Then paste your **Supabase Project URL** and **Anon Public Key** under **Settings -> Cloud Sync & Supabase** on each Windows/Android device.
