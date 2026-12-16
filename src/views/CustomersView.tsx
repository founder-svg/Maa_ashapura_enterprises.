import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import {
  Users, 
  Plus, 
  Search, 
  Phone, 
  MapPin, 
  Building, 
  Flame, 
  CreditCard,
  Share2
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Customer, CustomerCategory } from '../types';
import { formatINR } from '../utils/gstCalculator';

import { Eye as ViewCustomerIcon, Pencil as EditCustomerIcon, Trash2 as DeleteCustomerIcon, X as CloseCustomerModalIcon, FileText as CustomerBillIcon } from 'lucide-react';
import { showToast, confirmDialog } from '../utils/toast';

interface CustomersViewProps {
  onShareStatement?: (customer: Customer) => void;
  onAddNewCustomer?: () => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ onShareStatement, onAddNewCustomer }) => {
  const { customers, invoices, addCustomer, updateCustomerWithCylinderStock, deleteCustomer } = useLPGStore();
  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);
  const [custCylForm, setCustCylForm] = useState({
    wentTotal: 0,
    commercial19kg: 0,
    domestic14kg: 0,
    commercial47kg: 0,
    emptyWithCustomer: 0,
    emptyReturnedNow: 0,
    syncToStock: true,
    remarks: ''
  });
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    city: '',
    state: 'Gujarat',
    stateCode: '24',
    category: 'Commercial' as Customer['category'],
    creditLimit: 50000,
    securityDeposit: 0,
    outstandingBalance: 0,
    domestic14kg: 0,
    commercial19kg: 0,
    commercial47kg: 0,
    wentTotal: 0,
    emptyWithCustomer: 0,
    syncToStock: true,
  });

  const openPreviewCustomer = (c: Customer) => {
    setViewingCustomer(c);
    const held19 = c.cylinderHolding?.commercial19kg || 0;
    const held14 = c.cylinderHolding?.domestic14kg || 0;
    const held47 = c.cylinderHolding?.commercial47kg || 0;
    const heldSum = held19 + held14 + held47;
    setCustCylForm({
      wentTotal: c.cylinderHolding?.wentTotal ?? heldSum,
      commercial19kg: held19,
      domestic14kg: held14,
      commercial47kg: held47,
      emptyWithCustomer: c.cylinderHolding?.emptyWithCustomer ?? 0,
      emptyReturnedNow: 0,
      syncToStock: true,
      remarks: ''
    });
  };

  const handleSaveCustomerCylinders = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!viewingCustomer) return;
    const returnedNow = Math.max(0, Number(custCylForm.emptyReturnedNow) || 0);
    const nextEmptyWithCust = Math.max(0, (Number(custCylForm.emptyWithCustomer) || 0) - returnedNow);
    const updated: Customer = {
      ...viewingCustomer,
      cylinderHolding: {
        commercial19kg: Math.max(0, Number(custCylForm.commercial19kg) || 0),
        domestic14kg: Math.max(0, Number(custCylForm.domestic14kg) || 0),
        commercial47kg: Math.max(0, Number(custCylForm.commercial47kg) || 0),
        wentTotal: Math.max(0, Number(custCylForm.wentTotal) || 0),
        emptyWithCustomer: nextEmptyWithCust,
      }
    };
    updateCustomerWithCylinderStock(updated, {
      syncToStock: custCylForm.syncToStock,
      emptyReturnedNow: returnedNow,
      remarks: custCylForm.remarks.trim() || undefined
    });
    setViewingCustomer(updated);
    setCustCylForm(f => ({
      ...f,
      emptyWithCustomer: nextEmptyWithCust,
      emptyReturnedNow: 0,
      remarks: ''
    }));
    showToast(
      custCylForm.syncToStock
        ? `Cylinder stock updated for ${updated.name} & synced to Godown Stock`
        : `Cylinder record updated for ${updated.name}`,
      'success'
    );
  };

  const openEditModal = (c: Customer) => {
    setEditingCustomer(c);
    const held19 = c.cylinderHolding?.commercial19kg || 0;
    const held14 = c.cylinderHolding?.domestic14kg || 0;
    const held47 = c.cylinderHolding?.commercial47kg || 0;
    setEditForm({
      name: c.name,
      phone: c.phone,
      email: c.email || '',
      gstin: c.gstin || '',
      address: c.address,
      city: c.city,
      state: c.state,
      stateCode: c.stateCode,
      category: c.category,
      creditLimit: c.creditLimit,
      securityDeposit: c.securityDeposit,
      outstandingBalance: c.outstandingBalance,
      domestic14kg: held14,
      commercial19kg: held19,
      commercial47kg: held47,
      wentTotal: c.cylinderHolding?.wentTotal ?? (held19 + held14 + held47),
      emptyWithCustomer: c.cylinderHolding?.emptyWithCustomer ?? 0,
      syncToStock: true,
    });
  };

  const handleSaveEdit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editingCustomer || !editForm.name.trim()) return;
    // Balance is authoritative in the store: a receipt/invoice may have changed it
    // while this modal was open. Never write back the stale form value.
    const currentBalance = customers.find(c => c.id === editingCustomer.id)?.outstandingBalance ?? editingCustomer.outstandingBalance;
    updateCustomerWithCylinderStock({
      ...editingCustomer,
      name: editForm.name.trim(),
      phone: editForm.phone.trim(),
      email: editForm.email.trim(),
      gstin: editForm.gstin.trim().toUpperCase(),
      address: editForm.address.trim(),
      city: editForm.city.trim(),
      state: editForm.state,
      stateCode: editForm.stateCode,
      category: editForm.category,
      creditLimit: Math.max(0, Number(editForm.creditLimit) || 0),
      securityDeposit: Math.max(0, Number(editForm.securityDeposit) || 0),
      outstandingBalance: currentBalance,
      cylinderHolding: {
        domestic14kg: Math.max(0, Number(editForm.domestic14kg) || 0),
        commercial19kg: Math.max(0, Number(editForm.commercial19kg) || 0),
        commercial47kg: Math.max(0, Number(editForm.commercial47kg) || 0),
        wentTotal: Math.max(0, Number(editForm.wentTotal) || 0),
        emptyWithCustomer: Math.max(0, Number(editForm.emptyWithCustomer) || 0),
      },
    }, { syncToStock: editForm.syncToStock });
    setEditingCustomer(null);
    showToast('Customer details & stock synced', 'success');
  };

  const handleDeleteCustomer = async (c: Customer) => {
    if (await confirmDialog(`Delete customer "${c.name}" from CRM master?`)) {
      deleteCustomer(c.id);
      if (viewingCustomer?.id === c.id) setViewingCustomer(null);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | CustomerCategory>('All');
  const [showAddModal, setShowAddModal] = useState(false);

  // Form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState<CustomerCategory>('Commercial');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [creditLimit, setCreditLimit] = useState(30000);

  const filteredCustomers = customers.filter(c => {
    const matchesSearch =
      (c.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.phone || '').includes(searchQuery) ||
      (c.gstin && c.gstin.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesCategory = categoryFilter === 'All' || c.category === categoryFilter;

    return matchesSearch && matchesCategory;
  });

  const handleSaveCustomer = () => {
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName || !cleanPhone) {
      showToast('Please enter both Customer Name and Mobile Phone.');
      return;
    }
    const codePrefixMap: Record<CustomerCategory, string> = {
      Commercial: 'MAE-C',
      Domestic: 'MAE-D',
      Industrial: 'MAE-I',
      Bulk: 'MAE-B',
      'Walk-in': 'MAE-W'
    };
    const catPrefix = codePrefixMap[category] || 'MAE-C';
    const newCust: Customer = {
      id: `cust-${Date.now()}`,
      code: nextSequentialCode(customers.map(c => c.code), n => `${catPrefix}-${String(n).padStart(3, '0')}`, 104),
      name: cleanName,
      phone: cleanPhone,
      category,
      address: address.trim(),
      city: 'Anjar',
      state: 'Gujarat',
      stateCode: '24',
      pincode: '370110',
      gstin: gstin.trim() || undefined,
      cylinderHolding: {
        domestic14kg: category === 'Domestic' ? 1 : 0,
        commercial19kg: category === 'Commercial' ? 4 : 0,
        commercial47kg: 0
      },
      securityDeposit: category === 'Commercial' ? 10000 : 2500,
      creditLimit: Math.max(0, Number(creditLimit) || 30000),
      creditDays: 15,
      outstandingBalance: 0,
      status: 'Active',
      createdAt: todayLocalISO()
    };

    addCustomer(newCust);
    setShowAddModal(false);
    setName('');
    setPhone('');
    setAddress('');
    setGstin('');
    setCategory('Commercial');
    setCreditLimit(30000);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            Customer & Commercial CRM Directory
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage domestic consumers, hotels, restaurants, factories, cylinder holdings, and credit balances
          </p>
        </div>

        <button
          onClick={() => (onAddNewCustomer ? onAddNewCustomer() : setShowAddModal(true))}
          className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm shadow-blue-600/30 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Customer</span>
        </button>
      </div>

      {/* Search & Filter */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            placeholder="Search party name, phone, GSTIN..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-transparent outline-none w-full text-slate-900 placeholder-slate-400"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto">
          {(['All', 'Commercial', 'Domestic', 'Industrial', 'Bulk', 'Walk-in'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setCategoryFilter(tab)}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                categoryFilter === tab 
                  ? 'bg-blue-600 text-white shadow-xs' 
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Customer Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCustomers.map(c => (
          <div key={c.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4 hover:border-blue-400 transition-all">
            <div>
              <div className="flex justify-between items-start">
                <div>
                  <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${
                    c.category === 'Commercial' ? 'bg-orange-50 text-orange-800 border-orange-200' :
                    c.category === 'Industrial' ? 'bg-purple-50 text-purple-800 border-purple-200' :
                    'bg-blue-50 text-blue-800 border-blue-200'
                  }`}>
                    {c.category}
                  </span>
                  <h3 className="font-extrabold text-slate-900 text-sm mt-1">{c.name}</h3>
                  <p className="text-[11px] text-slate-500 font-mono">{c.code}</p>
                </div>

                <div className="text-right">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Balance Due</p>
                  <p className={`font-black text-sm ${c.outstandingBalance > 0 ? 'text-amber-800' : 'text-emerald-700'}`}>
                    {formatINR(c.outstandingBalance)}
                  </p>
                </div>
              </div>

              <div className="mt-3 space-y-1 text-xs text-slate-600">
                <p className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>{c.phone}</span>
                </p>
                <p className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  <span className="truncate">{c.address}, {c.city}</span>
                </p>
                {c.gstin && (
                  <p className="text-[11px] font-mono font-semibold text-blue-900">
                    GSTIN: {c.gstin}
                  </p>
                )}
              </div>

              {/* Cylinders with Customer */}
              <div className="mt-3 p-2.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Cylinders with Customer:</span>
                  <span className="font-bold text-slate-900">
                    {(c.cylinderHolding?.commercial19kg || 0) > 0 && `${c.cylinderHolding?.commercial19kg}x 19kg `}
                    {(c.cylinderHolding?.domestic14kg || 0) > 0 && `${c.cylinderHolding?.domestic14kg}x 14.2kg `}
                    {(c.cylinderHolding?.commercial47kg || 0) > 0 && `${c.cylinderHolding?.commercial47kg}x 47.5kg`}
                    {(c.cylinderHolding?.commercial19kg || 0) === 0 && (c.cylinderHolding?.domestic14kg || 0) === 0 && (c.cylinderHolding?.commercial47kg || 0) === 0 && '0 Nos'}
                  </span>
                </div>
                {((c.cylinderHolding?.wentTotal || 0) > 0 || (c.cylinderHolding?.emptyWithCustomer || 0) > 0) && (
                  <div className="flex justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                    <span>Went: <strong className="text-slate-800">{c.cylinderHolding?.wentTotal || 0}</strong></span>
                    <span>Empty: <strong className="text-amber-700">{c.cylinderHolding?.emptyWithCustomer || 0}</strong></span>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-between items-center text-xs gap-2">
              <span className="text-slate-400 font-medium">Credit Limit: ₹{(Number(c.creditLimit)||0).toLocaleString()}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openPreviewCustomer(c)}
                  className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                  title="View / Preview Customer Profile & Ledger"
                >
                  <ViewCustomerIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(c)}
                  className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                  title="Edit Customer Details"
                >
                  <EditCustomerIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteCustomer(c)}
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  title="Delete Customer"
                >
                  <DeleteCustomerIcon className="w-3.5 h-3.5" />
                </button>
                <button 
                  type="button"
                  onClick={() => onShareStatement && onShareStatement(c)} 
                  className="text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1 cursor-pointer pl-1"
                  title="Send official Customer Ledger Statement PDF to WhatsApp"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Statement PDF</span>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Preview Customer Profile Modal */}
      {viewingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black tracking-wide">{viewingCustomer.name}</h3>
                <p className="text-[11px] text-amber-300 font-semibold">
                  {viewingCustomer.category} Customer • {viewingCustomer.gstin || 'Unregistered / Consumer'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingCustomer(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <CloseCustomerModalIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Outstanding</p>
                  <p className="text-sm font-black text-rose-600 mt-0.5">₹{(Number(viewingCustomer.outstandingBalance)||0).toLocaleString()}</p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Cylinders Held / Went / Empty</p>
                  <p className="text-sm font-black text-blue-900 mt-0.5">
                    {(viewingCustomer.cylinderHolding?.domestic14kg || 0) + (viewingCustomer.cylinderHolding?.commercial19kg || 0) + (viewingCustomer.cylinderHolding?.commercial47kg || 0)} Held
                  </p>
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    Went: <strong>{viewingCustomer.cylinderHolding?.wentTotal ?? ((viewingCustomer.cylinderHolding?.domestic14kg || 0) + (viewingCustomer.cylinderHolding?.commercial19kg || 0) + (viewingCustomer.cylinderHolding?.commercial47kg || 0))}</strong> • Empty: <strong className="text-amber-700">{viewingCustomer.cylinderHolding?.emptyWithCustomer || 0}</strong>
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    19kg: {viewingCustomer.cylinderHolding?.commercial19kg || 0} • 14.2kg: {viewingCustomer.cylinderHolding?.domestic14kg || 0} • 47.5kg: {viewingCustomer.cylinderHolding?.commercial47kg || 0}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Credit Limit</p>
                  <p className="text-sm font-black text-slate-800 mt-0.5">₹{(Number(viewingCustomer.creditLimit)||0).toLocaleString()}</p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Security Deposit</p>
                  <p className="text-sm font-black text-emerald-700 mt-0.5">₹{(Number(viewingCustomer.securityDeposit)||0).toLocaleString()}</p>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                <p className="font-bold text-slate-700">Contact & GST Details</p>
                <p className="text-slate-600">Phone: <span className="font-semibold text-slate-900">{viewingCustomer.phone}</span> {viewingCustomer.email ? `• Email: ${viewingCustomer.email}` : ''}</p>
                <p className="text-slate-600">Address: <span className="font-semibold text-slate-900">{viewingCustomer.address}, {viewingCustomer.city}, {viewingCustomer.state} ({viewingCustomer.stateCode})</span></p>
              </div>

              {/* Fill / Update Customer Cylinders & Sync to Stock */}
              <form onSubmit={handleSaveCustomerCylinders} className="bg-blue-50/60 border border-blue-200 rounded-xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-black text-[#061A48] flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-orange-500" />
                    <span>Fill Customer Cylinders (Went / Has / Empty) &amp; Sync Stock</span>
                  </p>
                  <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={custCylForm.syncToStock}
                      onChange={e => setCustCylForm(f => ({ ...f, syncToStock: e.target.checked }))}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Sync to Godown Stock</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Cylinders Went (Total)</label>
                    <input
                      type="number"
                      min="0"
                      value={custCylForm.wentTotal}
                      onChange={e => setCustCylForm(f => ({ ...f, wentTotal: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Customer Has (19kg)</label>
                    <input
                      type="number"
                      min="0"
                      value={custCylForm.commercial19kg}
                      onChange={e => setCustCylForm(f => ({ ...f, commercial19kg: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Customer Has (14.2kg)</label>
                    <input
                      type="number"
                      min="0"
                      value={custCylForm.domestic14kg}
                      onChange={e => setCustCylForm(f => ({ ...f, domestic14kg: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Customer Has (47.5kg)</label>
                    <input
                      type="number"
                      min="0"
                      value={custCylForm.commercial47kg}
                      onChange={e => setCustCylForm(f => ({ ...f, commercial47kg: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-amber-800 mb-0.5">Empty with Customer</label>
                    <input
                      type="number"
                      min="0"
                      value={custCylForm.emptyWithCustomer}
                      onChange={e => setCustCylForm(f => ({ ...f, emptyWithCustomer: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 bg-amber-50 border border-amber-300 rounded-lg font-bold text-amber-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-emerald-800 mb-0.5">Empty Returned Now</label>
                    <input
                      type="number"
                      min="0"
                      value={custCylForm.emptyReturnedNow}
                      onChange={e => setCustCylForm(f => ({ ...f, emptyReturnedNow: Number(e.target.value) }))}
                      className="w-full px-2.5 py-1.5 bg-emerald-50 border border-emerald-300 rounded-lg font-bold text-emerald-900"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Optional remark (e.g. Driver Ramesh collected 2 empty)"
                    value={custCylForm.remarks}
                    onChange={e => setCustCylForm(f => ({ ...f, remarks: e.target.value }))}
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px]"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-xl bg-[#061A48] hover:bg-blue-900 text-white font-bold cursor-pointer"
                  >
                    Save Cylinder Entry &amp; Sync Stock
                  </button>
                </div>
              </form>

              <div>
                <p className="font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                  <CustomerBillIcon className="w-3.5 h-3.5 text-blue-700" />
                  <span>Recent Customer Invoices ({invoices.filter(i => i.customerId === viewingCustomer.id).length})</span>
                </p>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Invoice No</th>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {invoices.filter(i => i.customerId === viewingCustomer.id).slice(0, 8).map(inv => (
                        <tr key={inv.id}>
                          <td className="py-2 px-3 font-mono font-bold text-blue-900">{inv.invoiceNumber}</td>
                          <td className="py-2 px-3 text-slate-600">{inv.date}</td>
                          <td className="py-2 px-3 font-semibold">{inv.status}</td>
                          <td className="py-2 px-3 text-right font-bold">₹{(Number(inv.grandTotal)||0).toLocaleString()}</td>
                        </tr>
                      ))}
                      {invoices.filter(i => i.customerId === viewingCustomer.id).length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-400">No invoices billed yet for this customer.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = viewingCustomer;
                  setViewingCustomer(null);
                  openEditModal(target);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
              >
                Edit Customer
              </button>
              <button
                type="button"
                onClick={() => setViewingCustomer(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-sm font-black">Edit Customer: {editingCustomer.name}</h3>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <CloseCustomerModalIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[75vh] overflow-y-auto">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Party / Business Name *</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Phone Number *</label>
                <input
                  type="text"
                  required
                  value={editForm.phone}
                  onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer Category</label>
                <select
                  value={editForm.category}
                  onChange={e => setEditForm(f => ({ ...f, category: e.target.value as Customer['category'] }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                >
                  <option value="Commercial">Commercial</option>
                  <option value="Industrial">Industrial</option>
                  <option value="Domestic">Domestic</option>
                  <option value="Bulk">Bulk</option>
                  <option value="Walk-in">Walk-in</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={editForm.gstin}
                  onChange={e => setEditForm(f => ({ ...f, gstin: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl uppercase focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={editForm.address}
                  onChange={e => setEditForm(f => ({ ...f, address: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={editForm.city}
                  onChange={e => setEditForm(f => ({ ...f, city: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Credit Limit (₹)</label>
                <input
                  type="number"
                  value={editForm.creditLimit}
                  onChange={e => setEditForm(f => ({ ...f, creditLimit: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Outstanding Balance (₹)</label>
                <input
                  type="number"
                  value={editForm.outstandingBalance}
                  readOnly
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-slate-100 text-slate-600 cursor-not-allowed focus:outline-none"
                />
                <p className="text-[10px] text-slate-500 mt-1">Updated automatically from invoices &amp; receipts.</p>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">19kg Commercial Held</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.commercial19kg}
                  onChange={e => setEditForm(f => ({ ...f, commercial19kg: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">14.2kg Domestic Held</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.domestic14kg}
                  onChange={e => setEditForm(f => ({ ...f, domestic14kg: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">47.5kg Bulk Held</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.commercial47kg}
                  onChange={e => setEditForm(f => ({ ...f, commercial47kg: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Total Cylinders Went</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.wentTotal}
                  onChange={e => setEditForm(f => ({ ...f, wentTotal: Number(e.target.value) }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-bold text-amber-800 mb-1">Empty with Customer</label>
                <input
                  type="number"
                  min="0"
                  value={editForm.emptyWithCustomer}
                  onChange={e => setEditForm(f => ({ ...f, emptyWithCustomer: Number(e.target.value) }))}
                  className="w-full px-3 py-2 bg-amber-50 border border-amber-300 rounded-xl focus:outline-none focus:border-amber-600"
                />
              </div>
              <div className="sm:col-span-2 flex items-center pt-1">
                <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.syncToStock}
                    onChange={e => setEditForm(f => ({ ...f, syncToStock: e.target.checked }))}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Sync cylinder holding changes to Godown Stock &amp; Movement Ledger</span>
                </label>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#061A48] hover:bg-blue-900 text-white font-bold cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Customer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">
              Register New LPG Customer / Business
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer / Hotel / Firm Name:</label>
                <input 
                  type="text"
                  placeholder="e.g. Hotel Krishna Park"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold text-slate-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mobile Phone:</label>
                  <input 
                    type="text"
                    placeholder="98250XXXXX"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category:</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CustomerCategory)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="Commercial">Commercial (Hotels/Dhabas)</option>
                    <option value="Domestic">Domestic Consumer</option>
                    <option value="Industrial">Industrial Unit</option>
                    <option value="Bulk">Bulk / Wholesale</option>
                    <option value="Walk-in">Walk-in</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Street Address:</label>
                <input 
                  type="text"
                  placeholder="e.g. Near Bus Stand, Anjar"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GSTIN (Optional):</label>
                  <input 
                    type="text"
                    placeholder="24AABCH..."
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none uppercase font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Credit Limit (₹):</label>
                  <input
                    type="number"
                    min="0"
                    step="500"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  />
                </div>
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
                onClick={handleSaveCustomer}
                className="px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-md"
              >
                Save Customer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
