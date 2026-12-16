import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import {
  CreditCard, 
  Plus, 
  Search, 
  CheckCircle, 
  Clock, 
  ArrowUpRight, 
  DollarSign, 
  Filter, 
  Download,
  Receipt,
  Eye,
  Pencil,
  Trash2,
  X
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { PaymentReceipt } from '../types';
import { formatINR } from '../utils/gstCalculator';
import { showToast, confirmDialog } from '../utils/toast';

/**
 * Legacy receipt series floor. The store's dominant floor for receipts is 82;
 * there is no shared floor constant in utils/numbering.ts. Keep this as the
 * single view-level floor (it used to be 83 here) so view and store numbering
 * cannot drift apart.
 */
const RECEIPT_NUMBER_FLOOR = 82;

export const PaymentsView: React.FC = () => {
  const { receipts, invoices, customers, products, addPaymentReceipt, updatePaymentReceipt, deletePaymentReceipt } = useLPGStore();
  const [showModal, setShowModal] = useState(false);
  const [viewingReceipt, setViewingReceipt] = useState<PaymentReceipt | null>(null);
  const [editingReceipt, setEditingReceipt] = useState<PaymentReceipt | null>(null);

  // Modal State
  const cylinderProducts = products.filter(p => p.category === 'LPG Cylinder');
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [amount, setAmount] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<PaymentReceipt['paymentMode']>('UPI');
  const [referenceNo, setReferenceNo] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [emptyCylindersReturned, setEmptyCylindersReturned] = useState<number>(0);
  const [cylinderProductId, setCylinderProductId] = useState<string>(cylinderProducts[0]?.id || '');

  React.useEffect(() => {
    if (customers.length > 0 && !customers.some(c => c.id === customerId)) {
      setCustomerId(customers[0].id);
    }
  }, [customers, customerId]);

  React.useEffect(() => {
    if (cylinderProducts.length > 0 && !cylinderProducts.some(p => p.id === cylinderProductId)) {
      setCylinderProductId(cylinderProducts[0].id);
    }
  }, [cylinderProducts, cylinderProductId]);

  // Edit Receipt State
  const [editDate, setEditDate] = useState('');
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editAmount, setEditAmount] = useState<number>(0);
  const [editMode, setEditMode] = useState<PaymentReceipt['paymentMode']>('UPI');
  const [editRefNo, setEditRefNo] = useState('');
  const [editEmptyCount, setEditEmptyCount] = useState<number>(0);
  const [editCylId, setEditCylId] = useState<string>('');

  const openEditReceipt = (r: PaymentReceipt) => {
    setEditingReceipt(r);
    setEditDate(r.date);
    setEditCustomerId(r.customerId);
    setEditAmount(r.amount);
    setEditMode(r.paymentMode);
    setEditRefNo(r.referenceNo || '');
    setEditEmptyCount(r.emptyCylindersReturned || 0);
    setEditCylId(r.cylinderProductId || cylinderProducts[0]?.id || '');
  };

  const handleSaveEditReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReceipt) return;
    const safeAmt = Number(editAmount);
    if (!Number.isFinite(safeAmt) || safeAmt <= 0) {
      showToast('Please enter a payment amount greater than ₹0.');
      return;
    }
    const cust = customers.find(c => c.id === editCustomerId);
    const cyl = cylinderProducts.find(p => p.id === editCylId);
    const sameCustomer = !cust || cust.id === editingReceipt.customerId;
    updatePaymentReceipt({
      ...editingReceipt,
      date: editDate,
      customerId: cust ? cust.id : editingReceipt.customerId,
      customerName: cust ? cust.name : editingReceipt.customerName,
      invoiceId: sameCustomer ? editingReceipt.invoiceId : undefined,
      invoiceNumber: sameCustomer ? editingReceipt.invoiceNumber : undefined,
      amount: Number(safeAmt.toFixed(2)),
      paymentMode: editMode,
      referenceNo: editRefNo.trim() || undefined,
      emptyCylindersReturned: Math.max(0, Number(editEmptyCount) || 0),
      cylinderProductId: editEmptyCount > 0 ? cyl?.id : undefined,
      cylinderProductName: editEmptyCount > 0 ? (cyl?.cylinderWeight || cyl?.name) : undefined,
    });
    setEditingReceipt(null);
  };

  const handleDeleteReceipt = async (r: PaymentReceipt) => {
    if (await confirmDialog(`Delete Payment Receipt ${r.receiptNumber} (${r.customerName} - ${formatINR(r.amount)})?`)) {
      deletePaymentReceipt(r.id);
      if (viewingReceipt?.id === r.id) setViewingReceipt(null);
    }
  };

  const totalCollected = receipts.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const totalOutstanding = customers.reduce((a, c) => a + (c.outstandingBalance || 0), 0);
  const overdueCustomers = customers.filter(c => c.outstandingBalance > 0);

  const handleRecordReceipt = async () => {
    const cust = customers.find(c => c.id === customerId) || customers[0];
    if (!cust) {
      showToast('Please add a customer first before recording a payment receipt.');
      return;
    }
    const safeAmt = Number(amount);
    if (!Number.isFinite(safeAmt) || safeAmt <= 0) {
      showToast('Please enter a payment amount greater than ₹0.');
      return;
    }
    if (cust.outstandingBalance > 0 && safeAmt > cust.outstandingBalance) {
      if (!await confirmDialog(`Amount ₹${safeAmt} exceeds ${cust.name}'s current due (₹${cust.outstandingBalance}). Record full receipt anyway?`)) {
        return;
      }
    }

    const linkedInv = invoices.find(inv => inv.id === selectedInvoiceId);
    const selectedCyl = cylinderProducts.find(p => p.id === cylinderProductId) || cylinderProducts[0];
    const safeEmpties = Math.max(0, Number(emptyCylindersReturned) || 0);
    const receipt: PaymentReceipt = {
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      receiptNumber: nextSequentialCode(receipts.map(r => r.receiptNumber), n => `REC-${String(n).padStart(4, '0')}`, RECEIPT_NUMBER_FLOOR),
      date: todayLocalISO(),
      customerId: cust.id,
      customerName: cust.name,
      amount: Number(safeAmt.toFixed(2)),
      paymentMode,
      referenceNo: referenceNo || 'Counter Payment',
      invoiceId: linkedInv?.id || undefined,
      invoiceNumber: linkedInv?.invoiceNumber || undefined,
      emptyCylindersReturned: safeEmpties,
      cylinderProductId: safeEmpties > 0 ? selectedCyl?.id : undefined,
      cylinderProductName: safeEmpties > 0 ? selectedCyl?.name : undefined,
      receivedBy: 'Billing Cashier'
    };

    addPaymentReceipt(receipt, linkedInv?.id || undefined);
    setShowModal(false);
    setAmount(0);
    setReferenceNo('');
    setSelectedInvoiceId('');
    setEmptyCylindersReturned(0);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            Payments & Collections Management
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time tracking of UPI, Cash, and Bank receipts with customer ledger allocation
          </p>
        </div>

        <button
          onClick={() => {
            setSelectedInvoiceId('');
            setReferenceNo('');
            setEmptyCylindersReturned(0);
            const firstCust = customers.find(c => c.id === customerId) || customers[0];
            if (firstCust) setAmount(firstCust.outstandingBalance);
            setShowModal(true);
          }}
          className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm shadow-emerald-600/30 transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>+ Record Payment / Receipt</span>
        </button>
      </div>

      {/* 4 Financial Tiles (Reference: POS Screenshot) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Total Collected</p>
          <p className="text-2xl font-black text-emerald-950 mt-1">{formatINR(totalCollected)}</p>
          <p className="text-xs text-emerald-600 mt-1 flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Last 30 Days Settled</span>
          </p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Total Outstanding</p>
          <p className="text-2xl font-black text-amber-950 mt-1">{formatINR(totalOutstanding)}</p>
          <p className="text-xs text-slate-500 mt-1">Pending party receivables</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Invoices With Dues</p>
          <p className="text-2xl font-black text-blue-950 mt-1">
            {invoices.filter(i => (Number(i.amountDue) || 0) > 0 && i.status !== 'Cancelled').length} Invoices
          </p>
          <p className="text-xs text-blue-600 mt-1">Commercial & credit accounts</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Overdue Parties</p>
          <p className="text-2xl font-black text-rose-950 mt-1">
            {overdueCustomers.length} Parties
          </p>
          <p className="text-xs text-rose-600 mt-1">Exceeding credit terms</p>
        </div>
      </div>

      {/* Dual Panel: Recent Collections vs Outstanding Dues (POS Screenshot layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Recent Payments Received */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <h3 className="font-bold text-sm text-slate-900">Recent Payments Received</h3>
            <span className="text-xs text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full font-bold">
              {receipts.length} Receipts
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                  <th className="pb-2">Receipt No</th>
                  <th className="pb-2">Customer</th>
                  <th className="pb-2">Mode</th>
                  <th className="pb-2 text-right">Amount</th>
                  <th className="pb-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {receipts.map(r => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-mono text-blue-900 font-bold">{r.receiptNumber}</td>
                    <td className="py-2.5">
                      <p className="font-bold text-slate-900">{r.customerName}</p>
                      <p className="text-[10px] text-slate-500">{r.date}</p>
                    </td>
                    <td className="py-2.5">
                      <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[10px] font-semibold">
                        {r.paymentMode}
                      </span>
                      {(r.emptyCylindersReturned || 0) > 0 && (
                        <span className="block text-[10px] text-emerald-700 font-bold mt-0.5">
                          +{r.emptyCylindersReturned} Empty Bottle(s)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right font-black text-emerald-800 text-sm">
                      {formatINR(r.amount)}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingReceipt(r)}
                          className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                          title="View / Preview Receipt Voucher"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditReceipt(r)}
                          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                          title="Edit Receipt"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteReceipt(r)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Receipt"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Outstanding Dues & Aging */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <h3 className="font-bold text-sm text-slate-900">Outstanding Party Receivables</h3>
            <span className="text-xs text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full font-bold">
              Action Required
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                  <th className="pb-2">Customer / Business</th>
                  <th className="pb-2">Category</th>
                  <th className="pb-2 text-right">Due Amount</th>
                  <th className="pb-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overdueCustomers.map(c => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-2.5">
                      <p className="font-bold text-slate-900">{c.name}</p>
                      <p className="text-[10px] text-slate-500">Phone: {c.phone}</p>
                    </td>
                    <td className="py-2.5">
                      <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-medium">
                        {c.category}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-black text-amber-900 text-sm">
                      {formatINR(c.outstandingBalance)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => {
                          setSelectedInvoiceId('');
                          setReferenceNo('');
                          setEmptyCylindersReturned(0);
                          setCustomerId(c.id);
                          setAmount(c.outstandingBalance);
                          setShowModal(true);
                        }}
                        className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold px-2.5 py-1 rounded-lg text-[11px] border border-emerald-200 transition-colors"
                      >
                        + Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Record Payment Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">
              Record Customer Receipt & Payment
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Customer Party:</label>
                <select
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    setSelectedInvoiceId('');
                    const cust = customers.find(c => c.id === e.target.value);
                    if (cust) setAmount(cust.outstandingBalance);
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold text-slate-900 outline-none"
                >
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Due: ₹{c.outstandingBalance})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Link to Unpaid Invoice (Optional):</label>
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    setSelectedInvoiceId(invId);
                    const inv = invoices.find(i => i.id === invId);
                    if (inv && inv.amountDue > 0) setAmount(inv.amountDue);
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-800 outline-none"
                >
                  <option value="">General On-Account Payment</option>
                  {invoices
                    .filter(i => i.customerId === customerId && (Number(i.amountDue) || 0) > 0 && i.status !== 'Cancelled')
                    .map(i => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} — Due ₹{i.amountDue} ({i.date})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Amount Received (₹):</label>
                <input 
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900 text-base outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method:</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="UPI">UPI / QR Code</option>
                    <option value="Cash">Cash in Hand</option>
                    <option value="Bank Transfer">Bank NEFT/RTGS</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reference / UTR No:</label>
                  <input 
                    type="text"
                    placeholder="e.g. UPI-9821948"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                  />
                </div>
              </div>

              {/* Empty Bottles Received During Payment */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div>
                  <label className="block font-bold text-emerald-900 mb-1">
                    Empty Bottles Received:
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={emptyCylindersReturned}
                    onChange={(e) => setEmptyCylindersReturned(Math.max(0, Number(e.target.value)))}
                    className="w-full bg-white border border-emerald-300 rounded-xl p-2 font-bold text-emerald-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-emerald-900 mb-1">
                    Bottle / Cylinder Variant:
                  </label>
                  <select
                    value={cylinderProductId}
                    onChange={(e) => setCylinderProductId(e.target.value)}
                    className="w-full bg-white border border-emerald-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    {cylinderProducts.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.cylinderWeight || p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setShowModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={handleRecordReceipt}
                className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-md"
              >
                Save & Issue Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View / Preview Payment Receipt Modal */}
      {viewingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">Payment Receipt {viewingReceipt.receiptNumber}</h3>
                <p className="text-[11px] text-amber-300 font-semibold">Date: {viewingReceipt.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center">
                <p className="text-[10px] uppercase font-bold text-emerald-700">Amount Received</p>
                <p className="text-2xl font-black text-emerald-900 mt-0.5">{formatINR(viewingReceipt.amount)}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer Party:</span>
                  <span className="font-bold text-slate-900">{viewingReceipt.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment Mode:</span>
                  <span className="font-bold text-slate-900">{viewingReceipt.paymentMode}</span>
                </div>
                {viewingReceipt.referenceNo && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Reference / UTR:</span>
                    <span className="font-mono font-bold text-blue-900">{viewingReceipt.referenceNo}</span>
                  </div>
                )}
                {(viewingReceipt.emptyCylindersReturned || 0) > 0 && (
                  <div className="flex justify-between pt-2 border-t border-slate-200">
                    <span className="text-emerald-800 font-bold">Empty Bottles Returned:</span>
                    <span className="font-black text-emerald-800">
                      {viewingReceipt.emptyCylindersReturned} Nos ({viewingReceipt.cylinderProductName || 'LPG Cylinder'})
                    </span>
                  </div>
                )}
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const r = viewingReceipt;
                  setViewingReceipt(null);
                  openEditReceipt(r);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
              >
                Edit Receipt
              </button>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Payment Receipt Modal */}
      {editingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditReceipt} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-sm font-black">Edit Receipt {editingReceipt.receiptNumber}</h3>
              <button
                type="button"
                onClick={() => setEditingReceipt(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Receipt Date</label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={e => setEditDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={editAmount}
                    onChange={e => setEditAmount(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-black text-emerald-800 outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer Party</label>
                <select
                  value={editCustomerId}
                  onChange={e => setEditCustomerId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                >
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={editMode}
                    onChange={e => setEditMode(e.target.value as PaymentReceipt['paymentMode'])}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="UPI">UPI / QR Code</option>
                    <option value="Cash">Cash in Hand</option>
                    <option value="Bank Transfer">Bank NEFT/RTGS</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reference / UTR No</label>
                  <input
                    type="text"
                    value={editRefNo}
                    onChange={e => setEditRefNo(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div>
                  <label className="block font-bold text-emerald-900 mb-1">Empty Bottles Received</label>
                  <input
                    type="number"
                    min="0"
                    value={editEmptyCount}
                    onChange={e => setEditEmptyCount(Math.max(0, Number(e.target.value)))}
                    className="w-full bg-white border border-emerald-300 rounded-xl p-2 font-bold text-emerald-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-emerald-900 mb-1">Cylinder Variant</label>
                  <select
                    value={editCylId}
                    onChange={e => setEditCylId(e.target.value)}
                    className="w-full bg-white border border-emerald-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    {cylinderProducts.map(p => (
                      <option key={p.id} value={p.id}>{p.cylinderWeight || p.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingReceipt(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold bg-[#061A48] hover:bg-blue-900 text-white rounded-xl shadow-md cursor-pointer"
              >
                Update Receipt
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
