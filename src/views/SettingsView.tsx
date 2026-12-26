import React, { useState, useEffect } from 'react';
import {
  RotateCcw,
  ShieldCheck,
  Users,
  Trash2,
  Copy,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { authService } from '../services/authService';
import { AuthUser, OFFICIAL_BOSS_EMAIL, LEGACY_BOSS_EMAIL } from '../types/auth';
import { showToast, confirmDialog } from '../utils/toast';
import { supabaseRestService } from '../services/supabaseClient';
import type { CrmSettings, GstProfile } from '../types';
import { DEFAULT_GST_PROFILES } from '../data/gstProfiles';
import { DEFAULT_CRM_SETTINGS } from '../data/crmSettings';

interface SettingsViewProps {
  currentUser?: AuthUser | null;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ currentUser = null }) => {
  const {
    agency, setAgency, resetDemoData, factoryResetAllData, addSavedBankAccount,
    gstProfiles, saveGstProfile, deleteGstProfile, setDefaultGstProfile,
    crmSettings, saveCrmSettings, lastSyncedAt
  } = useLPGStore();
  const [staffUsers, setStaffUsers] = useState<AuthUser[]>(() => authService.getRegisteredUsers());
  const [copiedLink, setCopiedLink] = useState(false);
  const [staffStatus, setStaffStatus] = useState('');
  // Local draft: edits stay on-device until Save. Previously every keystroke
  // called setAgency(), which fires a cloud commit per character.
  const [agencyDraft, setAgencyDraft] = useState(agency);
  const [isAgencyDirty, setIsAgencyDirty] = useState(false);
  const [agencySavedMsg, setAgencySavedMsg] = useState('');

  // GST profiles: preloaded from the registration certificate; any edit is
  // pushed to lpg_crm_sync so every staff account, the web app and the
  // installed Windows app pick it up on their next sync/reload.
  const [gstDraft, setGstDraft] = useState<GstProfile>(() => ({ ...DEFAULT_GST_PROFILES[0] }));
  const [selectedGstId, setSelectedGstId] = useState('');
  const [gstSavedMsg, setGstSavedMsg] = useState('');

  // Whole-CRM preferences (billing style, print style, app version notes).
  // Every save is pushed to all accounts and installed apps.
  const [settingsDraft, setSettingsDraft] = useState<CrmSettings>(() => JSON.parse(JSON.stringify(crmSettings)));
  useEffect(() => {
    setSettingsDraft(JSON.parse(JSON.stringify(crmSettings)));
  }, [crmSettings]);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');
  const updateBillingSetting = <K extends keyof CrmSettings['billing']>(field: K, value: CrmSettings['billing'][K]) => {
    setSettingsDraft(prev => ({ ...prev, billing: { ...prev.billing, [field]: value } }));
  };
  const updatePrintSetting = <K extends keyof CrmSettings['print']>(field: K, value: CrmSettings['print'][K]) => {
    setSettingsDraft(prev => ({ ...prev, print: { ...prev.print, [field]: value } }));
  };
  const saveSettingsForEveryone = () => {
    saveCrmSettings(settingsDraft);
    setSettingsSavedMsg('Saved — every user, the web app and installed apps will show this on their next sync.');
    showToast('Settings saved and synced to all users.', 'success');
    window.setTimeout(() => setSettingsSavedMsg(''), 6000);
  };
  useEffect(() => {
    if (!selectedGstId) {
      const def = gstProfiles.find(p => p.isDefault) || gstProfiles[0];
      if (def) setGstDraft({ ...def });
    }
  }, [gstProfiles, selectedGstId]);

  const selectGstProfile = (id: string) => {
    setSelectedGstId(id);
    const p = gstProfiles.find(x => x.id === id);
    if (p) setGstDraft({ ...p });
  };
  const startNewGstProfile = () => {
    setSelectedGstId('');
    setGstDraft({ id: `gst-${Date.now()}`, label: '', gstin: '', legalName: '', tradeName: '' });
  };
  const updateGstDraft = (field: keyof GstProfile, value: string | boolean) => {
    setGstDraft(prev => ({ ...prev, [field]: value }) as GstProfile);
  };
  const saveGstDetails = () => {
    const gstin = (gstDraft.gstin || '').trim().toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
      showToast('Enter a valid 15-character GSTIN (or leave it blank).', 'error');
      return;
    }
    const saved = saveGstProfile({
      ...gstDraft,
      label: (gstDraft.label || '').trim() || gstDraft.tradeName || gstin || 'GST Details',
      gstin
    });
    setSelectedGstId(saved.id);
    setGstDraft({ ...saved });
    setGstSavedMsg(`Saved "${saved.label}" — synced to all users, web app and desktop app.`);
    showToast('GST details saved and synced to all users.', 'success');
    window.setTimeout(() => setGstSavedMsg(''), 6000);
  };
  useEffect(() => {
    if (!isAgencyDirty) setAgencyDraft(agency);
  }, [agency, isAgencyDirty]);

  useEffect(() => {
    authService.syncUsersFromCloud().then(setStaffUsers);
    const refreshStaff = () => setStaffUsers(authService.getRegisteredUsers());
    window.addEventListener('mae-staff-directory-updated', refreshStaff);
    return () => window.removeEventListener('mae-staff-directory-updated', refreshStaff);
  }, []);

  // Pending email-approval requests (boss only) — instant in-app approvals,
  // realtime-refreshed; the email Approve/Reject links remain as backup.
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [decidingId, setDecidingId] = useState<string>('');
  const [approvedTemp, setApprovedTemp] = useState<{ email: string; password: string; phone: string; name: string } | null>(null);
  const isBossSession = authService.isBossUser(currentUser);
  const loadPendingRequests = React.useCallback(() => {
    supabaseRestService.fetchPendingStaffRequests().then(rows => setPendingRequests(rows)).catch(() => {});
  }, []);
  useEffect(() => {
    if (!isBossSession) return;
    loadPendingRequests();
    const unsub = supabaseRestService.subscribeStaffRequests(() => loadPendingRequests());
    return unsub;
  }, [isBossSession, loadPendingRequests]);

  const handleDecideRequest = async (req: any, decision: 'approve' | 'reject') => {
    setDecidingId(req.id);
    const res = await supabaseRestService.decideStaffRequestByBoss(req.id, decision).catch(() => ({ ok: false, body: {} }));
    setDecidingId('');
    if (!res.ok) {
      showToast(res.body?.message || 'Could not record the decision. The backend server may be unreachable — try the email link instead.', 'error');
      return;
    }
    loadPendingRequests();
    if (decision === 'approve' && res.body?.tempPassword) {
      setApprovedTemp({
        email: res.body.email || req.email,
        password: String(res.body.tempPassword),
        phone: res.body.phone || req.phone || '',
        name: res.body.name || `${req.first_name} ${req.last_name}`.trim()
      });
    }
    showToast(decision === 'approve' ? 'Request approved' : 'Request rejected', 'success');
  };

  const handleCopyOnboardingLink = async () => {
    const link = authService.buildOnboardingShareLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setStaffStatus('App link copied. NOTE: links no longer embed credentials — on the new device, paste the GitHub token / backend settings in Cloud Backend.');
      setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      setStaffStatus(link);
    }
  };

  const handleActivateCloudLogin = async (u: AuthUser) => {
    const res = await authService.upsertStaffAuthUserViaServer({
      action: 'confirm',
      email: u.email,
      metadata: {
        fullName: u.name,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        accountType: u.accountType,
        salesAgentId: u.salesAgentId ?? null,
        phone: u.phone
      }
    }).catch(() => ({ ok: false }));
    const ok = res.ok;
    setStaffStatus(ok
      ? `Cloud login activated for ${u.email} — they can now sign in with their password and sync to Supabase.`
      : `Could not activate cloud login for ${u.email} automatically (Express server unreachable?). Set the password via Supabase Dashboard → Authentication → Users, or start the backend and retry.`);
    window.setTimeout(() => setStaffStatus(''), 6000);
    authService.syncUsersFromCloud().then(setStaffUsers);
  };

  const handleRevokeStaff = async (email: string) => {
    if (!await confirmDialog(`Revoke CRM & APK login access for ${email}? Historical bills & stock entries stay safe.`)) {
      return;
    }
    try {
      const { remaining, cloudDeleted, cloudError } = await authService.deleteUserAccount(email);
      setStaffUsers(remaining);
      setStaffStatus(
        cloudDeleted
          ? `Revoked access for ${email} across local & Supabase devices.`
          : `Revoked ${email} locally, but Supabase cloud revoke failed (${cloudError || 'check connection'}). Other online devices may still allow login until synced.`
      );
    } catch (err: any) {
      setStaffStatus(err?.message || 'Could not revoke account.');
    }
  };

  const handleUpdate = (field: keyof typeof agency, val: any) => {
    setIsAgencyDirty(true);
    setAgencyDraft(prev => ({ ...prev, [field]: val }));
    setAgencySavedMsg('');
  };

  const handleSaveAgency = () => {
    setAgency(agencyDraft);
    setIsAgencyDirty(false);
    // Keep the billing saved-bank list in step with the agency bank (additive, deduped).
    if ((agencyDraft.bankAccountNo || '').trim() && (agencyDraft.bankIfsc || '').trim()) {
      addSavedBankAccount({
        accountName: agencyDraft.name || '',
        bankName: agencyDraft.bankName || '',
        accountNo: agencyDraft.bankAccountNo || '',
        ifsc: agencyDraft.bankIfsc || '',
        upiId: agencyDraft.upiId || undefined
      });
    }
    setAgencySavedMsg('Agency profile saved and synced to cloud.');
    setTimeout(() => setAgencySavedMsg(''), 3000);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex justify-between items-center">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            Agency Configuration & Business Profile
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure dealership details, GST registration, bank account, and invoice terms
          </p>
        </div>
        <span className="bg-emerald-50 text-emerald-800 text-xs font-bold px-3 py-1.5 rounded-lg border border-emerald-200">
          Cloud Organization Active
        </span>
      </div>

      {/* Settings module — available to every user; each save syncs to all accounts */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-blue-600" /> CRM Settings (syncs to every account)
          </h4>
          <span className="text-[11px] text-slate-500">Last synced: {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('en-IN') : '—'}</span>
        </div>

        <div>
          <h5 className="font-black text-xs text-slate-800 border-b pb-1.5 mb-3">Billing Style</h5>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-[11px] font-bold text-slate-700">Invoice title
              <input type="text" value={settingsDraft.billing.invoiceTitle} onChange={e => updateBillingSetting('invoiceTitle', e.target.value)} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700">Invoice number prefix
              <input type="text" value={settingsDraft.billing.invoicePrefix} onChange={e => updateBillingSetting('invoicePrefix', e.target.value)} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700">Receipt number prefix
              <input type="text" value={settingsDraft.billing.receiptPrefix} onChange={e => updateBillingSetting('receiptPrefix', e.target.value)} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700">Default GST %
              <input type="number" min={0} max={100} value={settingsDraft.billing.defaultGstRate} onChange={e => updateBillingSetting('defaultGstRate', Number(e.target.value))} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700">Print font scale
              <input type="number" step={0.05} min={0.8} max={1.3} value={settingsDraft.billing.fontScale} onChange={e => updateBillingSetting('fontScale', Number(e.target.value))} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <div className="flex flex-wrap gap-3 items-end pb-2">
              {([
                ['showLogo', 'Logo'], ['showGstin', 'GSTIN'], ['showTerms', 'Terms'],
                ['showSignature', 'Signature'], ['bankDetailsByDefault', 'Bank on new bills'], ['roundOff', 'Round off']
              ] as Array<[keyof CrmSettings['billing'], string]>).map(([field, label]) => (
                <label key={field} className="flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={Boolean(settingsDraft.billing[field])} onChange={e => updateBillingSetting(field, e.target.checked as never)} />
                  {label}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div>
          <h5 className="font-black text-xs text-slate-800 border-b pb-1.5 mb-3">Print Style</h5>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-[11px] font-bold text-slate-700">Paper size
              <select value={settingsDraft.print.paper} onChange={e => updatePrintSetting('paper', e.target.value as CrmSettings['print']['paper'])} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900">
                <option value="A4">A4</option><option value="Letter">Letter</option><option value="80mm">80 mm thermal</option>
              </select>
            </label>
            <label className="text-[11px] font-bold text-slate-700">Font size (pt)
              <input type="number" min={7} max={14} value={settingsDraft.print.fontSize} onChange={e => updatePrintSetting('fontSize', Number(e.target.value))} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700">Margin (mm)
              <input type="number" min={0} max={30} value={settingsDraft.print.marginMm} onChange={e => updatePrintSetting('marginMm', Number(e.target.value))} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700 md:col-span-3">Header on print
              <input type="text" value={settingsDraft.print.headerText} onChange={e => updatePrintSetting('headerText', e.target.value)} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700 md:col-span-3">Footer on print
              <input type="text" value={settingsDraft.print.footerText} onChange={e => updatePrintSetting('footerText', e.target.value)} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700 md:col-span-3">Watermark (blank = none)
              <input type="text" value={settingsDraft.print.watermarkText} onChange={e => updatePrintSetting('watermarkText', e.target.value)} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
          </div>
        </div>

        <div>
          <h5 className="font-black text-xs text-slate-800 border-b pb-1.5 mb-3">App version &amp; announcement (shown to all users)</h5>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-[11px] font-bold text-slate-700">Version
              <input type="text" value={settingsDraft.version} onChange={e => setSettingsDraft(prev => ({ ...prev, version: e.target.value }))} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
            <label className="text-[11px] font-bold text-slate-700 md:col-span-2">What's new
              <input type="text" value={settingsDraft.whatsNew} onChange={e => setSettingsDraft(prev => ({ ...prev, whatsNew: e.target.value }))} className="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900" />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={saveSettingsForEveryone} className="min-h-10 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black cursor-pointer">
            Save &amp; Sync Settings
          </button>
          <button type="button" onClick={() => setSettingsDraft(JSON.parse(JSON.stringify(DEFAULT_CRM_SETTINGS)))} className="min-h-10 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-black cursor-pointer">
            Restore defaults
          </button>
          {settingsSavedMsg && <span className="text-[11px] font-bold text-emerald-700">{settingsSavedMsg}</span>}
        </div>
      </div>

      {/* Master panels — proprietor only */}
      {isBossSession && (
      <>
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 text-xs">
        <h3 className="font-bold text-sm text-slate-900 border-b pb-2">
          Business Identity & Location
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Agency Name:</label>
            <input 
              type="text"
              value={agencyDraft.name}
              onChange={(e) => handleUpdate('name', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Dealership Tagline:</label>
            <input 
              type="text"
              value={agencyDraft.tagline}
              onChange={(e) => handleUpdate('tagline', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 font-semibold"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Contact Phone:</label>
            <input 
              type="text"
              value={agencyDraft.phone}
              onChange={(e) => handleUpdate('phone', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono text-slate-900"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Proprietor Name:</label>
            <input 
              type="text"
              value={agencyDraft.proprietor}
              onChange={(e) => handleUpdate('proprietor', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Registered Godown & Office Address:</label>
            <input 
              type="text"
              value={agencyDraft.address}
              onChange={(e) => handleUpdate('address', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900"
            />
          </div>
        </div>

        <h3 className="font-bold text-sm text-slate-900 border-b pb-2 pt-4">
          Tax & Bank Information
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold text-slate-700 mb-1">GSTIN:</label>
            <input 
              type="text"
              value={agencyDraft.gstin}
              onChange={(e) => handleUpdate('gstin', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono font-bold text-slate-900 uppercase"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">State & Code:</label>
            <input 
              type="text"
              value={`${agencyDraft.state} (${agencyDraft.stateCode})`}
              readOnly
              className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 font-medium text-slate-600"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Bank Name & Branch:</label>
            <input 
              type="text"
              value={agencyDraft.bankName}
              onChange={(e) => handleUpdate('bankName', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Bank Account Number:</label>
            <input 
              type="text"
              value={agencyDraft.bankAccountNo}
              onChange={(e) => handleUpdate('bankAccountNo', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono font-bold text-slate-900"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Bank IFSC Code:</label>
            <input 
              type="text"
              value={agencyDraft.bankIfsc}
              onChange={(e) => handleUpdate('bankIfsc', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono font-bold text-slate-900 uppercase"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">UPI ID for Invoices:</label>
            <input 
              type="text"
              value={agencyDraft.upiId}
              onChange={(e) => handleUpdate('upiId', e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono text-blue-900 font-bold"
            />
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 border-t pt-4">
          <span className="text-[11px] text-slate-500">Changes are saved only when you click Save Profile (one cloud sync).</span>
          <div className="flex items-center gap-2">
            {agencySavedMsg && <span className="text-emerald-700 font-bold">{agencySavedMsg}</span>}
            <button type="button" onClick={handleSaveAgency} className="bg-[#061A48] hover:bg-[#092159] text-white font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer">
              Save Profile
            </button>
          </div>
        </div>
      </div>

      {/* 5-Device Staff Access & Protected Roles Panel (Boss Control) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3">
          <div>
            <h3 className="font-black text-sm text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#061A48]" />
              <span>5-Device Staff Logins &amp; Role Access Control</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Signed in as <strong>{currentUser?.name || agency.proprietor}</strong>. Manage approved Windows PCs &amp; Android Salesman APKs.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => authService.syncUsersFromCloud().then(setStaffUsers)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh List</span>
            </button>
            <button
              type="button"
              onClick={handleCopyOnboardingLink}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#061A48] hover:bg-[#092159] text-white font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-amber-300" />
              <span>{copiedLink ? 'Link Copied!' : 'Copy 1-Click Device Link'}</span>
            </button>
          </div>
        </div>

        {staffStatus && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{staffStatus}</span>
          </div>
        )}

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {staffUsers.map((u) => {
            const isPrimaryBoss = u.email.toLowerCase() === OFFICIAL_BOSS_EMAIL || u.email.toLowerCase() === LEGACY_BOSS_EMAIL;
            return (
              <div key={u.id} className="p-3 bg-slate-50/40 hover:bg-amber-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{u.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-200">
                      {u.accountType}
                    </span>
                    {u.salesAgentId && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                        GPS ID: {u.salesAgentId}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {u.email} • {u.phone} • {u.role}
                  </p>
                </div>

                {isPrimaryBoss ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[10px]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Primary Boss Protected</span>
                  </span>
                ) : (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleActivateCloudLogin(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-[11px] cursor-pointer"
                      title="Create/confirm this person's Supabase Auth login (server endpoint, boss-guarded)"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Activate Cloud Login</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevokeStaff(u.email)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[11px] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revoke Device</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* GST Details / Master Data — saved once, synced to every user & app */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" /> GST Details &amp; Certificate
          </h4>
          <button
            type="button"
            onClick={startNewGstProfile}
            className="min-h-9 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-black cursor-pointer"
          >
            + Manual Entry
          </button>
        </div>
        <p className="text-xs text-slate-500">
          The certificate details are preloaded. Choose a saved profile to auto-fill it, or enter GST details manually.
          Saving pushes the change to every user account, the web app and the installed desktop app automatically.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1 text-[11px]">Select saved GST profile</label>
            <select
              value={selectedGstId}
              onChange={(e) => selectGstProfile(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 outline-none"
            >
              <option value="">{gstProfiles.find(p => p.isDefault)?.label || 'Choose a profile…'}</option>
              {gstProfiles.map(p => (
                <option key={p.id} value={p.id}>{p.label} — {p.gstin || 'no GSTIN'}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 flex items-end gap-2">
            <a
              href={gstDraft.certificateUrl || './gst-certificate.pdf'}
              target="_blank"
              rel="noreferrer"
              className="min-h-9 px-3 py-2 rounded-xl bg-[#061A48] text-white text-[11px] font-black inline-flex items-center"
            >
              View GST Certificate
            </a>
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(gstDraft.isDefault)}
                onChange={(e) => updateGstDraft('isDefault', e.target.checked)}
              />
              Use as default on new bills
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {([
            ['label', 'Profile label'], ['gstin', 'GSTIN'], ['legalName', 'Legal name'],
            ['tradeName', 'Trade name'], ['constitution', 'Constitution'],
            ['addressLine1', 'Address line 1'], ['addressLine2', 'Address line 2'],
            ['city', 'City'], ['district', 'District'], ['state', 'State'],
            ['stateCode', 'State code'], ['pinCode', 'PIN code'],
            ['registrationType', 'Registration type'], ['validityFrom', 'Valid from'],
            ['validityTo', 'Valid to'], ['issueDate', 'Issue date'], ['certificateUrl', 'Certificate URL']
          ] as Array<[keyof GstProfile, string]>).map(([field, label]) => (
            <div key={field}>
              <label className="block font-bold text-slate-700 mb-1 text-[11px]">{label}</label>
              <input
                type="text"
                value={String(gstDraft[field] ?? '')}
                onChange={(e) => updateGstDraft(field, e.target.value)}
                className={`w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none ${field === 'gstin' ? 'font-mono font-bold uppercase' : ''}`}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={saveGstDetails}
            className="min-h-10 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
          >
            Save &amp; Sync GST Details
          </button>
          {selectedGstId && (
            <button
              type="button"
              onClick={() => { deleteGstProfile(selectedGstId); startNewGstProfile(); showToast('GST profile deleted and synced.', 'success'); }}
              className="min-h-10 px-4 py-2.5 rounded-xl bg-white text-rose-600 border border-rose-300 text-xs font-black cursor-pointer"
            >
              Delete selected profile
            </button>
          )}
          <button
            type="button"
            onClick={() => { if (selectedGstId) setDefaultGstProfile(selectedGstId); showToast('Default GST profile updated for all users.', 'success'); }}
            disabled={!selectedGstId}
            className="min-h-10 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-black cursor-pointer disabled:opacity-50"
          >
            Set as default
          </button>
          {gstSavedMsg && <span className="text-[11px] font-bold text-emerald-700">{gstSavedMsg}</span>}
        </div>
      </div>
      </>
      )}

      {!isBossSession && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 text-xs text-blue-900">
          <strong>Master settings</strong> (agency profile, GST details and staff access) can only be changed by the proprietor.
          You can still personalise billing &amp; print styles below — your choices sync to every user.
        </div>
      )}

      {/* Pending Staff Approvals (boss only — instant, realtime) */}
      {isBossSession && (
        <div className="bg-white p-6 rounded-2xl border border-emerald-200 shadow-xs space-y-3">
          <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" /> Pending Staff Approvals
            <span className="text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">{pendingRequests.length} waiting</span>
          </h4>
          <p className="text-xs text-slate-500">
            New signup / password-reset requests appear here instantly with their 6-digit OTP — copy it or send it on
            WhatsApp so the applicant can set their own password. Share the OTP only after verifying the requester.
            Legacy email-link requests (without an OTP) can still be Approved/Rejected here, which provisions a login
            and shows a one-time temporary password.
          </p>
          {approvedTemp && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2">
              <p className="text-xs font-bold text-emerald-800">Account created for {approvedTemp.email}. Temporary password (share securely, only shown now):</p>
              <div className="flex items-center gap-2 bg-slate-900 text-white rounded-xl px-3.5 py-2.5">
                <span className="flex-1 font-mono font-bold text-sm break-all">{approvedTemp.password}</span>
                <button
                  type="button"
                  onClick={async () => { try { await navigator.clipboard.writeText(approvedTemp.password); showToast('Temporary password copied.', 'success'); } catch {} }}
                  className="text-[11px] font-bold bg-white/10 hover:bg-white/20 rounded-lg px-2.5 py-1.5 cursor-pointer shrink-0"
                >
                  Copy
                </button>
              </div>
              {approvedTemp.phone && (
                <a
                  href={`https://wa.me/91${approvedTemp.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(`Namaste ${approvedTemp.name.split(' ')[0] || 'ji'}, Love Thacker Sir has approved your Maa Ashapura CRM access.\n\nSign in with:\nEmail: ${approvedTemp.email}\nTemporary password: ${approvedTemp.password}\n\nPlease change it right after first sign-in (Settings → Change My Password). — Maa Ashapura Enterprise`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 underline"
                >
                  Send on WhatsApp to {approvedTemp.phone}
                </a>
              )}
              <button type="button" onClick={() => setApprovedTemp(null)} className="block text-[11px] font-bold text-slate-500 underline cursor-pointer">Dismiss</button>
            </div>
          )}
          {pendingRequests.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No pending requests right now.</p>
          ) : (
            <div className="space-y-2">
              {pendingRequests.map((r: any) => (
                <div key={r.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                      <span>{`${r.first_name || ''} ${r.last_name || ''}`.trim() || r.email}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${r.kind === 'reset' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'}`}>
                        {r.kind === 'reset' ? 'Password Reset' : 'New Signup'}
                      </span>
                      {r.otp_code && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(String(r.otp_code));
                              showToast(`OTP ${r.otp_code} copied`, 'success');
                            } catch {}
                          }}
                          title="Tap to copy 6-digit OTP"
                          className="px-2 py-0.5 rounded bg-[#061A48] text-amber-300 font-mono text-[10px] font-black tracking-wider cursor-pointer hover:brightness-110"
                        >
                          OTP: {r.otp_code}
                        </button>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{r.email} · {r.phone || '—'} · {r.role_label || r.account_type}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    {r.otp_code && <span className="text-[9px] font-bold text-amber-700 uppercase">Share OTP — do not Approve (it would replace the OTP code)</span>}
                    {r.otp_code && r.phone && (
                      <a
                        href={`https://wa.me/91${String(r.phone).replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(`Namaste ${r.first_name || 'ji'}, your Maa Ashapura CRM verification OTP is ${r.otp_code}. Enter this 6-digit code in the app to complete your ${r.kind === 'reset' ? 'password reset' : 'signup'}.`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-9 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-black inline-flex items-center"
                      >
                        Send OTP (WA)
                      </a>
                    )}
                    {!r.otp_code && (
                      <button
                        type="button"
                        disabled={decidingId === r.id}
                        onClick={() => handleDecideRequest(r, 'approve')}
                        className="min-h-9 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                      >
                        ✓ Approve
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={decidingId === r.id}
                      onClick={() => handleDecideRequest(r, 'reject')}
                      className="min-h-9 px-3.5 py-2 rounded-xl bg-white text-rose-600 border border-rose-300 hover:bg-rose-50 text-[11px] font-black cursor-pointer disabled:opacity-50"
                    >
                      ✗ Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Change My Password (logged-in user, Supabase session) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600" /> Change My Password
        </h4>
        <p className="text-xs text-slate-500">
          Signed in as <strong>{currentUser?.email || '—'}</strong>. Use this after first login with a temporary password.
          For a forgotten password, use Forgot Password on the login screen (Love Thacker approves by email).
        </p>
        <form
          className="flex flex-col sm:flex-row gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const pwInput = form.querySelector<HTMLInputElement>('input[name="newPassword"]');
            const cfInput = form.querySelector<HTMLInputElement>('input[name="confirmNewPassword"]');
            const pw = pwInput?.value || '';
            if (pw.length < 6) { showToast('Password must be at least 6 characters.'); return; }
            if (pw !== (cfInput?.value || '')) { showToast('Passwords do not match.'); return; }
            const client = supabaseRestService.getRealtimeClient();
            if (!client) { showToast('Supabase is not configured on this device — password cannot be changed here.', 'info'); return; }
            const { error } = await client.auth.updateUser({ password: pw }).catch((err: any) => ({ error: err }));
            if (error) {
              showToast(`Password change failed: ${error.message || 'no active cloud session. Sign in again and retry.'}`);
              return;
            }
            form.reset();
            showToast('Password changed successfully.', 'success');
          }}
        >
          <input name="newPassword" type="password" required placeholder="New password (min 6 chars)" className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold outline-none focus:border-blue-500" />
          <input name="confirmNewPassword" type="password" required placeholder="Confirm new password" className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold outline-none focus:border-blue-500" />
          <button type="submit" className="min-h-9 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0">Update Password</button>
        </form>
      </div>

      {/* Data reset cards — proprietor only */}
      {isBossSession && (
      <>
      <div className="bg-amber-50 p-6 rounded-2xl border border-amber-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h4 className="font-bold text-amber-900 text-sm">Reset Client Demo Data</h4>
          <p className="text-xs text-amber-700 mt-0.5">
            Reset all cylinder stocks, invoices, bookings, and receipts to the initial client presentation state.
          </p>
        </div>
        <button
          onClick={async () => {
            if (await confirmDialog('Reset all demo records to initial state?')) {
              resetDemoData();
            }
          }}
          className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs transition-colors shrink-0"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset All Demo Data</span>
        </button>
      </div>

      {/* Factory Reset (Go-Live) */}
      <div className="bg-rose-50 p-6 rounded-2xl border border-rose-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h4 className="font-bold text-rose-900 text-sm">Factory Reset (Go-Live) - Clear All Business Data</h4>
          <p className="text-xs text-rose-700 mt-0.5">
            Clears customers, invoices, bookings, purchases, payments, expenses, sales visits, drive files and logs so the client can start fresh. Keeps agency profile, product catalog, and cloud/backend connection settings.
          </p>
        </div>
        <button
          onClick={async () => {
            if (await confirmDialog('FACTORY RESET: This will clear ALL business data (customers, invoices, bookings, payments, expenses, logs). Continue?')) {
              if (await confirmDialog('Final confirmation: clear all data for go-live now?')) {
                factoryResetAllData();
                showToast('Factory reset complete. The app is ready for fresh live data.', 'success');
              }
            }
          }}
          className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs transition-colors shrink-0"
        >
          <Trash2 className="w-4 h-4" />
          <span>Factory Reset All Data</span>
        </button>
      </div>
      </>
      )}
    </div>
  );
};
