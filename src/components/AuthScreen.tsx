import React, { useState, useEffect } from 'react';
import {
  Lock,
  Mail,
  User,
  Phone,
  Briefcase,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Eye,
  EyeOff,
  ExternalLink,
  MessageSquare,
  MailCheck,
  RefreshCw,
  Database,
  X,
  Flame
} from 'lucide-react';
import {
  AuthUser,
  EMPLOYEE_ROLES,
  OFFICIAL_BOSS_EMAIL,
  OTP_APPROVAL_EMAIL,
  OFFICIAL_BOSS_PHONE,
  deriveRoleType,
  deriveAllowedPlatform
} from '../types/auth';
import { authService, determineAccountType } from '../services/authService';
import { getSupabaseConfig, supabaseRestService } from '../services/supabaseClient';
import {
  getEmailGatewayConfig,
  saveEmailGatewayConfig,
  syncEmailGatewayFromCloud,
  emailGatewayService
} from '../services/emailGatewayService';
import logoCylinders from '../assets/logo-cylinders.png';
import wixfoxLogo from '../assets/wixfox-logo.png';
import { nativeGpsService } from '../services/nativeGpsService';

type AuthMode = 'login' | 'signup' | 'forgot_password' | 'approval_pending';

interface AuthScreenProps {
  onLoginSuccess: (user: AuthUser) => void;
  onOpenCloudModal: () => void;
  initialMode?: AuthMode;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onLoginSuccess,
  onOpenCloudModal,
  initialMode = 'login'
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [role, setRole] = useState<string>(EMPLOYEE_ROLES[0]);
  // Phase-2 dual-tab spec: preset role entry (Admin/Billing, Salesman) or a
  // manually typed custom company role.
  const [rolePreset, setRolePreset] = useState<'admin' | 'salesman' | 'custom'>('salesman');
  const [roleCustom, setRoleCustom] = useState('');
  const effectiveRole = rolePreset === 'admin'
    ? 'Office Billing Operator'
    : rolePreset === 'salesman'
      ? 'Field Salesman (Android APK)'
      : roleCustom.trim();
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(() => authService.getLastLoginEmail());
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // (OTP code/timer states removed â€” approval now happens via email links)
  const [dispatchDetails, setDispatchDetails] = useState<{
    targetEmail: string;
    whatsappNotifyUrl: string;
    sentAt: string;
  } | null>(null);

  // Inline Apps Script mail-relay URL modal
  const [showGasModal, setShowGasModal] = useState(false);
  const [gasUrlInput, setGasUrlInput] = useState(() => getEmailGatewayConfig().gasUrl);
  const [gasSecretInput, setGasSecretInput] = useState(() => getEmailGatewayConfig().relaySecret);
  const [gasCfg, setGasCfg] = useState(() => getEmailGatewayConfig());
  const [supabaseReady, setSupabaseReady] = useState(() => getSupabaseConfig().configured);

  useEffect(() => {
    authService.syncUsersFromCloud();
    syncEmailGatewayFromCloud().then((cfg) => {
      if (cfg) {
        setGasCfg(cfg);
        setGasUrlInput(cfg.gasUrl);
      }
    });
    const refreshCfg = () => {
      setSupabaseReady(getSupabaseConfig().configured);
      setGasCfg(getEmailGatewayConfig());
    };
    window.addEventListener('mae-backend-config-updated', refreshCfg);
    window.addEventListener('mae-email-gateway-updated', refreshCfg);
    return () => {
      window.removeEventListener('mae-backend-config-updated', refreshCfg);
      window.removeEventListener('mae-email-gateway-updated', refreshCfg);
    };
  }, []);

