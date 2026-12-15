import { todayLocalISO } from '../utils/dateUtils';
import { getEmailGatewayConfig } from '../services/emailGatewayService';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  HardDrive,
  Folder,
  FileText,
  Download,
  Trash2,
  RotateCcw,
  PlusCircle,
  ShieldCheck,
  Database,
  AlertTriangle,
  ExternalLink,
  Search,
  UploadCloud,
  FileArchive,
  Mail,
  CheckCircle2,
  GitBranch,
  Lock,
  Unlock,
  Server,
  Eye,
  Pencil,
  X,
  Settings
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { driveService } from '../services/driveService';
import { googleDriveService } from '../services/googleDriveService';
import { disasterRecovery, MasterVaultPayload } from '../utils/disasterRecovery';
import { DriveFileRecord, DriveId } from '../types';
import { lpgPdfGenerator } from '../utils/lpgPdfGenerator';
import { confirmDialog } from '../utils/toast';

interface CloudDriveViewProps {
  onOpenBackendModal: () => void;
}

export const CloudDriveView: React.FC<CloudDriveViewProps> = ({ onOpenBackendModal }) => {
  const {
    agency,
    customers,
    products,
    invoices,
    bookings,
    deliveries,
    movements,
    receipts,
    expenses,
    salesTeam,
    salesVisits,
    tallyMapping,
    savedBankAccounts,
    purchases,
    driveFiles,
    auditLogs,
    addDriveFile,
    addDriveFilesBatch,
    updateDriveFile,
    moveDriveFile,
    deleteDriveFile,
    restoreDriveFile,
    emptyRecycleBin,
    restoreFromVault
  } = useLPGStore();

  const [selectedDrive, setSelectedDrive] = useState<'all' | DriveId>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [chainHierarchy, setChainHierarchy] = useState(() => driveService.getChainHierarchy());
  const [gasUrl, setGasUrlState] = useState(() => driveService.getGasEmailUrl() || getEmailGatewayConfig().gasUrl);
  const [gClientId, setGClientId] = useState(() => googleDriveService.getClientId());
  const [gConnected, setGConnected] = useState(() => googleDriveService.isConnected());
  const [gFolderId, setGFolderId] = useState(() => googleDriveService.getFolderId());
  const [gBusy, setGBusy] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string>('');
  const [showAddDocModal, setShowAddDocModal] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocCategory, setNewDocCategory] = useState('Invoices');
  const [viewingFile, setViewingFile] = useState<DriveFileRecord | null>(null);
  const [editingFile, setEditingFile] = useState<DriveFileRecord | null>(null);
  const [editFileTitle, setEditFileTitle] = useState('');
  const [editFileCategory, setEditFileCategory] = useState('Invoices');
  const [editFileDriveId, setEditFileDriveId] = useState<DriveId>('drive_a');
  const [showDriveConfigModal, setShowDriveConfigModal] = useState(false);
  const [drivesConfig, setDrivesConfig] = useState(() => driveService.getDrivesConfig());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onGDriveChange = () => {
      setGConnected(googleDriveService.isConnected());
      setGFolderId(googleDriveService.getFolderId());
    };
    window.addEventListener('mae:gdrive-status-changed', onGDriveChange);
    return () => window.removeEventListener('mae:gdrive-status-changed', onGDriveChange);
  }, []);

  const openEditDriveFile = (f: DriveFileRecord) => {
    setEditingFile(f);
    setEditFileTitle(f.title);
    setEditFileCategory(f.folder_category);
    setEditFileDriveId(f.drive_id);
  };

  const handleSaveEditDriveFile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFile || !editFileTitle.trim()) return;
    updateDriveFile(editingFile.id, {
      title: editFileTitle.trim(),
      folder_category: editFileCategory,
      drive_id: editFileDriveId,
    });
    setEditingFile(null);
  };

  const closeDriveConfigModal = () => {
    setDrivesConfig(driveService.getDrivesConfig());
    setShowDriveConfigModal(false);
  };

  const handleSaveDriveConfigs = (e: React.FormEvent) => {
    e.preventDefault();
    driveService.saveDrivesConfig(drivesConfig);
    setChainHierarchy(driveService.getChainHierarchy(driveFiles));
    setShowDriveConfigModal(false);
    setBannerMsg('Updated 5-Drive Cloud Configuration (75 GB Tier Emails & Folder Mapping).');
  };

  const stats = useMemo(() => driveService.computeStats(driveFiles), [driveFiles]);

  const activeFiles = useMemo(
    () => driveFiles.filter(f => !f.is_deleted && f.drive_id !== 'recycle_bin'),
    [driveFiles]
  );

  const recycleFiles = useMemo(
    () => driveFiles.filter(f => f.is_deleted || f.drive_id === 'recycle_bin'),
    [driveFiles]
  );

  const displayedFiles = useMemo(() => {
    let list: DriveFileRecord[] = [];
    if (selectedDrive === 'recycle_bin') {
      list = recycleFiles;
    } else if (selectedDrive === 'all') {
      list = activeFiles;
    } else {
      list = activeFiles.filter(f => (f.drive_id || 'drive_a') === selectedDrive);
    }

    if (categoryFilter !== 'ALL') {
      list = list.filter(f => (f.folder_category || '').toLowerCase() === categoryFilter.toLowerCase());
    }

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter(
        f =>
          (f.file_name || '').toLowerCase().includes(q) ||
          (f.title || '').toLowerCase().includes(q) ||
          (f.folder_category || '').toLowerCase().includes(q)
      );
    }

    return list;
  }, [selectedDrive, categoryFilter, searchTerm, activeFiles, recycleFiles]);

  const handleToggleDriveFull = (driveId: string, currentlyFull: boolean) => {
    const updated = driveService.setDriveFullState(driveId, !currentlyFull);
    setChainHierarchy(updated);
    if (updated.allDrivesFull) {
      setBannerMsg('CRITICAL ALARM: All 4 Cloud Drives (60 GB) are marked FULL! Use Disaster Recovery Backup or unlock a tier.');
    } else {
      setBannerMsg(`Failover Active: New invoices & PDFs now route automatically to ${updated.primaryDriveId?.toUpperCase()}`);
    }
  };

  const handleResetChain = () => {
    const updated = driveService.resetDriveChain();
    setChainHierarchy(updated);
    setBannerMsg('Drive Failover Chain reset: Drive A is Primary Active again.');
  };

  const handleSendAlarm = async () => {
    const res = await driveService.sendStorageAlarmEmail(agency.email, agency.name);
    if (res.sentViaRelay) {
      setBannerMsg(`Storage Exhaustion Alarm dispatched automatically via Google Apps Script to ${agency.email}!`);
    } else {
      window.open(res.mailtoUrl, '_blank');
      setBannerMsg(`Opened Gmail / Mail client alarm draft for ${agency.email}.`);
    }
  };

  const handleBatchArchiveInvoices = async () => {
    const hierarchy = driveService.getChainHierarchy(driveFiles);
    setChainHierarchy(hierarchy);
    if (hierarchy.allDrivesFull || !hierarchy.primaryDriveId) {
      setBannerMsg('CRITICAL ALARM: All 4 Active Cloud Drives are marked FULL. Unlock a drive tier before auto-archiving.');
      return;
    }
    const added: DriveFileRecord[] = [];
    for (const inv of invoices) {
      const alreadyArchived = driveFiles.some(df => df.entity_id === inv.invoiceNumber && !df.is_deleted) ||
        added.some(df => df.entity_id === inv.invoiceNumber);
      if (!alreadyArchived) {
        const rec = await driveService.archiveInvoicePdfRecord(inv, agency);
        if (rec) {
          added.push(rec);
        }
      }
    }
    if (added.length > 0) {
      addDriveFilesBatch(added);
    }
    setBannerMsg(
      added.length > 0
        ? `Archived ${added.length} invoice PDF(s) into ${hierarchy.primaryDriveId.toUpperCase()}!`
        : 'All existing GST invoices are already safely archived in Cloud Drives.'
    );
  };

  const handleManualAddDocument = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocTitle.trim()) return;
    const hierarchy = driveService.getChainHierarchy(driveFiles);
    setChainHierarchy(hierarchy);
    if (hierarchy.allDrivesFull || !hierarchy.primaryDriveId) {
      setBannerMsg('CRITICAL ALARM: All 4 Active Cloud Drives are marked FULL. Unlock a drive tier before adding records.');
      return;
    }
    const cleanName = `${newDocTitle.trim().replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`;
    addDriveFile({
      id: `df-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: newDocTitle.trim(),
      file_name: cleanName,
      folder_category: newDocCategory,
      drive_id: hierarchy.primaryDriveId,
      drive_provider: 'github_drive',
      file_size_kb: 7.2,
      uploaded_by: agency.proprietor || 'Love Thacker',
      uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
      is_deleted: false,
      web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/archive'
    });
    setNewDocTitle('');
    setShowAddDocModal(false);
    setBannerMsg(`Saved ${cleanName} to ${hierarchy.primaryDriveId.toUpperCase()}.`);
  };

  const handleDownloadJsonVault = () => {
    const file = disasterRecovery.downloadMasterJson({
      agency,
      customers,
      products,
      invoices,
      bookings,
      deliveries,
      movements,
      receipts,
      expenses,
      salesTeam,
      salesVisits,
      auditLogs,
      driveFiles,
      tallyMapping,
      savedBankAccounts,
      purchases
    });
    setBannerMsg(`Downloaded Master JSON Vault: ${file}`);
  };

  const handleDownloadZipVault = () => {
    const file = disasterRecovery.downloadFullZipArchive({
      agency,
      customers,
      products,
      invoices,
      bookings,
      deliveries,
      movements,
      receipts,
      expenses,
      salesTeam,
      salesVisits,
      auditLogs,
      driveFiles,
      tallyMapping,
      savedBankAccounts,
      purchases
    });
    setBannerMsg(`Downloaded Complete ZIP Disaster Recovery Archive (All CSVs + JSON): ${file}`);
  };

  /* ---------- Real Google Drive (OAuth) ---------- */
  const handleSaveGoogleClientId = () => {
    googleDriveService.setClientId(gClientId);
    setGConnected(false);
    setBannerMsg('Google Drive Client ID saved. Now click "Connect Google Drive" and sign in with the agency Google account.');
  };

  const handleConnectGoogleDrive = async () => {
    setGBusy(true);
    try {
      googleDriveService.setClientId(gClientId);
      const token = await googleDriveService.requestAccessToken(true);
      const folderId = await googleDriveService.ensureFolder(token);
      setGConnected(true);
      setGFolderId(folderId);
      setBannerMsg(`Google Drive connected! Folder "${googleDriveService.getFolderName()}" is ready in your Google Drive.`);
    } catch (e) {
      setBannerMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setGBusy(false);
    }
  };

  const handleUploadBackupToGoogleDrive = async () => {
    setGBusy(true);
    try {
      const payload = disasterRecovery.compileVault({
        agency,
        customers,
        products,
        invoices,
        bookings,
        deliveries,
        movements,
        receipts,
        expenses,
        salesTeam,
        salesVisits,
        auditLogs,
        driveFiles,
        tallyMapping,
        savedBankAccounts,
        purchases
      });
      const res = await googleDriveService.uploadBackupJson(payload);
      if (res.ok) {
        setGConnected(true);
        setGFolderId(googleDriveService.getFolderId());
        const hierarchy = driveService.getChainHierarchy(driveFiles);
        if (res.fileId && !hierarchy.allDrivesFull && hierarchy.primaryDriveId) {
          addDriveFile({
            id: `df-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: `Google Drive Backup (${todayLocalISO()})`,
            file_name: res.fileName || 'MaaAshapura_Backup.json',
            folder_category: 'Backups',
            drive_id: hierarchy.primaryDriveId,
            drive_provider: 'google_drive',
            file_size_kb: Math.max(1, Math.round(JSON.stringify(payload).length / 102.4) / 10),
            uploaded_by: agency.proprietor || 'Love Thacker',
            uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
            is_deleted: false,
            entity_type: 'backup',
            entity_id: res.fileId,
            web_view_link: res.webViewLink
          });
        }
        setBannerMsg(`Full backup uploaded to Google Drive: ${res.fileName}${res.webViewLink ? ` — ${res.webViewLink}` : ''}`);
      } else {
        setBannerMsg(res.error || 'Google Drive backup upload failed.');
      }
    } catch (e) {
      setBannerMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setGBusy(false);
    }
  };

  const handleDisconnectGoogleDrive = () => {
    googleDriveService.disconnect();
    setGConnected(false);
    setGFolderId('');
    setBannerMsg('Google Drive disconnected from this browser session. Your files in Google Drive are untouched.');
  };

  const handleRestoreUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!await confirmDialog(`Restore entire CRM database from "${file.name}"? This will replace current invoices, stock, and customer balances on this device.`)) {
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      setBannerMsg(`Could not read "${file.name}". Please ensure it is a valid JSON backup file.`);
      e.target.value = '';
    };
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as MasterVaultPayload;
        restoreFromVault(parsed);
        setBannerMsg(`System Restored from ${file.name} (${parsed.invoices?.length || 0} invoices loaded)!`);
      } catch (err) {
        setBannerMsg(err instanceof Error && err.message
          ? err.message
          : 'Invalid backup JSON file. Please select a valid MaaAshapura_LPG_Vault_*.json file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadDriveFile = (f: DriveFileRecord) => {
    if (f.entity_type === 'invoice' && f.entity_id) {
      const inv = invoices.find(i => i.invoiceNumber === f.entity_id);
      if (inv) {
        lpgPdfGenerator.downloadInvoicePdf(inv, agency);
        return;
      }
    }
    if (f.web_view_link) {
      window.open(f.web_view_link, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#04102E] via-[#061A48] to-[#58121B] text-white p-5 sm:p-6 rounded-2xl shadow-lg border border-amber-400/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-orange-400" />
            <h2 className="text-lg sm:text-xl font-black tracking-tight">
              Multi-Drive Cloud Storage &amp; GitHub Database Vault
            </h2>
          </div>
          <p className="text-xs text-slate-300 max-w-2xl">
            5-Tier Cascade Failover Architecture (4x 15 GB Active Google Drives + 15 GB Recycle Bin + GitHub Repo Vault). Auto-saves every GST Invoice PDF (&lt;10 KB) and Tally XML export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            onClick={() => {
              setDrivesConfig(driveService.getDrivesConfig());
              setShowDriveConfigModal(true);
            }}
            className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-3.5 py-2 rounded-xl font-bold border border-white/20 transition cursor-pointer"
          >
            <Settings className="w-4 h-4 text-amber-300" />
            <span>5-Drive Accounts Config</span>
          </button>

          <button
            onClick={onOpenBackendModal}
            className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-3.5 py-2 rounded-xl font-bold border border-white/20 transition cursor-pointer"
          >
            <GitBranch className="w-4 h-4 text-emerald-400" />
            <span>Configure GitHub DB / Supabase</span>
          </button>

          <button
            onClick={handleBatchArchiveInvoices}
            className="flex items-center gap-1.5 bg-orange-600 hover:bg-orange-500 text-white px-3.5 py-2 rounded-xl font-bold shadow-md transition cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Auto-Archive All Invoice PDFs</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMsg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
          <button onClick={() => setBannerMsg('')} className="text-blue-500 hover:text-blue-800 font-bold cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Google Drive — real cloud storage (OAuth) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-emerald-600" />
              Google Drive Storage
              <span
                className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                  gConnected
                    ? 'bg-emerald-100 text-emerald-800'
                    : googleDriveService.isConfigured()
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {gConnected ? 'Connected' : googleDriveService.isConfigured() ? 'Client ID Saved' : 'Not Connected'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-1 max-w-2xl">
              Real Google Drive backup for this agency. One-time setup: create a Google Cloud project → enable
              Drive API → create OAuth Web Client ID with this site as authorized origin → paste it below →
              Connect. Backups and invoice PDFs are uploaded to the folder{' '}
              <strong className="text-slate-700">“{googleDriveService.getFolderName()}”</strong> in the agency Google account.
              Until connected, data safely uses the GitHub DB + local drives.
            </p>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-2.5">
          <input
            type="text"
            value={gClientId}
            onChange={e => setGClientId(e.target.value)}
            placeholder="Google OAuth Client ID (e.g. 123456789012-abcdefghijklmnopqrstuvwxyz123456.apps.googleusercontent.com)"
            className="flex-1 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveGoogleClientId}
              className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Save Client ID
            </button>
            <button
              type="button"
              disabled={gBusy}
              onClick={handleConnectGoogleDrive}
              className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {gBusy ? 'Connecting…' : 'Connect Google Drive'}
            </button>
            <button
              type="button"
              disabled={gBusy}
              onClick={handleUploadBackupToGoogleDrive}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Backup Full Data to Google Drive</span>
            </button>
            {gConnected && (
              <button
                type="button"
                onClick={handleDisconnectGoogleDrive}
                className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>

        {gFolderId && (
          <p className="text-[11px] text-slate-500 font-mono">
            Google Drive folder ID: <span className="text-slate-700 font-semibold">{gFolderId}</span>
          </p>
        )}
      </div>

      {/* Critical All-Drives-Full Alarm */}
      {chainHierarchy.allDrivesFull && (
        <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <p className="font-black text-sm text-rose-950">CRITICAL STORAGE EXHAUSTION ALARM</p>
              <p>All 4 sequential cloud drives (A -&gt; B -&gt; C -&gt; D) are marked Full. Download a Disaster Recovery ZIP or unlock a tier.</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs">
            <button
              onClick={handleSendAlarm}
              className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-2 rounded-xl font-bold cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              <span>Send Gmail Alarm</span>
            </button>
            <button
              onClick={handleResetChain}
              className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-rose-300 px-3.5 py-2 rounded-xl font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Unlock All Drives</span>
            </button>
          </div>
        </div>
      )}

      {/* 5-Drive Cascade Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {chainHierarchy.chain.map(drive => {
          const dStats = stats[drive.id as keyof typeof stats] as { count: number; used_kb: number; total_gb: number };
          const isSelected = selectedDrive === drive.id;
          return (
            <div
              key={drive.id}
              onClick={() => setSelectedDrive(drive.id)}
              className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between space-y-3 ${
                isSelected
                  ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                  : 'bg-white border-slate-200 hover:border-blue-300 shadow-xs'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 mb-2">
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                      drive.is_full
                        ? 'bg-rose-100 text-rose-800'
                        : drive.is_primary
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {drive.roleBadge}
                  </span>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      handleToggleDriveFull(drive.id, drive.is_full);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    title={drive.is_full ? 'Unlock Drive Tier' : 'Simulate Drive Full (Test Auto-Failover)'}
                  >
                    {drive.is_full ? <Lock className="w-3.5 h-3.5 text-rose-600" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="font-extrabold text-slate-900 text-sm">{drive.name}</p>
                <p className="text-[11px] text-slate-500 truncate">{drive.email}</p>
              </div>

              <div className="pt-2 border-t border-slate-200/80 flex justify-between items-end text-xs">
                <div>
                  <p className="text-[10px] text-slate-400 font-bold uppercase">Archived Files</p>
                  <p className="font-black text-slate-900">{dStats?.count || 0} Files</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-slate-400 font-bold uppercase">Used / Quota</p>
                  <p className="font-mono font-bold text-blue-900">
                    {(dStats?.used_kb || 0).toFixed(1)} KB / {drive.total_gb} GB
                  </p>
                </div>
              </div>
            </div>
          );
        })}

        {/* Drive E: Recycle Bin Card */}
        <div
          onClick={() => setSelectedDrive('recycle_bin')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between space-y-3 ${
            selectedDrive === 'recycle_bin'
              ? 'bg-rose-50/70 border-rose-500 ring-2 ring-rose-500/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-rose-300 shadow-xs'
          }`}
        >
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 uppercase">
                RECYCLE VAULT
              </span>
              <Trash2 className="w-4 h-4 text-rose-500" />
            </div>
            <p className="font-extrabold text-slate-900 text-sm">Drive E (Recycle Bin)</p>
            <p className="text-[11px] text-slate-500">Soft-deleted document recovery</p>
          </div>

          <div className="pt-2 border-t border-slate-200/80 flex justify-between items-end text-xs">
            <div>
              <p className="text-[10px] text-slate-400 font-bold uppercase">Trashed</p>
              <p className="font-black text-rose-700">{stats.recycle_bin.count} Files</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-slate-400 font-bold uppercase">Used / Quota</p>
              <p className="font-mono font-bold text-slate-700">
                {(stats.recycle_bin.used_kb || 0).toFixed(1)} KB / {stats.recycle_bin.total_gb} GB
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Disaster Recovery & Google Apps Script Relay Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Disaster Recovery Card */}
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Total Disaster Recovery &amp; Offline Database Vault</span>
              </h3>
              <p className="text-xs text-slate-500">
                Export complete agency CRM database ({invoices.length} invoices, {customers.length} customers, {products.length} stock SKUs) as Master JSON or full multi-CSV ZIP archive.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs pt-1">
            <button
              onClick={handleDownloadZipVault}
              className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2.5 rounded-xl font-bold shadow-xs cursor-pointer"
            >
              <FileArchive className="w-4 h-4 text-orange-400" />
              <span>Download Full ZIP Backup (CSVs + JSON)</span>
            </button>

            <button
              onClick={handleDownloadJsonVault}
              className="flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 px-4 py-2.5 rounded-xl font-bold cursor-pointer"
            >
              <Database className="w-4 h-4" />
              <span>Download Master JSON Vault</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleRestoreUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-4 py-2.5 rounded-xl font-bold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Restore from JSON Vault</span>
            </button>
          </div>
        </div>

        {/* Free Gmail Apps Script Relay Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2.5 text-xs">
          <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
            <Mail className="w-4 h-4 text-orange-600" />
            <span>Free Gmail Alarm Relay</span>
          </h3>
          <p className="text-[11px] text-slate-500">
            Paste your deployed <code className="bg-slate-100 px-1 rounded">cloud/email/google-apps-script-otp.gs</code> Web App URL for 100 free alerts/day.
          </p>
          <input
            type="url"
            value={gasUrl}
            onChange={e => {
              setGasUrlState(e.target.value);
              driveService.setGasEmailUrl(e.target.value);
            }}
            placeholder="https://script.google.com/macros/s/.../exec"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-[11px] outline-none focus:border-blue-500"
          />
          <button
            onClick={handleSendAlarm}
            className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl border border-slate-300 cursor-pointer"
          >
            Test Storage Alert Email
          </button>
        </div>
      </div>

      {/* File Browser & Filter Controls */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSelectedDrive('all')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                selectedDrive === 'all' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Active ({activeFiles.length})
            </button>
            {['ALL', 'Invoices', 'Customer Records', 'Tally XML', 'Stock Vouchers', 'Delivery Sheets', 'Backups'].map(cat => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  categoryFilter === cat ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat === 'ALL' ? 'All Folders' : cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 w-52">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Search file..."
                className="bg-transparent outline-none w-full text-slate-800"
              />
            </div>

            {selectedDrive === 'recycle_bin' && recycleFiles.length > 0 && (
              <button
                onClick={async () => {
                  if (await confirmDialog(`Permanently purge all ${recycleFiles.length} file(s) from Drive E (Recycle Bin)? This cannot be undone.`)) {
                    emptyRecycleBin();
                  }
                }}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl cursor-pointer"
              >
                Empty Recycle Bin
              </button>
            )}

            <button
              onClick={() => setShowAddDocModal(true)}
              className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Add Record</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="py-3 px-4">Document / File Name</th>
                <th className="py-3 px-4">Folder</th>
                <th className="py-3 px-4">Storage Tier</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4 text-right">Size</th>
                <th className="py-3 px-4">Uploaded</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedFiles.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No documents found in this drive or folder.
                  </td>
                </tr>
              ) : (
                displayedFiles.map(file => (
                  <tr key={file.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-lg bg-blue-50 text-blue-700">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-900">{file.title}</p>
                          <p className="text-[11px] font-mono text-slate-500">{file.file_name}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        <Folder className="w-3 h-3 text-amber-600" />
                        {file.folder_category}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-700">
                      {(file.drive_id || '').toUpperCase()}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {file.drive_provider}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-600">
                      {Number(file.file_size_kb).toFixed(1)} KB
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      <p>{file.uploaded_at}</p>
                      <p className="text-[10px]">{file.uploaded_by}</p>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!(file.is_deleted || file.drive_id === 'recycle_bin') ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setViewingFile(file)}
                              className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 cursor-pointer"
                              title="View / Preview File Metadata & Link"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditDriveFile(file)}
                              className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer"
                              title="Edit Document Title & Category"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadDriveFile(file)}
                              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              title="Download File"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            {file.web_view_link && (
                              <a
                                href={file.web_view_link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                                title="Open in GitHub / Drive"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            )}
                            <button
                              onClick={() => moveDriveFile(file.id, file.drive_id === 'drive_a' ? 'drive_b' : 'drive_a')}
                              className="p-1.5 rounded-lg text-purple-700 hover:bg-purple-50 cursor-pointer"
                              title="Migrate between Drive A & Drive B"
                            >
                              <Server className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => deleteDriveFile(file.id, false)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Move to Drive E Recycle Bin"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => restoreDriveFile(file.id)}
                              className="px-2.5 py-1 bg-emerald-50 text-emerald-700 font-bold rounded-lg border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                            >
                              Restore
                            </button>
                            <button
                              onClick={async () => {
                                if (await confirmDialog(`Permanently delete "${file.file_name}"? This cannot be undone.`)) {
                                  deleteDriveFile(file.id, true);
                                }
                              }}
                              className="px-2.5 py-1 bg-rose-50 text-rose-700 font-bold rounded-lg border border-rose-200 hover:bg-rose-100 cursor-pointer"
                            >
                              Purge
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Log Stream */}
      {auditLogs.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
          <h3 className="font-extrabold text-slate-900 text-sm">Recent Cloud Sync &amp; Activity Audit Trail</h3>
          <div className="space-y-2 max-h-48 overflow-y-auto text-xs">
            {auditLogs.slice(0, 10).map(log => (
              <div key={log.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="font-bold text-blue-900">[{log.module}]</span>{' '}
                  <span className="font-semibold text-slate-900">{log.item_title}</span>
                  <span className="text-slate-600"> — {log.details}</span>
                </div>
                <span className="text-[10px] font-mono text-slate-400 shrink-0 ml-2">
                  {new Date(log.created_at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Upload Metadata Modal */}
      {showAddDocModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleManualAddDocument} className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl text-xs">
            <h3 className="font-extrabold text-base text-slate-900">Archive Document to Cloud Drive</h3>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Document Title:</label>
              <input
                type="text"
                required
                value={newDocTitle}
                onChange={e => setNewDocTitle(e.target.value)}
                placeholder="e.g. GoGas PESO Explosive License Renewal 2026"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Folder Category:</label>
              <select
                value={newDocCategory}
                onChange={e => setNewDocCategory(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
              >
                <option value="Invoices">Invoices</option>
                <option value="Tally XML">Tally XML</option>
                <option value="Stock Vouchers">Stock Vouchers</option>
                <option value="Delivery Sheets">Delivery Sheets</option>
                <option value="Backups">Backups &amp; Licenses</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddDocModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold cursor-pointer"
              >
                Save to {chainHierarchy.primaryDriveId?.toUpperCase() || 'Drive A'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preview Drive File Metadata Modal */}
      {viewingFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">{viewingFile.title}</h3>
                <p className="text-[11px] font-mono text-amber-300">{viewingFile.file_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingFile(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Folder Category:</span>
                  <span className="font-bold text-slate-900">{viewingFile.folder_category}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Storage Drive:</span>
                  <span className="font-mono font-bold text-blue-900">{(viewingFile.drive_id || '').toUpperCase()} ({viewingFile.drive_provider})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">File Size:</span>
                  <span className="font-mono font-bold text-slate-800">{Number(viewingFile.file_size_kb).toFixed(1)} KB</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Uploaded By / On:</span>
                  <span className="font-semibold text-slate-800">{viewingFile.uploaded_by} • {viewingFile.uploaded_at}</span>
                </div>
                {viewingFile.entity_id && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Linked Record:</span>
                    <span className="font-mono font-bold text-emerald-700">{viewingFile.entity_type || 'Doc'} #{viewingFile.entity_id}</span>
                  </div>
                )}
              </div>
              {viewingFile.web_view_link && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
                  <p className="font-bold text-blue-900 mb-1">Cloud Storage URL</p>
                  <a
                    href={viewingFile.web_view_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 underline break-all font-mono text-[11px]"
                  >
                    {viewingFile.web_view_link}
                  </a>
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleDownloadDriveFile(viewingFile)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                Download File
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewingFile;
                  setViewingFile(null);
                  openEditDriveFile(target);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
              >
                Edit Details
              </button>
              <button
                type="button"
                onClick={() => setViewingFile(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Drive File Modal */}
      {editingFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditDriveFile} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-sm font-black">Edit Document Metadata</h3>
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Document Display Title *</label>
                <input
                  type="text"
                  required
                  value={editFileTitle}
                  onChange={e => setEditFileTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Folder Category</label>
                <select
                  value={editFileCategory}
                  onChange={e => setEditFileCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                >
                  <option value="Invoices">Invoices</option>
                  <option value="Tally XML">Tally XML</option>
                  <option value="Stock Vouchers">Stock Vouchers</option>
                  <option value="Delivery Sheets">Delivery Sheets</option>
                  <option value="Backups">Backups &amp; Licenses</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Storage Drive Tier</label>
                <select
                  value={editFileDriveId}
                  onChange={e => setEditFileDriveId(e.target.value as DriveId)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                >
                  <option value="drive_a">Drive A (Primary 15GB)</option>
                  <option value="drive_b">Drive B (Secondary 15GB)</option>
                  <option value="drive_c">Drive C (Extended Archive 15GB)</option>
                  <option value="drive_d">Drive D (Cold Backup 15GB)</option>
                </select>
              </div>
              <p className="text-[11px] font-mono text-slate-500">Filename: {editingFile.file_name}</p>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer"
              >
                Save Metadata
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5-Drive Accounts & Folder Configuration Modal */}
      {showDriveConfigModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveDriveConfigs} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">5-Drive Cloud Storage Config (75 GB Architecture)</h3>
                <p className="text-[11px] text-amber-300">Drive A → B → C → D Cascade Failover + Drive E Recycle Vault</p>
              </div>
              <button
                type="button"
                onClick={closeDriveConfigModal}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
              {drivesConfig.map((d, idx) => (
                <div key={d.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
                  <div>
                    <p className="font-black text-slate-900">{d.name}</p>
                    <p className="text-[10px] text-slate-500">{d.total_gb} GB Quota</p>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Google / Cloud Email</label>
                    <input
                      type="email"
                      value={d.email}
                      onChange={e => {
                        const next = [...drivesConfig];
                        next[idx] = { ...d, email: e.target.value };
                        setDrivesConfig(next);
                      }}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Folder ID</label>
                    <input
                      type="text"
                      value={d.folder_id}
                      onChange={e => {
                        const next = [...drivesConfig];
                        next[idx] = { ...d, folder_id: e.target.value };
                        setDrivesConfig(next);
                      }}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-[11px]"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={closeDriveConfigModal}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer"
              >
                Save 5-Drive Settings
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
