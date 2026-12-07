import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import { UserPlus, Save, Phone, MapPin, User, CheckCircle2, ArrowLeft, Users } from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Customer } from '../types';

interface AddCustomerViewProps {
  onSaved?: () => void;
  onViewCustomers?: () => void;
}

export const AddCustomerView: React.FC<AddCustomerViewProps> = ({ onSaved, onViewCustomers }) => {
  const { customers, addCustomer } = useLPGStore();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  const reset = () => {
    setName('');
    setPhone('');
    setAddress('');
    setError('');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedAddress = address.trim();

    if (!trimmedName) {
      setError('Customer name is required.');
      return;
    }
    if (!trimmedPhone) {
      setError('Phone number is required.');
      return;
    }
    if (!trimmedAddress) {
      setError('Address is required.');
      return;
    }

    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      code: nextSequentialCode(customers.map(c => c.code), n => `MAE-C-${String(n).padStart(3, '0')}`, 100),
      name: trimmedName,
      phone: trimmedPhone,
      category: 'Walk-in',
      address: trimmedAddress,
      city: 'Anjar',
      state: 'Gujarat',
      stateCode: '24',
      pincode: '370110',
      cylinderHolding: {
        domestic14kg: 0,
        commercial19kg: 0,
        commercial47kg: 0,
      },
      securityDeposit: 0,
      creditLimit: 30000,
      creditDays: 15,
      outstandingBalance: 0,
      status: 'Active',
      createdAt: todayLocalISO(),
    };

    addCustomer(newCustomer);
    setSavedMsg(`Customer "${trimmedName}" saved successfully to system & drive memory.`);
    reset();
    if (onSaved) onSaved();
    setTimeout(() => setSavedMsg(''), 4000);
  };

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">Add New Customer</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Register a new customer with Name, Phone Number and Address. Saved to system &amp; drive memory.
              </p>
            </div>
          </div>
        </div>
        {onViewCustomers && (
          <button
            type="button"
            onClick={onViewCustomers}
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>View Customer List</span>
          </button>
        )}
      </div>

      {/* Success message */}
      {savedMsg && (
        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {/* Form Card */}
      <form onSubmit={handleSave} className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5">
        <h3 className="font-bold text-sm text-slate-800 border-b pb-2">Customer Details</h3>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-lg text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Name */}
        <div>
          <label className="block font-bold text-slate-700 mb-1.5 text-xs">
            Customer Name <span className="text-rose-600">*</span>
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter customer / business name"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 font-medium focus:border-blue-500 focus:bg-white outline-none"
              required
            />
          </div>
        </div>

        {/* Phone */}
        <div>
          <label className="block font-bold text-slate-700 mb-1.5 text-xs">
            Phone Number <span className="text-rose-600">*</span>
          </label>
          <div className="relative">
            <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Enter mobile number (e.g. 98250XXXXX)"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 font-medium focus:border-blue-500 focus:bg-white outline-none"
              required
            />
          </div>
        </div>

        {/* Address */}
        <div>
          <label className="block font-bold text-slate-700 mb-1.5 text-xs">
            Address <span className="text-rose-600">*</span>
          </label>
          <div className="relative">
            <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Enter full address"
              rows={3}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 font-medium focus:border-blue-500 focus:bg-white outline-none resize-none"
              required
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
          <button
            type="submit"
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-xl text-sm font-bold shadow-sm shadow-blue-600/30 transition-all cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Save Customer</span>
          </button>
          <button
            type="button"
            onClick={reset}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Clear
          </button>
          {onViewCustomers && (
            <button
              type="button"
              onClick={onViewCustomers}
              className="ml-auto flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
            >
              <span>Go to Customer List</span>
              <ArrowLeft className="w-4 h-4 rotate-180" />
            </button>
          )}
        </div>

        <p className="text-[11px] text-slate-500">
          Note: Customer is saved to the local system and automatically synced to cloud/drive memory (GitHub database). It will appear in the Customer list immediately.
        </p>
      </form>
    </div>
  );
};
