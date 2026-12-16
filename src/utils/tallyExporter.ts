import * as XLSX from 'xlsx';
import { Invoice, TallyMapping } from '../types';

export const defaultTallyMapping: TallyMapping = {
  salesLedger: 'LPG Sales Account',
  cgstLedger: 'CGST Payable (Output)',
  sgstLedger: 'SGST Payable (Output)',
  igstLedger: 'IGST Payable (Output)',
  cashLedger: 'Cash In Hand',
  bankLedger: 'HDFC Bank A/c',
  partyLedgerPrefix: 'Sundry Debtors',
  roundOffLedger: 'Round Off A/c',
  purchaseLedger: 'LPG Purchase Account'
};

/* Defensive helpers: old/localStorage invoices can be missing fields. */
const txt = (value: unknown, fallback = ''): string => {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
};

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const fix2 = (value: unknown): string => num(value).toFixed(2);

const esc = (value: unknown, fallback = ''): string =>
  txt(value, fallback)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const csvCell = (value: unknown): string => {
  let s = txt(value);
  // CSV formula injection guard (see disasterRecovery.convertToCSV).
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

/**
 * Parse an invoice date into Tally's yyyymmdd format.
 * Handles ISO dates (2026-04-01), ISO datetimes (2026-04-01T10:30:00) and
 * dd-mm-yyyy. Throws on genuinely unparsable input instead of silently
 * posting the voucher to a fabricated date (previously 2026-04-01).
 */
export function formatTallyDate(dStr: unknown): string {
  const s = txt(dStr).trim();
  // Tally itself emits YYYYMMDD — accept it on re-import/round-trip.
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return `${compact[1]}${compact[2]}${compact[3]}`;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}${iso[2]}${iso[3]}`;
  const dmy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmy) return `${dmy[3]}${dmy[2]}${dmy[1]}`;
  const dmySlash = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmySlash) return `${dmySlash[3]}${dmySlash[2]}${dmySlash[1]}`;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }
  throw new Error(`Cannot export to Tally: unrecognized invoice date "${s}". Fix the invoice date and retry.`);
}

/**
 * Generate standard TallyPrime / Tally ERP 9 compatible XML string for Sales Vouchers
 */
export function generateTallyXML(
  invoices: Invoice[],
  mapping: TallyMapping = defaultTallyMapping,
  companyName = 'Maa Ashapura Enterprise'
): string {

  const safeMapping = {
    salesLedger: txt(mapping.salesLedger, defaultTallyMapping.salesLedger),
    cgstLedger: txt(mapping.cgstLedger, defaultTallyMapping.cgstLedger),
    sgstLedger: txt(mapping.sgstLedger, defaultTallyMapping.sgstLedger),
    igstLedger: txt(mapping.igstLedger, defaultTallyMapping.igstLedger),
    cashLedger: txt(mapping.cashLedger, defaultTallyMapping.cashLedger),
    bankLedger: txt(mapping.bankLedger, defaultTallyMapping.bankLedger),
    partyLedgerPrefix: txt(mapping.partyLedgerPrefix, '').trim(),
    roundOffLedger: txt(mapping.roundOffLedger, defaultTallyMapping.roundOffLedger),
  };

  const vouchersXML = (invoices || []).map((inv) => {
    const tallyDate = formatTallyDate(inv.date);
    const partyName = txt(inv.customerName, 'Sundry Customer');
    const isCredit = inv.paymentMode === 'Credit';
    const creditPartyLedger =
      safeMapping.partyLedgerPrefix && !partyName.startsWith(safeMapping.partyLedgerPrefix)
        ? `${safeMapping.partyLedgerPrefix} - ${partyName}`
        : partyName;
    const primaryPartyLedger = isCredit
      ? creditPartyLedger
      : inv.paymentMode === 'Cash'
        ? safeMapping.cashLedger
        : safeMapping.bankLedger;

    const items = Array.isArray(inv.items) ? inv.items : [];
    const inventoryEntriesXML = items
      .map(
        (item) => `
        <ALLINVENTORYENTRIES.LIST>
          <STOCKITEMNAME>${esc(item.productName, 'LPG Cylinder')}</STOCKITEMNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <RATE>${fix2(item.rate)}/Nos</RATE>
          <AMOUNT>${fix2(item.taxableAmount)}</AMOUNT>
          <ACTUALQTY>${num(item.quantity)} Nos</ACTUALQTY>
          <BILLEDQTY>${num(item.quantity)} Nos</BILLEDQTY>
          <ACCOUNTINGALLOCATIONS.LIST>
            <LEDGERNAME>${esc(safeMapping.salesLedger)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${fix2(item.taxableAmount)}</AMOUNT>
          </ACCOUNTINGALLOCATIONS.LIST>
        </ALLINVENTORYENTRIES.LIST>`,
      )
      .join('');

    /*
     * Voucher balance: the party ledger is debited grandTotal, while GST and
     * roundOff are credited as their own ledger entries. The sales ledger must
     * therefore be credited exactly once for the taxable amount. That credit
     * already happens item-by-item via ACCOUNTINGALLOCATIONS in each inventory
     * entry, so no standalone sales-credit is emitted below — adding one would
     * double-post taxableTotal (credits would exceed debits by taxableTotal).
     */
    const isCreditNote = inv.type === 'Credit Note';
    const vchType = isCreditNote ? 'Credit Note' : 'Sales';
    return `
      <VOUCHER VCHTYPE="${vchType}" ACTION="Create" OBJVIEW="Invoice Voucher View">
        <DATE>${tallyDate}</DATE>
        <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>
        <VOUCHERNUMBER>${esc(inv.invoiceNumber, txt(inv.id))}</VOUCHERNUMBER>
        <REFERENCE>${esc(inv.invoiceNumber, txt(inv.id))}</REFERENCE>
        <PARTYLEDGERNAME>${esc(primaryPartyLedger)}</PARTYLEDGERNAME>
        <BASICBUYERNAME>${esc(partyName)}</BASICBUYERNAME>
        <BASICBASEPARTYNAME>${esc(partyName)}</BASICBASEPARTYNAME>
        <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>
        <PLACEOFSUPPLY>${esc(inv.placeOfSupply, '24-Gujarat')}</PLACEOFSUPPLY>

        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${esc(primaryPartyLedger)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
          <AMOUNT>-${fix2(inv.grandTotal)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>

        ${num(inv.cgstTotal) > 0 ? `
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${esc(safeMapping.cgstLedger)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <AMOUNT>${fix2(inv.cgstTotal)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>` : ''}

        ${num(inv.sgstTotal) > 0 ? `
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${esc(safeMapping.sgstLedger)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <AMOUNT>${fix2(inv.sgstTotal)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>` : ''}

        ${num(inv.igstTotal) > 0 ? `
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${esc(safeMapping.igstLedger)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <AMOUNT>${fix2(inv.igstTotal)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>` : ''}

        ${num(inv.roundOff) !== 0 ? `
        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${esc(safeMapping.roundOffLedger)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>${num(inv.roundOff) > 0 ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
          <AMOUNT>${num(inv.roundOff) < 0 ? '-' : ''}${Math.abs(num(inv.roundOff)).toFixed(2)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>` : ''}

        ${inventoryEntriesXML}
      </VOUCHER>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${esc(txt(companyName, 'Maa Ashapura Enterprise'))}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          ${vouchersXML}
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * Generate CSV formatted for direct Excel or Tally importer tool
 */
export function generateTallyCSV(invoices: Invoice[]): string {
  const headers = [
    'Voucher No',
    'Voucher Date',
    'Party Name',
    'Party GSTIN',
    'Place Of Supply',
    'Item Name',
    'HSN Code',
    'Qty',
    'Unit Rate',
    'Discount',
    'Taxable Amount',
    'GST Rate (%)',
    'CGST',
    'SGST',
    'IGST',
    'Round Off',
    'Grand Total',
    'Payment Mode',
    'Status'
  ];

  const rows: string[] = [];

  (invoices || []).forEach((inv) => {
    const items = Array.isArray(inv.items) && inv.items.length > 0
      ? inv.items
      : [{ productName: 'LPG Cylinder', hsnCode: '27111900', quantity: 0, rate: 0, discount: 0, taxableAmount: num(inv.taxableTotal), gstRate: 0, cgstAmount: num(inv.cgstTotal), sgstAmount: num(inv.sgstTotal), igstAmount: num(inv.igstTotal) } as unknown as Invoice['items'][number]];

    items.forEach((item, idx) => {
      rows.push([
        csvCell(inv.invoiceNumber),
        csvCell(inv.date),
        csvCell(inv.customerName),
        csvCell(inv.customerGstin || 'URP'),
        csvCell(inv.placeOfSupply),
        csvCell(item.productName),
        csvCell(item.hsnCode || '27111900'),
        num(item.quantity),
        fix2(item.rate),
        fix2(item.discount),
        fix2(item.taxableAmount),
        num(item.gstRate),
        fix2(item.cgstAmount),
        fix2(item.sgstAmount),
        fix2(item.igstAmount),
        idx === 0 ? fix2(inv.roundOff) : '0.00',
        idx === 0 ? fix2(inv.grandTotal) : '0.00',
        csvCell(inv.paymentMode),
        csvCell(inv.status)
      ].join(','));
    });
  });

  return [headers.join(','), ...rows].join('\r\n');
}

/* ---------------- Professional Tally Excel (.xlsx) Export ---------------- */

const EXCEL_NUM_FMT = '#,##0.00';
const EXCEL_DATE_FMT = 'dd-mm-yyyy';

const EXCEL_HEADER_STYLE = {
  fill: { patternType: 'solid', fgColor: { rgb: 'FF1E3A8A' } },
  font: { bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {
    top: { style: 'thin', color: { rgb: 'FF000000' } },
    bottom: { style: 'thin', color: { rgb: 'FF000000' } },
    left: { style: 'thin', color: { rgb: 'FF000000' } },
    right: { style: 'thin', color: { rgb: 'FF000000' } },
  },
};

const EXCEL_THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'FF000000' } },
  bottom: { style: 'thin', color: { rgb: 'FF000000' } },
  left: { style: 'thin', color: { rgb: 'FF000000' } },
  right: { style: 'thin', color: { rgb: 'FF000000' } },
};

const setCell = (ws: XLSX.WorkSheet, addr: string): XLSX.CellObject | undefined => {
  const cell = ws[addr];
  return cell;
};

const styleTitleCell = (ws: XLSX.WorkSheet, addr: string, bold = true, fontSize = 12, bg = '1E3A8A') => {
  const cell = setCell(ws, addr);
  if (!cell) return;
  cell.s = {
    ...EXCEL_HEADER_STYLE,
    fill: { patternType: 'solid', fgColor: { rgb: bg } },
    font: { bold, sz: fontSize, color: { rgb: 'FFFFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: EXCEL_THIN_BORDER,
  };
};

const styleHeaderRow = (ws: XLSX.WorkSheet, rowIdx: number, colCount: number) => {
  for (let c = 0; c < colCount; c++) {
    const cell = setCell(ws, XLSX.utils.encode_cell({ r: rowIdx, c }));
    if (cell) cell.s = { ...EXCEL_HEADER_STYLE };
  }
};

const styleDataRow = (
  ws: XLSX.WorkSheet,
  rowIdx: number,
  colCount: number,
  isHeader: boolean,
  moneyCols: number[] = [],
  dateCols: number[] = [],
) => {
  for (let c = 0; c < colCount; c++) {
    const cell = setCell(ws, XLSX.utils.encode_cell({ r: rowIdx, c }));
    if (!cell) continue;
    const style: Record<string, unknown> = { border: EXCEL_THIN_BORDER };
    if (isHeader) {
      style.fill = EXCEL_HEADER_STYLE.fill;
      style.font = EXCEL_HEADER_STYLE.font;
      style.alignment = EXCEL_HEADER_STYLE.alignment;
    } else if (moneyCols.includes(c)) {
      style.alignment = { horizontal: 'right', vertical: 'center' };
      cell.z = EXCEL_NUM_FMT;
    } else if (dateCols.includes(c)) {
      /* Dates are stored as TEXT (dd-mm-yyyy) so Excel never shows ###. */
      style.alignment = { horizontal: 'center', vertical: 'center' };
    } else {
      style.alignment = { horizontal: 'left', vertical: 'center' };
    }
    cell.s = style;
  }
};

/** Format an ISO date (yyyy-mm-dd) as display text (dd-mm-yyyy) for Excel cells. */
const excelDateText = (dStr: unknown): string => {
  const s = txt(dStr);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${d.getFullYear()}`;
  }
  return s;
};

/**
 * Generate a professional Tally Excel workbook (.xlsx) with:
 *  - "Tally Summary" sheet (GST totals for the selected range)
 *  - "Tally Vouchers" sheet (detailed voucher + item wise rows with borders)
 */
export function generateTallyExcel(
  invoices: Invoice[],
  mapping: TallyMapping = defaultTallyMapping,
  rangeLabel = 'All Time',
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const list = invoices || [];

  const totals = list.reduce(
    (acc, i) => ({
      taxable: acc.taxable + (Number(i.taxableTotal) || 0),
      cgst: acc.cgst + (Number(i.cgstTotal) || 0),
      sgst: acc.sgst + (Number(i.sgstTotal) || 0),
      igst: acc.igst + (Number(i.igstTotal) || 0),
      roundOff: acc.roundOff + (Number(i.roundOff) || 0),
      grand: acc.grand + (Number(i.grandTotal) || 0),
    }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, roundOff: 0, grand: 0 },
  );

  /* ---------------- Sheet 1: Tally Summary ---------------- */
  const summaryRows: (string | number)[][] = [
    ['Maa Ashapura Enterprise', 'Tally Summary'],
    ['Tally Range', txt(rangeLabel, 'All Time')],
    [],
    ['Metric', 'Amount (INR)'],
    ['Vouchers', list.length],
    ['Taxable Total', totals.taxable],
    ['CGST Payable', totals.cgst],
    ['SGST Payable', totals.sgst],
    ['IGST Payable', totals.igst],
    ['Round Off', totals.roundOff],
    ['Grand Total', totals.grand],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);

  const summaryLastRow = summaryRows.length - 1;
  const summaryRef = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: summaryLastRow, c: 1 } });
  summarySheet['!ref'] = summaryRef;
  summarySheet['!cols'] = [{ wch: 38 }, { wch: 22 }];
  summarySheet['!freezePane'] = 'A5';
  summarySheet['!autofilter'] = { ref: summaryRef };

  styleTitleCell(summarySheet, XLSX.utils.encode_cell({ r: 0, c: 0 }), true, 13);
  styleTitleCell(summarySheet, XLSX.utils.encode_cell({ r: 0, c: 1 }), true, 13);
  styleTitleCell(summarySheet, XLSX.utils.encode_cell({ r: 1, c: 0 }), false, 11);
  styleTitleCell(summarySheet, XLSX.utils.encode_cell({ r: 1, c: 1 }), false, 11);
  styleHeaderRow(summarySheet, 3, 2);
  styleDataRow(summarySheet, 3, 2, true);

  for (let r = 4; r <= summaryLastRow; r++) {
    const row = summarySheet[XLSX.utils.encode_cell({ r, c: 0 })];
    const rowAmt = summarySheet[XLSX.utils.encode_cell({ r, c: 1 })];
    const metric = txt(row?.v);
    const value = rowAmt?.v;
    if (!metric) continue;
    for (let c = 0; c < 2; c++) {
      const cell = setCell(summarySheet, XLSX.utils.encode_cell({ r, c }));
      if (!cell) break;
      if (typeof value === 'number' && c === 1) {
        cell.t = 'n';
        cell.v = value;
        cell.z = EXCEL_NUM_FMT;
        cell.s = { border: EXCEL_THIN_BORDER, alignment: { horizontal: 'right', vertical: 'center' } };
      } else {
        cell.t = 's';
        cell.v = String(row.v);
        cell.s = { border: EXCEL_THIN_BORDER, alignment: { horizontal: 'left', vertical: 'center' } };
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, summarySheet, 'Tally Summary');

  /* ---------------- Sheet 2: Tally Voucher Details ---------------- */
  const vHeaders = [
    'Voucher No',
    'Voucher Date',
    'Party Name',
    'Party GSTIN',
    'Place Of Supply',
    'Payment Mode',
    'Item Name',
    'HSN Code',
    'Qty',
    'Rate',
    'Taxable',
    'CGST',
    'SGST',
    'IGST',
    'Round Off',
    'Grand Total',
    'Status',
  ];

  const vRows: (string | number)[][] = [];
  list.forEach((inv) => {
    const items = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items : [null];
    items.forEach((item, idx) => {
      const line = item || ({} as Invoice['items'][number]);
      vRows.push([
        idx === 0 ? inv.invoiceNumber : `${inv.invoiceNumber} - Item ${idx + 1}`,
        excelDateText(inv.date),
        inv.customerName,
        inv.customerGstin || 'URP',
        inv.placeOfSupply,
        inv.paymentMode,
        item ? item.productName : 'LPG Cylinder',
        item ? item.hsnCode || '27111900' : '27111900',
        item ? Number(item.quantity) || 0 : 0,
        item ? Number(item.rate) || 0 : 0,
        item ? Number(item.taxableAmount) || 0 : Number(inv.taxableTotal) || 0,
        item ? Number(item.cgstAmount) || 0 : Number(inv.cgstTotal) || 0,
        item ? Number(item.sgstAmount) || 0 : Number(inv.sgstTotal) || 0,
        item ? Number(item.igstAmount) || 0 : Number(inv.igstTotal) || 0,
        idx === 0 ? Number(inv.roundOff) || 0 : 0,
        idx === 0 ? Number(inv.grandTotal) || 0 : 0,
        inv.status,
      ]);
    });
  });

  const voucherSheet = XLSX.utils.aoa_to_sheet([vHeaders, ...vRows]);
  const lastRow = vRows.length; // data starts at row 1 (0-based) -> header at 0, data from 1
  voucherSheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: vHeaders.length - 1 } });

  /* Auto-fit column widths to the longest cell in each column (+ padding),
     with professional minimum widths — prevents Excel "###" overflow. */
  const moneyCols = [10, 11, 12, 13, 14, 15];
  const minWidths = [22, 16, 28, 16, 16, 14, 22, 13, 10, 14, 16, 14, 14, 14, 13, 16, 13];
  const formattedLen = (value: string | number, col: number): number => {
    if (typeof value === 'number') {
      if (moneyCols.includes(col) || col === 9) {
        return value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).length;
      }
      return String(value).length;
    }
    return String(value ?? '').length;
  };
  voucherSheet['!cols'] = vHeaders.map((header, c) => {
    let max = header.length;
    vRows.forEach((row) => {
      max = Math.max(max, formattedLen(row[c], c));
    });
    const wch = Math.min(Math.max(max + 3, minWidths[c] || 12), 44);
    return { wch };
  });
  voucherSheet['!rows'] = [{ hpt: 34 }];
  voucherSheet['!freezePane'] = 'A2';
  voucherSheet['!autofilter'] = { ref: voucherSheet['!ref'] };

  styleHeaderRow(voucherSheet, 0, vHeaders.length);
  styleDataRow(voucherSheet, 0, vHeaders.length, true, [], [1]);

  vRows.forEach((row, r) => {
    const rowIdx = r + 1;
    for (let c = 0; c < row.length; c++) {
      const cell = setCell(voucherSheet, XLSX.utils.encode_cell({ r: rowIdx, c }));
      if (!cell) continue;
      if (typeof row[c] === 'number') {
        cell.t = 'n';
        cell.v = row[c];
        if (moneyCols.includes(c) || c === 9) cell.z = EXCEL_NUM_FMT;
      } else {
        cell.t = 's';
        cell.v = String(row[c]);
        if (c === 1) delete cell.z; /* date text: never a formatted numeric date */
      }
    }
    styleDataRow(voucherSheet, rowIdx, row.length, false, moneyCols, [1]);
  });

  XLSX.utils.book_append_sheet(wb, voucherSheet, 'Tally Vouchers');

  return wb;
}

/**
 * Download Tally Excel workbook as a professional .xlsx file.
 */
export function downloadTallyExcel(
  invoices: Invoice[],
  mapping: TallyMapping = defaultTallyMapping,
  rangeLabel = 'All Time',
): void {
  const wb = generateTallyExcel(invoices, mapping, rangeLabel);
  const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([excelBuffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBrowserDownload(blob, `Maa_Ashapura_Tally_Excel_${txt(rangeLabel, 'AllTime').replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`);
}

/**
 * Download helper with a fallback so the Tally export buttons always produce a file.
 */
const triggerBrowserDownload = (blob: Blob, fileName: string) => {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch {
    /* Last-resort fallback for browsers that block blob downloads. */
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        const dataUrl = result;
        const win = window.open(dataUrl, '_blank');
        if (!win) throw new Error('Browser blocked the download. Please enable downloads for this site.');
      }
    };
  }
};

export function downloadFile(content: string, fileName: string, mimeType: string = 'text/xml') {
  try {
    const blob = new Blob([content], { type: mimeType });
    triggerBrowserDownload(blob, fileName);
  } catch {
    const dataUrl = `data:${mimeType},${encodeURIComponent(content)}`;
    const win = window.open(dataUrl, '_blank');
    if (!win) throw new Error('Browser blocked the download. Please enable downloads for this site.');
  }
}
