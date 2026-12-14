import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, ShieldCheck, Loader2, MessageSquare, Copy, Check } from 'lucide-react';
import { supabaseRestService } from '../services/supabaseClient';
import { showToast } from '../utils/toast';
import logoCylinders from '../assets/logo-cylinders.png';

interface StaffRequestSummary {
  id: string;
  kind: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  role_label: string;
  account_type: string;
  sales_agent_id?: string | null;
  status: string;
  expires_at: string;
}

type Phase = 'loading' | 'ready' | 'processing' | 'done';

/**
 * Boss email Approve/Reject landing page (?staff-decision=approve|reject&req=..&token=..).
 * Reads the request via the token-validated RPC, requires an explicit click
 * (email scanners/prefetchers can't decide), then provisions via the server
 * endpoint (temp password returned once) with an RPC-decide fallback.
 */
export const StaffApprovalView: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const requestId = params.get('req') || '';
  const token = params.get('token') || '';
  const linkDecision = params.get('staff-decision') === 'reject' ? 'reject' : 'approve';

  const [phase, setPhase] = useState<Phase>('loading');
  const [summary, setSummary] = useState<StaffRequestSummary | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [decision, setDecision] = useState<'approve' | 'reject'>(linkDecision);
  const [tempPassword, setTempPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [alreadyStatus, setAlreadyStatus] = useState('');

  useEffect(() => {
    (async () => {
      if (!requestId || !token) {
        setErrorMsg('This approval link is incomplete. Please use the Approve/Reject buttons in the email you received.');
        setPhase('done');
        return;
      }
      const row = await supabaseRestService.getStaffRequest(requestId, token);
      if (!row) {
        setErrorMsg('This approval link is invalid or has expired. Please ask the applicant to submit a fresh request from the Sign Up / Forgot Password form.');
        setPhase('done');
        return;
      }
      setSummary(row as StaffRequestSummary);
      if (row.status !== 'pending') {
        setAlreadyStatus(String(row.status));
      }
      setPhase('ready');
    })();
  }, [requestId, token]);

  const handleConfirm = async () => {
    if (!summary) return;
    setPhase('processing');
    setErrorMsg('');
    // Preferred: server endpoint (provisions account + returns temp password once)
    const viaServer = await supabaseRestService.decideStaffRequestViaServer(requestId, token, decision);
    if (viaServer.ok && viaServer.body?.success) {
      if (decision === 'approve' && viaServer.body.tempPassword) {
        setTempPassword(String(viaServer.body.tempPassword));
      }
      setPhase('done');
      showToast(decision === 'approve' ? 'Request approved' : 'Request rejected', 'success');
      return;
    }
    // Fallback: RPC decision only (server unreachable) — account provisioning
    // then happens manually in the Supabase dashboard; show clear steps.
    const viaRpc = await supabaseRestService.decideStaffRequestRpc(requestId, token, decision);
    if (viaRpc.ok) {
      setPhase('done');
      if (decision === 'approve') {
        showToast('Approved. The backend server is unreachable, so create the login manually (see steps below).', 'info');
      }
      return;
    }
    setErrorMsg(viaRpc.message || viaServer.body?.message || 'Could not record your decision. Check connection and try again — the link stays valid until it expires.');
    setPhase('ready');
  };

  const applicantName = summary ? `${summary.first_name} ${summary.last_name}`.trim() || summary.email : '';
  const whatsappText = tempPassword
    ? encodeURIComponent(`Namaste ${applicantName.split(' ')[0] || 'ji'}, Love Thacker Sir has approved your Maa Ashapura CRM access.\n\nSign in with:\nEmail: ${summary?.email}\nTemporary password: ${tempPassword}\n\nPlease change it right after first sign-in (Forgot Password). — Maa Ashapura Enterprise`)
    : '';
  const whatsappUrl = summary?.phone
    ? `https://wa.me/91${summary.phone.replace(/\D/g, '').slice(-10)}?text=${whatsappText}`
    : '';

  const copyTempPassword = async () => {
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="min-h-screen bg-[#04102E] text-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500" />
        <div className="p-6 sm:p-7 space-y-4">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-16 h-16 rounded-2xl divine-logo-badge p-1 border-2 border-amber-400 flex items-center justify-center">
              <img src={logoCylinders} alt="Maa Ashapura" className="w-full h-full object-contain" />
            </div>
            <p className="text-[10px] font-bold text-amber-600 tracking-widest uppercase">|| Jay Shree Ashapura Maa ||</p>
            <h1 className="font-black text-lg text-[#061A48]">Staff Approval</h1>
            <p className="text-[11px] text-slate-500">Maa Ashapura Enterprise · Go Gas CRM</p>
          </div>

          {phase === 'loading' && (
            <p className="flex items-center justify-center gap-2 text-xs font-bold text-slate-500 py-6">
              <Loader2 className="w-4 h-4 animate-spin" /> Verifying your secure link…
            </p>
          )}

          {errorMsg && phase === 'done' && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-2">
              <XCircle className="w-8 h-8 text-rose-500 mx-auto" />
              <p className="text-xs font-semibold text-rose-800">{errorMsg}</p>
            </div>
          )}

          {summary && phase !== 'loading' && (
            <>
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {summary.kind === 'reset' ? 'Password reset request' : 'New team member request'}
                </p>
                <div className="flex justify-between"><span className="text-slate-500">Name</span><strong className="text-slate-900">{applicantName}</strong></div>
                <div className="flex justify-between"><span className="text-slate-500">Email</span><strong className="text-slate-900">{summary.email}</strong></div>
                <div className="flex justify-between"><span className="text-slate-500">Phone</span><strong className="text-slate-900">{summary.phone || '—'}</strong></div>
                <div className="flex justify-between"><span className="text-slate-500">Role</span><strong className="text-slate-900">{summary.role_label || summary.account_type}</strong></div>
                <div className="flex justify-between"><span className="text-slate-500">Status</span><strong className="capitalize text-slate-900">{summary.status}</strong></div>
              </div>

              {alreadyStatus ? (
                <p className="text-center text-xs font-bold text-slate-600 py-2">
                  This request was already {alreadyStatus}. No further action is needed.
                </p>
              ) : phase === 'ready' || phase === 'processing' ? (
                <>
                  <p className="text-center text-sm font-semibold text-slate-700">
                    {summary.kind === 'reset'
                      ? <>Are you sure you want to <strong>reset the password</strong> for {applicantName.split(' ')[0] || 'this user'}?</>
                      : <>Are you sure you want to <strong>add {applicantName.split(' ')[0] || 'them'}</strong> to the team?</>}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={phase === 'processing'}
                      onClick={async () => { setDecision('approve'); }}
                      className={`min-h-11 py-3 rounded-xl font-black text-xs uppercase tracking-wide border cursor-pointer transition-all ${decision === 'approve' ? 'bg-emerald-600 text-white border-emerald-600 shadow-md' : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'}`}
                    >
                      ✓ Yes, Approve
                    </button>
                    <button
                      type="button"
                      disabled={phase === 'processing'}
                      onClick={async () => { setDecision('reject'); }}
                      className={`min-h-11 py-3 rounded-xl font-black text-xs uppercase tracking-wide border cursor-pointer transition-all ${decision === 'reject' ? 'bg-rose-600 text-white border-rose-600 shadow-md' : 'bg-white text-rose-700 border-rose-300 hover:bg-rose-50'}`}
                    >
                      ✗ No, Reject
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={phase === 'processing'}
                    onClick={handleConfirm}
                    className="w-full min-h-11 py-3 rounded-xl bg-[#061A48] hover:bg-blue-900 text-white font-black text-xs uppercase tracking-wider shadow-md cursor-pointer disabled:opacity-60"
                  >
                    {phase === 'processing' ? 'Recording decision…' : decision === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
                  </button>
                  {errorMsg && <p className="text-center text-[11px] font-semibold text-rose-700">{errorMsg}</p>}
                  <p className="flex items-start gap-1.5 text-[10px] text-slate-400">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    Secure links are personal to this request and expire on {new Date(summary.expires_at).toLocaleString('en-IN')}.
                  </p>
                </>
              ) : phase === 'done' && (
                <div className="space-y-3 text-center">
                  {decision === 'approve' ? (
                    <>
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                      <p className="text-sm font-bold text-slate-800">Approved ✓</p>
                      {tempPassword ? (
                        <>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            {summary.kind === 'reset' ? 'A temporary password has been set.' : 'The account is created and confirmed.'} Share it securely with {applicantName.split(' ')[0] || 'the applicant'} — they should change it right after first sign-in.
                          </p>
                          <div className="flex items-center gap-2 bg-slate-900 text-white rounded-xl px-3.5 py-2.5">
                            <span className="flex-1 font-mono font-bold text-sm tracking-wide break-all text-left">{tempPassword}</span>
                            <button type="button" onClick={copyTempPassword} className="inline-flex items-center gap-1 text-[11px] font-bold bg-white/10 hover:bg-white/20 rounded-lg px-2.5 py-1.5 cursor-pointer shrink-0">
                              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          {whatsappUrl && (
                            <a href={whatsappUrl} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs">
                              <MessageSquare className="w-4 h-4" /> Send on WhatsApp to {summary.phone}
                            </a>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          Decision recorded. The backend server was unreachable for automatic account creation —
                          create/confirm this login in Supabase Dashboard → Authentication → Users
                          (email: <strong>{summary.email}</strong>), set a temporary password, and share it with the applicant.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <XCircle className="w-10 h-10 text-rose-500 mx-auto" />
                      <p className="text-sm font-bold text-slate-800">Rejected</p>
                      <p className="text-[11px] text-slate-600">This request has been declined. The applicant cannot sign in with it. You can tell them on WhatsApp/call if needed.</p>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
