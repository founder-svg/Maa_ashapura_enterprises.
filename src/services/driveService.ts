import { AgencyProfile, DriveFileRecord, DriveId, DriveTierConfig, Invoice, TallyMapping } from '../types';
import { lpgPdfGenerator } from '../utils/lpgPdfGenerator';
import { githubDbService } from './githubDbService';
import { googleDriveService } from './googleDriveService';

const DRIVE_CONFIG_KEY = 'mae_multi_drives_config';
const DRIVE_CHAIN_STATE_KEY = 'mae_drive_chain_states';
const GAS_EMAIL_URL_KEY = 'mae_gas_email_url';

export const DEFAULT_MULTI_DRIVES: DriveTierConfig[] = [
  {
    id: 'drive_a',
    name: 'Drive A (Primary)',
    label: 'Primary Active Storage (Invoices & Bills)',
    total_gb: 15,
    email: 'maaashapura.drive.a@gmail.com',
    folder_id: 'GDRIVE_MAE_A_PRIMARY_15GB',
    color: 'blue',
    is_recycle_bin: false
  },
  {
    id: 'drive_b',
    name: 'Drive B (Secondary)',
    label: 'Secondary Failover Cloud Storage',
    total_gb: 15,
    email: 'maaashapura.drive.b@gmail.com',
    folder_id: 'GDRIVE_MAE_B_SECONDARY_15GB',
    color: 'emerald',
    is_recycle_bin: false
  },
  {
    id: 'drive_c',
    name: 'Drive C (Archive)',
    label: 'Extended Tally & GST Archive Storage',
    total_gb: 15,
    email: 'maaashapura.drive.c@gmail.com',
    folder_id: 'GDRIVE_MAE_C_ARCHIVE_15GB',
    color: 'purple',
    is_recycle_bin: false
  },
  {
    id: 'drive_d',
    name: 'Drive D (Cold Backup)',
    label: 'Disaster Recovery & Cold Vault',
    total_gb: 15,
    email: 'maaashapura.drive.d@gmail.com',
    folder_id: 'GDRIVE_MAE_D_BACKUP_15GB',
    color: 'amber',
    is_recycle_bin: false
  },
  {
    id: 'recycle_bin',
    name: 'Drive E (Recycle Bin)',
    label: 'Trash & Soft-Deleted Recovery Vault',
    total_gb: 15,
    email: 'maaashapura.recycle.e@gmail.com',
    folder_id: 'GDRIVE_MAE_E_RECYCLE_15GB',
    color: 'rose',
    is_recycle_bin: true
  }
];

export const initialDriveFiles: DriveFileRecord[] = []; // Clean go-live: no demo files

export type DriveChainStates = Record<string, { is_full: boolean }>;

export interface DriveChainHierarchy {
  chain: Array<DriveTierConfig & { is_full: boolean; is_primary: boolean; roleBadge: string; roleLabel: string }>;
  primaryDriveId: DriveId | null;
  allDrivesFull: boolean;
  availableCount: number;
}

