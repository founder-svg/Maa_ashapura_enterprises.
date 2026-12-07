// ==============================================================================
// MAA ASHAPURA ENTERPRISE - FREE GOOGLE APPS SCRIPT MAIL RELAY
// Official Proprietor Inbox: maaashapura.gogas@gmail.com (Up to 1,500 emails/day free)
//
// ONE-TIME SETUP (~2 minutes):
// 1. Sign in to Chrome with maaashapura.gogas@gmail.com
// 2. Open https://script.google.com -> Click "New project"
// 3. Paste ALL code from this file and Save (Ctrl+S)
// 4. Click "Deploy" -> "New deployment" -> Select type: "Web app"
//    - Description: Maa Ashapura CRM OTP Mailer
//    - Execute as: "Me (maaashapura.gogas@gmail.com)"
//    - Who has access: "Anyone"
// 5. Click "Deploy" -> Authorize Gmail access ("Allow")
// 6. Copy the Web App URL (ends with /exec) and paste inside Maa Ashapura CRM
// 7. SECURITY: Project Settings -> Script Properties -> add
//    RELAY_SHARED_SECRET = <a long random value, e.g. from `openssl rand -hex 24`>
//    and configure the same secret in the CRM mail gateway settings.
//    Without it, doPost rejects every send request (anyone with the /exec
//    URL could otherwise burn the daily Gmail quota / send phishing mail).
// ==============================================================================

var OFFICIAL_HQ_EMAIL = 'maaashapura.gogas@gmail.com';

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

    var recipient = OFFICIAL_HQ_EMAIL;
    var subject = data.subject || 'Maa Ashapura Enterprise CRM Verification OTP';
    var htmlBody = data.htmlBody || '';
    var textBody = data.textBody || 'Please view HTML email for Maa Ashapura Enterprise CRM OTP.';

    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body: textBody,
      htmlBody: htmlBody,
      name: 'Maa Ashapura Enterprise CRM'
    });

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
