import { supabaseRestService, getSupabaseConfig } from './supabaseClient';
import { OFFICIAL_BOSS_EMAIL, BOSS_BACKUP_GMAIL } from '../types/auth';
import { getExpressApiUrl } from './apiClient';

const EMAIL_GATEWAY_CONFIG_KEY = 'mae_email_gateway_config_v1';
export const DEFAULT_GAS_EMAIL_URL =
  'https://script.google.com/macros/s/AKfycbz7t1Sm9sHswSlne6Q3Ei3gIwH84T6bpBkzaXttdhjlPqahqnOY7bEvYQmo66utkrnmjg/exec';

export interface EmailGatewayConfig {
  gasUrl: string;
  relaySecret: string;
  useFormSubmitFallback: boolean;
  hasGas: boolean;
  activeProvider: 'google_apps_script' | 'formsubmit';
}

function loadStoredConfig(): { gasUrl?: string; relaySecret?: string; useFormSubmitFallback?: boolean } {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(EMAIL_GATEWAY_CONFIG_KEY);
      if (raw) return JSON.parse(raw);
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

// SECURITY (bugfix): the Apps Script URL is a capability credential — the
// relay receives OTP codes. Previously ?gas_url=... links silently saved an
// attacker-supplied relay, which could harvest OTPs. We now only strip the
// param from the URL; the relay URL must be pasted by a signed-in user in
// the mail gateway settings (AuthScreen / Cloud Drives).
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('gas_url') || params.has('otp_url')) {
      params.delete('gas_url');
      params.delete('otp_url');
      const cleanUrl =
        window.location.pathname +
        (params.toString() ? `?${params.toString()}` : '') +
        window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch {
    // Ignore
  }
}

export function isValidGasUrl(url: string): boolean {
  return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec(\?.*)?$/i.test((url || '').trim());
}

export function getEmailGatewayConfig(): EmailGatewayConfig {
  const stored = loadStoredConfig();
  const envGas = ((import.meta as any).env?.VITE_GAS_EMAIL_URL || '').trim();
  const envSecret = ((import.meta as any).env?.VITE_GAS_RELAY_SECRET || '').trim();
  const gasUrl = (stored.gasUrl || envGas || DEFAULT_GAS_EMAIL_URL).trim();
  const relaySecret = (stored.relaySecret || envSecret || '').trim();
  const useFormSubmitFallback =
    stored.useFormSubmitFallback !== undefined ? Boolean(stored.useFormSubmitFallback) : true;
  const hasGas = isValidGasUrl(gasUrl);
  return {
    gasUrl,
    relaySecret,
    useFormSubmitFallback,
    hasGas,
    activeProvider: hasGas ? 'google_apps_script' : 'formsubmit'
  };
}

export async function saveEmailGatewayConfig(gasUrl: string, relaySecret?: string): Promise<EmailGatewayConfig> {
  const clean = gasUrl.trim();
  if (clean && !isValidGasUrl(clean)) {
    throw new Error('Please paste a valid Google Apps Script Web App URL ending with /exec');
  }
  const existing = loadStoredConfig();
  const nextSecret = relaySecret !== undefined ? relaySecret.trim() : existing.relaySecret || '';
  localStorage.setItem(
    EMAIL_GATEWAY_CONFIG_KEY,
    JSON.stringify({
      ...existing,
      gasUrl: clean,
      relaySecret: nextSecret
    })
  );
  if (getSupabaseConfig().configured && clean) {
    // Save via RPC + collection so all devices (even pre-login AuthScreen) receive both gasUrl and relaySecret
    await supabaseRestService.setMailRelayConfig(clean, nextSecret).catch(() => {});
    await supabaseRestService.pushCollection('email_gateway_config', {
      gasUrl: clean,
      relaySecret: nextSecret,
      updatedAt: new Date().toISOString()
    }).catch(() => {});
  }
  window.dispatchEvent(new CustomEvent('mae-email-gateway-updated'));
  return getEmailGatewayConfig();
}