export const driveService = {
  getDrivesConfig(): DriveTierConfig[] {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(DRIVE_CONFIG_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length >= 5) return parsed;
        }
      } catch {}
    }
    return DEFAULT_MULTI_DRIVES;
  },

  saveDrivesConfig(drives: DriveTierConfig[]): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(DRIVE_CONFIG_KEY, JSON.stringify(drives));
    }
  },

  getChainStates(): DriveChainStates {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(DRIVE_CHAIN_STATE_KEY);
        if (saved) return JSON.parse(saved);
      } catch {}
    }
    return {
      drive_a: { is_full: false },
      drive_b: { is_full: false },
      drive_c: { is_full: false },
      drive_d: { is_full: false }
    };
  },

  setDriveFullState(driveId: string, isFull: boolean): DriveChainHierarchy {
    const states = this.getChainStates();
    states[driveId] = { is_full: isFull };
    if (typeof window !== 'undefined') {
      localStorage.setItem(DRIVE_CHAIN_STATE_KEY, JSON.stringify(states));
    }
    const hierarchy = this.getChainHierarchy();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mae-drive-chain-updated', { detail: hierarchy }));
      if (hierarchy.allDrivesFull) {
        window.dispatchEvent(new CustomEvent('mae-storage-alarm', { detail: hierarchy }));
      }
    }
    return hierarchy;
  },

  resetDriveChain(): DriveChainHierarchy {
    if (typeof window !== 'undefined') {
      localStorage.removeItem(DRIVE_CHAIN_STATE_KEY);
    }
    const hierarchy = this.getChainHierarchy();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mae-drive-chain-updated', { detail: hierarchy }));
    }
    return hierarchy;
  },

  getChainHierarchy(files?: DriveFileRecord[]): DriveChainHierarchy {
    const states = this.getChainStates();
    const configs = this.getDrivesConfig().filter(d => !d.is_recycle_bin);
    const usedKbByDrive: Record<string, number> = {};
    if (Array.isArray(files)) {
      files.forEach(f => {
        if (!f.is_deleted && f.drive_id && f.drive_id !== 'recycle_bin') {
          const kb = Number(f.file_size_kb);
          usedKbByDrive[f.drive_id] = (usedKbByDrive[f.drive_id] || 0) + (Number.isFinite(kb) ? kb : 0);
        }
      });
    }
    const isDriveFull = (conf: DriveTierConfig) => {
      const limitKb = (Number(conf.total_gb) || 0) * 1024 * 1024;
      const overQuota = Array.isArray(files) && limitKb > 0 && (usedKbByDrive[conf.id] || 0) >= limitKb;
      return Boolean(states[conf.id]?.is_full) || overQuota;
    };
    const available = configs.filter(d => !isDriveFull(d));
    const primaryDriveId = available[0]?.id || null;

    const chain = configs.map(conf => {
      const isFull = isDriveFull(conf);
      const availIdx = available.findIndex(a => a.id === conf.id);
      let roleBadge = 'STANDBY';
      let roleLabel = 'Standby Cloud Drive';
      if (isFull) {
        roleBadge = 'FULL (LOCKED)';
        roleLabel = 'Full — Auto-Rerouted Next Tier';
      } else if (availIdx === 0) {
        roleBadge = 'PRIMARY ACTIVE';
        roleLabel = 'Active Save Target (Live Invoices & PDFs)';
      } else if (availIdx === 1) {
        roleBadge = 'SECONDARY FAILOVER';
        roleLabel = 'Next Automatic Failover Drive';
      } else if (availIdx === 2) {
        roleBadge = 'EXTENDED ARCHIVE';
        roleLabel = 'Tally XML & Audit Archive';
      } else if (availIdx === 3) {
        roleBadge = 'COLD BACKUP';
        roleLabel = 'Deep Recovery Backup';
      }

      return {
        ...conf,
        is_full: isFull,
        is_primary: conf.id === primaryDriveId,
        roleBadge,
        roleLabel
      };
    });

    return {
      chain,
      primaryDriveId,
      allDrivesFull: available.length === 0,
      availableCount: available.length
    };
  },

  getGasEmailUrl(): string {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(GAS_EMAIL_URL_KEY) || '';
  },

  setGasEmailUrl(url: string): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(GAS_EMAIL_URL_KEY, url.trim());
    }
  },

  async sendStorageAlarmEmail(recipientEmail: string, agencyName: string): Promise<{ sentViaRelay: boolean; mailtoUrl: string }> {
    const subject = `[CRITICAL STORAGE ALARM] All 4 Cloud Drives Full - ${agencyName}`;
    const textBody = `CRITICAL ALERT: All 4 Cloud Storage Tiers (Drive A, B, C, D - 60 GB) are marked FULL in ${agencyName} CRM.\n\nPlease download a Disaster Recovery ZIP Vault and unlock or expand drive storage.`;
    const mailtoUrl = `mailto:${recipientEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textBody)}`;
    const gasUrl = this.getGasEmailUrl();

    if (gasUrl) {
      try {
        // Include the relay shared secret when configured (the Apps Script
        // relay now requires it — see cloud/email/google-apps-script-otp.gs).
        let relaySecret = '';
        try {
          const cfg = JSON.parse(localStorage.getItem('mae_email_gateway_config_v1') || '{}');
          relaySecret = typeof cfg?.relaySecret === 'string' ? cfg.relaySecret : '';
        } catch {}
        const res = await fetch(gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'storage_alarm', secret: relaySecret || undefined, to: recipientEmail, subject, textBody })
        });
        if (!res.ok) return { sentViaRelay: false, mailtoUrl };
        const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        return { sentViaRelay: Boolean(data?.ok), mailtoUrl };
      } catch {
        // fallback to mailto
      }
    }
    return { sentViaRelay: false, mailtoUrl };
  },

  /**
   * Auto-archive an invoice PDF to Active Cascade Drive + GitHub Archive Vault
   */
  async archiveInvoicePdfRecord(invoice: Invoice, agency?: AgencyProfile): Promise<DriveFileRecord | null> {
    const hierarchy = this.getChainHierarchy();
    if (hierarchy.allDrivesFull || !hierarchy.primaryDriveId) {
      return null;
    }

    const { blob, sizeKB, fileName } = lpgPdfGenerator.generateInvoicePdfBlob(invoice, agency);
    let webLink = `https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/archive/invoices`;
    let commitSha: string | undefined;
    let provider: DriveFileRecord['drive_provider'] = 'local_drive';

    // Preferred: real Google Drive (when the owner has connected it)
    if (googleDriveService.isConfigured() && googleDriveService.isConnected()) {
      const gdRes = await googleDriveService.uploadFile(fileName, blob, 'application/pdf');
      if (gdRes.ok) {
        provider = 'google_drive';
        webLink = gdRes.webViewLink || webLink;
        commitSha = gdRes.fileId;
      }
    }

    if (provider !== 'google_drive' && githubDbService.isWriteEnabled()) {
      const ghRes = await githubDbService.archiveBlobToGitHub(
        `archive/invoices/${fileName}`,
        blob,
        `Archive Invoice PDF ${invoice.invoiceNumber} (${sizeKB} KB)`
      );
      if (ghRes.ok) {
        provider = 'github_drive';
        webLink = ghRes.webUrl || webLink;
        commitSha = ghRes.commitSha;
      }
    }

    const numericSize = Number(sizeKB);
    return {
      id: `df-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `Invoice ${invoice.invoiceNumber} - ${invoice.customerName}`,
      file_name: fileName,
      folder_category: 'Invoices',
      drive_id: hierarchy.primaryDriveId,
      drive_provider: provider,
      file_size_kb: Number.isFinite(numericSize) ? numericSize : 6.4,
      uploaded_by: invoice.createdBy || 'Billing Desk',
      uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
      is_deleted: false,
      entity_type: 'invoice',
      entity_id: invoice.invoiceNumber,
      web_view_link: webLink,
      github_commit_sha: commitSha
    };
  },

  computeStats(files: DriveFileRecord[]) {
    const cfg = this.getDrivesConfig();
    const quotaById = (id: DriveId): number => cfg.find(d => d.id === id)?.total_gb ?? 15;
    const stats = {
      drive_a: { count: 0, used_kb: 0, total_gb: quotaById('drive_a') },
      drive_b: { count: 0, used_kb: 0, total_gb: quotaById('drive_b') },
      drive_c: { count: 0, used_kb: 0, total_gb: quotaById('drive_c') },
      drive_d: { count: 0, used_kb: 0, total_gb: quotaById('drive_d') },
      recycle_bin: { count: 0, used_kb: 0, total_gb: quotaById('recycle_bin') },
      total_active_used_kb: 0,
      total_active_files: 0,
      total_capacity_gb: cfg.reduce((sum, d) => sum + (Number(d.total_gb) || 0), 0) || 75
    };

    files.forEach(f => {
      const parsedKb = Number(f.file_size_kb);
      const kb = Number.isFinite(parsedKb) ? parsedKb : 0;
      if (f.is_deleted || f.drive_id === 'recycle_bin') {
        stats.recycle_bin.count += 1;
        stats.recycle_bin.used_kb += kb;
      } else {
        const key = (f.drive_id || 'drive_a') as keyof typeof stats;
        if (stats[key] && typeof stats[key] === 'object' && 'count' in stats[key]) {
          (stats[key] as { count: number; used_kb: number }).count += 1;
          (stats[key] as { count: number; used_kb: number }).used_kb += kb;
        }
        stats.total_active_used_kb += kb;
        stats.total_active_files += 1;
      }
    });

    return stats;
  }
};
