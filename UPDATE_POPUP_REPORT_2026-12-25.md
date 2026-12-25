# Client Update Popup & Delivery Report — 2026-12-25

## Visual + interactive browser QA
- Inspected screenshots of Login, Dashboard, Quick GST Billing, Inventory, Customers, Reports and Settings in headless Chrome using the boss credentials.
- One apparent blank logo in the first login screenshot was a capture-before-image-load artifact (image verified 512×512 loaded); no UI defect.
- All 15 modules passed with 0 JS errors and 0 failed requests.

## Update popup added
- Replaced silent auto-reload with a visible **CRM Update Available** modal (`src/components/UpdateModal.tsx`).
- Shown on CRM open when a newer cloud version (`crm_settings.version`, now **1.0.3**) or a newer deployed JS bundle is detected.
- **Update Now** clears the service worker + browser caches (`__maeHardReset`) and reloads the latest CRM; **Later** dismisses for that version/bundle.
- Includes direct download links for the Windows Setup (.exe) and Salesman APK from GitHub Releases.
- Verified in live browser **and** packaged Windows app: popup appears, Update Now refreshes, popup clears, version marked `1.0.3`, 0 runtime errors.

## GitHub release & remote delivery
- Release [`v1.0.3`](https://github.com/founder-svg/Maa_ashapura_enterprises./releases/tag/v1.0.3) published with:
  - `Maa-Ashapura-CRM-Setup.exe` (143,134,208 bytes)
  - `Maa-Ashapura-Sales-Tracker.apk` (6,883,767 bytes)
  - Public download checked HTTP 200.
- Live site `https://www.maaashapuraentrprises.online/` serves `assets/index-BFUSZgHa.js` with the update popup.
- The installed Windows web-APK loads the live site, so it picks up the update automatically on next open via the popup; the release provides the refreshed installer/APK files on GitHub.
- `crm_settings` cloud collection seeded to v1.0.3 so existing devices show the popup once.

## Tests
- `npm test`: **42/42 pass** (2 new update-popup tests)
- `tsc --noEmit`, production build, Android sync: clean
- Git `main` up to date (`bbdcb14`).
