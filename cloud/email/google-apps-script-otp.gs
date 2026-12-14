// ==============================================================================
// MAA ASHAPURA ENTERPRISE - FREE GOOGLE APPS SCRIPT MAIL RELAY
// Recipient inbox: info@maaashapuraentrprises.online (approval emails land in
// ~1-3s via this relay vs ~60s+ through FormSubmit). Sender is YOUR Google
// account used for "Execute as: Me" — any Gmail/Workspace account works.
//
// ONE-TIME SETUP (~3 minutes):
// 1. Sign in to Chrome with the Google account that should SEND mail
//    (e.g. maaashapura.gogas@gmail.com)
// 2. Open https://script.google.com -> Click "New project"
// 3. Paste ALL code from this file and Save (Ctrl+S)
// 4. Project Settings (gear) -> Script Properties -> Add:
//      RELAY_SHARED_SECRET = <long random value, e.g. PowerShell:
//        -join ((1..48) | % {[char](Get-Random -Minimum 33 -Maximum 126)})>
// 5. Click "Deploy" -> "New deployment" -> Select type: "Web app"
//    - Description: Maa Ashapura CRM Mail Relay
//    - Execute as: "Me (<your sending account>)"
//    - Who has access: "Anyone"
// 6. Click "Deploy" -> Authorize Gmail access ("Allow")
// 7. Copy the Web App URL (ends with /exec) and paste it in the CRM
//    (login screen -> mail relay settings) together with the SAME secret.
//    It syncs to all devices via the cloud config.
// Without the secret, doPost rejects every send request (anyone with the
// /exec URL could otherwise burn the daily Gmail quota / send phishing mail).
// Updates later: paste new code -> Deploy -> Manage deployments -> Edit ->
// Version: New version -> Deploy (keeps the same /exec URL).
// ==============================================================================

var OFFICIAL_HQ_EMAIL = 'info@maaashapuraentrprises.online';
var BOSS_DIRECT_GMAIL = 'maaashapura670@gmail.com';
var ALLOWED_RECIPIENTS = ['info@maaashapuraentrprises.online', 'maaashapura670@gmail.com', 'maaashapura.gogas@gmail.com'];

function isAuthorizedRelay(data) {
  var expected = PropertiesService.getScriptProperties().getProperty('RELAY_SHARED_SECRET');
  if (!expected) return false; // fail closed until the owner sets the secret
  return String((data && data.secret) || '') === String(expected);
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({
      ok: true,
      service: 'Maa Ashapura Enterprise OTP Mail Relay',
      officialRecipient: OFFICIAL_HQ_EMAIL,
      quotaRemaining: MailApp.getRemainingDailyQuota()
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    var action = data.action || 'otp';

    if (!isAuthorizedRelay(data)) {
      return ContentService
        .createTextOutput(JSON.stringify({
          ok: false,
          provider: 'google_apps_script',
          error: 'Unauthorized: missing or invalid relay secret.'
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'ping') {
      return ContentService
        .createTextOutput(JSON.stringify({
          ok: true,
          provider: 'google_apps_script',
          officialRecipient: OFFICIAL_HQ_EMAIL,
          quotaRemaining: MailApp.getRemainingDailyQuota()
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var requestedTo = String(data.to || '').toLowerCase();
    var recipient = ALLOWED_RECIPIENTS.indexOf(requestedTo) >= 0 ? requestedTo : OFFICIAL_HQ_EMAIL;
    var requestedCc = String(data.cc || BOSS_DIRECT_GMAIL).toLowerCase();
    var ccRecipient = (ALLOWED_RECIPIENTS.indexOf(requestedCc) >= 0 && requestedCc !== recipient) ? requestedCc : '';
    var subject = data.subject || 'Maa Ashapura Enterprise CRM Verification OTP';
    var htmlBody = data.htmlBody || '';
    var textBody = data.textBody || 'Please view HTML email for Maa Ashapura Enterprise CRM OTP.';

    var mailOpts = {
      to: recipient,
      subject: subject,
      body: textBody,
      htmlBody: htmlBody,
      name: 'Maa Ashapura Enterprise CRM'
    };
    if (ccRecipient) mailOpts.cc = ccRecipient;
    MailApp.sendEmail(mailOpts);

    return ContentService
      .createTextOutput(JSON.stringify({
        ok: true,
        provider: 'google_apps_script',
        action: action,
        deliveredTo: recipient,
        quotaRemaining: MailApp.getRemainingDailyQuota()
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: false,
        provider: 'google_apps_script',
        error: err && err.message ? err.message : String(err)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
