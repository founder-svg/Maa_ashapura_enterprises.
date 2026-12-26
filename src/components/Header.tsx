import React, { useState, useMemo } from 'react';
import { 
  Menu, 
  Search, 
  PlusCircle, 
  Share2, 
  RotateCcw,
  Smartphone,
  Monitor,
  Database,
  FileText,
  Users,
  Flame,
  LogOut,
  ShieldCheck
} from 'lucide-react';
import { NavTab } from './Sidebar';
import { useLPGStore } from '../store/useLPGStore';
import { Invoice } from '../types';
import { AuthUser, canUserAccessTab } from '../types/auth';
import { confirmDialog } from '../utils/toast';

interface HeaderProps {
  onOpenMobileSidebar: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onSelectInvoice: (inv: Invoice) => void;
  onResetData: () => void;
  onOpenBackendModal: () => void;
  backendLabel: string;
  isCloudWriteReady: boolean;
  isMobileDeviceView: boolean;
  setIsMobileDeviceView: (v: boolean) => void;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenMobileSidebar,
  onNavigateTab,
  onSelectInvoice,
  onResetData,
  onOpenBackendModal,
  backendLabel,
  isCloudWriteReady,
  isMobileDeviceView,
  setIsMobileDeviceView,
  currentUser = null,
  onLogout
}) => {
  const { invoices, customers, products } = useLPGStore();
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const canViewInvoices = canUserAccessTab(currentUser, 'invoices') || canUserAccessTab(currentUser, 'billing');
  const canViewCustomers = canUserAccessTab(currentUser, 'customers');
  const canViewInventory = canUserAccessTab(currentUser, 'inventory');

  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return { invoices: [], customers: [], products: [] };
    return {
      invoices: canViewInvoices
        ? invoices.filter(
            i => (i.invoiceNumber || '').toLowerCase().includes(q) || (i.customerName || '').toLowerCase().includes(q)
          ).slice(0, 4)
        : [],
      customers: canViewCustomers
        ? customers.filter(
            c => (c.name || '').toLowerCase().includes(q) || (c.phone || '').includes(q)
          ).slice(0, 3)
        : [],
      products: canViewInventory
        ? products.filter(
            p => (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)
          ).slice(0, 3)
        : []
    };
  }, [globalQuery, invoices, customers, products, canViewInvoices, canViewCustomers, canViewInventory]);

  const hasResults =
    searchResults.invoices.length > 0 ||
    searchResults.customers.length > 0 ||
    searchResults.products.length > 0;
  return (
    <header className="h-16 bg-white/95 backdrop-blur-md border-b border-amber-200/80 px-4 lg:px-8 flex items-center justify-between sticky top-0 z-30 shadow-xs relative">
      <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-[#061A48] via-[#F59E0B] to-[#DC2626]" />
      {/* Left controls */}
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobileSidebar}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
          title="Open Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="relative hidden sm:block">
          <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg text-slate-500 text-xs w-64 lg:w-72 border border-slate-200 focus-within:border-blue-500 focus-within:bg-white transition-all">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input 
              type="text"
              value={globalQuery}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
              onChange={(e) => {
                setGlobalQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchOpen(false);
                }
              }}
              placeholder="Search invoice, customer, cylinder..." 
              className="bg-transparent outline-none w-full text-slate-800 placeholder-slate-400"
            />
          </div>

          {searchOpen && globalQuery.trim() !== '' && (
            <div className="absolute left-0 mt-1.5 w-80 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 p-2 space-y-2 text-xs max-h-80 overflow-y-auto">
              {!hasResults ? (
                <p className="py-4 text-center text-slate-400">No matching invoices, customers, or SKUs</p>
              ) : (
                <>
                  {searchResults.invoices.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Invoices</p>
                      {searchResults.invoices.map(inv => (
                        <button
                          key={inv.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onSelectInvoice(inv);
                            setGlobalQuery('');
                            setSearchOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-blue-50 text-left cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-bold text-slate-800 truncate">
                            <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">{inv.invoiceNumber} • {inv.customerName}</span>
                          </span>
                          <span className="font-mono font-bold text-blue-900 shrink-0">₹{inv.grandTotal}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.customers.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Customers</p>
                      {searchResults.customers.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onNavigateTab('customers');
                            setGlobalQuery('');
                            setSearchOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-emerald-50 text-left cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-bold text-slate-800 truncate">
                            <Users className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">{c.name}</span>
                          </span>
                          <span className="text-[11px] text-slate-500">{c.phone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.products.length > 0 && (
                    <div>
                      <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Cylinders &amp; Stock</p>
                      {searchResults.products.map(p => (
                        <button
                          key={p.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onNavigateTab('inventory');
                            setGlobalQuery('');
                            setSearchOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-amber-50 text-left cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-bold text-slate-800 truncate">
                            <Flame className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span className="text-[11px] font-bold text-slate-600">{p.stockFilled} Filled</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-2.5">
        {/* Mobile View Toggle */}
        <button
          onClick={() => setIsMobileDeviceView(!isMobileDeviceView)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
            isMobileDeviceView 
              ? 'bg-amber-50 border-amber-300 text-amber-800 shadow-xs' 
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          title="Toggle Android Mobile Screen Frame for Client Demo"
        >
          {isMobileDeviceView ? (
            <>
              <Monitor className="w-3.5 h-3.5 text-amber-700" />
              <span className="hidden md:inline">Desktop View</span>
            </>
          ) : (
            <>
              <Smartphone className="w-3.5 h-3.5 text-slate-600" />
              <span className="hidden md:inline">Android Preview</span>
            </>
          )}
        </button>

        {/* Cloud Backend & GitHub DB Status Button */}
        <button
          onClick={onOpenBackendModal}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
            isCloudWriteReady
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
          }`}
          title="Configure GitHub Repo DB, Express Server, or Supabase Cloud Sync"
        >
          <Database className={`w-3.5 h-3.5 ${isCloudWriteReady ? 'text-emerald-600' : 'text-blue-600'}`} />
          <span className="hidden md:inline">{backendLabel}</span>
        </button>

        {/* Reset Demo Data (Boss Only) */}
        {(!currentUser || currentUser.accountType === 'boss') && (
          <button
            onClick={async () => {
              if (await confirmDialog('Reset all demo data to initial state?')) {
                onResetData();
              }
            }}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
            title="Reset Demo Data"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        )}

        {/* Active Staff Role Badge & Sign Out */}
        {currentUser && (
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
            <span>
              {currentUser.accountType === 'boss' || /bharat/i.test(currentUser.firstName || '')
                ? 'Love Thacker'
                : currentUser.firstName}
            </span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-200/70 text-amber-950 uppercase">
              {currentUser.accountType}
            </span>
          </div>
        )}

        {/* Quick New Bill CTA Button (Restricted to billing-permitted roles) */}
        {(!currentUser || canUserAccessTab(currentUser, 'billing')) && (
          <button
            onClick={() => onNavigateTab('billing')}
            className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-4 py-2 rounded-xl text-xs font-extrabold shadow-md shadow-orange-600/30 border border-amber-300/40 transition-all active:scale-95 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4 text-amber-200" />
            <span>New GST Bill</span>
            <kbd className="hidden sm:inline bg-black/25 px-1.5 py-0.5 rounded text-[10px] font-mono text-amber-200">F2</kbd>
          </button>
        )}

        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            title="Sign Out of Device"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-600 text-xs font-bold transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        )}
      </div>
    </header>
  );
};
