import { Invoice } from '../types';
import { getWixfoxPitchBlock, WIXFOX_BRAND, WIXFOX_PITCH, getWixfoxWhatsAppLink } from './wixfoxPitch';

/** Money formatting that never prints "NaN" for legacy/missing fields. */
const amt = (value: unknown): string => {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toFixed(2);
};

export function formatWhatsAppMessage(invoice: Invoice, dealerName: string = 'Maa Ashapura Enterprise', dealerPhone: string = '7801921514'): string {
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const itemLines = items.map(item =>
    `• ${item.productName || 'LPG Product'} x ${Number(item.quantity) || 0} = ₹${amt(item.lineTotal)}`
  ).join('\n');

  const isNonGst = invoice.type === 'Cash Memo';
  return `*${isNonGst ? 'CASH MEMO / BILL' : 'GST TAX INVOICE'} - ${dealerName.toUpperCase()}*
---------------------------------------
Dear *${invoice.customerName || 'Customer'}*,
Thank you for your LPG cylinder refill / order!

📄 *${isNonGst ? 'Bill No' : 'Invoice No'}:* ${invoice.invoiceNumber || ''}
📅 *Date:* ${invoice.date || ''}

*Order Summary:*
${itemLines || '• LPG cylinder refill'}

💰 *Taxable Base:* ₹${amt(invoice.taxableTotal)}
${isNonGst ? '' : `📊 *Total GST:* ₹${amt(invoice.totalGst)}\n`}🏷️ *Grand Total:* ₹${amt(invoice.grandTotal)}
✅ *Amount Paid:* ₹${amt(invoice.amountPaid)}
⏳ *Balance Due:* ₹${amt(invoice.amountDue)}

---------------------------------------
*${dealerName.toUpperCase()}*
_Authorized Dealer for Go Gas_
Shop No. 33, Karmdhara, Bhuj-Bhachau Highway, Anjar - Kutch
📞 Helpline: ${dealerPhone}

✨ *This smart billing software is built by ${WIXFOX_BRAND.name}:*
${getWixfoxPitchBlock('en')}
🇮🇳 ${WIXFOX_PITCH.hi.headline}
${WIXFOX_PITCH.hi.offer}
🪔 ${WIXFOX_PITCH.gu.headline}
${WIXFOX_PITCH.gu.offer}
💬 *Free growth audit:* ${getWixfoxWhatsAppLink('en')}`;
}

export function createWhatsAppInvoiceLink(invoice: Invoice, dealerName: string = 'Maa Ashapura Enterprise', dealerPhone: string = '7801921514', customPhone?: string): string {
  const rawPhone = (customPhone !== undefined ? customPhone : invoice.customerPhone) || '';
  let cleanPhone = rawPhone.replace(/[^0-9]/g, '');
  if (cleanPhone.startsWith('0') && cleanPhone.length === 11) {
    cleanPhone = cleanPhone.slice(1);
  }
  const targetPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const message = formatWhatsAppMessage(invoice, dealerName, dealerPhone);

  // api.whatsapp.com works on both mobile & desktop WhatsApp Web seamlessly
  if (targetPhone && targetPhone.length >= 10 && !targetPhone.startsWith('9999999999') && targetPhone !== '0000000000') {
    return `https://api.whatsapp.com/send?phone=${targetPhone}&text=${encodeURIComponent(message)}`;
  }
  // If walk-in or invalid number, open WhatsApp with text ready to choose recipient
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}
