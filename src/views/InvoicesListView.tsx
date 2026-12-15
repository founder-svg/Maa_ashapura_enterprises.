import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import {
  FileSpreadsheet, 
  Search, 
  Filter, 
  Share2, 
  Printer, 
  Download, 
  Calendar,
  CheckCircle,
  Clock,
  AlertCircle,
  Eye,
  Pencil,
  Trash2,
  Database,
  X
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Invoice, InvoiceItem, InvoiceStatus } from '../types';
import { formatINR, calculateLineGST, numberToWordsINR } from '../utils/gstCalculator';
import { generateTallyCSV, generateTallyXML, downloadTallyExcel, downloadFile } from '../utils/tallyExporter';
import { lpgPdfGenerator } from '../utils/lpgPdfGenerator';
import { showToast, confirmDialog } from '../utils/toast';

interface InvoicesListViewProps {
  onSelectInvoice: (inv: Invoice) => void;
  onSendWhatsApp: (inv: Invoice) => void;
  onNewBill: () => void;
  onOpenTally?: () => void;
}

export const InvoicesListView: React.FC<InvoicesListViewProps> = ({
  onSelectInvoice,
  onSendWhatsApp,
  onNewBill,
  onOpenTally
}) => {
  const { agency, invoices, updateInvoice, deleteInvoice, tallyMapping } = useLPGStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Partially Paid' | 'Unpaid'>('All');
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPaymentMode, setEditPaymentMode] = useState<Invoice['paymentMode']>('UPI');
  const [editAmountPaid, setEditAmountPaid] = useState<number>(0);
  const [editNotes, setEditNotes] = useState('');
  const [editItems, setEditItems] = useState<InvoiceItem[]>([]);
  const [saveToast, setSaveToast] = useState<string>('');

  const recalculateItems = (items: InvoiceItem[], isInterState: boolean) =>
    items.map(item => {
      const calc = calculateLineGST(item.quantity, item.rate, item.discount, item.gstRate, isInterState);
      return {
        ...item,
        taxableAmount: calc.taxableAmount,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalTax: calc.totalTax,
        lineTotal: calc.totalAmount,
      };
    });

  const openEditInvoice = (inv: Invoice) => {
    setEditingInvoice(inv);
    setEditDate(inv.date);
    setEditDueDate(inv.dueDate);
    setEditPaymentMode(inv.paymentMode);
    setEditAmountPaid(inv.amountPaid);
    setEditNotes(inv.notes || '');
    setEditItems((Array.isArray(inv.items) ? inv.items : []).map(item => ({ ...item })));
  };

  const handleEditItemChange = (index: number, field: 'quantity' | 'rate' | 'discount' | 'gstRate', value: number) => {
    if (!editingInvoice) return;
    const safeVal = Number.isFinite(value) ? value : 0;
    const clamped = field === 'gstRate' ? Math.min(100, Math.max(0, safeVal)) : Math.max(0, safeVal);
    const next = editItems.map((it, idx) => (idx === index ? { ...it, [field]: clamped } : it));
    setEditItems(recalculateItems(next, editingInvoice.isInterState));
  };

  const editTotals = React.useMemo(() => {
    const taxableTotal = Number(editItems.reduce((s, i) => s + i.taxableAmount, 0).toFixed(2));
    const cgstTotal = Number(editItems.reduce((s, i) => s + i.cgstAmount, 0).toFixed(2));
    const sgstTotal = Number(editItems.reduce((s, i) => s + i.sgstAmount, 0).toFixed(2));
    const igstTotal = Number(editItems.reduce((s, i) => s + i.igstAmount, 0).toFixed(2));
    const totalGst = Number((cgstTotal + sgstTotal + igstTotal).toFixed(2));
    const rawTotal = taxableTotal + totalGst;
    const grandTotal = Math.round(rawTotal);
    const roundOff = Number((grandTotal - rawTotal).toFixed(2));
    const safePaid = Math.min(grandTotal, Math.max(0, Number(editAmountPaid) || 0));
    const amountDue = Number((grandTotal - safePaid).toFixed(2));
    const status: InvoiceStatus = amountDue <= 0 ? 'Paid' : safePaid > 0 ? 'Partially Paid' : 'Unpaid';
    return { taxableTotal, cgstTotal, sgstTotal, igstTotal, totalGst, roundOff, grandTotal, safePaid, amountDue, status };
  }, [editItems, editAmountPaid]);

  const handleSaveEditInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice || editItems.length === 0) return;
    if (editItems.some(it => (Number(it.quantity) || 0) <= 0)) {
      showToast('Each invoice line item must have Quantity greater than 0.');
      return;
    }
    if (editTotals.grandTotal <= 0) {
      showToast('Invoice Grand Total must be greater than ₹0.');
      return;
    }
    updateInvoice({
      ...editingInvoice,
      type: editingInvoice.type === 'Cash Memo' && editTotals.totalGst > 0 ? 'GST Tax Invoice' : editingInvoice.type,
      date: editDate,
      dueDate: editDueDate,
      items: editItems,
      taxableTotal: editTotals.taxableTotal,
      cgstTotal: editTotals.cgstTotal,
      sgstTotal: editTotals.sgstTotal,
      igstTotal: editTotals.igstTotal,
      totalGst: editTotals.totalGst,
      roundOff: editTotals.roundOff,
      grandTotal: editTotals.grandTotal,
      amountInWords: numberToWordsINR(editTotals.grandTotal),
      paymentMode: editPaymentMode,
      paymentStatus: editTotals.amountDue <= 0 ? 'PAID' : (editTotals.safePaid > 0 ? 'PARTIAL' : 'UNPAID'),
      paymentDate: editTotals.safePaid > 0 ? (editingInvoice.paymentDate || editDate) : undefined,
      amountPaid: editTotals.safePaid,
      amountDue: editTotals.amountDue,
      status: editTotals.status,
      notes: editNotes.trim() || undefined,
    });
    setEditingInvoice(null);
    const toastMsg = `Bill #${editingInvoice.invoiceNumber} saved`;
    setSaveToast(`${toastMsg} successfully`);
    window.dispatchEvent(new CustomEvent('mae-toast', { detail: { text: toastMsg } }));
    window.setTimeout(() => setSaveToast(''), 4000);
  };

  const handleQuickPaymentStatusChange = (inv: Invoice, nextStatus: 'Paid' | 'Unpaid') => {
    if (inv.status === 'Cancelled' || inv.status === 'Draft') return;
    const isPaid = nextStatus === 'Paid';
    const nextPaid = isPaid ? Math.max(0, Number(inv.grandTotal) || 0) : 0;
    const nextDue = isPaid ? 0 : Math.max(0, Number(inv.grandTotal) || 0);
    updateInvoice({
      ...inv,
      amountPaid: nextPaid,
      amountDue: nextDue,
      status: nextStatus,
      paymentStatus: isPaid ? 'PAID' : 'UNPAID',
      paymentDate: isPaid ? (inv.paymentDate || todayLocalISO()) : undefined,
      paymentMode: isPaid && inv.paymentMode === 'Credit' ? 'Cash' : inv.paymentMode
    });
    showToast(`Bill #${inv.invoiceNumber} marked ${nextStatus}`, 'success');
  };

  const handleDeleteInvoice = async (inv: Invoice) => {
    if (await confirmDialog(`Delete GST Invoice ${inv.invoiceNumber} (${inv.customerName} - ${formatINR(inv.grandTotal)})?`)) {
      deleteInvoice(inv.id);
    }
  };

  const filteredInvoices = invoices.filter(inv => {
    const matchesSearch =
      (inv.invoiceNumber || '').toLowerCase().includes((searchQuery || '').toLowerCase()) ||
      (inv.customerName || '').toLowerCase().includes((searchQuery || '').toLowerCase()) ||
      (inv.customerPhone || '').includes(searchQuery || '');

    const matchesStatus = statusFilter === 'All' || inv.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const handleExportCSV = () => {
    const csv = '\uFEFF' + generateTallyCSV(filteredInvoices);
    downloadFile(csv, `Invoices_Export_${todayLocalISO()}.csv`, 'text/csv;charset=utf-8');
  };

  /* ---------- Tally Accounting Module (Dashboard-style strip on this page) ---------- */
  const tallyInvoices = filteredInvoices.filter(inv => inv.status !== 'Cancelled' && inv.status !== 'Draft');
  const tallyGuard = () => {
    if (tallyInvoices.length === 0) {
      showToast('No active (non-cancelled/non-draft) invoices match the current filter to export to Tally.');
      return false;
    }
    return true;
  };

  const handleExportTallyCSV = () => {
    if (!tallyGuard()) return;
    downloadFile(
      '\uFEFF' + generateTallyCSV(tallyInvoices),
      `Maa_Ashapura_Tally_CSV_${todayLocalISO()}.csv`,
      'text/csv;charset=utf-8',
    );
  };

  const handleExportTallyExcel = () => {
    if (!tallyGuard()) return;
    downloadTallyExcel(tallyInvoices, tallyMapping, 'Filtered Invoices');
  };

  const handleExportTallyXML = () => {
    if (!tallyGuard()) return;
    downloadFile(
      generateTallyXML(tallyInvoices, tallyMapping),
      `Maa_Ashapura_Tally_Vouchers_${todayLocalISO()}.xml`,
      'application/xml;charset=utf-8',
    );
  };

  return (
    <div className="space-y-6">
      {saveToast && (
        <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 rounded-xl px-3.5 py-2.5">
          <CheckCircle className="w-4 h-4" /> {saveToast}
        </p>
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            GST Sales Invoices
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Complete billing records, tax calculations, payment status, and instant WhatsApp dispatch
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {saveToast && (
            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
              {saveToast}
            </span>
          )}
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV / Excel</span>
          </button>
          <button
            onClick={onNewBill}
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm shadow-blue-600/30 transition-all"
          >
            <span>+ Create Invoice</span>
          </button>
        </div>
      </div>

      {/* Tally Accounting Module — visible export strip for the filtered invoices above */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-[#3B0764] rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-blue-400/30">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-orange-400 uppercase tracking-wider">Tally Prime Integration</p>
            <h3 className="font-black text-base leading-tight mt-0.5 flex flex-wrap items-center gap-2">
              <Database className="w-5 h-5 text-amber-300" />
              Tally Accounting Module
              <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 px-2 py-0.5 rounded-full">
                {filteredInvoices.length} voucher{filteredInvoices.length === 1 ? '' : 's'} ready
              </span>
            </h3>
            <p className="text-[11px] text-slate-300 mt-1">
              Export the invoices shown above (respecting your search &amp; status filter) to Tally — CSV, professional
              Excel sheet, or TallyPrime XML. For date-wise calendar tally, open the full Tally Center.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportTallyCSV}
              className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-900 px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>Export Tally CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportTallyExcel}
              className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Tally Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportTallyXML}
              className="flex items-center gap-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-3.5 py-2.5 rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Export Tally XML</span>
            </button>
            {onOpenTally && (
              <button
                type="button"
                onClick={onOpenTally}
                className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-amber-100 px-3.5 py-2.5 rounded-xl text-xs font-bold border border-amber-300/30 transition-all active:scale-95 cursor-pointer"
              >
                <span>Open Tally Center (Calendar) →</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 focus-within:border-blue-500 focus-within:bg-white w-full sm:w-80 transition-all">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            placeholder="Search invoice number, party name, phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-transparent outline-none w-full text-slate-900 placeholder-slate-400"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          {(['All', 'Paid', 'Partially Paid', 'Unpaid'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                statusFilter === tab 
                  ? 'bg-blue-600 text-white shadow-xs' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-4">Invoice No</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Customer Name</th>
                <th className="py-3 px-4">Items Summary</th>
                <th className="py-3 px-4 text-right">Taxable</th>
                <th className="py-3 px-4 text-right">GST</th>
                <th className="py-3 px-4 text-right">Grand Total</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No matching invoices found.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map(inv => (
                  <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-blue-900">
                      {inv.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {inv.date}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{inv.customerName}</p>
                      <p className="text-[11px] text-slate-500">{inv.customerPhone}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {(Array.isArray(inv.items) ? inv.items : []).map(i => `${i.productName} (${i.quantity})`).join(', ')}
                      {inv.emptyReturnedTotal > 0 && (
                        <span className="block text-[10px] text-emerald-700 font-medium">
                          Empty Returned: {inv.emptyReturnedTotal} Cyl
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600 font-medium">
                      {formatINR(inv.taxableTotal)}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600 font-medium">
                      {formatINR(inv.totalGst)}
                    </td>
                    <td className="py-3 px-4 text-right font-black text-slate-900 text-sm">
                      {formatINR(inv.grandTotal)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {inv.status === 'Cancelled' || inv.status === 'Draft' ? (
                        <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                          {inv.status}
                        </span>
                      ) : (
                        <select
                          aria-label={`Payment status for ${inv.invoiceNumber}`}
                          value={inv.status}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'Paid' || val === 'Unpaid') {
                              handleQuickPaymentStatusChange(inv, val);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer outline-none border ${
                            inv.status === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : inv.status === 'Partially Paid'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          <option value="Paid">Paid</option>
                          {inv.status === 'Partially Paid' && (
                            <option value="Partially Paid" disabled>Partially Paid</option>
                          )}
                          <option value="Unpaid">Unpaid</option>
                        </select>
                      )}
                      <span className="block text-[10px] font-semibold text-slate-500 mt-0.5">
                        via {inv.paymentMode}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* View / Preview Invoice */}
                        <button
                          type="button"
                          onClick={() => onSelectInvoice(inv)}
                          className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                          title="View / Preview Invoice"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {/* Edit Invoice */}
                        <button
                          type="button"
                          onClick={() => openEditInvoice(inv)}
                          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                          title="Edit GST Invoice"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {/* Delete Invoice */}
                        <button
                          type="button"
                          onClick={() => handleDeleteInvoice(inv)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Invoice"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        {/* Direct PDF Download */}
                        <button
                          type="button"
                          onClick={() => lpgPdfGenerator.downloadInvoicePdf(inv, agency)}
                          className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="Download Invoice Vector PDF file"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        {/* WhatsApp PDF Share Modal */}
                        <button
                          type="button"
                          onClick={() => onSendWhatsApp(inv)}
                          className="flex items-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold px-2.5 py-1.5 rounded-lg border border-emerald-200 transition-colors cursor-pointer"
                          title="Send GST invoice in PDF file to WhatsApp"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">WhatsApp PDF</span>
                        </button>
                        {/* Print Invoice */}
                        <button
                          type="button"
                          onClick={() => onSelectInvoice(inv)}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                          title="Print Invoice"
                        >
                          <Printer className="w-4 h-4 text-blue-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit GST Invoice Modal */}
      {editingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditInvoice} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">Edit GST Invoice {editingInvoice.invoiceNumber}</h3>
                <p className="text-[11px] text-amber-300 font-semibold">Party: {editingInvoice.customerName}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingInvoice(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Invoice Date</label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={e => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    required
                    value={editDueDate}
                    onChange={e => setEditDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Mode (CRM)</label>
                  <select
                    value={editPaymentMode}
                    onChange={e => setEditPaymentMode(e.target.value as Invoice['paymentMode'])}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold outline-none"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Credit">Credit</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700">Amount Paid (₹ CRM)</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditAmountPaid(editTotals.grandTotal);
                          if (editPaymentMode === 'Credit') setEditPaymentMode('Cash');
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                          editTotals.status === 'Paid'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        Paid
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditAmountPaid(0)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                          editTotals.status === 'Unpaid'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        Unpaid
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editAmountPaid}
                    onChange={e => setEditAmountPaid(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-emerald-800 outline-none"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500 font-bold">
                    <tr>
                      <th className="py-2 px-3">Item Description</th>
                      <th className="py-2 px-2 w-20">Qty</th>
                      <th className="py-2 px-2 w-24">Rate (₹)</th>
                      <th className="py-2 px-2 w-24">Disc (₹)</th>
                      <th className="py-2 px-2 w-20">GST %</th>
                      <th className="py-2 px-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editItems.map((item, idx) => (
                      <tr key={item.id}>
                        <td className="py-2 px-3 font-semibold text-slate-900">{item.productName}</td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={e => handleEditItemChange(idx, 'quantity', Number(e.target.value))}
                            className="w-full px-2 py-1 border border-slate-300 rounded-lg font-bold text-center"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.rate}
                            onChange={e => handleEditItemChange(idx, 'rate', Number(e.target.value))}
                            className="w-full px-2 py-1 border border-slate-300 rounded-lg font-semibold text-right"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.discount}
                            onChange={e => handleEditItemChange(idx, 'discount', Number(e.target.value))}
                            className="w-full px-2 py-1 border border-slate-300 rounded-lg text-right"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={item.gstRate}
                            onChange={e => handleEditItemChange(idx, 'gstRate', Number(e.target.value))}
                            className="w-full px-2 py-1 border border-slate-300 rounded-lg font-semibold text-center"
                            title="Enter GST % (e.g. 0, 5, 12, 18, 28)"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-black text-slate-900">
                          {formatINR(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Invoice Remarks / Delivery Note</label>
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={e => setEditNotes(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl outline-none"
                    placeholder="Optional route or dispatch remarks..."
                  />
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Taxable Value:</span>
                    <span className="font-semibold">{formatINR(editTotals.taxableTotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Total GST:</span>
                    <span className="font-semibold">{formatINR(editTotals.totalGst)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-black text-[#061A48] pt-1 border-t border-slate-200">
                    <span>Grand Total:</span>
                    <span>{formatINR(editTotals.grandTotal)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] font-bold text-slate-700 pt-1">
                    <span>CRM Status: {editTotals.status}</span>
                    <span className="text-rose-600">Balance Due: {formatINR(editTotals.amountDue)}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingInvoice(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#061A48] hover:bg-blue-900 text-white font-bold cursor-pointer"
              >
                Save Bill
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

