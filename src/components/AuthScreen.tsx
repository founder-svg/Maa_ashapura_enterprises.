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
  testEmailRelay,
  emailGatewayService
} from '../services/emailGatewayService';
import logoCylinders from '../assets/logo-cylinders.png';
import wixfoxLogo from '../assets/wixfox-logo.png';
import { nativeGpsService } from '../services/nativeGpsService';

type AuthMode = 'login' | 'signup' | 'otp_signup' | 'forgot_password' | 'otp_reset';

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

  const [otpCode, setOtpCode] = useState('');
  const [timer, setTimer] = useState(0);
  const [dispatchDetails, setDispatchDetails] = useState<{
    targetEmail: string;
    whatsappNotifyUrl: string;
    sentAt: string;
    provider?: string;
    pendingDelivery?: boolean;
  } | null>(null);
  const [emailStatus, setEmailStatus] = useState<{
    ok: boolean;
    provider: string;
    error?: string;
    needsActivation?: boolean;
    pendingDelivery?: boolean;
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

  useEffect(() => {
    if (timer <= 0) return;
    const id = window.setInterval(() => {
      setTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer]);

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
          'This Android APK is exclusively for Field Salesmen. Sign in with a Salesman account (ramesh@maaashapura.com, mukesh@maaashapura.com or your salesman ID) — the Boss/Office login works on the web and Windows CRM.'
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

  const dispatchBossOtp = async (purpose: 'signup' | 'reset') => {
    const cleanEmail = email.trim().toLowerCase();
    setEmailStatus({ ok: true, provider: 'dispatching', pendingDelivery: true });
    const res = await authService.dispatchOtp({
      email: cleanEmail,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      role: purpose === 'signup' ? effectiveRole : undefined,
      phone: phone.trim(),
      purpose,
      onEmailStatus: (status) => {
        setEmailStatus(status);
      }
    });
    setDispatchDetails({
      targetEmail: res.targetEmail,
      whatsappNotifyUrl: res.whatsappNotifyUrl,
      sentAt: res.sentAt,
      provider: res.provider,
      pendingDelivery: res.pendingDelivery
    });
    if (!res.pendingDelivery) {
      setEmailStatus({ ok: true, provider: res.provider });
    }
    setOtpCode('');
    setTimer(60);
    return res;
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
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await dispatchBossOtp('signup');
      setInfoMsg(
        res.pendingDelivery
          ? `6-digit OTP registered for Love Thacker & email queued to ${res.targetEmail}. Ask Love Thacker for the OTP.`
          : `6-digit OTP sent to ${res.targetEmail}. Enter it below to activate your account.`
      );
      setMode('otp_signup');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send Boss OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySignUpOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (otpCode.replace(/\D/g, '').length !== 6) {
      setErrorMsg('Please enter the 6-digit OTP received by Love Thacker.');
      return;
    }
    setLoading(true);
    try {
      const verified = await authService.verifyOtpAsync(email, otpCode);
      if (!verified) {
        setErrorMsg('Invalid or expired OTP. Ask the Proprietor for the latest 6-digit code.');
        return;
      }
      const user = await authService.register({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        role: effectiveRole
      });
      onLoginSuccess(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'OTP verification failed.');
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
      const res = await dispatchBossOtp('reset');
      setPassword('');
      setConfirmPassword('');
      setInfoMsg(
        res.pendingDelivery
          ? `6-digit Reset OTP registered for Love Thacker & email queued to ${res.targetEmail}.`
          : `6-digit Reset OTP sent to ${res.targetEmail}. Enter it below with your new password.`
      );
      setMode('otp_reset');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send reset OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (otpCode.replace(/\D/g, '').length !== 6) {
      setErrorMsg('Please enter the 6-digit OTP received by Love Thacker.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('New Password and Confirm Password do not match.');
      return;
    }
    setLoading(true);
    try {
      const verified = await authService.verifyOtpAsync(email, otpCode);
      if (!verified) {
        setErrorMsg('Invalid or expired OTP. Ask the Proprietor for the latest 6-digit code.');
        return;
      }
      await authService.resetPassword(email.trim(), password);
      setPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setMode('login');
      setInfoMsg('Password reset verified! Please sign in with your new password.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async (purpose: 'signup' | 'reset') => {
    if (timer > 0 || loading) return;
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await dispatchBossOtp(purpose);
      setInfoMsg(`Fresh 6-digit OTP dispatched to ${res.targetEmail}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGasUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const check = await testEmailRelay(gasUrlInput, gasSecretInput);
      if (!check.ok) {
        setErrorMsg(check.error || 'Relay rejected the secret. Check RELAY_SHARED_SECRET in Apps Script.');
        return;
      }
      const saved = await saveEmailGatewayConfig(gasUrlInput, gasSecretInput);
      setGasCfg(saved);
      setShowGasModal(false);
      setInfoMsg(
        `Fast Gmail Relay verified & synced to all 5 devices (daily quota: ${check.quotaRemaining ?? 100}). OTP emails will now arrive in 1-2s.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid Apps Script URL.');
    } finally {
      setLoading(false);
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
            || जय श्री आशापुरा माँ ||
          </p>
          <h1 className="text-2xl font-black text-white tracking-tight mt-0.5">
            Maa Ashapura Enterprise
          </h1>
          <div className="inline-flex items-center gap-1.5 mt-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
            <Flame className="w-3.5 h-3.5 text-orange-400" />
            <span>
              {isSalesmanApk
                ? 'Field Salesman APK • Live GPS & Order Upload'
                : 'Authorized Go Gas Dealer • 5-Device Secure Portal'}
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
                  mode === 'signup' || mode === 'otp_signup'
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
              <form onSubmit={handleLoginSubmit} autoComplete="on" className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Email ID
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="username"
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
                  <label htmlFor="login-password" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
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

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Password *</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 chars"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Confirm Password *</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Boss OTP Security: a 6-digit verification OTP is emailed to{' '}
                    <strong>{OFFICIAL_BOSS_EMAIL}</strong> and shown live in Love Thacker&apos;s CRM Settings.
                    Ask Love Thacker for the OTP to activate your login immediately.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-[#061A48] hover:bg-[#092159] text-white font-black text-xs uppercase tracking-wider shadow-md transition cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Sending Verification OTP...' : 'Send 6-Digit OTP to Love Thacker \u2192'}
                </button>
              </form>
            )}

            {/* 3. OTP SIGNUP VERIFICATION */}
            {mode === 'otp_signup' && (
              <form onSubmit={handleVerifySignUpOtp} className="space-y-4">
                <div className="text-center space-y-1">
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center">
                    <KeyRound className="w-6 h-6 text-[#061A48]" />
                  </div>
                  <h3 className="font-black text-slate-900 text-sm">Enter 6-Digit Boss Verification OTP</h3>
                  <p className="text-xs text-slate-600">
                    Sent to <strong>{dispatchDetails?.targetEmail || OTP_APPROVAL_EMAIL}</strong> for{' '}
                    <span className="font-semibold text-slate-800">{email}</span>
                  </p>
                </div>

                {emailStatus && (
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] font-medium flex items-start gap-2 ${
                      emailStatus.pendingDelivery
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : emailStatus.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {emailStatus.pendingDelivery
                        ? 'Email relay dispatching via FormSubmit fallback (may take 30-60s). Love Thacker already has this OTP live in CRM Settings \u2192 Pending Approvals.'
                        : emailStatus.ok
                          ? `OTP email accepted via ${emailStatus.provider}.`
                          : emailStatus.error || 'Email delivery failed — ask Love Thacker to check CRM Settings \u2192 Pending Approvals or WhatsApp him below.'}
                    </span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                      6-Digit Verification OTP
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const txt = await navigator.clipboard.readText();
                          const digits = txt.replace(/\D/g, '').slice(0, 6);
                          if (digits) setOtpCode(digits);
                        } catch {}
                      }}
                      className="text-[11px] font-bold text-[#061A48] hover:underline cursor-pointer"
                    >
                      Paste OTP
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full py-3 px-4 bg-slate-50 border-2 border-slate-300 focus:border-[#061A48] rounded-xl text-center text-xl font-black font-mono tracking-[0.45em] text-slate-900 outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider shadow-md transition cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Verifying & Creating Account...' : 'Verify OTP & Activate Account'}
                </button>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    disabled={timer > 0 || loading}
                    onClick={() => handleResendOtp('signup')}
                    className="inline-flex items-center gap-1 font-bold text-[#061A48] disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{timer > 0 ? `Resend OTP (${timer}s)` : 'Resend OTP'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('signup')}
                    className="font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    &larr; Edit Details
                  </button>
                </div>

                {dispatchDetails?.whatsappNotifyUrl && (
                  <a
                    href={dispatchDetails.whatsappNotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs hover:bg-emerald-100"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Ping Love Thacker on WhatsApp for OTP</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </form>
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
                  className="w-full py-2.5 rounded-xl bg-[#061A48] text-white font-black text-xs uppercase tracking-wider cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Sending Reset OTP...' : 'Send Password Reset OTP to Love Thacker \u2192'}
                </button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    &larr; Back to Sign In
                  </button>
                </div>
              </form>
            )}

            {/* 5. OTP RESET PASSWORD VERIFICATION */}
            {mode === 'otp_reset' && (
              <form onSubmit={handleVerifyResetOtp} className="space-y-3.5">
                <div className="text-center space-y-1">
                  <h3 className="font-black text-slate-900 text-sm">Verify Reset OTP &amp; Set New Password</h3>
                  <p className="text-xs text-slate-600">
                    OTP dispatched to <strong>{dispatchDetails?.targetEmail || OTP_APPROVAL_EMAIL}</strong> for{' '}
                    <span className="font-semibold text-slate-800">{email}</span>
                  </p>
                </div>

                {emailStatus && (
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] font-medium flex items-start gap-2 ${
                      emailStatus.pendingDelivery
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : emailStatus.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {emailStatus.pendingDelivery
                        ? 'Email relay dispatching via FormSubmit fallback. Love Thacker already sees this OTP live in CRM Settings \u2192 Pending Approvals.'
                        : emailStatus.ok
                          ? `Reset OTP email accepted via ${emailStatus.provider}.`
                          : emailStatus.error || 'Email delivery failed — check CRM Settings \u2192 Pending Approvals or WhatsApp below.'}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1 text-center">
                    6-Digit Boss OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full py-2.5 px-4 bg-slate-50 border-2 border-slate-300 focus:border-[#061A48] rounded-xl text-center text-lg font-black font-mono tracking-[0.45em] text-slate-900 outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">New Password *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 chars"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Confirm Password *</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider shadow-md cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Updating Password...' : 'Verify OTP & Update Password'}
                </button>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    disabled={timer > 0 || loading}
                    onClick={() => handleResendOtp('reset')}
                    className="inline-flex items-center gap-1 font-bold text-[#061A48] disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{timer > 0 ? `Resend OTP (${timer}s)` : 'Resend OTP'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    &larr; Back to Sign In
                  </button>
                </div>

                {dispatchDetails?.whatsappNotifyUrl && (
                  <a
                    href={dispatchDetails.whatsappNotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs hover:bg-emerald-100"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Ping Love Thacker on WhatsApp for OTP</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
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
            <Mail className={`w-3.5 h-3.5 ${gasCfg.hasGas && gasCfg.relaySecret ? 'text-emerald-600' : 'text-amber-600'}`} />
            <span>
              {gasCfg.hasGas && gasCfg.relaySecret
                ? 'Mail Relay Active (1-2s)'
                : gasCfg.hasGas
                  ? 'Mail Relay: Enter Secret'
                  : 'Connect Mail Relay (Fast Email)'}
            </span>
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
              <h3 className="font-black text-sm text-slate-900">Connect Google Apps Script Mail Relay</h3>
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
