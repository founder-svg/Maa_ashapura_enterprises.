import { supabaseRestService, getSupabaseConfig } from './supabaseClient';
import { OFFICIAL_BOSS_EMAIL } from '../types/auth';
import { getExpressApiUrl } from './apiClient';

const EMAIL_GATEWAY_CONFIG_KEY = 'mae_email_gateway_config_v1';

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
  const gasUrl = (stored.gasUrl || '').trim();
  const useFormSubmitFallback =
    stored.useFormSubmitFallback !== undefined ? Boolean(stored.useFormSubmitFallback) : true;
  const hasGas = isValidGasUrl(gasUrl);
  return {
    gasUrl,
    relaySecret: (stored.relaySecret || '').trim(),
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
  localStorage.setItem(
    EMAIL_GATEWAY_CONFIG_KEY,
    JSON.stringify({
      ...existing,
      gasUrl: clean,
      relaySecret: relaySecret !== undefined ? relaySecret.trim() : existing.relaySecret || ''
    })
  );
  if (getSupabaseConfig().configured && clean) {
    await supabaseRestService.pushCollection('email_gateway_config', {
      gasUrl: clean,
      updatedAt: new Date().toISOString()
    });
  }
  window.dispatchEvent(new CustomEvent('mae-email-gateway-updated'));
  return getEmailGatewayConfig();
}

export async function syncEmailGatewayFromCloud(): Promise<EmailGatewayConfig | null> {
  if (!getSupabaseConfig().configured) return null;
  const res = await supabaseRestService.pullCollection<{ gasUrl?: string }>('email_gateway_config');
  if (res.ok && res.data?.gasUrl && isValidGasUrl(res.data.gasUrl)) {
    const existing = loadStoredConfig();
    localStorage.setItem(
      EMAIL_GATEWAY_CONFIG_KEY,
      JSON.stringify({ ...existing, gasUrl: res.data.gasUrl.trim() })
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
  }): Promise<{ ok: boolean; provider: string; error?: string; needsActivation?: boolean }> {
    const targetEmail = params.targetEmail || OFFICIAL_BOSS_EMAIL;
    const cfg = getEmailGatewayConfig();
    const subject = `Maa Ashapura Enterprise - ${params.actionLabel} OTP: ${params.code} (${params.applicantFullName})`;
    const textBody =
      `Namaste Bharatbhai Sir,\n\n` +
      `${params.applicantFullName} (${params.applicantEmail}, Phone: ${params.phone || 'N/A'}, Role: ${params.role}) ` +
      `requested ${params.actionLabel}.\n\n` +
      `6-Digit Approval OTP: ${params.code} (valid 15 minutes)\n\n` +
      `Share this code only if you approve device login.`;
    const htmlBody = buildOtpHtmlBody(params);

    // 0) Server-side Resend relay (preferred when the Express backend is
    //    reachable + RESEND_API_KEY configured): no per-recipient activation.
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4000);
      const serverRes = await fetch(`${getExpressApiUrl()}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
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
        return { ok: true, provider: 'server_resend' };
      }
      // 503 (no Resend key) / unreachable: fall through to GAS/FormSubmit.
    } catch {
      // Fall through to browser gateways below.
    }

    if (cfg.hasGas) {
      try {
        const res = await fetch(cfg.gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'otp',
            secret: cfg.relaySecret || undefined,
            to: targetEmail,
            subject,
            textBody,
            htmlBody
          })
        });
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
    }

    // Zero-config FormSubmit AJAX fallback to Proprietor Inbox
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
          ? `FormSubmit needs one-time activation for ${targetEmail}: open that mailbox, click "Activate Form" in the FormSubmit email (check Spam/Promotions too), then tap Resend OTP. Until activated, OTP emails cannot be delivered.`
          : (msg || `FormSubmit returned HTTP ${res.status}`)
      };
    } catch (err: any) {
      return {
        ok: false,
        provider: 'formsubmit',
        error: err?.message || 'Unable to send OTP email. Check internet or connect Google Apps Script.'
      };
    }
  }
};
