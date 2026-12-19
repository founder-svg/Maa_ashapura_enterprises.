import { todayLocalISO } from './dateUtils';
import {
  AgencyProfile,
  AuditLogEntry,
  Booking,
  CrmSettings,
  Customer,
  Delivery,
  DriveFileRecord,
  Expense,
  GstProfile,
  InventoryMovement,
  Invoice,
  PaymentReceipt,
  Product,
  PurchaseBill,
  SalesAgentLocation,
  SalesVisitOrder,
  SavedBankAccount,
  TallyMapping
} from '../types';

export interface MasterVaultPayload {
  meta: {
    crm: string;
    version: string;
    backup_type: string;
    created_at: string;
    agency_name: string;
    total_records_count: number;
    checksum: string;
    checksum_algo?: string;
  };
  agency: AgencyProfile;
  customers: Customer[];
  products: Product[];
  invoices: Invoice[];
  bookings: Booking[];
  deliveries: Delivery[];
  movements: InventoryMovement[];
  receipts: PaymentReceipt[];
  expenses: Expense[];
  salesTeam?: SalesAgentLocation[];
  salesVisits?: SalesVisitOrder[];
  auditLogs?: AuditLogEntry[];
  driveFiles: DriveFileRecord[];
  tallyMapping: TallyMapping;
  savedBankAccounts?: SavedBankAccount[];
  gstProfiles?: GstProfile[];
  crmSettings?: CrmSettings;
  purchases?: PurchaseBill[];
}

export type MasterVaultState = Omit<MasterVaultPayload, 'meta'>;

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function convertToCSV(items: any[] = []): string {
  if (!items || items.length === 0) return 'No records\n';
  const headerSet = new Set<string>();
  items.forEach(item => {
    if (item && typeof item === 'object') {
      Object.keys(item).forEach(k => headerSet.add(k));
    }
  });
  const headers = Array.from(headerSet);
  if (headers.length === 0) return 'No records\n';
  const rows = [headers.join(',')];
  items.forEach(item => {
    const vals = headers.map(h => {
      const v = item[h];
      if (v === null || v === undefined) return '""';
      let str = typeof v === 'object' ? JSON.stringify(v) : String(v);
      // CSV formula injection guard: a cell starting with =, +, -, @ or a
      // tab/CR would execute as a formula in Excel/Sheets despite quoting
      // (e.g. a crafted customer name). Prefix it with an apostrophe.
      if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
      return `"${str.replace(/"/g, '""')}"`;
    });
    rows.push(vals.join(','));
  });
  return rows.join('\r\n');
}

/**
 * Payload-only checksum (algo "payload-hash-v2"). The previous version
 * embedded Date.now() in the checksum, so it could never be recomputed or
 * verified on restore. Legacy vaults have no checksum_algo field and are
 * accepted with shape validation only (see verify in useLPGStore).
 */
function generateChecksum(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `MAE-${Math.abs(hash).toString(16).toUpperCase()}`;
}

export const VAULT_CHECKSUM_ALGO = 'payload-hash-v2';

/** Recompute the checksum for a vault payload. Returns null when unverifiable (legacy format). */
export function verifyVaultChecksum(vault: unknown): boolean | null {
  if (!vault || typeof vault !== 'object') return false;
  const v = vault as MasterVaultPayload;
  if (!v.meta || v.meta.checksum_algo !== VAULT_CHECKSUM_ALGO) return null; // legacy: timestamped checksum
  const { meta, ...state } = v;
  return generateChecksum(JSON.stringify(state)) === meta.checksum;
}

/**
 * Pure TypeScript zero-dependency ZIP archive builder (Store method 0)
 * Produces a valid standard .zip file with all CSVs + JSON vault!
 */
function buildZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  // Precompute CRC32 table
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }

  const crc32 = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  files.forEach(file => {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  });

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, endRecord] as BlobPart[], { type: 'application/zip' });
}

export const disasterRecovery = {
  compileVault(state: MasterVaultState): MasterVaultPayload {
    const count =
      state.customers.length +
      state.products.length +
      state.invoices.length +
      state.bookings.length +
      state.deliveries.length +
      state.movements.length +
      state.receipts.length +
      state.expenses.length +
      (state.salesTeam?.length || 0) +
      (state.salesVisits?.length || 0) +
      (state.auditLogs?.length || 0) +
      (state.savedBankAccounts?.length || 0) +
      (state.purchases?.length || 0) +
      state.driveFiles.length;

    const rawBody = JSON.stringify(state);
    return {
      meta: {
        crm: 'Maa Ashapura Enterprise LPG Agency SaaS CRM',
        version: '2.0.0',
        backup_type: 'FULL_DISASTER_RECOVERY_VAULT',
        created_at: new Date().toISOString(),
        agency_name: state.agency.name,
        total_records_count: count,
        checksum: generateChecksum(rawBody),
        checksum_algo: VAULT_CHECKSUM_ALGO
      },
      ...state
    };
  },

  downloadMasterJson(state: MasterVaultState): string {
    const vault = this.compileVault(state);
    const today = todayLocalISO();
    const fileName = `MaaAshapura_LPG_Vault_${today}.json`;
    const blob = new Blob([JSON.stringify(vault, null, 2)], { type: 'application/json' });
    downloadBlob(blob, fileName);
    return fileName;
  },

  downloadFullZipArchive(state: MasterVaultState): string {
    const vault = this.compileVault(state);
    const today = todayLocalISO();
    const fileName = `MaaAshapura_Disaster_Recovery_${today}.zip`;

    const files = [
      { name: 'MASTER_DATABASE_VAULT.json', content: JSON.stringify(vault, null, 2) },
      { name: 'csv/customers.csv', content: convertToCSV(state.customers) },
      { name: 'csv/products_stock.csv', content: convertToCSV(state.products) },
      { name: 'csv/gst_invoices.csv', content: convertToCSV(state.invoices) },
      { name: 'csv/bookings.csv', content: convertToCSV(state.bookings) },
      { name: 'csv/deliveries.csv', content: convertToCSV(state.deliveries) },
      { name: 'csv/cylinder_movements.csv', content: convertToCSV(state.movements) },
      { name: 'csv/payment_receipts.csv', content: convertToCSV(state.receipts) },
      { name: 'csv/expenses.csv', content: convertToCSV(state.expenses) },
      { name: 'csv/sales_team.csv', content: convertToCSV(state.salesTeam || []) },
      { name: 'csv/sales_visits.csv', content: convertToCSV(state.salesVisits || []) },
      { name: 'csv/audit_logs.csv', content: convertToCSV(state.auditLogs || []) },
      { name: 'csv/cloud_drive_files.csv', content: convertToCSV(state.driveFiles) },
      { name: 'csv/saved_bank_accounts.csv', content: convertToCSV(state.savedBankAccounts || []) },
      { name: 'csv/purchases.csv', content: convertToCSV(state.purchases || []) },
      {
        name: 'README_RESTORE.txt',
        content: `MAA ASHAPURA ENTERPRISE - DISASTER RECOVERY VAULT\nCreated: ${vault.meta.created_at}\nChecksum: ${vault.meta.checksum}\nTotal Records: ${vault.meta.total_records_count}\n\nTo restore: Open Cloud Drives & Vault -> Upload MASTER_DATABASE_VAULT.json.`
      }
    ];

    const zipBlob = buildZipBlob(files);
    downloadBlob(zipBlob, fileName);
    return fileName;
  }
};