export async function testEmailRelay(
  gasUrl: string,
  relaySecret: string
): Promise<{ ok: boolean; quotaRemaining?: number; error?: string }> {
  const clean = (gasUrl || '').trim();
  if (!isValidGasUrl(clean)) {
    return { ok: false, error: 'Invalid Apps Script /exec URL.' };
  }
  try {
    const res = await fetch(clean, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'ping', secret: (relaySecret || '').trim() })
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (data?.ok) {
      return { ok: true, quotaRemaining: Number(data.quotaRemaining ?? 0) };
    }
    return { ok: false, error: data?.error || 'Relay rejected the secret.' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not reach Apps Script relay.' };
  }
}

export async function syncEmailGatewayFromCloud(): Promise<EmailGatewayConfig | null> {
  if (!getSupabaseConfig().configured) return null;
  const pub = await supabaseRestService.getMailRelayPublic();
  let gasUrl = pub?.gasUrl || '';
  let relaySecret = pub?.relaySecret || '';
  if (!isValidGasUrl(gasUrl)) {
    const res = await supabaseRestService.pullCollection<{ gasUrl?: string; relaySecret?: string }>('email_gateway_config');
    if (res.ok && res.data?.gasUrl && isValidGasUrl(res.data.gasUrl)) {
      gasUrl = res.data.gasUrl;
      relaySecret = res.data.relaySecret || '';
    }
  }
  if (isValidGasUrl(gasUrl)) {
    const existing = loadStoredConfig();
    localStorage.setItem(
      EMAIL_GATEWAY_CONFIG_KEY,
      JSON.stringify({
        ...existing,
        gasUrl: gasUrl.trim(),
        relaySecret: relaySecret ? relaySecret.trim() : (existing.relaySecret || '')
      })
    );
    window.dispatchEvent(new CustomEvent('mae-email-gateway-updated'));
    return getEmailGatewayConfig();
  }
  return null;
}

/** Escape user-controlled values before interpolating into the OTP email HTML. */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOtpHtmlBody(params: {
  actionLabel: string;
  code: string;
  applicantFullName: string;
  applicantEmail: string;
  phone?: string;
  role: string;
}): string {
  return `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:2px solid #F59E0B;border-radius:14px;overflow:hidden;">
      <div style="background:#061A48;color:#FFFFFF;padding:18px 22px;">
        <p style="margin:0;color:#FBBF24;font-size:11px;font-weight:bold;letter-spacing:1px;">|| JAY SHREE ASHAPURA MAA ||</p>
        <h2 style="margin:4px 0 0;font-size:18px;">Maa Ashapura Enterprise — Go Gas CRM</h2>
        <p style="margin:4px 0 0;color:#CBD5E1;font-size:12px;">${escapeHtml(params.actionLabel)}</p>
      </div>
      <div style="padding:20px 22px;background:#FFFBEB;">
        <p style="margin:0 0 12px;font-size:13px;color:#1E293B;">
          A team member requested access in Maa Ashapura LPG CRM:
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;background:#FFFFFF;border-radius:8px;">
          <tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Name</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(params.applicantFullName)}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Email</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(params.applicantEmail)}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;">Phone</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(params.phone || 'N/A')}</td></tr>
          <tr><td style="padding:8px 12px;font-weight:bold;">Role</td><td style="padding:8px 12px;">${escapeHtml(params.role)}</td></tr>
        </table>
        <div style="margin:18px 0;padding:16px;text-align:center;background:#061A48;color:#FBBF24;border-radius:10px;">
          <p style="margin:0 0 6px;font-size:11px;color:#E2E8F0;text-transform:uppercase;letter-spacing:1px;">6-Digit Approval OTP (Valid 15 Minutes)</p>
          <div style="font-size:30px;font-weight:900;letter-spacing:6px;">${escapeHtml(params.code)}</div>
        </div>
        <p style="margin:0;font-size:11px;color:#64748B;">
          Share this OTP only with ${escapeHtml(params.applicantFullName)} if you approve their device access.
        </p>
      </div>
    </div>
  `;
}

