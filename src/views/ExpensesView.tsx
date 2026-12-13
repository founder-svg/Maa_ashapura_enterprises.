import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import {
  Package, 
  Plus, 
  DollarSign, 
  Calendar, 
  CreditCard,
  TrendingDown,
  Eye,
  Pencil,
  Trash2,
  X
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Expense } from '../types';
import { formatINR } from '../utils/gstCalculator';
import { showToast, confirmDialog } from '../utils/toast';

export const ExpensesView: React.FC = () => {
  const { expenses, addExpense, updateExpense, deleteExpense } = useLPGStore();
  const [showAddModal, setShowAddModal] = useState(false);
  const [viewingExpense, setViewingExpense] = useState<Expense | null>(null);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);

  // Form State
  const [category, setCategory] = useState<Expense['category']>('Fuel & Transport');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [paidTo, setPaidTo] = useState('');
  const [paymentMode, setPaymentMode] = useState<Expense['paymentMode']>('UPI');

  // Edit Form State
  const [editDate, setEditDate] = useState('');
  const [editCategory, setEditCategory] = useState<Expense['category']>('Fuel & Transport');
  const [editDescription, setEditDescription] = useState('');
  const [editAmount, setEditAmount] = useState<number>(0);
  const [editPaidTo, setEditPaidTo] = useState('');
  const [editPaymentMode, setEditPaymentMode] = useState<Expense['paymentMode']>('UPI');

  const openEditExpense = (exp: Expense) => {
    setEditingExpense(exp);
    setEditDate(exp.date);
    setEditCategory(exp.category);
    setEditDescription(exp.description);
    setEditAmount(exp.amount);
    setEditPaidTo(exp.paidTo);
    setEditPaymentMode(exp.paymentMode);
  };

  const handleSaveEditExpense = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editingExpense) return;
    const cleanDesc = editDescription.trim();
    const safeAmt = Number(editAmount);
    if (!Number.isFinite(safeAmt) || safeAmt <= 0 || !cleanDesc) {
      showToast('Please enter a valid description and expense amount greater than ₹0.');
      return;
    }
    updateExpense({
      ...editingExpense,
      date: editDate,
      category: editCategory,
      description: cleanDesc,
      amount: Number(safeAmt.toFixed(2)),
      paidTo: editPaidTo.trim() || 'Vendor',
      paymentMode: editPaymentMode,
    });
    setEditingExpense(null);
  };

  const handleDeleteExpense = async (exp: Expense) => {
    if (await confirmDialog(`Delete Expense Voucher ${exp.voucherNo} (${exp.description} - ${formatINR(exp.amount)})?`)) {
      deleteExpense(exp.id);
      if (viewingExpense?.id === exp.id) setViewingExpense(null);
    }
  };

  const totalExpense = expenses.reduce((a, e) => a + (Number(e.amount) || 0), 0);

  const handleSaveExpense = () => {
    const cleanDesc = description.trim();
    const safeAmt = Number(amount);
    if (!Number.isFinite(safeAmt) || safeAmt <= 0 || !cleanDesc) {
      showToast('Please enter a valid description and expense amount greater than ₹0.');
      return;
    }
    const newExp: Expense = {
      id: `exp-${Date.now()}`,
      date: todayLocalISO(),
      category,
      description: cleanDesc,
      amount: Number(safeAmt.toFixed(2)),
      paidTo: paidTo.trim() || 'Vendor',
      paymentMode,
      voucherNo: nextSequentialCode(expenses.map(e => e.voucherNo), n => `VCH-EXP-${String(n).padStart(3, '0')}`, 81)
    };

    addExpense(newExp);
    setShowAddModal(false);
    setDescription('');
    setAmount(0);
    setPaidTo('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            Agency Expenses & Cashbook
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Log fuel for delivery pick-ups, driver wages, godown rent, and cylinder safety maintenance
          </p>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm shadow-blue-600/30 transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>+ Record Daily Expense</span>
        </button>
      </div>

      {/* Top Banner Metric */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex justify-between items-center">
        <div>
          <p className="text-xs font-bold uppercase text-slate-400">Total Operating Expenses</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{formatINR(totalExpense)}</p>
          <p className="text-xs text-slate-500 mt-1">Recorded across {expenses.length} vouchers</p>
        </div>
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
          <TrendingDown className="w-6 h-6" />
        </div>
      </div>

      {/* Expenses Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="py-3 px-4">Voucher No</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Description / Particulars</th>
                <th className="py-3 px-4">Paid To</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Amount (₹)</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map(e => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-bold text-blue-900">{e.voucherNo}</td>
                  <td className="py-3 px-4 text-slate-600">{e.date}</td>
                  <td className="py-3 px-4">
                    <span className="bg-slate-100 text-slate-800 font-semibold px-2 py-0.5 rounded text-[10px]">
                      {e.category}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-900">{e.description}</td>
                  <td className="py-3 px-4 text-slate-600">{e.paidTo}</td>
                  <td className="py-3 px-4 text-slate-600 font-medium">{e.paymentMode}</td>
                  <td className="py-3 px-4 text-right font-black text-slate-900 text-sm">
                    {formatINR(e.amount)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setViewingExpense(e)}
                        className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                        title="View / Preview Expense Voucher"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditExpense(e)}
                        className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                        title="Edit Expense Voucher"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(e)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Delete Expense"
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

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">
              Record Daily Operating Expense
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Expense Category:</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold text-slate-900 outline-none"
                >
                  <option value="Fuel & Transport">Fuel & Transport (Delivery Pick-ups)</option>
                  <option value="Driver Salary">Driver / Labor Daily Wages</option>
                  <option value="Godown Rent">Godown Rent & Maintenance</option>
                  <option value="Electricity & Utility">Electricity & Godown Utility</option>
                  <option value="Cylinder Maintenance">Cylinder Valve / O-Ring Spares</option>
                  <option value="Office & Tea">Office, Tea & Stationery</option>
                  <option value="Misc">Miscellaneous</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Description / Purpose:</label>
                <input 
                  type="text"
                  placeholder="e.g. Diesel for GJ-12-BV-4821"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹):</label>
                  <input 
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Mode:</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Paid To (Beneficiary):</label>
                <input 
                  type="text"
                  placeholder="e.g. BPCL Petrol Pump"
                  value={paidTo}
                  onChange={(e) => setPaidTo(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveExpense}
                className="px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-md"
              >
                Save Expense
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Expense Voucher Modal */}
      {viewingExpense && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">Expense Voucher {viewingExpense.voucherNo}</h3>
                <p className="text-[11px] text-amber-300 font-semibold">Date: {viewingExpense.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingExpense(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-center">
                <p className="text-[10px] uppercase font-bold text-rose-700">Voucher Amount</p>
                <p className="text-2xl font-black text-rose-900 mt-0.5">{formatINR(viewingExpense.amount)}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Category:</span>
                  <span className="font-bold text-slate-900">{viewingExpense.category}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Paid To:</span>
                  <span className="font-bold text-slate-900">{viewingExpense.paidTo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment Mode:</span>
                  <span className="font-bold text-slate-900">{viewingExpense.paymentMode}</span>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <span className="text-slate-500 block mb-0.5">Description / Particulars:</span>
                  <p className="font-semibold text-slate-900">{viewingExpense.description}</p>
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const exp = viewingExpense;
                  setViewingExpense(null);
                  openEditExpense(exp);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
              >
                Edit Voucher
              </button>
              <button
                type="button"
                onClick={() => setViewingExpense(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Expense Voucher Modal */}
      {editingExpense && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditExpense} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-sm font-black">Edit Expense {editingExpense.voucherNo}</h3>
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Voucher Date</label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={e => setEditDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={editCategory}
                    onChange={e => setEditCategory(e.target.value as Expense['category'])}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="Fuel & Transport">Fuel & Transport</option>
                    <option value="Driver Salary">Driver Salary</option>
                    <option value="Godown Rent">Godown Rent</option>
                    <option value="Electricity & Utility">Electricity & Utility</option>
                    <option value="Cylinder Maintenance">Cylinder Maintenance</option>
                    <option value="Office & Tea">Office & Tea</option>
                    <option value="Misc">Miscellaneous</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Description / Particulars *</label>
                <input
                  type="text"
                  required
                  value={editDescription}
                  onChange={e => setEditDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={editAmount}
                    onChange={e => setEditAmount(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Mode</label>
                  <select
                    value={editPaymentMode}
                    onChange={e => setEditPaymentMode(e.target.value as Expense['paymentMode'])}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Paid To (Beneficiary)</label>
                <input
                  type="text"
                  value={editPaidTo}
                  onChange={e => setEditPaidTo(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold bg-[#061A48] hover:bg-blue-900 text-white rounded-xl shadow-md cursor-pointer"
              >
                Update Expense
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
