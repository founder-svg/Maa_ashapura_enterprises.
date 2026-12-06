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

const csvCell = (value: unknown): string => `"${txt(value).replace(/"/g, '""')}"`;

/**
 * Generate standard TallyPrime / Tally ERP 9 compatible XML string for Sales Vouchers
 */
export function generateTallyXML(invoices: Invoice[], mapping: TallyMapping = defaultTallyMapping): string {
  const formatTallyDate = (dStr: string) => {
    try {
      const parts = txt(dStr).split('-');
      if (parts.length === 3) {
        return `${parts[0]}${parts[1]}${parts[2]}`;
      }
      const d = new Date(dStr);
      if (Number.isNaN(d.getTime())) return '20260401';
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}${m}${day}`;
    } catch {
      return '20260401';
    }
  };

  const safeMapping = {
    salesLedger: txt(mapping.salesLedger, defaultTallyMapping.salesLedger),
    cgstLedger: txt(mapping.cgstLedger, defaultTallyMapping.cgstLedger),
    sgstLedger: txt(mapping.sgstLedger, defaultTallyMapping.sgstLedger),
    igstLedger: txt(mapping.igstLedger, defaultTallyMapping.igstLedger),
    cashLedger: txt(mapping.cashLedger, defaultTallyMapping.cashLedger),
    bankLedger: txt(mapping.bankLedger, defaultTallyMapping.bankLedger),
    roundOffLedger: txt(mapping.roundOffLedger, defaultTallyMapping.roundOffLedger),
  };

  const vouchersXML = (invoices || []).map((inv) => {
    const tallyDate = formatTallyDate(inv.date);
    const partyName = txt(inv.customerName, 'Sundry Customer');
    const isCredit = inv.paymentMode === 'Credit';
    const primaryPartyLedger = isCredit
      ? partyName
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

    return `
      <VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Invoice Voucher View">
        <DATE>${tallyDate}</DATE>
        <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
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

        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${esc(safeMapping.salesLedger)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
          <AMOUNT>${fix2(inv.taxableTotal)}</AMOUNT>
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
          <AMOUNT>${Math.abs(num(inv.roundOff)).toFixed(2)}</AMOUNT>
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
          <SVCURRENTCOMPANY>Maa Ashapura Enterprise</SVCURRENTCOMPANY>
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

/**
 * Download helper with a fallback so the Tally export buttons always produce a file.
 */
export function downloadFile(content: string, fileName: string, mimeType: string = 'text/xml') {
  try {
    const blob = new Blob([content], { type: mimeType });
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
    const dataUrl = `data:${mimeType},${encodeURIComponent(content)}`;
    const win = window.open(dataUrl, '_blank');
    if (!win) throw new Error('Browser blocked the download. Please enable downloads for this site.');
  }
}
