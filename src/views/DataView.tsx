import React, { useRef, useState } from 'react';
import {
  Upload,
  Download,
  RefreshCw,
  ShieldCheck,
  Clock,
  Database,
  Archive,
  FileText,
  CheckCircle2,
  AlertCircle,
  HardDrive,
  RotateCcw
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { apiClient } from '../services/apiClient';
import { isCloudinaryConfigured, getCloudinaryConfig, fetchMicroJson } from '../services/cloudinaryService';
import { disasterRecovery, MasterVaultPayload, MasterVaultState } from '../utils/disasterRecovery';
import { confirmDialog } from '../utils/toast';

const AUTO_BACKUP_CFG_KEY = 'mae_auto_backup_config';
const AUTO_BACKUP_LAST_KEY = 'mae_auto_backup_last';

interface AutoBackupConfig {
  enabled: boolean;
  hours: number;
}

function loadAutoBackupConfig(): AutoBackupConfig {
  try {
    const raw = localStorage.getItem(AUTO_BACKUP_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AutoBackupConfig;
      return { enabled: Boolean(parsed.enabled), hours: Number(parsed.hours) || 24 };
    }
  } catch {}
  return { enabled: false, hours: 24 };
}

export const DataView: React.FC = () => {
  const {
    agency, customers, products, invoices, bookings, deliveries, movements, receipts, expenses,
    salesTeam, salesVisits, tallyMapping, driveFiles, auditLogs, savedBankAccounts, gstProfiles, crmSettings, purchases,
    syncPushAllToCloud, syncPullFromCloud, restoreFromVault,
    uploadCloudinarySnapshots, runAutoBackupNow, lastSyncedAt, syncStatus
  } = useLPGStore();

  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [autoCfg, setAutoCfg] = useState<AutoBackupConfig>(loadAutoBackupConfig);
  const [lastAuto, setLastAuto] = useState<string>(() => {
    try { return localStorage.getItem(AUTO_BACKUP_LAST_KEY) || ''; } catch { return ''; }
  });
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const backendInfo = apiClient.getConnectionInfo();
  const backendLabel = backendInfo.mode === 'supabase'
    ? 'Supabase Live'
    : backendInfo.mode === 'express'
      ? 'Express API'
      : backendInfo.githubWriteReady
        ? 'GitHub DB Sync ON'
        : 'On this device only';
  const cloudinaryConfigured = isCloudinaryConfigured();
  const cloudName = getCloudinaryConfig().cloudName;

  const totalRecords =
    customers.length + products.length + invoices.length + bookings.length + deliveries.length +
    movements.length + receipts.length + expenses.length + salesTeam.length + salesVisits.length +
    driveFiles.length + auditLogs.length + savedBankAccounts.length + gstProfiles.length + purchases.length;

  const buildVaultState = (): MasterVaultState => ({
    agency, customers, products, invoices, bookings, deliveries, movements, receipts, expenses,
    salesTeam, salesVisits, auditLogs, driveFiles, tallyMapping, savedBankAccounts, gstProfiles, crmSettings, purchases
  });

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setBanner(null);
    try {
      await fn();
    } catch (err: any) {
      setBanner({ ok: false, text: err?.message || 'Operation failed. Please try again.' });
    } finally {
      setBusy(null);
    }
  };

  const handleUploadAll = () => run('upload-all', async () => {
    const res = await syncPushAllToCloud();
    if (res.ok) {
      setBanner({ ok: true, text: `Uploaded to cloud: ${res.synced} collections synced successfully.` });
    } else {
      setBanner({ ok: false, text: res.errors[0] || 'Upload did not complete \u2014 check Cloud Backend settings (GitHub token / Supabase). Data is still safe on this device.' });
    }
  });

  const handleDownloadAll = async () => {
    if (!await confirmDialog('Download from cloud will replace the data on THIS device with the latest cloud data. Continue?')) return;
    void run('download-all', async () => {
      const res = await syncPullFromCloud();
      setBanner(res.ok
        ? { ok: true, text: `Downloaded ${res.updatedCount} collections from ${res.source}.` }
        : { ok: false, text: 'Nothing was downloaded. Check the cloud connection in Cloud Backend settings \u2014 your on-device data is unchanged.' });
    });
  };

  const handleCloudinaryUpload = () => run('cloudinary-upload', async () => {
    if (!cloudinaryConfigured) {
      setBanner({
        ok: false,
        text: 'Cloudinary is not configured yet. Set VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET (see .env.example), then reopen this page.'
      });
      return;
    }
    const res = await uploadCloudinarySnapshots();
    setBanner(res.failed === 0
      ? { ok: true, text: `Uploaded ${res.uploaded} collection snapshots to Cloudinary (maa_ashapura/data/).` }
      : { ok: false, text: `Cloudinary upload finished with errors: ${res.uploaded} ok, ${res.failed} failed. Check the upload preset (Unsigned, raw files allowed).` });
  });

  const handleCloudinaryRestore = async () => {
    if (!await confirmDialog('Restore from Cloudinary snapshots? This replaces on-device data with the latest maa_ashapura/data/ snapshots. A pre-restore snapshot is saved automatically.')) return;
    void run('cloudinary-restore', async () => {
      if (!cloudinaryConfigured) {
        setBanner({ ok: false, text: 'Cloudinary is not configured yet (VITE_CLOUDINARY_CLOUD_NAME / VITE_CLOUDINARY_UPLOAD_PRESET missing).' });
        return;
      }
      const mapping: Array<[string, string]> = [
        ['agency', 'agency'], ['customers', 'customers'], ['products', 'products'], ['invoices', 'invoices'],
        ['bookings', 'bookings'], ['deliveries', 'deliveries'], ['movements', 'movements'], ['receipts', 'receipts'],
        ['expenses', 'expenses'], ['sales_team', 'salesTeam'], ['sales_visits', 'salesVisits'],
        ['tally_mapping', 'tallyMapping'], ['drive_files', 'driveFiles'], ['audit_logs', 'auditLogs'],
        ['saved_bank_accounts', 'savedBankAccounts'],
        ['purchases', 'purchases']
      ];
      const vault: Record<string, unknown> = {};
      for (const [name, key] of mapping) {
        const value = await fetchMicroJson('data', name);
        if (value !== null && value !== undefined) vault[key] = value;
      }
      if (Object.keys(vault).length === 0) {
        setBanner({ ok: false, text: 'No Cloudinary snapshots found under maa_ashapura/data/. Upload snapshots first (button above).' });
        return;
      }
      restoreFromVault(vault as Partial<MasterVaultPayload>);
      setBanner({ ok: true, text: `Restored ${Object.keys(vault).length} collections from Cloudinary snapshots.` });
    });
  };

  const handleAutoBackupNow = () => run('auto-backup-now', async () => {
    const res = await runAutoBackupNow();
    try { setLastAuto(localStorage.getItem(AUTO_BACKUP_LAST_KEY) || ''); } catch {}
    setBanner(res.push.ok
      ? { ok: true, text: `Backup complete: ${res.push.synced} collections pushed to cloud${res.snap.configured ? `, ${res.snap.uploaded} Cloudinary snapshots uploaded` : ''}.` }
      : { ok: false, text: res.push.errors[0] || 'Backup push did not complete \u2014 data remains safe on this device.' });
  });

  const handleSaveAutoBackup = () => {
    try {
      localStorage.setItem(AUTO_BACKUP_CFG_KEY, JSON.stringify(autoCfg));
      setBanner({ ok: true, text: autoCfg.enabled ? `Auto-backup ON \u2014 runs every ${autoCfg.hours} hour(s) while the app is open.` : 'Auto-backup OFF.' });
    } catch {
      setBanner({ ok: false, text: 'Could not save the auto-backup setting on this device.' });
    }
  };

  const handleDownloadVault = () => run('download-vault', async () => {
    const fileName = disasterRecovery.downloadMasterJson(buildVaultState());
    setBanner({ ok: true, text: `Backup vault downloaded: ${fileName}` });
  });

  const handleDownloadZip = () => run('download-zip', async () => {
    const fileName = disasterRecovery.downloadFullZipArchive(buildVaultState());
    setBanner({ ok: true, text: `Full backup archive downloaded: ${fileName}` });
  });

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!await confirmDialog(`Restore data from "${file.name}"? This replaces on-device data (a pre-restore snapshot is saved automatically).`)) return;
    await run('restore-file', async () => {
      const text = await file.text();
      const parsed = JSON.parse(text) as MasterVaultPayload;
      restoreFromVault(parsed);
      setBanner({ ok: true, text: `Restored from ${file.name} (${parsed.invoices?.length || 0} invoices). Tip: use "Upload All to Cloud" to share it with other devices.` });
    });
  };

  const counts: Array<[string, number]> = [
    ['Customers', customers.length],
    ['Products', products.length],
    ['Invoices', invoices.length],
    ['Bookings', bookings.length],
    ['Purchases', purchases.length],
    ['Movements', movements.length],
    ['Receipts', receipts.length],
    ['Expenses', expenses.length],
    ['Salesmen', salesTeam.length],
    ['Sales Visits', salesVisits.length],
    ['Drive Files', driveFiles.length],
    ['Audit Logs', auditLogs.length],
    ['Saved Bank Accounts', savedBankAccounts.length]
  ];

  const actionBtn = 'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 shadow-xs';

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <Database className="w-5 h-5 text-[#061A48]" />
            Data Manager
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload, download, backup and restore all business data — to the cloud backend and Cloudinary micro-files.
          </p>
        </div>
        <span className="bg-[#061A48] text-white text-[11px] font-bold px-3 py-1.5 rounded-lg">
          {backendLabel}
        </span>
      </div>

      {banner && (
        <div className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${banner.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
          {banner.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Status overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] uppercase font-bold text-slate-500">Records on this device</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{totalRecords}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] uppercase font-bold text-slate-500">Cloud backend</p>
          <p className="text-base font-black text-slate-900 mt-1.5">{backendLabel}</p>
          <p className="text-[11px] text-slate-500">Status: {syncStatus}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] uppercase font-bold text-slate-500">Last cloud sync</p>
          <p className="text-sm font-black text-slate-900 mt-1.5">{lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('en-IN') : 'Never on this device'}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] uppercase font-bold text-slate-500">Cloudinary storage</p>
          <p className="text-base font-black mt-1.5 flex items-center gap-1.5">
            <HardDrive className="w-4 h-4 text-amber-600" />
            {cloudinaryConfigured ? cloudName : 'Not configured'}
          </p>
          <p className="text-[11px] text-slate-500">{cloudinaryConfigured ? 'maa_ashapura/ folders ready' : 'Set VITE_CLOUDINARY_* keys'}</p>
        </div>
      </div>

      {/* Record counts */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <h3 className="font-bold text-sm text-slate-900 border-b pb-2 mb-3">Data on this device</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
          {counts.map(([label, count]) => (
            <div key={label} className="flex justify-between bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              <span className="text-slate-600 font-medium">{label}</span>
              <strong className="text-slate-900">{count}</strong>
            </div>
          ))}
        </div>
      </div>

      {/* Cloud sync (both directions) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <h3 className="font-bold text-sm text-slate-900 border-b pb-2 flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-[#061A48]" /> Cloud Sync — Upload &amp; Download
        </h3>
        <p className="text-xs text-slate-500">
          <strong>Upload</strong> pushes everything on this device to the cloud so every PC/phone sees it.
          <strong>Download</strong> replaces this device's data with the latest cloud data. Other devices poll automatically every 10 seconds.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy !== null} onClick={handleUploadAll} className={`${actionBtn} bg-[#061A48] hover:bg-[#092159] text-white`}>
            <Upload className="w-4 h-4" /> {busy === 'upload-all' ? 'Uploading…' : 'Upload All Data to Cloud'}
          </button>
          <button type="button" disabled={busy !== null} onClick={handleDownloadAll} className={`${actionBtn} bg-white hover:bg-slate-50 text-slate-800 border border-slate-300`}>
            <Download className="w-4 h-4" /> {busy === 'download-all' ? 'Downloading…' : 'Download from Cloud'}
          </button>
          <button type="button" disabled={busy !== null} onClick={handleCloudinaryUpload} className={`${actionBtn} bg-amber-600 hover:bg-amber-700 text-white`}>
            <HardDrive className="w-4 h-4" /> {busy === 'cloudinary-upload' ? 'Uploading…' : 'Upload Snapshots to Cloudinary'}
          </button>
          <button type="button" disabled={busy !== null} onClick={handleCloudinaryRestore} className={`${actionBtn} bg-white hover:bg-slate-50 text-slate-800 border border-slate-300`}>
            <RotateCcw className="w-4 h-4" /> {busy === 'cloudinary-restore' ? 'Restoring…' : 'Restore from Cloudinary'}
          </button>
        </div>
      </div>

      {/* Backup files (download / restore) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <h3 className="font-bold text-sm text-slate-900 border-b pb-2 flex items-center gap-2">
          <Archive className="w-4 h-4 text-[#061A48]" /> Backup Files — Download &amp; Restore (vice-versa)
        </h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy !== null} onClick={handleDownloadVault} className={`${actionBtn} bg-emerald-600 hover:bg-emerald-700 text-white`}>
            <FileText className="w-4 h-4" /> Download Backup (JSON Vault)
          </button>
          <button type="button" disabled={busy !== null} onClick={handleDownloadZip} className={`${actionBtn} bg-emerald-700 hover:bg-emerald-800 text-white`}>
            <Archive className="w-4 h-4" /> Download Full Backup (ZIP + CSVs)
          </button>
          <button type="button" disabled={busy !== null} onClick={() => restoreInputRef.current?.click()} className={`${actionBtn} bg-white hover:bg-slate-50 text-slate-800 border border-slate-300`}>
            <Upload className="w-4 h-4" /> Restore from Backup File
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleRestoreFile}
          />
        </div>
        <p className="text-[11px] text-slate-500">
          Keep backup files somewhere safe (pen-drive / email / this project's Backups). To move data to another PC: download here → upload file there → Restore → Upload All to Cloud.
        </p>
      </div>

      {/* Auto backup */}
      <div className="bg-[#061A48] p-5 rounded-2xl shadow-xs space-y-3 text-white">
        <h3 className="font-bold text-sm flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-300" /> Auto Backup
        </h3>
        <p className="text-xs text-blue-100">
          Automatically uploads everything to the cloud backend (and Cloudinary snapshots) at your chosen interval while the app is open — so no entry stays only on one device.
          {lastAuto ? ` Last auto-backup: ${new Date(lastAuto).toLocaleString('en-IN')}.` : ' No auto-backup has run yet on this device.'}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={autoCfg.enabled}
              onChange={(e) => setAutoCfg(prev => ({ ...prev, enabled: e.target.checked }))}
              className="w-4 h-4 accent-amber-400"
            />
            Enable auto-backup
          </label>
          <div>
            <label className="block text-[10px] font-bold text-blue-200 mb-1">REPEAT EVERY</label>
            <select
              value={autoCfg.hours}
              onChange={(e) => setAutoCfg(prev => ({ ...prev, hours: Number(e.target.value) }))}
              className="px-3 py-2 rounded-xl bg-white text-slate-900 text-xs font-bold outline-none"
            >
              <option value={1}>1 hour</option>
              <option value={6}>6 hours</option>
              <option value={12}>12 hours</option>
              <option value={24}>24 hours</option>
            </select>
          </div>
          <button type="button" onClick={handleSaveAutoBackup} className={`${actionBtn} bg-amber-500 hover:bg-amber-600 text-white`}>
            <ShieldCheck className="w-4 h-4" /> Save Auto-Backup Setting
          </button>
          <button type="button" disabled={busy !== null} onClick={handleAutoBackupNow} className={`${actionBtn} bg-white/10 hover:bg-white/20 text-white border border-white/30`}>
            <RefreshCw className="w-4 h-4" /> {busy === 'auto-backup-now' ? 'Backing up…' : 'Run Backup Now'}
          </button>
        </div>
      </div>
    </div>
  );
};