export const emailGatewayService = {
  async sendOtpEmail(params: {
    targetEmail?: string;
    code: string;
    actionLabel: string;
    applicantFullName: string;
    applicantEmail: string;
    phone?: string;
    role: string;
    onFormSubmitComplete?: (res: { ok: boolean; provider: string; error?: string; needsActivation?: boolean }) => void;
  }): Promise<{ ok: boolean; provider: string; pendingDelivery?: boolean; error?: string; needsActivation?: boolean }> {
    const targetEmail = params.targetEmail || OFFICIAL_BOSS_EMAIL;
    const cfg = getEmailGatewayConfig();
    const subject = `Maa Ashapura Enterprise - ${params.actionLabel} OTP: ${params.code} (${params.applicantFullName})`;
    const textBody =
      `Namaste Love Thacker Sir,\n\n` +
      `${params.applicantFullName} (${params.applicantEmail}, Phone: ${params.phone || 'N/A'}, Role: ${params.role}) ` +
      `requested ${params.actionLabel}.\n\n` +
      `6-Digit Approval OTP: ${params.code} (valid 15 minutes)\n\n` +
      `Share this code only if you approve device login.`;
    const htmlBody = buildOtpHtmlBody(params);

    type MailResult = { ok: boolean; provider: string; pendingDelivery?: boolean; error?: string; needsActivation?: boolean };
    const expressUrl = getExpressApiUrl();
    const isLocalDefault = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(expressUrl);
    const skipServer = isLocalDefault && typeof window !== 'undefined' && window.location.protocol === 'https:';

    const serverController = new AbortController();
    const gasController = new AbortController();

    const tryServer = async (): Promise<MailResult> => {
      if (skipServer) {
        return { ok: false, provider: 'server_resend', error: 'Server relay skipped on HTTPS static host.' };
      }
      try {
        const timer = window.setTimeout(() => serverController.abort(), 3500);
        const serverRes = await fetch(`${expressUrl}/api/auth/send-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: serverController.signal,
          body: JSON.stringify({
            code: params.code,
            actionLabel: params.actionLabel,
            applicantFullName: params.applicantFullName,
            applicantEmail: params.applicantEmail,
            phone: params.phone || '',
            role: params.role
          })
        }).catch(() => null);
        window.clearTimeout(timer);
        if (serverRes && serverRes.ok) {
          const json = await serverRes.json().catch(() => ({}));
          return { ok: true, provider: json?.provider || 'server_resend' };
        }
        return { ok: false, provider: 'server_resend', error: 'Server relay unavailable.' };
      } catch {
        return { ok: false, provider: 'server_resend', error: 'Server relay unreachable.' };
      }
    };

    const tryGas = async (): Promise<MailResult> => {
      if (!cfg.hasGas) {
        return { ok: false, provider: 'google_apps_script', error: 'Apps Script relay not configured.' };
      }
      try {
        const timer = window.setTimeout(() => gasController.abort(), 10000);
        const res = await fetch(cfg.gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          signal: gasController.signal,
          body: JSON.stringify({
            action: 'otp',
            secret: cfg.relaySecret || undefined,
            to: targetEmail,
            cc: BOSS_BACKUP_GMAIL,
            subject,
            textBody,
            htmlBody
          })
        });
        window.clearTimeout(timer);
        const data = await res.json().catch(() => ({ ok: res.ok }));
        if (data?.ok) {
          return { ok: true, provider: 'google_apps_script' };
        }
        return {
          ok: false,
          provider: 'google_apps_script',
          error: data?.error || 'Apps Script relay rejected OTP request.'
        };
      } catch (err: any) {
        return {
          ok: false,
          provider: 'google_apps_script',
          error: err?.message || 'Network error calling Apps Script relay.'
        };
      }
    };

    // Race fast relays (Express Server vs Apps Script) in parallel — zero serial 4s dead stall
    if (!skipServer || cfg.hasGas) {
      const serverPromise = tryServer();
      const gasPromise = tryGas();
      const first = await Promise.race([
        serverPromise.then(r => ({ src: 'server' as const, r })),
        gasPromise.then(r => ({ src: 'gas' as const, r }))
      ]);
      if (first.r.ok) {
        if (first.src === 'server') gasController.abort();
        else serverController.abort();
        return first.r;
      }
      const second = await (first.src === 'server' ? gasPromise : serverPromise);
      if (second.ok) {
        if (first.src === 'server') gasController.abort();
        return second;
      }
    }

    // FormSubmit fallback: launch immediately without freezing the UI for 60+ seconds.
    const formSubmitPromise = (async (): Promise<MailResult> => {
      try {
        const res = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(targetEmail)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            _subject: subject,
            _template: 'box',
            _captcha: 'false',
            _cc: BOSS_BACKUP_GMAIL,
            _replyto: params.applicantEmail,
            Applicant_Name: params.applicantFullName,
            Applicant_Email: params.applicantEmail,
            Applicant_Phone: params.phone || 'N/A',
            Requested_Role: params.role,
            Action: params.actionLabel,
            APPROVAL_OTP_CODE: params.code,
            Note: 'Valid for 15 minutes. Share with staff only if approved.'
          })
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.success !== 'false') {
          return { ok: true, provider: 'formsubmit' };
        }
        const msg = String(json?.message || '');
        const needsActivation = /activate|confirm/i.test(msg);
        return {
          ok: false,
          provider: 'formsubmit',
          needsActivation,
          error: needsActivation
            ? `FormSubmit needs one-time activation on ${targetEmail}: open that mailbox and click "Activate Form", or connect Mail Relay for 1-second delivery.`
            : (msg || `FormSubmit returned HTTP ${res.status}`)
        };
      } catch (err: any) {
        return {
          ok: false,
          provider: 'formsubmit',
          error: err?.message || 'Fallback mail server unreachable. Ask Love Thacker for the live OTP in CRM Settings or via WhatsApp.'
        };
      }
    })();

    if (params.onFormSubmitComplete) {
      void formSubmitPromise.then((res) => params.onFormSubmitComplete?.(res));
      return { ok: true, provider: 'formsubmit_dispatching', pendingDelivery: true };
    }
    return await formSubmitPromise;
  },

  /**
   * Branded boss approval email (replaces OTP relay for signup/reset):
   * "XYZ wants to join/are you sure?" with big Approve/Reject buttons linking
   * to the hosted confirmation page. Tries server Resend first, then the
   * Apps Script relay (HTML buttons), then FormSubmit (link fields).
   */
  async sendStaffApprovalEmail(params: {
    kind: 'signup' | 'reset';
    applicantName: string;
    applicantEmail: string;
    phone?: string;
    roleLabel: string;
    approveUrl: string;
    rejectUrl: string;
  }): Promise<{ ok: boolean; provider: string; error?: string; needsActivation?: boolean }> {
    const targetEmail = OFFICIAL_BOSS_EMAIL;
    const cfg = getEmailGatewayConfig();
    const isReset = params.kind === 'reset';
    const subject = `Maa Ashapura CRM — ${isReset ? 'Password Reset' : 'New Team Member'} Approval Needed: ${params.applicantName}`;

    // Delivery race (delay fix): server Resend relay and the browser gateway
    // (Apps Script/FormSubmit) run IN PARALLEL; first success wins and the
    // loser is aborted. Previously these ran serially, so a slow/dead server
    // attempt added seconds before the browser gateway even started.
    type MailResult = { ok: boolean; provider: string; error?: string; needsActivation?: boolean };
    const serverController = new AbortController();
    const gatewayController = new AbortController();
    const tryServer = async (): Promise<MailResult> => {
      try {
        const timer = window.setTimeout(() => serverController.abort(), 4000);
        const serverRes = await fetch(`${getExpressApiUrl()}/api/auth/send-approval-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: serverController.signal,
          body: JSON.stringify({
            kind: params.kind,
            applicantName: params.applicantName,
            applicantEmail: params.applicantEmail,
            phone: params.phone || '',
            roleLabel: params.roleLabel,
            approveUrl: params.approveUrl,
            rejectUrl: params.rejectUrl
          })
        }).catch(() => null);
        window.clearTimeout(timer);
        if (serverRes && serverRes.ok) return { ok: true, provider: 'server_resend' };
        return { ok: false, provider: 'server_resend', error: 'Server relay unavailable.' };
      } catch {
        return { ok: false, provider: 'server_resend', error: 'Server relay unreachable.' };
      }
    };

    const btn = (url: string, label: string, bg: string, fg: string) =>
      `<a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 30px;border-radius:10px;background:${bg};color:${fg};font-weight:800;font-size:14px;text-decoration:none;">${label}</a>`;
    const htmlBody = `
      <div style="font-family:Arial,sans-serif;max-width:580px;margin:0 auto;border:2px solid #F59E0B;border-radius:16px;overflow:hidden;">
        <div style="background:#061A48;color:#FFFFFF;padding:22px 26px;">
          <p style="margin:0;color:#FBBF24;font-size:11px;font-weight:bold;letter-spacing:1px;">|| JAY SHREE ASHAPURA MAA ||</p>
          <h2 style="margin:6px 0 0;font-size:20px;">Maa Ashapura Enterprise — Go Gas CRM</h2>
          <p style="margin:4px 0 0;color:#CBD5E1;font-size:12px;">${isReset ? 'Password Reset' : 'New Team Member'} · Boss Approval Needed</p>
        </div>
        <div style="padding:24px 26px;background:#FFFBEB;">
          <p style="margin:0 0 14px;font-size:14px;color:#1E293B;">Namaste Love Thacker Sir,</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#1E293B;">
            <strong>${escapeHtml(params.applicantName)}</strong> ${isReset ? 'requested a <strong>password reset</strong> for their Maa Ashapura CRM account.' : 'wants to join the Maa Ashapura Enterprise team on the CRM.'}<br>
            Are you sure you want to ${isReset ? 'reset their password' : 'add them to the team'}?
          </p>
          <table style="width:100%;border-collapse:collapse;font-size:13px;background:#FFFFFF;border-radius:10px;margin-bottom:20px;">
            <tr><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;width:130px;">Name</td><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(params.applicantName)}</td></tr>
            <tr><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;width:130px;">Email</td><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(params.applicantEmail)}</td></tr>
            <tr><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-weight:bold;width:130px;">Phone</td><td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(params.phone || 'N/A')}</td></tr>
            <tr><td style="padding:9px 12px;font-weight:bold;width:130px;">Role</td><td style="padding:9px 12px;">${escapeHtml(params.roleLabel)}</td></tr>
          </table>
          <table role="presentation" style="width:100%;margin-bottom:16px;">
            <tr>
              <td style="text-align:center;padding-right:8px;">${btn(params.approveUrl, '&#10003;&nbsp; YES, APPROVE', '#059669', '#FFFFFF')}</td>
              <td style="text-align:center;padding-left:8px;">${btn(params.rejectUrl, '&#10007;&nbsp; NO, REJECT', '#FFFFFF', '#DC2626')}</td>
            </tr>
          </table>
          <p style="margin:0;font-size:11px;color:#64748B;line-height:1.5;">These buttons open a secure confirmation page on maaashapuraentrprises.online. Links are personal to this request and expire soon — if you did not expect this request, ignore this email or tap Reject.</p>
        </div>
        <div style="background:#F1F5F9;padding:12px 26px;font-size:11px;color:#64748B;">Maa Ashapura Enterprise · Authorized Dealer for Go Gas · Anjar – Kutch · Helpline: 7801921514</div>
      </div>`;
    const textBody =
      `${params.applicantName} (${params.applicantEmail}, ${params.phone || 'N/A'}, ${params.roleLabel}) wants to ${isReset ? 'reset their password' : 'join the Maa Ashapura CRM team'}.\nApprove: ${params.approveUrl}\nReject: ${params.rejectUrl}`;

    const tryGateway = async (): Promise<MailResult> => {
    if (cfg.hasGas) {
      try {
        const res = await fetch(cfg.gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          signal: gatewayController.signal,
          body: JSON.stringify({ action: 'staff-approval', secret: cfg.relaySecret || undefined, to: targetEmail, subject, textBody, htmlBody })
        });
        const data = await res.json().catch(() => ({ ok: res.ok }));
        if (data?.ok) return { ok: true, provider: 'google_apps_script' };
        return { ok: false, provider: 'google_apps_script', error: data?.error || 'Apps Script relay rejected the approval email.' };
      } catch (err: any) {
        return { ok: false, provider: 'google_apps_script', error: err?.message || 'Network error calling Apps Script relay.' };
      }
    }

    // FormSubmit fallback (link fields; template renders them as a table)
    try {
      const res = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(targetEmail)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: gatewayController.signal,
        body: JSON.stringify({
          _subject: subject,
          _template: 'box',
          _captcha: 'false',
          Applicant_Name: params.applicantName,
          Applicant_Email: params.applicantEmail,
          Applicant_Phone: params.phone || 'N/A',
          Requested_Role: params.roleLabel,
          APPROVE_LINK: params.approveUrl,
          REJECT_LINK: params.rejectUrl,
          Note: 'Open the Approve or Reject link to confirm your decision on the secure CRM page.'
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success !== 'false') return { ok: true, provider: 'formsubmit' };
      const msg = String(json?.message || '');
      const needsActivation = /activate|confirm/i.test(msg);
      return {
        ok: false,
        provider: 'formsubmit',
        needsActivation,
        error: needsActivation
          ? `FormSubmit needs one-time activation for ${targetEmail}: open that mailbox, click "Activate Form" in the FormSubmit email (check Spam/Promotions too), then resubmit. Until activated, approval emails cannot be delivered.`
          : (msg || `FormSubmit returned HTTP ${res.status}`)
      };
    } catch (err: any) {
      return { ok: false, provider: 'formsubmit', error: err?.message || 'Unable to send approval email. Check internet or connect Google Apps Script.' };
    }
    };

    // Race both paths: fastest successful delivery wins (loser aborted).
    // Skip the server leg entirely for the localhost default on the HTTPS
    // site (mixed-content fail is fast, but skipping is cleaner).
    const expressUrl = getExpressApiUrl();
    const skipServer = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(expressUrl) && window.location.protocol === 'https:';
    const serverPromise: Promise<MailResult> = skipServer
      ? Promise.resolve({ ok: false, provider: 'server_resend', error: 'Express server not configured on this device.' })
      : tryServer();
    const gatewayPromise = tryGateway();
    const first = await Promise.race([
      serverPromise.then(r => ({ src: 'server' as const, r })),
      gatewayPromise.then(r => ({ src: 'gateway' as const, r }))
    ]);
    if (first.r.ok) {
      if (first.src === 'gateway') serverController.abort();
      else gatewayController.abort();
      return first.r;
    }
    const second = await (first.src === 'server' ? gatewayPromise : serverPromise);
    if (second.ok) {
      if (first.src === 'server') gatewayController.abort();
      return second;
    }
    // Both failed: surface the gateway error (carries activation guidance).
    return first.src === 'gateway' ? first.r : second;
  }
};
