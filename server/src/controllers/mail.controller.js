/**
 * OTP & approval email dispatch via Resend API OR Nodemailer SMTP (Gmail / custom SMTP).
 * Sends Boss-OTP and approval emails server-side to the FIXED proprietor inbox
 * (`OTP_TO_EMAIL` defaulting to `info@maaashapuraentrprises.online`) in ~0.5–1.5s.
 */
const nodemailer = require('nodemailer');
const config = require('../config');

const OTP_TO = process.env.OTP_TO_EMAIL || 'info@maaashapuraentrprises.online';
const OTP_CC = (process.env.OTP_CC_EMAIL || 'maaashapura670@gmail.com').trim();
const OTP_FROM = process.env.OTP_FROM_EMAIL || process.env.EMAIL_FROM || 'Maa Ashapura CRM OTP <otp@maaashapuraentrprises.online>';

function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Simple per-IP rate limit: 15 OTP emails / 15 minutes.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now - rec.since > 15 * 60 * 1000) {
    hits.set(ip, { since: now, count: 1 });
    return false;
  }
  rec.count += 1;
  return rec.count > 15;
}

let smtpTransporter = null;
function getSmtpTransporter() {
  const pass = (process.env.SMTP_PASS || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const host = (process.env.SMTP_HOST || '').trim();
  if (!pass || !user) return null;
  if (smtpTransporter) return smtpTransporter;
  const port = Number(process.env.SMTP_PORT || 465);
  smtpTransporter = nodemailer.createTransport({
    host: host || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user, pass }
  });
  return smtpTransporter;
}

async function dispatchServerEmail({ subject, html, text }) {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const ccList = OTP_CC && OTP_CC.toLowerCase() !== OTP_TO.toLowerCase() ? [OTP_CC] : undefined;

  if (resendKey) {
    const payload = { from: OTP_FROM, to: [OTP_TO], subject, html, text };
    if (ccList) payload.cc = ccList;
    const upstream = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (upstream.ok) return { ok: true, provider: 'server_resend' };
    const detail = await upstream.text().catch(() => '');
    throw new Error(`Resend rejected (HTTP ${upstream.status}). ${detail.slice(0, 180)}`);
  }

  const transporter = getSmtpTransporter();
  if (transporter) {
    const fromAddr = (process.env.EMAIL_FROM || process.env.SMTP_USER || OTP_FROM).trim();
    await transporter.sendMail({
      from: fromAddr,
      to: OTP_TO,
      cc: ccList,
      subject,
      text,
      html
    });
    return { ok: true, provider: 'server_smtp' };
  }

  return null;
}

function buildOtpHtml({ actionLabel, cleanCode, applicantFullName, applicantEmail, phone, role }) {
  const label = escapeHtml(actionLabel || 'Boss Approval OTP');
  const name = escapeHtml(applicantFullName || applicantEmail || 'Staff member');
  return `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:2px solid #F59E0B;border-radius:14px;overflow:hidden;">
      <div style="background:#061A48;color:#FFFFFF;padding:18px 22px;">
        <p style="margin:0;color:#FBBF24;font-size:11px;font-weight:bold;letter-spacing:1px;">|| JAY SHREE ASHAPURA MAA ||</p>
        <h2 style="margin:4px 0 0;font-size:18px;">Maa Ashapura Enterprise — Go Gas CRM</h2>
        <p style="margin:4px 0 0;color:#CBD5E1;font-size:12px;">${label}</p>
      </div>
      <div style="padding:20px 22px;background:#FFFBEB;">
        <p style="margin:0 0 12px;font-size:13px;color:#1E293B;">Namaste Love Thacker Sir, a team member requested access:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;background:#FFFFFF;border-radius:8px;margin-bottom:14px;">
          <tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Name</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${name}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Email</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(applicantEmail || '-')}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Phone</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(phone || 'N/A')}</td></tr>
          <tr><td style="padding:8px 12px;font-weight:bold;">Role</td><td style="padding:8px 12px;">${escapeHtml(role || '-')}</td></tr>
        </table>
        <div style="margin:16px 0;padding:16px;text-align:center;background:#061A48;color:#FBBF24;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:11px;color:#E2E8F0;text-transform:uppercase;letter-spacing:1px;">6-Digit Approval OTP (Valid 15 Minutes)</p>
          <div style="font-size:32px;font-weight:900;letter-spacing:7px;">${cleanCode}</div>
        </div>
        <p style="margin:0;font-size:11px;color:#64748B;">Share this 6-digit OTP with ${name} only if you approve their CRM access.</p>
      </div>
    </div>`;
}

/**
 * POST /api/auth/send-otp { code, actionLabel, applicantFullName, applicantEmail, phone, role }
 */
exports.sendOtpEmail = async (req, res) => {
  try {
    if (rateLimited(req.ip || 'unknown')) {
      return res.status(429).json({ success: false, message: 'Too many OTP requests. Please wait a few minutes.' });
    }
    const { code, actionLabel, applicantFullName, applicantEmail, phone, role } = req.body || {};
    const cleanCode = String(code || '').replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      return res.status(400).json({ success: false, message: 'A 6-digit OTP code is required.' });
    }
    const subject = `Maa Ashapura Enterprise - ${actionLabel || 'Approval OTP'} OTP: ${cleanCode} (${applicantFullName || applicantEmail || ''})`;
    const html = buildOtpHtml({ actionLabel, cleanCode, applicantFullName, applicantEmail, phone, role });
    const text = `Namaste Love Thacker Sir,\n\n${applicantFullName || ''} (${applicantEmail || ''}, Phone: ${phone || 'N/A'}, Role: ${role || ''}) requested ${actionLabel || 'access'}.\n\n6-Digit Approval OTP: ${cleanCode} (valid 15 minutes)`;

    const result = await dispatchServerEmail({ subject, html, text });
    if (!result) {
      return res.status(503).json({ success: false, message: 'Server email (RESEND_API_KEY / SMTP_PASS) is not configured.', unavailable: true });
    }
    return res.json({ success: true, provider: result.provider });
  } catch (err) {
    return res.status(502).json({ success: false, message: err.message || 'OTP email failed.' });
  }
};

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
        <p style="margin:0 0 14px;font-size:14px;color:#1E293B;">Namaste Love Thacker Sir,</p>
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
    const result = await dispatchServerEmail({ subject, html, text });
    if (!result) {
      return res.status(503).json({ success: false, message: 'Server email (RESEND_API_KEY / SMTP_PASS) is not configured.', unavailable: true });
    }
    return res.json({ success: true, provider: result.provider });
  } catch (err) {
    return res.status(502).json({ success: false, message: err.message || 'Approval email failed.' });
  }
};
