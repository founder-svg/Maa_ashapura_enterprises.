# Live Tracking Shared-Location Fix — 2026-12-26

## Diagnosis
Live DB check: only **Dhaval Parmar** (`sa-usr-1798174201102`) has GPS pings (39 rows, last 25 Dec 17:20 IST, coords `23.078142, 70.084056`). The other 3 registered salesmen (Ramesh, Mukesh, akash) have **no GPS pings**.

Client code previously filled every agent without a GPS fix with the same hard-coded godown coordinates `23.1182, 70.0391` in three places (`mergeRegisteredSalesmen`, `pullSalesGpsFromCloud` SQL/ping mappings, `SalesmanMobileApp.liveCoords`). As a result, all salesmen with no live fix appeared stacked at one identical location.

## Fix
- Removed the shared `23.1182, 70.0391` agent fallback everywhere; agents without a GPS ping now carry `0, 0` with status "Registered Salesman (Awaiting GPS Ping)".
- `LiveSalesMap` skips zero/invalid coordinates (and offsets pins that overlap), so no fake marker is drawn for a salesman without a fix.
- `SalesTrackingView` shows "No live GPS ping yet" instead of godown coordinates and hides the "Track on Maps" link until a real fix exists.
- Per-agent isolation confirmed: `pushSalesLocationRow` upserts `sales_team?on_conflict=id`, `pushSalesPing` writes `sales_agent_id: agent.id`, and `SalesmanMobileApp` matches the signed-in user strictly. Each salesman's APK therefore reports its own distinct location.

## Verification
- Live web CRM: 4 salesmen listed; Dhaval shows real `GPS 23.0781, 70.0841`, others show "Awaiting GPS Ping"; zero occurrences of shared `23.11820` coords; 0 runtime errors.
- `npm test`: **49/49 pass** (2 new GPS-isolation tests); `tsc`, build, Android sync clean.
- Synced settings bumped to **v1.0.6**; live bundle `assets/index-DH7Ui6_-.js` confirmed.
- Refreshed `installer\Maa-Ashapura-CRM-Setup.exe` and `APK\Maa-Ashapura-Sales-Tracker.apk` on GitHub Release `v1.0.3`; `main` pushed (`f6afaff`).

## Note for the owner
Each salesman must sign in on their own Android phone with GPS tracking enabled to stream their real location. Until then they correctly appear as "Awaiting GPS Ping" rather than being plotted at someone else's location. On the client PC, tap **Update Now** in the CRM update popup to load v1.0.6.
