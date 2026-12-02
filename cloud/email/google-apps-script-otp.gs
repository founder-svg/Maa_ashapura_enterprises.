/**
 * Maa Ashapura Enterprise - 100% Free Gmail Notification & Storage Alarm Relay
 * Deploy this in Google Apps Script (script.google.com) -> Web App -> Anyone
 * Zero API cost, sends up to 100 free emails/day from your own Gmail account!
 */
function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var to = payload.to || Session.getActiveUser().getEmail();
    var subject = payload.subject || '[Maa Ashapura GoGas CRM] System Notification';
    var htmlBody = payload.htmlBody || payload.textBody || 'Notification from Maa Ashapura Enterprise LPG CRM.';

    MailApp.sendEmail({
      to: to,
      subject: subject,
      htmlBody: htmlBody
    });

    return ContentService
      .createTextOutput(JSON.stringify({ success: true, sentTo: to }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
