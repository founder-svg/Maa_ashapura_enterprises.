import React, { useEffect, useRef, useState } from 'react';
import { 
  Download, 
  Printer, 
  CheckCircle2, 
  ShieldCheck, 
  ArrowLeft,
  Flame,
  Phone,
  FileText
} from 'lucide-react';
import { Invoice, AgencyProfile } from '../types';
import { lpgPdfGenerator } from '../utils/lpgPdfGenerator';
import { printElementById } from '../utils/printUtils';
import { formatINR } from '../utils/gstCalculator';
import logoCylinders from '../assets/logo-cylinders.png';
import wixfoxLogo from '../assets/wixfox-logo.png';
import { WIXFOX_BRAND, WIXFOX_PITCH, getWixfoxWhatsAppLink } from '../utils/wixfoxPitch';

interface PublicBillViewProps {
  invoice: Invoice;
  agency: AgencyProfile;
  onBackToApp: () => void;
}

export const PublicBillView: React.FC<PublicBillViewProps> = ({
  invoice,
  agency,
  onBackToApp
}) => {
  const [downloaded, setDownloaded] = useState(false);
  const autoDownloadedRef = useRef(false);

  // Auto-download PDF once on initial mount for instant customer satisfaction.
  // The ref guard is essential: parent re-renders with a fresh invoice object
  // (background syncs) previously re-triggered the download repeatedly.
  useEffect(() => {
    if (autoDownloadedRef.current) return;
    const timer = setTimeout(() => {
      if (autoDownloadedRef.current) return;
      autoDownloadedRef.current = true;
      try {
        if (invoice) {
          lpgPdfGenerator.downloadInvoicePdf(invoice, agency);
          setDownloaded(true);
        }
      } catch (e) {
        console.warn('Auto PDF download notice:', e);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [invoice, agency]);

  const handleDownload = () => {
    lpgPdfGenerator.downloadInvoicePdf(invoice, agency);
    setDownloaded(true);
  };

  const handlePrint = () => {
    printElementById('invoice-print-root');
  };

  return (
    <div className="min-h-screen bg-slate-100/90 text-slate-800 p-3 sm:p-6 flex flex-col items-center">
      {/* Top Action Bar (no-print) */}
      <div className="no-print w-full max-w-4xl bg-white rounded-2xl shadow-md border border-amber-200 p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl divine-logo-badge border border-amber-400 flex items-center justify-center p-1">
            <img src={logoCylinders} alt="Maa Ashapura" className="w-full h-full object-contain divine-logo-glow" />
          </div>
          <div>
            <h1 className="font-black text-[#061A48] text-sm sm:text-base">
              {agency.name}
            </h1>
            <p className="text-xs text-[#DC2626] font-extrabold uppercase">
              {agency.tagline} • GST Tax Invoice
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Download PDF Button */}
          <button
            onClick={handleDownload}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
            title="Download official vector PDF bill"
          >
            <Download className="w-4 h-4" />
            <span>{downloaded ? 'Downloaded PDF' : 'Download PDF Bill'}</span>
          </button>

          {/* Print Button */}
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Bill</span>
          </button>

          {/* Back to App */}
          <button
            onClick={onBackToApp}
            className="flex items-center gap-1 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Open ERP</span>
          </button>
        </div>
      </div>

      {/* Auto-download notification banner */}
      {downloaded && (
        <div className="no-print w-full max-w-4xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-4 py-2.5 rounded-xl mb-4 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            <strong>Official PDF bill file generated & downloaded.</strong> You can save it to your device or print anytime.
          </span>
        </div>
      )}

      {/* Main Printable Tax Invoice Sheet */}
      <div id="invoice-print-root" className="w-full max-w-4xl bg-white rounded-2xl shadow-xl border border-slate-300 p-6 sm:p-8 text-xs print:p-0 print:border-none print:shadow-none">
        
        {/* Header Block */}
        <div className="flex flex-col sm:flex-row justify-between items-start gap-4 pb-4 border-b-2 border-[#061A48]">
          <div className="flex items-start gap-3">
            <div className="w-16 h-16 rounded-2xl divine-logo-badge border-2 border-amber-400 p-1 flex items-center justify-center shrink-0">
              <img src={logoCylinders} alt="Maa Ashapura Mataji Emblem" className="w-full h-full object-contain divine-logo-glow" />
            </div>
            <div className="space-y-0.5">
              <h2 className="text-xl font-black text-[#061A48] uppercase tracking-tight">
                {agency.name}
              </h2>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-400 text-[#061A48] text-[10px] font-black uppercase tracking-wider">
                {agency.tagline}
              </span>
              <p className="text-[11px] text-slate-600 max-w-md pt-0.5">
                {agency.address}
              </p>
              <div className="flex flex-wrap gap-x-4 text-[11px] text-slate-700 font-medium pt-0.5">
                <span><strong>Phone:</strong> {agency.phone}</span>
                <span><strong>GSTIN:</strong> {agency.gstin}</span>
                <span><strong>State:</strong> {agency.state} ({agency.stateCode})</span>
              </div>
            </div>
          </div>

          <div className="sm:text-right space-y-1">
            <span className="inline-block bg-blue-900 text-white font-extrabold px-3 py-1 rounded text-xs uppercase tracking-wider">
              {(invoice.type || 'GST Tax Invoice').toUpperCase()}
            </span>
            <p className="text-sm font-bold text-slate-900 mt-1">
              Invoice No: <span className="font-mono text-blue-800">{invoice.invoiceNumber}</span>
            </p>
            <p className="text-xs text-slate-600">
              Date: <span className="font-medium text-slate-900">{invoice.date}</span>
            </p>
            <p className="text-xs text-slate-600">
              Place of Supply: <span className="font-medium text-slate-900">{invoice.placeOfSupply || `${invoice.customerState || 'Gujarat'} (${invoice.customerStateCode || '24'})`}</span>
            </p>
          </div>
        </div>

        {/* Customer & Billing Party Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-b border-slate-200">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <p className="font-bold text-slate-500 uppercase text-[10px] tracking-wider mb-1">
              Billed To (Customer Details):
            </p>
            <p className="font-extrabold text-sm text-slate-900">{invoice.customerName}</p>
            <p className="text-slate-600 font-medium">Mobile: {invoice.customerPhone}</p>
            <p className="text-slate-600 text-[11px]">{invoice.customerAddress}</p>
            <div className="mt-1 flex gap-3 text-[11px] text-slate-600">
              <span>GSTIN: <strong>{invoice.customerGstin || 'URP / Consumer'}</strong></span>
              <span>State: <strong>{invoice.customerState} ({invoice.customerStateCode})</strong></span>
            </div>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
            <p className="font-bold text-slate-500 uppercase text-[10px] tracking-wider mb-1">
              Supply &amp; Dispatch Details:
            </p>
            <div className="flex justify-between">
              <span className="text-slate-600">Delivery Route:</span>
              <span className="font-bold text-slate-900">Anjar – Gandhidham Highway</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">GST Classification:</span>
              <span className="font-bold text-slate-900">
                {invoice.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}
              </span>
            </div>
          </div>
        </div>

        {/* Items Table */}
        <div className="py-4">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 border-y border-slate-300 text-slate-700 font-bold text-[11px] uppercase tracking-wider">
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Description of Cylinder / Goods</th>
                <th className="py-2.5 px-3">HSN Code</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Rate</th>
                <th className="py-2.5 px-3 text-right">Taxable</th>
                <th className="py-2.5 px-3 text-right">GST</th>
                <th className="py-2.5 px-3 text-right">Total Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(Array.isArray(invoice.items) ? invoice.items : []).map((item, idx) => (
                <tr key={idx} className="hover:bg-slate-50/50">
                  <td className="py-2.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-3 font-bold text-slate-900">{item.productName}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-600">{item.hsnCode}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                    {item.quantity} {item.unit}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700">{formatINR(item.rate)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700">{formatINR(item.taxableAmount)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700">{item.gstRate}%</td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-slate-900">{formatINR(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Summary & Tax Calculation */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t-2 border-slate-900">
          <div className="space-y-3">
            <div>
              <p className="font-bold text-slate-500 text-[10px] uppercase">Amount in Words:</p>
              <p className="font-bold text-slate-900 italic mt-0.5">{invoice.amountInWords}</p>
            </div>

            {(invoice.showBankDetails !== false) && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] space-y-1">
                <p className="font-bold text-slate-700">Bank Settlement Details:</p>
                {(() => {
                  const customBank = Boolean(invoice.bankDetails && invoice.bankDetails.accountNo);
                  const bName = customBank ? (invoice.bankDetails?.bankName || 'Bank Account') : agency.bankName;
                  const aName = customBank ? (invoice.bankDetails?.accountName || agency.name) : agency.name;
                  const aNo = customBank ? invoice.bankDetails?.accountNo : agency.bankAccountNo;
                  const aIfsc = customBank ? invoice.bankDetails?.ifsc : agency.bankIfsc;
                  const aUpi = customBank ? (invoice.bankDetails?.upiId || '') : agency.upiId;
                  return (
                    <>
                      <p>Bank: <strong>{bName}</strong> | A/C Name: <strong>{aName}</strong></p>
                      <p>Account No: <strong className="font-mono">{aNo}</strong> | IFSC: <strong className="font-mono">{aIfsc}</strong></p>
                      {aUpi && <p>UPI ID: <strong className="font-mono text-blue-800">{aUpi}</strong></p>}
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between py-1 border-b border-slate-200">
              <span className="text-slate-600 font-medium">
                {invoice.type === 'Cash Memo' && invoice.totalGst === 0 ? 'Bill Subtotal (Non-GST):' : 'Taxable Base Amount:'}
              </span>
              <span className="font-bold text-slate-900">{formatINR(invoice.taxableTotal)}</span>
            </div>
            {!(invoice.type === 'Cash Memo' && invoice.totalGst === 0) && (
              <>
                {!invoice.isInterState ? (
                  <>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">Central GST (CGST):</span>
                      <span className="font-medium text-slate-900">{formatINR(invoice.cgstTotal)}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">State GST (SGST):</span>
                      <span className="font-medium text-slate-900">{formatINR(invoice.sgstTotal)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Integrated GST (IGST):</span>
                    <span className="font-medium text-slate-900">{formatINR(invoice.igstTotal)}</span>
                  </div>
                )}
                <div className="flex justify-between py-1 border-b border-slate-200">
                  <span className="text-slate-600 font-medium">Total GST Tax:</span>
                  <span className="font-bold text-slate-900">{formatINR(invoice.totalGst)}</span>
                </div>
              </>
            )}
            {(Number(invoice.roundOff) || 0) !== 0 && (
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Round Off:</span>
                <span className="font-medium text-slate-900">{(Number(invoice.roundOff) || 0) > 0 ? `+${formatINR(invoice.roundOff)}` : formatINR(invoice.roundOff)}</span>
              </div>
            )}
            <div className="flex justify-between py-2 bg-blue-950 text-white px-3 rounded-lg text-sm font-extrabold">
              <span>Grand Total:</span>
              <span className="text-orange-400">{formatINR(invoice.grandTotal)}</span>
            </div>
            {/* Payment Summary */}
            <div className="flex items-center justify-between py-1 pt-2">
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
            <div className="flex justify-between py-1">
              <span className="text-slate-600">Amount Collected:</span>
              <span className="font-bold text-emerald-700">{formatINR(invoice.amountPaid)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600">Payment Mode:</span>
              <span className="font-semibold text-slate-800">{invoice.paymentMode === 'Credit' ? 'Credit (Pending)' : invoice.paymentMode}{invoice.paymentDate ? ` · ${invoice.paymentDate}` : ''}</span>
            </div>
            <div className="flex justify-between py-1 border-t border-slate-200">
              <span className="text-slate-700 font-bold">Balance Due:</span>
              <span className="font-extrabold text-amber-700">{formatINR(invoice.amountDue)}</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-8 pt-4 border-t border-slate-200 flex justify-between items-end text-[10px] text-slate-500">
          <div>
            <p>1. Check cylinder seal & tare weight at delivery.</p>
            <p>2. Computer generated tax invoice authorized by {agency.name}.</p>
          </div>
          <div className="text-right">
            <p className="font-bold text-slate-800">For, {agency.name}</p>
            <div className="h-10"></div>
            <p className="border-t border-slate-300 pt-1 font-semibold">Authorized Signatory</p>
          </div>
        </div>

        {/* WixFox vendor branding + professional multilingual sales pitch */}
        <div className="mt-5 pt-3 border-t-2 border-amber-300">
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
              <p className="text-[10px] sm:text-[11px] font-extrabold text-slate-900">{WIXFOX_PITCH.en.offer}</p>
              <a href={getWixfoxWhatsAppLink('en')} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#1e3a8a] text-white text-[10.5px] font-extrabold shadow hover:bg-[#172f6f] transition-colors whitespace-nowrap">
                💬 Book FREE Growth Audit
              </a>
            </div>
          </div>
          <p className="mt-3 text-center text-[9px] text-slate-400">
            Secure online bill portal of {agency.name} • {agency.tagline} • Helpline: +91 {agency.phone} • Software by {WIXFOX_BRAND.name} ({WIXFOX_BRAND.website})
          </p>
        </div>
      </div>
    </div>
  );
};
