/**
 * OTP email dispatch via Resend (Phase 2 mail hardening).
 *
 * Why: the browser-side FormSubmit fallback needs a one-time activation per
 * recipient and silently stalls OTPs until activated. This endpoint sends the
 * Boss-OTP email server-side to a FIXED recipient (the proprietor inbox)
 * through Resend — no activation step, no arbitrary-recipient relay.
 *
 * Env: RESEND_API_KEY (required), OTP_FROM_EMAIL (optional, domain must be
 * verified in Resend), OTP_TO_EMAIL (optional override of the fixed inbox).
 * Without RESEND_API_KEY the endpoint returns 503 and clients fall back to
 * the Apps Script / FormSubmit gateways.
 */
const config = require('../config');

const OTP_TO = process.env.OTP_TO_EMAIL || 'info@maaashapuraentrprises.online';
const OTP_FROM = process.env.OTP_FROM_EMAIL || 'Maa Ashapura CRM OTP <otp@maaashapuraentrprises.online>';

function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Simple per-IP rate limit: 10 OTP emails / 15 minutes.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now - rec.since > 15 * 60 * 1000) {
    hits.set(ip, { since: now, count: 1 });
    return false;
  }
  rec.count += 1;
  return rec.count > 10;
}

function buildApprovalHtml({ kind, applicantName, applicantEmail, phone, roleLabel, approveUrl, rejectUrl }) {
  const isReset = kind === 'reset';
  const title = isReset ? 'Password Reset Request' : 'New Team Member Request';
  const actionText = isReset
    ? 'requested a <strong>password reset</strong> for their Maa Ashapura CRM account.'
    : 'wants to join the Maa Ashapura Enterprise team on the CRM.';
  const btn = (url, label, bg, fg) =>
    `<a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 30px;border-radius:10px;background:${bg};color:${fg};font-weight:800;font-size:14px;text-decoration:none;">${label}</a>`;
  return `
    <div style="font-family:Arial,sans-serif;max-width:580px;margin:0 auto;border:2px solid #F59E0B;border-radius:16px;overflow:hidden;">
      <div style="background:#061A48;color:#FFFFFF;padding:22px 26px;">
        <p style="margin:0;color:#FBBF24;font-size:11px;font-weight:bold;letter-spacing:1px;">|| JAY SHREE ASHAPURA MAA ||</p>
        <h2 style="margin:6px 0 0;font-size:20px;">Maa Ashapura Enterprise — Go Gas CRM</h2>
        <p style="margin:4px 0 0;color:#CBD5E1;font-size:12px;">${title} · Boss Approval Needed</p>
      </div>
      <div style="padding:24px 26px;background:#FFFBEB;">
        <p style="margin:0 0 14px;font-size:14px;color:#1E293B;">Namaste Bharatbhai Sir,</p>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#1E293B;">
          <strong>${escapeHtml(applicantName)}</strong> ${actionText}<br>
          Are you sure you want to ${isReset ? 'reset their password' : 'add them to the team'}?
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;background:#FFFFFF;border-radius:10px;margin-bottom:20px;">
          <tr><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;width:130px;">Name</td><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(applicantName)}</td></tr>
          <tr><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Email</td><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(applicantEmail)}</td></tr>
          <tr><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Phone</td><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(phone || 'N/A')}</td></tr>
          <tr><td style="padding:9px 12px;font-weight:bold;">Role</td><td style="padding:9px 12px;">${escapeHtml(roleLabel || '-')}</td></tr>
        </table>
        <table role="presentation" style="width:100%;margin-bottom:16px;">
          <tr>
            <td style="text-align:center;padding-right:8px;">${btn(approveUrl, '&#10003;&nbsp; YES, APPROVE', '#059669', '#FFFFFF')}</td>
            <td style="text-align:center;padding-left:8px;">${btn(rejectUrl, '&#10007;&nbsp; NO, REJECT', '#FFFFFF', '#DC2626')}</td>
          </tr>
        </table>
        <p style="margin:0;font-size:11px;color:#64748B;line-height:1.5;">
          These buttons open a secure confirmation page on maaashapuraentrprises.online.
          Links are personal to this request and expire soon — if you did not expect this request, you can safely ignore this email or tap Reject.
        </p>
      </div>
      <div style="background:#F1F5F9;padding:12px 26px;font-size:11px;color:#64748B;">
        Maa Ashapura Enterprise · Authorized Dealer for Go Gas · Anjar – Kutch · Helpline: 7801921514
      </div>
    </div>`;
}

/**
 * POST /api/auth/send-approval-email { kind, applicantName, applicantEmail, phone, roleLabel, approveUrl, rejectUrl }
 * Sends the branded Approve/Reject email to the FIXED proprietor inbox via Resend.
 */
exports.sendApprovalEmail = async (req, res) => {
  try {
    const apiKey = process.env.RESEND_API_KEY || '';
    if (!apiKey) {
      return res.status(503).json({ success: false, message: 'Server email (Resend) is not configured.', unavailable: true });
    }
    if (rateLimited(req.ip || 'unknown')) {
      return res.status(429).json({ success: false, message: 'Too many requests. Please wait a few minutes.' });
    }
    const { kind, applicantName, applicantEmail, phone, roleLabel, approveUrl, rejectUrl } = req.body || {};
    if (!approveUrl || !rejectUrl || !applicantEmail) {
      return res.status(400).json({ success: false, message: 'approveUrl, rejectUrl and applicantEmail are required.' });
    }
    const isReset = kind === 'reset';
    const subject = `Maa Ashapura CRM — ${isReset ? 'Password Reset' : 'New Team Member'} Approval Needed: ${applicantName || applicantEmail}`;
    const html = buildApprovalHtml({ kind: isReset ? 'reset' : 'signup', applicantName: applicantName || applicantEmail, applicantEmail, phone, roleLabel, approveUrl, rejectUrl });
    const text = `${applicantName || applicantEmail} (${applicantEmail}, ${phone || 'N/A'}, ${roleLabel || ''}) wants to ${isReset ? 'reset their password' : 'join the Maa Ashapura CRM team'}.\nApprove: ${approveUrl}\nReject: ${rejectUrl}`;
    const upstream = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: OTP_FROM, to: [OTP_TO], subject, html, text })
    });
    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      return res.status(502).json({ success: false, message: `Resend rejected (HTTP ${upstream.status}). ${detail.slice(0, 200)}` });
    }
    return res.json({ success: true, provider: 'resend' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Approval email failed.' });
  }
};
