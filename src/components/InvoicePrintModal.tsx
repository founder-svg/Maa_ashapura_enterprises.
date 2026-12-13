import React, { useState } from 'react';
import { 
  X, 
  Printer, 
  Share2, 
  Download, 
  Flame, 
  CheckCircle,
  Building,
  Phone,
  Mail,
  MapPin,
  Copy,
  Check,
  FileText
} from 'lucide-react';
import { Invoice, AgencyProfile } from '../types';
import { formatINR } from '../utils/gstCalculator';

/** Safe 2-dp formatting for legacy invoices whose numeric fields may be strings/missing. */
const amt = (value: unknown): string => {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toFixed(2);
};
import { lpgPdfGenerator } from '../utils/lpgPdfGenerator';
import { printElementById } from '../utils/printUtils';
import { WhatsAppModal } from './WhatsAppModal';
import logoCylinders from '../assets/logo-cylinders.png';
import wixfoxLogo from '../assets/wixfox-logo.png';
import { WIXFOX_BRAND, WIXFOX_PITCH, getWixfoxWhatsAppLink } from '../utils/wixfoxPitch';

interface InvoicePrintModalProps {
  invoice: Invoice | null;
  agency: AgencyProfile;
  onClose: () => void;
}

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({
  invoice,
  agency,
  onClose
}) => {
  // Hooks must run unconditionally, before any early return.
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  if (!invoice) return null;

  const handlePrint = () => {
    printElementById('invoice-print-root');
  };

  const handleDownloadPdf = () => {
    lpgPdfGenerator.downloadInvoicePdf(invoice, agency);
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
        {/* Modal Container */}
        <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full my-auto overflow-hidden flex flex-col max-h-[95vh]">
          {/* Top bar controls (no-print) */}
          <div className="no-print bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm">Invoice Preview: {invoice.invoiceNumber}</span>
              <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                invoice.status === 'Paid' 
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}>
                {invoice.status}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Download Vector PDF Button */}
              <button
                onClick={handleDownloadPdf}
                className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-all active:scale-95 cursor-pointer"
                title="Download official vector PDF bill file"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download PDF</span>
              </button>

              {/* Share PDF on WhatsApp Button */}
              <button
                onClick={() => setShowWhatsAppModal(true)}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
                title="Send invoice in PDF format to customer via WhatsApp"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Send PDF on WhatsApp</span>
              </button>

              {/* Print Button */}
              <button
                onClick={handlePrint}
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              {/* Close Button */}
              <button
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg transition-colors ml-2 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

        {/* Invoice Printable Document Sheet (single print target) */}
        <div id="invoice-print-root" className="p-6 sm:p-8 overflow-y-auto text-slate-800 text-xs bg-white print:p-0">
          {/* Main Printable Card */}
          <div className="border border-slate-300 rounded-lg p-6 print:border-none print:p-0">
            {/* Invoice Top Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 pb-4 border-b-2 border-[#061A48]">
              <div className="space-y-1">
                <div className="flex items-center gap-3.5">
                  <div className="w-16 h-16 rounded-2xl divine-logo-badge p-1 border-2 border-amber-400 flex items-center justify-center shrink-0">
                    <img 
                      src={logoCylinders} 
                      alt="Maa Ashapura Mataji Emblem" 
                      className="w-full h-full object-contain divine-logo-glow"
                    />
                  </div>
                  <div>
                    <h2 className="text-xl font-black text-[#061A48] uppercase tracking-tight">
                      {agency.name}
                    </h2>
                    <span className="inline-block mt-0.5 px-2.5 py-0.5 rounded-full bg-amber-400 text-[#061A48] text-[10px] font-black uppercase tracking-wider">
                      {agency.tagline}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 max-w-md pt-1">
                  {agency.address}
                </p>
                <div className="flex flex-wrap gap-x-4 text-[11px] text-slate-700 font-medium">
                  <span><strong>Mo:</strong> {agency.phone}</span>
                  <span><strong>GSTIN:</strong> {agency.gstin}</span>
                  <span><strong>State Code:</strong> {agency.stateCode} ({agency.state})</span>
                </div>
              </div>

              {/* Invoice Meta */}
              <div className="sm:text-right space-y-1">
                <span className="inline-block bg-blue-900 text-white font-extrabold px-3 py-1 rounded text-xs tracking-wider uppercase">
                  {invoice.type.toUpperCase()}
                </span>
                <p className="text-sm font-bold text-slate-900 mt-1">
                  Invoice No: <span className="font-mono text-blue-800">{invoice.invoiceNumber}</span>
                </p>
                <p className="text-[11px] text-slate-600">
                  Date: <span className="font-semibold">{invoice.date}</span>
                </p>
                <p className="text-[11px] text-slate-600">
                  Due Date: <span className="font-semibold">{invoice.dueDate}</span>
                </p>
                <p className="text-[11px] text-slate-600">
                  Place of Supply: <span className="font-semibold">{invoice.placeOfSupply}</span>
                </p>
              </div>
            </div>

            {/* Bill To & Ship To Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-b border-slate-200">
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  BILLED TO (CUSTOMER):
                </p>
                <p className="font-bold text-sm text-slate-900">{invoice.customerName}</p>
                <p className="text-slate-600 text-[11px] mt-0.5">{invoice.customerAddress}</p>
                <p className="text-slate-700 text-[11px] mt-1">
                  <strong>Phone:</strong> {invoice.customerPhone}
                </p>
                {invoice.customerGstin && (
                  <p className="text-blue-900 text-[11px] font-semibold">
                    <strong>GSTIN:</strong> {invoice.customerGstin}
                  </p>
                )}
              </div>

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    SUPPLY & DISPATCH DETAILS:
                  </p>
                  <p className="text-slate-700 text-[11px]">
                    <strong>Delivery Route:</strong> Anjar - Gandhidham Highway Loop
                  </p>
                  <p className="text-slate-700 text-[11px]">
                    <strong>State:</strong> {invoice.customerState} (Code: {invoice.customerStateCode})
                  </p>
                  <p className="text-slate-700 text-[11px]">
                    <strong>Supply Type:</strong> {invoice.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}
                  </p>
                </div>
              </div>
            </div>

            {/* Items Table */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider font-semibold">
                    <th className="py-2.5 px-3 rounded-l">#</th>
                    <th className="py-2.5 px-3">Item Description</th>
                    <th className="py-2.5 px-2">HSN</th>
                    <th className="py-2.5 px-2 text-center">Qty</th>
                    <th className="py-2.5 px-3 text-right">Rate (₹)</th>
                    <th className="py-2.5 px-3 text-right">Taxable (₹)</th>
                    <th className="py-2.5 px-2 text-center">GST</th>
                    <th className="py-2.5 px-3 text-right rounded-r">Total (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-800">
                  {(Array.isArray(invoice.items) ? invoice.items : []).map((item, idx) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-medium text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {item.productName}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-600">{item.hsnCode}</td>
                      <td className="py-2 px-2 text-center font-bold">{item.quantity} {item.unit}</td>
                      <td className="py-2 px-3 text-right">{amt(item.rate)}</td>
                      <td className="py-2 px-3 text-right font-medium">{amt(item.taxableAmount)}</td>
                      <td className="py-2 px-2 text-center text-slate-600">{item.gstRate}%</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">{amt(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Calculations & GST Breakup */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-200">
              {/* Left Column: Tax Breakup & Amount in Words */}
              <div className="space-y-3">
                {invoice.type === 'Cash Memo' && invoice.totalGst === 0 ? (
                  <div className="bg-amber-50/70 p-2.5 rounded border border-amber-200 text-[11px]">
                    <p className="font-bold text-amber-900 mb-0.5">Non-GST Bill / Cash Memo</p>
                    <p className="text-amber-800">Issued without GST tax calculation.</p>
                  </div>
                ) : (
                  <div className="bg-slate-50 p-2.5 rounded border border-slate-200 text-[11px]">
                    <p className="font-bold text-slate-700 mb-1">GST Tax Analysis:</p>
                    <div className="space-y-0.5 text-slate-600">
                      {!invoice.isInterState && (
                        <>
                          <div className="flex justify-between">
                            <span>Central GST (CGST):</span>
                            <span className="font-medium">{formatINR(invoice.cgstTotal)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>State GST (SGST):</span>
                            <span className="font-medium">{formatINR(invoice.sgstTotal)}</span>
                          </div>
                        </>
                      )}
                      {(invoice.isInterState || (Number(invoice.igstTotal) || 0) > 0) && (
                        <div className="flex justify-between">
                          <span>Integrated GST (IGST):</span>
                          <span className="font-medium">{formatINR(invoice.igstTotal)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200">
                        <span>Total Tax Amount:</span>
                        <span>{formatINR(invoice.totalGst)}</span>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <p className="text-[10px] uppercase font-bold text-slate-500">Amount in Words:</p>
                  <p className="font-semibold text-slate-900 italic text-[11px] bg-slate-50 p-2 rounded border border-slate-100">
                    {invoice.amountInWords}
                  </p>
                </div>
              </div>

              {/* Right Column: Invoice Grand Totals */}
              <div className="space-y-1.5 text-[12px] bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Total:</span>
                  <span className="font-medium">{formatINR(invoice.taxableTotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Total GST:</span>
                  <span className="font-medium">{formatINR(invoice.totalGst)}</span>
                </div>
                {(Number(invoice.roundOff) || 0) !== 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Round Off:</span>
                    <span className="font-medium">{amt(invoice.roundOff)}</span>
                  </div>
                )}
                <div className="flex justify-between font-extrabold text-base text-blue-950 pt-2 border-t-2 border-slate-300">
                  <span>Grand Total:</span>
                  <span>{formatINR(invoice.grandTotal)}</span>
                </div>

                {/* Payment Summary */}
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wide text-slate-500">Payment Summary</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                      (invoice.paymentStatus || '') === 'PAID' || (Number(invoice.amountDue) || 0) <= 0
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : (Number(invoice.amountPaid) || 0) > 0
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : 'bg-rose-100 text-rose-800 border border-rose-300'
                    }`}>
                      {(invoice.paymentStatus || ((Number(invoice.amountDue) || 0) <= 0 ? 'PAID' : (Number(invoice.amountPaid) || 0) > 0 ? 'PARTIAL' : 'UNPAID'))}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-semibold text-xs">
                    <span>Amount Collected:</span>
                    <span>{formatINR(invoice.amountPaid)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 text-xs">
                    <span>Payment Mode:</span>
                    <span className="font-semibold">{invoice.paymentMode === 'Credit' ? 'Credit (Pending)' : invoice.paymentMode}{invoice.paymentDate ? ` · ${invoice.paymentDate}` : ''}</span>
                  </div>
                  <div className="flex justify-between text-amber-800 font-bold text-xs">
                    <span>Balance Due:</span>
                    <span>{formatINR(invoice.amountDue)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bank details & Terms footer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 pt-4 border-t border-slate-200 text-[10px] text-slate-600">
              <div>
                {(invoice.showBankDetails !== false) && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <p className="font-bold text-slate-800 uppercase mb-1">Bank & UPI Settlement:</p>
                    {(() => {
                      const customBank = Boolean(invoice.bankDetails && invoice.bankDetails.accountNo);
                      const bName = customBank ? (invoice.bankDetails?.bankName || 'Bank Account') : agency.bankName;
                      const aName = customBank ? (invoice.bankDetails?.accountName || agency.name) : agency.name;
                      const aNo = customBank ? invoice.bankDetails?.accountNo : agency.bankAccountNo;
                      const aIfsc = customBank ? invoice.bankDetails?.ifsc : agency.bankIfsc;
                      const aUpi = customBank ? (invoice.bankDetails?.upiId || '') : agency.upiId;
                      return (
                        <>
                          <p>Bank: <span className="font-semibold text-slate-900">{bName}</span></p>
                          <p>A/C Name: <span className="font-semibold text-slate-900">{aName}</span></p>
                          <p>A/C No: <strong className="text-slate-900 font-mono">{aNo}</strong> &nbsp; IFSC: <strong className="text-slate-900 font-mono">{aIfsc}</strong></p>
                          {aUpi && <p>UPI ID: <strong className="text-blue-900 font-mono">{aUpi}</strong></p>}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div className="sm:text-right flex flex-col justify-between">
                <div>
                  <p className="font-bold text-slate-800 uppercase mb-0.5">Terms & Conditions:</p>
                  <p>1. Check cylinder seal & weight on receipt.</p>
                  <p>2. Keep cylinders upright in ventilated area.</p>
                </div>
                <div className="mt-4 pt-4">
                  <p className="font-bold text-slate-900">For, {agency.name}</p>
                  <p className="text-slate-500 mt-5">Authorized Signatory</p>
                </div>
              </div>
            </div>

            {/* WixFox vendor branding + professional multilingual sales pitch */}
            <div className="mt-4 pt-3 border-t-2 border-amber-300">
              <div className="bg-gradient-to-r from-[#fff7ea] via-[#fffdf8] to-[#eef4ff] border border-amber-300 rounded-xl px-4 py-3 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-white border-2 border-amber-200 shadow flex items-center justify-center shrink-0">
                      <img src={wixfoxLogo} alt="WixFox Digital Solutions logo" className="w-10 h-10 object-contain" />
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.18em] font-extrabold text-amber-700">{WIXFOX_BRAND.name}</p>
                      <p className="text-[10px] font-bold text-slate-500">{WIXFOX_BRAND.tagline}</p>
                    </div>
                  </div>
                  <p className="text-[12px] sm:text-[13px] font-black text-[#061A48] leading-tight sm:ml-2 sm:border-l sm:border-amber-200 sm:pl-3">
                    {WIXFOX_PITCH.en.headline}
                  </p>
                </div>

                <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide text-emerald-700 mt-2">
                  {WIXFOX_PITCH.en.services}
                </p>

                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] sm:text-[11px] leading-snug text-slate-700">
                  <p className="bg-white/70 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <span className="font-extrabold text-amber-700">हिंदी · </span>
                    {WIXFOX_PITCH.hi.headline}
                    <span className="block font-bold text-emerald-700 mt-0.5">{WIXFOX_PITCH.hi.offer}</span>
                  </p>
                  <p className="bg-white/70 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <span className="font-extrabold text-amber-700">ગુજરાતી · </span>
                    {WIXFOX_PITCH.gu.headline}
                    <span className="block font-bold text-emerald-700 mt-0.5">{WIXFOX_PITCH.gu.offer}</span>
                  </p>
                </div>

                <div className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-900">
                    {WIXFOX_PITCH.en.offer}
                  </p>
                  <a href={getWixfoxWhatsAppLink('en')} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#1e3a8a] text-white text-[10.5px] font-extrabold shadow hover:bg-[#172f6f] transition-colors whitespace-nowrap border border-[#2b4ea8]">
                    💬 Book FREE Growth Audit
                  </a>
                </div>
              </div>
              <p className="mt-2 text-center text-[9px] text-slate-400">
                {WIXFOX_BRAND.location} · {WIXFOX_BRAND.email} · {WIXFOX_BRAND.website}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>

      {/* Dedicated WhatsApp PDF Modal */}
      {showWhatsAppModal && (
        <WhatsAppModal
          isOpen={showWhatsAppModal}
          onClose={() => setShowWhatsAppModal(false)}
          invoice={invoice}
          agency={agency}
        />
      )}
    </>
  );
};
