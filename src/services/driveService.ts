import { DriveFileRecord, DriveId, DriveTierConfig, Invoice, TallyMapping } from '../types';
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

export const initialDriveFiles: DriveFileRecord[] = [
  {
    id: 'df-init-001',
    title: 'Invoice MAE/2026-27/00142 - Hotel Krishna Park',
    file_name: 'Invoice_MAE_2026-27_00142.pdf',
    folder_category: 'Invoices',
    drive_id: 'drive_a',
    drive_provider: 'github_drive',
    file_size_kb: 6.4,
    uploaded_by: 'Bharatbhai Patel',
    uploaded_at: '2026-11-26 11:30',
    is_deleted: false,
    entity_type: 'invoice',
    entity_id: 'MAE/2026-27/00142',
    web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/archive/invoices'
  },
  {
    id: 'df-init-002',
    title: 'TallyPrime GOLD GST Sales Vouchers XML (Nov 2026)',
    file_name: 'TallyPrime_GST_Sales_Nov_2026.xml',
    folder_category: 'Tally XML',
    drive_id: 'drive_b',
    drive_provider: 'github_drive',
    file_size_kb: 18.2,
    uploaded_by: 'Accountant Desk',
    uploaded_at: '2026-11-26 17:15',
    is_deleted: false,
    entity_type: 'tally_xml',
    entity_id: 'TALLY-NOV-2026',
    web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/archive/tally'
  },
  {
    id: 'df-init-003',
    title: 'GoGas Dahej Plant Inward Stock Voucher (19kg & 14.2kg)',
    file_name: 'Voucher_STOCK_IN_PLANT_8841.pdf',
    folder_category: 'Stock Vouchers',
    drive_id: 'drive_a',
    drive_provider: 'github_drive',
    file_size_kb: 5.8,
    uploaded_by: 'Godown Manager',
    uploaded_at: '2026-11-25 09:40',
    is_deleted: false,
    entity_type: 'stock_movement',
    entity_id: 'MOV-PLANT-8841',
    web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/database/data'
  },
  {
    id: 'df-init-004',
    title: 'Anjar Highway Delivery Run Sheet #DEL-042',
    file_name: 'Delivery_RunSheet_DEL_042.pdf',
    folder_category: 'Delivery Sheets',
    drive_id: 'drive_c',
    drive_provider: 'github_drive',
    file_size_kb: 6.1,
    uploaded_by: 'Vikrambhai Ahir (Driver)',
    uploaded_at: '2026-11-24 16:20',
    is_deleted: false,
    entity_type: 'delivery',
    entity_id: 'DEL-042',
    web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/database/data'
  },
  {
    id: 'df-init-005',
    title: 'Master LPG Agency Disaster Recovery Vault & Audit Snapshot',
    file_name: 'MaaAshapura_ColdBackup_Master_Vault.json',
    folder_category: 'Backups',
    drive_id: 'drive_d',
    drive_provider: 'github_drive',
    file_size_kb: 24.5,
    uploaded_by: 'System Auto-Backup',
    uploaded_at: '2026-11-26 23:45',
    is_deleted: false,
    entity_type: 'backup',
    entity_id: 'VAULT-COLD-D',
    web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/database/data'
  },
  {
    id: 'df-recycle-demo',
    title: 'Archived Commercial Cylinder Rate Sheet Draft (Q3)',
    file_name: 'Old_Commercial_Rates_Draft_Q3.pdf',
    folder_category: 'Backups',
    drive_id: 'recycle_bin',
    original_drive: 'drive_a',
    drive_provider: 'github_drive',
    file_size_kb: 4.8,
    uploaded_by: 'Bharatbhai Patel',
    uploaded_at: '2026-11-20 14:10',
    is_deleted: true,
    deleted_at: '2026-11-26 18:30',
    entity_type: 'archive',
    entity_id: 'DRAFT-Q3-OLD',
    web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/archive'
  }
];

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

  getChainHierarchy(): DriveChainHierarchy {
    const states = this.getChainStates();
    const configs = this.getDrivesConfig().filter(d => !d.is_recycle_bin);
    const available = configs.filter(d => !states[d.id]?.is_full);
    const primaryDriveId = available[0]?.id || null;

    const chain = configs.map(conf => {
      const isFull = Boolean(states[conf.id]?.is_full);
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
        await fetch(gasUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: recipientEmail, subject, textBody })
        });
        return { sentViaRelay: true, mailtoUrl };
      } catch {
        // fallback to mailto
      }
    }
    return { sentViaRelay: false, mailtoUrl };
  },

  /**
   * Auto-archive an invoice PDF to Active Cascade Drive + GitHub Archive Vault
   */
  async archiveInvoicePdfRecord(invoice: Invoice): Promise<DriveFileRecord | null> {
    const hierarchy = this.getChainHierarchy();
    if (hierarchy.allDrivesFull || !hierarchy.primaryDriveId) {
      return null;
    }

    const { blob, sizeKB, fileName } = lpgPdfGenerator.generateInvoicePdfBlob(invoice);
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

    return {
      id: `df-${Date.now()}`,
      title: `Invoice ${invoice.invoiceNumber} - ${invoice.customerName}`,
      file_name: fileName,
      folder_category: 'Invoices',
      drive_id: hierarchy.primaryDriveId,
      drive_provider: provider,
      file_size_kb: Number(sizeKB) || 6.4,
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
    const stats = {
      drive_a: { count: 0, used_kb: 0, total_gb: 15 },
      drive_b: { count: 0, used_kb: 0, total_gb: 15 },
      drive_c: { count: 0, used_kb: 0, total_gb: 15 },
      drive_d: { count: 0, used_kb: 0, total_gb: 15 },
      recycle_bin: { count: 0, used_kb: 0, total_gb: 15 },
      total_active_used_kb: 0,
      total_active_files: 0,
      total_capacity_gb: 75
    };

    files.forEach(f => {
      const kb = Number(f.file_size_kb) || 6.0;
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