  const isSalesmanApk = nativeGpsService.isAndroidNativeApk();

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      const user = await authService.authenticate(email, password, rememberMe);
      if (isSalesmanApk && user.accountType !== 'salesman') {
        await authService.signOut();
        setErrorMsg(
          'This Android APK is exclusively for Field Salesmen. Sign in with your Salesman account (e.g. ramesh@maaashapura.com).'
        );
        return;
      }
      onLoginSuccess(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Email Approve/Reject flow (replaces the Boss-OTP relay):
   * creates a pending staff_requests row (only the token HASH is stored),
   * then emails the proprietor Approve/Reject links. The decision happens on
   * the hosted confirmation page â€” no codes to relay by hand.
   */
  const submitApprovalRequest = async (
    kind: 'signup' | 'reset',
    person: { firstName: string; lastName: string; phone: string; roleLabel: string }
  ): Promise<string> => {
    const cleanEmail = email.trim().toLowerCase();
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
    const accountType = determineAccountType(cleanEmail, person.roleLabel);
    const existingUser = authService.getRegisteredUsers().find(u => u.email.toLowerCase() === cleanEmail);
    const expiresAt = new Date(Date.now() + (kind === 'reset' ? 48 : 7 * 24) * 3600 * 1000).toISOString();
    const created = await supabaseRestService.createStaffRequest({
      kind,
      first_name: person.firstName,
      last_name: person.lastName,
      email: cleanEmail,
      phone: person.phone,
      role_label: person.roleLabel,
      account_type: accountType,
      role_type: deriveRoleType(accountType, person.roleLabel),
      allowed_platform: deriveAllowedPlatform(accountType),
      sales_agent_id: existingUser?.salesAgentId || null,
      token_hash: tokenHash,
      expires_at: expiresAt
    });
    if (!created.ok || !created.id) {
      throw new Error(created.error
        ? `Could not submit your request (${created.error}). Check connection and try again.`
        : 'Could not submit your request. Please try again.');
    }
    const base = `${window.location.origin}${window.location.pathname}`;
    const approveUrl = `${base}?staff-decision=approve&req=${created.id}&token=${token}`;
    const rejectUrl = `${base}?staff-decision=reject&req=${created.id}&token=${token}`;
    const applicantName = `${person.firstName} ${person.lastName}`.trim() || cleanEmail;
    const mailRes = await emailGatewayService.sendStaffApprovalEmail({
      kind,
      applicantName,
      applicantEmail: cleanEmail,
      phone: person.phone,
      roleLabel: person.roleLabel,
      approveUrl,
      rejectUrl
    });
    if (!mailRes.ok) {
      throw new Error(mailRes.error || 'Could not send the approval email. Please try again.');
    }
    const waText = encodeURIComponent(
      `Namaste Bharatbhai Sir,\n` +
      `I just requested ${kind === 'reset' ? 'a password reset' : 'access to join the Maa Ashapura CRM team'}.\n` +
      `An approval email has been sent to ${OTP_APPROVAL_EMAIL} â€” please tap YES, APPROVE in that email.\n\n` +
      `Name: ${applicantName}\nEmail: ${cleanEmail}\nRole: ${person.roleLabel}`
    );
    return `https://wa.me/91${OFFICIAL_BOSS_PHONE}?text=${waText}`;
  };

  const handleSignUpInit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!firstName.trim() || !lastName.trim()) {
      setErrorMsg('Please enter both First Name and Last Name.');
      return;
    }
    if (!phone.trim()) {
      setErrorMsg('Please enter an active mobile number.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Please enter a valid Email address.');
      return;
    }
    if (rolePreset === 'custom' && !roleCustom.trim()) {
      setErrorMsg('Please type your company role (or pick a preset above).');
      return;
    }
    setLoading(true);
    try {
      const whatsappNotifyUrl = await submitApprovalRequest('signup', {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        roleLabel: effectiveRole
      });
      setDispatchDetails({ targetEmail: OTP_APPROVAL_EMAIL, whatsappNotifyUrl, sentAt: '' });
      setInfoMsg(`Approval email sent to ${OTP_APPROVAL_EMAIL}. Bharatbhai just needs to tap YES, APPROVE.`);
      setMode('approval_pending');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send approval request.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotInit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Please enter your registered staff email.');
      return;
    }
    setLoading(true);
    try {
      const existingUser = authService.getRegisteredUsers().find(u => u.email.toLowerCase() === email.trim().toLowerCase());
      const whatsappNotifyUrl = await submitApprovalRequest('reset', {
        firstName: existingUser?.firstName || '',
        lastName: existingUser?.lastName || '',
        phone: existingUser?.phone || '',
        roleLabel: existingUser?.role || 'Staff Password Reset'
      });
      setDispatchDetails({ targetEmail: OTP_APPROVAL_EMAIL, whatsappNotifyUrl, sentAt: '' });
      setInfoMsg(`Password reset approval email sent to ${OTP_APPROVAL_EMAIL}.`);
      setMode('approval_pending');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send reset approval request.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGasUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = await saveEmailGatewayConfig(gasUrlInput, gasSecretInput);
      setGasCfg(saved);
      setShowGasModal(false);
      setInfoMsg('Google Apps Script mail relay saved and synced across cloud devices — approval emails will now arrive in seconds.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid Apps Script URL.');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#04102E] via-[#061A48] to-[#0B2563] flex flex-col items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle Sacred Gold & Flame ambient glow */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-amber-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-red-600/15 blur-3xl" />

      <div className="w-full max-w-md relative z-10">
        {/* Top Agency Identity */}
        <div className="text-center mb-5">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-3xl bg-gradient-to-br from-[#092159] to-[#04102E] border-2 border-amber-400/90 p-2 shadow-2xl mb-3">
            <img
              src={logoCylinders}
              alt="Maa Ashapura Mataji"
              className="w-full h-full object-contain drop-shadow"
            />
          </div>
          <p className="text-[11px] font-bold text-amber-300 tracking-widest uppercase">
            || à¤œà¤¯ à¤¶à¥à¤°à¥€ à¤†à¤¶à¤¾à¤ªà¥à¤°à¤¾ à¤®à¤¾à¤ ||
          </p>
          <h1 className="text-2xl font-black text-white tracking-tight mt-0.5">
            Maa Ashapura Enterprise
          </h1>
          <div className="inline-flex items-center gap-1.5 mt-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
            <Flame className="w-3.5 h-3.5 text-orange-400" />
            <span>
              {isSalesmanApk
                ? 'Field Salesman APK â€¢ Live GPS & Order Upload'
                : 'Authorized Go Gas Dealer â€¢ 5-Device Secure Portal'}
            </span>
          </div>
        </div>

        {/* Auth Card */}
        <div className="bg-white rounded-3xl shadow-2xl border-2 border-amber-400/40 overflow-hidden">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#DC2626] via-[#F59E0B] to-[#061A48]" />

          <div className="p-6 sm:p-7 space-y-4">
            {/* Mode Tabs */}
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className={`flex-1 py-2 rounded-lg transition cursor-pointer ${
                  mode === 'login'
                    ? 'bg-[#061A48] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Staff Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className={`flex-1 py-2 rounded-lg transition cursor-pointer ${
                  mode === 'signup' || mode === 'approval_pending'
                    ? 'bg-[#061A48] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{infoMsg}</span>
              </div>
            )}

            {/* 1. SIGN IN FORM */}
            {mode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Email ID
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. info@maaashapuraentrprises.online"
                      className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                    />
                    {email && email === authService.getLastLoginEmail() && (
                      <button
                        type="button"
                        onClick={() => { authService.clearLastLoginEmail(); setEmail(''); }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Forget saved email on this device"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <label className="flex items-center gap-2 text-slate-600 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 text-[#061A48]"
                    />
                    <span>Keep me signed in</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot_password');
                      setErrorMsg('');
                      setInfoMsg('');
                    }}
                    className="font-bold text-[#DC2626] hover:underline cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:brightness-105 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-orange-600/30 transition cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Verifying Credentials...' : 'Sign In to Maa Ashapura CRM'}
                </button>

              </form>
            )}

            {/* 2. CREATE ACCOUNT */}
            {mode === 'signup' && (
              <form onSubmit={handleSignUpInit} className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">First Name</label>
                    <div className="relative">
                      <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="First name"
                        className="w-full pl-8 pr-2.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Last Name</label>
                    <input
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Last name"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Role &amp; Permission Level *
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {!isSalesmanApk && (
                      <button
                        type="button"
                        onClick={() => setRolePreset('admin')}
                        className={`min-h-9 px-2 py-2 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${rolePreset === 'admin' ? 'bg-[#061A48] text-white border-[#061A48]' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                      >
                        Admin / Billing
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRolePreset('salesman')}
                      className={`min-h-9 px-2 py-2 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${rolePreset === 'salesman' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                    >
                      Salesman
                    </button>
                    <button
                      type="button"
                      onClick={() => setRolePreset('custom')}
                      className={`min-h-9 px-2 py-2 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${rolePreset === 'custom' ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                    >
                      Custom Role
                    </button>
                  </div>
                  {rolePreset === 'custom' ? (
                    <div className="relative mt-2">
                      <Briefcase className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={roleCustom}
                        onChange={(e) => setRoleCustom(e.target.value)}
                        placeholder="Type your company role, e.g. Godown Incharge"
                        className="w-full pl-8 pr-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-blue-500"
                      />
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-500 mt-1.5">
                      Registering as: <strong className="text-slate-700">{effectiveRole}</strong>
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Mobile No.</label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="98251..."
                        className="w-full pl-8 pr-2.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Staff Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@gmail.com"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Boss Approval Security: an approval email goes strictly to <strong>{OFFICIAL_BOSS_EMAIL}</strong> with
                    <strong> YES / NO</strong> buttons. On approval you receive a temporary password to sign in
                    (change it anytime via Forgot Password). Your data on this device stays untouched.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-[#061A48] hover:bg-[#092159] text-white font-black text-xs uppercase tracking-wider shadow-md transition cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Sending Approval Request...' : 'Send Approval Request to Bharatbhai â†’'}
                </button>
              </form>
            )}

            {/* 3. APPROVAL PENDING (email Approve/Reject flow) */}
            {mode === 'approval_pending' && (
              <div className="space-y-4 py-2 text-center">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <MailCheck className="w-7 h-7 text-emerald-600" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-sm">Request sent to Bharatbhai</h3>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    An approval email has been sent to <strong>{OTP_APPROVAL_EMAIL}</strong> with
                    <strong className="text-emerald-700"> YES, APPROVE</strong> and
                    <strong className="text-rose-600"> NO, REJECT</strong> buttons.
                    Once approved, you'll receive a temporary password to sign in (Bharatbhai can share it securely).
                    You can close this page â€” approval works from the email itself.
                  </p>
                </div>
                {dispatchDetails?.whatsappNotifyUrl && (
                  <a
                    href={dispatchDetails.whatsappNotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs hover:bg-emerald-100"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Ping Bharatbhai on WhatsApp</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  â† Back to Sign In
                </button>
              </div>
            )}

            {/* 4. FORGOT PASSWORD */}
            {mode === 'forgot_password' && (
              <form onSubmit={handleForgotInit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Registered Staff Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter registered email"
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-[#061A48] text-white font-black text-xs uppercase tracking-wider cursor-pointer"
                >
                  {loading ? 'Sending Reset Request...' : 'Request Boss Approval for Reset'}
                </button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    â† Back to Sign In
                  </button>
                </div>
              </form>
            )}

          </div>
        </div>

        {/* Cloud DB & Mail Relay Footer Pills */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onOpenCloudModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 hover:bg-white text-[11px] font-bold text-slate-800 shadow-sm cursor-pointer"
          >
            <Database className={`w-3.5 h-3.5 ${supabaseReady ? 'text-emerald-600' : 'text-amber-600'}`} />
            <span>{supabaseReady ? 'Supabase Cloud Connected' : 'Connect Shared Supabase DB'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGasModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 hover:bg-white text-[11px] font-bold text-slate-800 shadow-sm cursor-pointer"
          >
            <Mail className={`w-3.5 h-3.5 ${gasCfg.hasGas ? 'text-emerald-600' : 'text-[#DC2626]'}`} />
            <span>{gasCfg.hasGas ? 'Mail Relay Ready (Fast)' : 'Connect Mail Relay (Fast Email)'}</span>
          </button>
        </div>

        <div className="mt-3 text-center">
          <a
            href="https://www.wixfox.com"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/70 border border-white/15 text-[11px] text-slate-200 hover:border-amber-400/60"
          >
            <img src={wixfoxLogo} alt="Wixfox" className="w-4 h-4 rounded-full object-contain" />
            <span>
              Powered by <strong className="text-amber-300">WixFox Digital Solutions</strong>
            </span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </a>
        </div>
      </div>

      {/* Inline Google Apps Script URL Modal */}
      {showGasModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-sm text-slate-900">Connect Mail Relay (Fast Email) Relay</h3>
              <button
                type="button"
                onClick={() => setShowGasModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Deploy <code className="bg-slate-100 px-1 rounded">cloud/email/google-apps-script-otp.gs</code> from{' '}
              <strong>{OFFICIAL_BOSS_EMAIL}</strong> and paste the <code className="bg-slate-100 px-1 rounded">/exec</code> URL below.
            </p>
            <form onSubmit={handleSaveGasUrl} className="space-y-3">
              <input
                type="url"
                value={gasUrlInput}
                onChange={(e) => setGasUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono"
              />
              <input
                type="password"
                value={gasSecretInput}
                onChange={(e) => setGasSecretInput(e.target.value)}
                placeholder="Relay shared secret (same value as RELAY_SHARED_SECRET in Apps Script)"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono"
                autoComplete="off"
              />
              <p className="text-[11px] text-slate-500">
                Required: the relay now rejects requests without this secret so strangers cannot misuse the mail quota.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowGasModal(false)}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-[#061A48] text-xs font-bold text-white"
                >
                  Save &amp; Sync URL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
