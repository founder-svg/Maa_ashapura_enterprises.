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
  RefreshCw,
  Database,
  X,
  Flame
} from 'lucide-react';
import {
  AuthUser,
  EMPLOYEE_ROLES,
  OFFICIAL_BOSS_EMAIL
} from '../types/auth';
import { authService, DEFAULT_AUTHORIZED_USERS, isDemoLoginEnabled } from '../services/authService';
import { getSupabaseConfig } from '../services/supabaseClient';
import {
  getEmailGatewayConfig,
  saveEmailGatewayConfig,
  syncEmailGatewayFromCloud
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

  // OTP states
  const [otpCode, setOtpCode] = useState('');
  const [timer, setTimer] = useState(60);
  const [dispatchDetails, setDispatchDetails] = useState<{
    targetEmail: string;
    whatsappNotifyUrl: string;
    sentAt: string;
  } | null>(null);

  // Inline Apps Script OTP URL modal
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
    if ((mode !== 'otp_signup' && mode !== 'otp_reset') || timer <= 0) return;
    const id = setInterval(() => setTimer((t) => Math.max(0, t - 1)), 1000);
    return () => clearInterval(id);
  }, [mode, timer]);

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
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (rolePreset === 'custom' && !roleCustom.trim()) {
      setErrorMsg('Please type your company role (or pick a preset above).');
      return;
    }

    setLoading(true);
    try {
      const res = await authService.dispatchOtp({
        email,
        firstName,
        lastName,
        role: effectiveRole,
        phone,
        purpose: 'signup'
      });
      setDispatchDetails({
        targetEmail: res.targetEmail,
        whatsappNotifyUrl: res.whatsappNotifyUrl,
        sentAt: res.sentAt
      });
      setTimer(60);
      setOtpCode('');
      setInfoMsg(
        `Approval OTP sent strictly to Proprietor Email (${res.targetEmail}) — NOT to ${email}. Request the 6-digit code from Bharatbhai Sir.`
      );
      setMode('otp_signup');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send verification OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySignUpOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const valid = authService.verifyOtp(email, otpCode);
      if (!valid) {
        setErrorMsg('Invalid or expired 6-digit Boss Approval OTP.');
        setLoading(false);
        return;
      }
      const user = await authService.register({
        email,
        password,
        firstName,
        lastName,
        phone,
        role: effectiveRole
      });
      onLoginSuccess(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not complete registration.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotInit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      const res = await authService.dispatchOtp({
        email,
        purpose: 'reset'
      });
      setDispatchDetails({
        targetEmail: res.targetEmail,
        whatsappNotifyUrl: res.whatsappNotifyUrl,
        sentAt: res.sentAt
      });
      setTimer(60);
      setOtpCode('');
      setPassword('');
      setConfirmPassword('');
      setInfoMsg(`Password reset OTP sent strictly to ${res.targetEmail}.`);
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
    if (password.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const valid = authService.verifyOtp(email, otpCode);
      if (!valid) {
        setErrorMsg('Invalid or expired 6-digit Boss Approval OTP.');
        setLoading(false);
        return;
      }
      await authService.resetPassword(email, password);
      setInfoMsg('Password updated! Please sign in with your new password.');
      setMode('login');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (timer > 0) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authService.dispatchOtp({
        email,
        firstName,
        lastName,
        role,
        phone,
        purpose: mode === 'otp_reset' ? 'reset' : 'signup'
      });
      setDispatchDetails({
        targetEmail: res.targetEmail,
        whatsappNotifyUrl: res.whatsappNotifyUrl,
        sentAt: res.sentAt
      });
      setTimer(60);
      setInfoMsg(`Fresh 6-digit OTP sent to ${res.targetEmail} at ${res.sentAt}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = (demoEmail: string) => {
    // Phase-1 demo access: opens the app as that demo account so the client
    // can continue working (all local entries stay untouched).
    setErrorMsg('');
    setInfoMsg('');
    try {
      const user = authService.demoLoginByEmail(demoEmail);
      onLoginSuccess(user);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Demo login failed.');
    }
  };

  const handleSaveGasUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = await saveEmailGatewayConfig(gasUrlInput, gasSecretInput);
      setGasCfg(saved);
      setShowGasModal(false);
      setInfoMsg('Google Apps Script OTP relay saved and synced across cloud devices.');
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
                      placeholder="e.g. maaashapura.gogas@gmail.com"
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

                {/* Phase-1 demo login: one tap opens the app as that demo account */}
                {isDemoLoginEnabled() && (
                  <div className="pt-3 border-t border-slate-200">
                    <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-2">
                      Demo Login (Phase 1) — tap your role to open the app
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {DEFAULT_AUTHORIZED_USERS.filter((u) =>
                        isSalesmanApk ? u.accountType === 'salesman' : true
                      ).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => handleDemoLogin(u.email)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 border border-slate-200 hover:border-amber-300 text-[10px] font-bold text-slate-700 cursor-pointer transition"
                        >
                          {u.firstName} ({u.accountType.toUpperCase()})
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-2">
                      Demo access for client review — entries already saved on this device stay untouched. Real per-user passwords roll out with Supabase Auth.
                    </p>
                  </div>
                )}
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
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Password</label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 chars"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Confirm</label>
                    <input
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Boss Approval Security: 6-digit OTP goes strictly to <strong>{OFFICIAL_BOSS_EMAIL}</strong>.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-[#061A48] hover:bg-[#092159] text-white font-black text-xs uppercase tracking-wider shadow-md transition cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Sending Approval OTP...' : 'Request Boss OTP Approval →'}
                </button>
              </form>
            )}

            {/* 3. VERIFY SIGNUP OTP */}
            {mode === 'otp_signup' && (
              <form onSubmit={handleVerifySignUpOtp} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Enter 6-Digit Proprietor Approval OTP
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit OTP"
                      className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono font-bold tracking-widest text-center"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider shadow-md cursor-pointer"
                >
                  {loading ? 'Activating Account...' : 'Verify OTP & Activate Access'}
                </button>

                {dispatchDetails?.whatsappNotifyUrl && (
                  <a
                    href={dispatchDetails.whatsappNotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs hover:bg-emerald-100"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Ping Bharatbhai Sir on WhatsApp for OTP</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}

                <div className="flex justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setMode('signup')}
                    className="font-bold text-slate-500 hover:text-slate-800"
                  >
                    ← Edit Details
                  </button>
                  <button
                    type="button"
                    disabled={timer > 0 || loading}
                    onClick={handleResendOtp}
                    className="font-bold text-[#061A48] disabled:text-slate-400 flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{timer > 0 ? `Resend (${timer}s)` : 'Resend OTP'}</span>
                  </button>
                </div>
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
                  className="w-full py-2.5 rounded-xl bg-[#061A48] text-white font-black text-xs uppercase tracking-wider cursor-pointer"
                >
                  {loading ? 'Sending Reset OTP...' : 'Send Boss Approval Reset OTP'}
                </button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    ← Back to Sign In
                  </button>
                </div>
              </form>
            )}

            {/* 5. RESET PASSWORD OTP */}
            {mode === 'otp_reset' && (
              <form onSubmit={handleVerifyResetOtp} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">6-Digit Boss OTP</label>
                  <input
                    type="text"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit OTP"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono text-center tracking-widest"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">New Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-black text-xs uppercase tracking-wider"
                >
                  Update Password &amp; Sign In
                </button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    ← Back to Sign In
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Cloud DB & OTP Relay Footer Pills */}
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
            <span>{gasCfg.hasGas ? 'Apps Script OTP Ready' : 'Connect Google Apps Script OTP'}</span>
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
              <h3 className="font-black text-sm text-slate-900">Connect Google Apps Script OTP Relay</h3>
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
