# Boss Approval Email — Instant Delivery Setup (fixes the ~60s FormSubmit delay)

**Diagnosis (measured 2026-12-14):** only FormSubmit was configured, and one submission took
**62 seconds just to be accepted** (plus queue + forwarding to Gmail). Two instant paths exist:

## Option A — Google Apps Script relay (free, ~3 minutes, recommended today)
Sends from a Google account via Gmail — typically lands in **1–3 seconds**.

1. Sign in to Chrome with the Google account that should send mail
   (e.g. `maaashapura.gogas@gmail.com`).
2. Open https://script.google.com → **New project**, delete any starter code.
3. Paste **all** of `cloud/email/google-apps-script-otp.gs`, Save (Ctrl+S).
4. ⚙️ Project Settings → **Script properties** → Add row:
   - Property: `RELAY_SHARED_SECRET`
   - Value: generate one in PowerShell:
     `-join ((1..48) | ForEach-Object {[char](Get-Random -Minimum 33 -Maximum 126)})`
     Copy it — you need the same value in step 7. (Never share/commit it.)
5. **Deploy → New deployment** → type **Web app**:
   - Description: `Maa Ashapura CRM Mail Relay`
   - Execute as: **Me** (your sending account)
   - Who has access: **Anyone**
6. **Deploy → Review permissions → Allow** (Gmail send access).
7. Copy the Web App URL (ends `/exec`). In the CRM login screen, open the mail-relay
   settings (footer pill **"Connect Google Apps Script OTP"**), paste the URL + the same
   secret → Save. It syncs to all devices via the cloud config.
8. Test: submit a signup request — approval email should arrive in seconds.

Updating the script later: paste new code → Deploy → **Manage deployments → Edit →
Version: New version → Deploy** (same `/exec` URL keeps working).

## Option B — Resend (server relay, also ~1 second)
1. Create a free account at https://resend.com and **verify the domain**
   `maaashapuraentrprises.online` (add the DKIM/SPF/MX records Resend shows
   in your registrar's DNS — you were already shown the MX is Namecheap forwarding).
2. Create an API key (full-access).
3. On Render (see `PENDING_OWNER_ACTIONS.md` step 2) set env vars:
   `RESEND_API_KEY=<key>`, `OTP_FROM_EMAIL=Maa Ashapura CRM OTP <otp@maaashapuraentrprises.online>`
4. Redeploy the backend. The app tries this path **first** automatically
   (race with Option A), no code change needed.

## How delivery works in the app now
Approval emails race **both** paths in parallel — server Resend (if configured/reachable)
vs Apps Script/FormSubmit — first success wins, the loser is cancelled. With neither
configured it falls back to FormSubmit (slow, ~60s+). The WhatsApp ping button on the
pending screen remains the instant manual fallback.
