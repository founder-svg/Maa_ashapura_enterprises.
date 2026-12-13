import { Invoice, AgencyProfile, Customer } from '../types';
import { getWixfoxPitchBlock, WIXFOX_BRAND, WIXFOX_PITCH, getWixfoxWhatsAppLink } from './wixfoxPitch';

/** Money formatting that never prints "NaN" for legacy/missing fields. */
const amt = (value: unknown): string => {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toFixed(2);
};

/**
 * WhatsApp Share & Public Bill Download Link Generator
 * Generates compact URL parameters and formatted WhatsApp messages so customers can download the PDF bill directly online.
 */

export function getBillDownloadUrl(invoice: Invoice): string {
  if (typeof window === 'undefined') return '';

  const cleanPath = window.location.pathname.endsWith('/index.html')
    ? window.location.pathname.slice(0, -10)
    : window.location.pathname;
  let baseUrl = window.location.origin + (cleanPath || '/');
  if (!baseUrl.endsWith('/')) {
    baseUrl += '/';
  }

  const compact = {
    invoiceNumber: invoice.invoiceNumber,
    date: invoice.date,
    customerId: invoice.customerId,
    customerName: invoice.customerName,
    customerPhone: invoice.customerPhone,
    customerAddress: invoice.customerAddress,
    customerGstin: invoice.customerGstin,
    customerState: invoice.customerState,
    customerStateCode: invoice.customerStateCode,
    type: invoice.type,
    isInterState: invoice.isInterState,
    placeOfSupply: invoice.placeOfSupply,
    taxableTotal: invoice.taxableTotal,
    cgstTotal: invoice.cgstTotal,
    sgstTotal: invoice.sgstTotal,
    igstTotal: invoice.igstTotal,
    totalGst: invoice.totalGst,
    roundOff: invoice.roundOff,
    grandTotal: invoice.grandTotal,
    amountInWords: invoice.amountInWords,
    amountPaid: invoice.amountPaid,
    amountDue: invoice.amountDue,
    paymentMode: invoice.paymentMode,
    status: invoice.status,
    emptyReturnedTotal: invoice.emptyReturnedTotal,
    showBankDetails: invoice.showBankDetails,
    bankDetails: invoice.bankDetails,
    items: (invoice.items || []).map(it => ({
      productName: it.productName,
      hsnCode: it.hsnCode,
      quantity: it.quantity,
      unit: it.unit,
      rate: it.rate,
      taxableAmount: it.taxableAmount,
      gstRate: it.gstRate,
      lineTotal: it.lineTotal,
      emptyCylindersReturned: it.emptyCylindersReturned
    }))
  };

  try {
    const jsonStr = JSON.stringify(compact);
    const b64 = btoa(unescape(encodeURIComponent(jsonStr)));
    return `${baseUrl}?bill=${encodeURIComponent(compact.invoiceNumber)}&d=${encodeURIComponent(b64)}`;
  } catch (e) {
    return `${baseUrl}?bill=${encodeURIComponent(compact.invoiceNumber)}`;
  }
}

export function formatWhatsAppInvoicePdfMessage(
  invoice: Invoice, 
  agencyName: string = 'Maa Ashapura Enterprise',
  agencyPhone: string = '7801921514',
  fileName: string = 'Invoice.pdf'
): string {
  const downloadUrl = getBillDownloadUrl(invoice);
  const billHeading = invoice.type === 'Cash Memo' ? 'OFFICIAL BILL (CASH MEMO)' : 'GST TAX INVOICE & OFFICIAL BILL';
  return `📄 *${billHeading}: ${invoice.invoiceNumber}*
🏢 *${agencyName.toUpperCase()}*
_Authorized Dealer For Go Gas_
━━━━━━━━━━━━━━━━━━━━
👤 *Customer:* ${invoice.customerName}
📅 *Date:* ${invoice.date}
🏷️ *Grand Total:* ₹${amt(invoice.grandTotal)}
✅ *Amount Paid:* ₹${amt(invoice.amountPaid)}
⏳ *Balance Due:* ₹${amt(invoice.amountDue)}

📥 *DOWNLOAD / VIEW OFFICIAL ONLINE PDF BILL:*
${downloadUrl}

📎 *Attached Document:* ${fileName} (Vector PDF Bill)
_Shop No. 33, Karmdhara, Bhuj-Bhachau Highway, Anjar - Kutch_
📞 *Dealer Helpline:* ${agencyPhone}

✨ *This smart billing software is built by ${WIXFOX_BRAND.name}:*
${getWixfoxPitchBlock('en')}
🇮🇳 ${WIXFOX_PITCH.hi.headline}
${WIXFOX_PITCH.hi.offer}
🪔 ${WIXFOX_PITCH.gu.headline}
${WIXFOX_PITCH.gu.offer}
💬 *Free growth audit:* ${getWixfoxWhatsAppLink('en')}`;
}

export function formatWhatsAppStatementPdfMessage(
  customer: Customer,
  agencyName: string = 'Maa Ashapura Enterprise',
  agencyPhone: string = '7801921514',
  fileName: string = 'Statement.pdf'
): string {
  const totalCylindersHeld = (customer.cylinderHolding?.commercial19kg || 0) + 
    (customer.cylinderHolding?.domestic14kg || 0) + 
    (customer.cylinderHolding?.commercial47kg || 0);

  return `📊 *CUSTOMER ACCOUNT STATEMENT & OUTSTANDING REPORT*
🏢 *${agencyName.toUpperCase()}*
━━━━━━━━━━━━━━━━━━━━
👤 *Customer:* ${customer.name}
📱 *Phone:* ${customer.phone}
💰 *Total Outstanding Balance:* ₹${amt(customer.outstandingBalance)}
⚖️ *Empty Cylinders Held:* ${totalCylindersHeld} Nos

📎 *Attached Document:* ${fileName} (Official Account Ledger PDF)
_For payment verification or cylinder refill bookings:_
📞 *Helpline:* ${agencyPhone} | Anjar - Kutch

✨ *This billing software is built by ${WIXFOX_BRAND.name}:*
${getWixfoxPitchBlock('en')}
🇮🇳 ${WIXFOX_PITCH.hi.headline}
${WIXFOX_PITCH.hi.offer}
🪔 ${WIXFOX_PITCH.gu.headline}
${WIXFOX_PITCH.gu.offer}
💬 *Free growth audit:* ${getWixfoxWhatsAppLink('en')}`;
}
