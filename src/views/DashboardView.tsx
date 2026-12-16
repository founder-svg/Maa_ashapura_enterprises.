import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import { 
  TrendingUp, 
  CreditCard, 
  FileText, 
  Flame, 
  AlertCircle, 
  Share2, 
  PlusCircle, 
  ArrowUpRight, 
  Truck, 
  Database,
  ArrowRight,
  Eye,
  Pencil,
  Trash2,
  FileSpreadsheet,
  FileDown
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { formatINR } from '../utils/gstCalculator';
import { generateTallyCSV, generateTallyXML, downloadTallyExcel, downloadFile } from '../utils/tallyExporter';
import { Invoice } from '../types';
import { NavTab } from '../components/Sidebar';
import { AuthUser, canUserAccessTab } from '../types/auth';
import { createWhatsAppInvoiceLink } from '../utils/whatsappHelper';
import logoGoddess from '../assets/logo-cylinders.png';
import { confirmDialog } from '../utils/toast';

interface DashboardViewProps {
  onNavigateTab: (tab: NavTab) => void;
  onSelectInvoice: (inv: Invoice) => void;
  onSendWhatsApp: (inv: Invoice) => void;
  currentUser?: AuthUser | null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigateTab,
  onSelectInvoice,
  onSendWhatsApp,
  currentUser = null
}) => {
  const { agency, invoices, products, customers, bookings, purchases, deleteInvoice, tallyMapping } = useLPGStore();

  // Cancelled bookings/refills NEVER count toward dashboard metrics (Issue #11).
  const isCancelledBooking = (r: { status?: string }) => {
    const s = (r.status || '').trim().toLowerCase();
    return s === 'cancelled' || s === 'canceled';
  };
  const activeBookings = bookings.filter(b => !isCancelledBooking(b));
  const pendingRefillBookings = activeBookings.filter(b => b.status !== 'Delivered');
  const activeBookedCylinders = activeBookings.reduce((acc, b) => acc + (Number(b.quantity) || 0), 0);
  const pendingBookedCylinders = pendingRefillBookings.reduce((acc, b) => acc + (Number(b.quantity) || 0), 0);
  const canOpen = (tab: NavTab) => canUserAccessTab(currentUser, tab);

  // Financial calculations (cancelled, draft & non-financial delivery challans excluded from revenue/tax metrics)
  const activeInvoices = invoices.filter(i => !isCancelledBooking(i) && i.status !== 'Draft' && i.type !== 'Delivery Challan');
  const todayDateStr = todayLocalISO();
  const todayInvoices = activeInvoices.filter(i => i.date === todayDateStr);
  const todaySales = todayInvoices.reduce((acc, i) => acc + (Number(i.grandTotal) || 0), 0);
  const totalRevenue = activeInvoices.reduce((acc, i) => acc + (Number(i.grandTotal) || 0), 0);
  const pendingInvoiceDues = activeInvoices.reduce((acc, i) => acc + (Number(i.amountDue) || 0), 0);
  const cylindersSoldTotal = activeInvoices.reduce(
    (acc, inv) => acc + (Array.isArray(inv.items) ? inv.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0) : 0),
    0
  );
  const totalOutstanding = customers.reduce((acc, c) => acc + (Number(c.outstandingBalance) || 0), 0);

  // Active purchases (non-cancelled)
  const activePurchases = purchases.filter(p => !isCancelledBooking(p));
  const totalPurchaseSpend = activePurchases.reduce((acc, p) => acc + (Number(p.grandTotal) || 0), 0);
  const purchasedCylindersTotal = activePurchases.reduce(
    (acc, p) => acc + (Array.isArray(p.items) ? p.items.reduce((s, it) => s + (Number(it.quantityFilled) || 0), 0) : 0),
    0
  );

  // Inventory totals
  const totalFilled = products.reduce((acc, p) => acc + (Number(p.stockFilled) || 0), 0);
  const totalEmpty = products.reduce((acc, p) => acc + (Number(p.stockEmpty) || 0), 0);
  const totalDamaged = products.reduce((acc, p) => acc + (Number(p.stockDamaged) || 0), 0);
  const totalInTransit = products.reduce((acc, p) => acc + (Number(p.stockInTransit) || 0), 0);
  const filledPct = totalFilled + totalEmpty > 0 ? Math.round((totalFilled / (totalFilled + totalEmpty)) * 100) : 0;

  // Tally module state + handlers
  const [tallyErr, setTallyErr] = useState('');
  const [tallyMsg, setTallyMsg] = useState('');

  const grandTallyTotal = activeInvoices.reduce((acc, i) => acc + (Number(i.grandTotal) || 0), 0);
  const grandTallyCgst = activeInvoices.reduce((acc, i) => acc + (Number(i.cgstTotal) || 0), 0);
  const grandTallySgst = activeInvoices.reduce((acc, i) => acc + (Number(i.sgstTotal) || 0), 0);

  const handleTallyExport = (kind: 'csv' | 'excel' | 'xml') => {
    if (activeInvoices.length === 0) {
      setTallyMsg('');
      setTallyErr('No active GST invoices available yet. Create a bill first, then export the Tally CSV / Excel sheet.');
      return;
    }
    try {
      const stamp = todayLocalISO();
      if (kind === 'xml') {
        downloadFile(
          generateTallyXML(activeInvoices, tallyMapping, agency.name),
          `Maa_Ashapura_Tally_Vouchers_${stamp}.xml`,
          'application/xml;charset=utf-8',
        );
        setTallyMsg(`Tally XML downloaded — ${activeInvoices.length} vouchers.`);
      } else if (kind === 'excel') {
        downloadTallyExcel(activeInvoices, tallyMapping, 'All Time');
        setTallyMsg(`Tally Excel (.xlsx) downloaded — ${activeInvoices.length} vouchers with professional bordered sheet.`);
      } else {
        downloadFile(
          '\uFEFF' + generateTallyCSV(activeInvoices),
          `Maa_Ashapura_Tally_Excel_${stamp}.csv`,
          'text/csv;charset=utf-8',
        );
        setTallyMsg(`Tally CSV downloaded — ${activeInvoices.length} vouchers.`);
      }
      setTallyErr('');
    } catch (e) {
      setTallyMsg('');
      setTallyErr(`Tally ${kind.toUpperCase()} export failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Divine Welcome Banner (Royal Navy, Sacred Gold & Flame Crimson) */}
      <div className="bg-gradient-to-br from-[#04102E] via-[#061A48] to-[#58121B] rounded-2xl p-6 text-white shadow-xl border border-amber-400/30 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-72 h-72 rounded-full bg-amber-400/15 blur-3xl pointer-events-none" />
        <div className="absolute left-1/3 -bottom-16 w-80 h-80 rounded-full bg-red-600/15 blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-5 relative z-10">
          <div className="flex items-center gap-4 sm:gap-5">
            {/* Radiant Glowing Goddess Maa Ashapura Emblem */}
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl divine-logo-badge p-1.5 flex items-center justify-center border-2 border-amber-300 shrink-0">
              <img
                src={logoGoddess}
                alt="Maa Ashapura Mataji Divine Emblem"
                className="w-full h-full object-contain divine-logo-glow"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 text-[#061A48] text-[11px] font-black uppercase tracking-wider shadow-xs">
                  Dealer For Go Gas
                </span>
                <span className="text-[11px] text-amber-200 font-semibold">
                  || श्री आशापुरा माताजी || · Anjar – Kutch Hub
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight mt-1.5 text-white">
                Maa Ashapura Enterprise · GST Billing &amp; SaaS ERP
              </h2>
              <p className="text-xs sm:text-sm text-amber-100/85 mt-1 max-w-xl">
                Instant GST billing, WhatsApp PDF bill sharing, live cylinder stock &amp; godown tracking, and 1-click TallyPrime GOLD export.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            {canOpen('billing') && (
              <button
                onClick={() => onNavigateTab('billing')}
                className="flex items-center gap-2 bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:from-[#B91C1C] hover:to-[#EA580C] text-white font-extrabold text-xs px-4 py-2.5 rounded-xl shadow-lg shadow-orange-600/35 border border-amber-300/40 transition-all active:scale-95 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4 text-amber-200" />
                <span>Create GST Bill (F2)</span>
              </button>
            )}
            {canOpen('tally') && (
              <button
                onClick={() => onNavigateTab('tally')}
                className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-amber-100 font-bold text-xs px-4 py-2.5 rounded-xl border border-amber-300/30 transition-all cursor-pointer"
              >
                <Database className="w-4 h-4 text-amber-300" />
                <span>Tally Export</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Top 4 Rupee KPI Metric Cards (Reference: GICDH & POS) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Today's Sales */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-blue-400 transition-all">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Today's Sales</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 tracking-tight">
            {formatINR(todaySales)}
          </p>
          <div className="flex items-center gap-1.5 mt-2 text-xs text-emerald-600 font-medium">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>{todayInvoices.length} bills today · Total {formatINR(totalRevenue)} ({cylindersSoldTotal} cyls)</span>
          </div>
        </div>

        {/* Pending Payments / Outstanding Dues */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-amber-400 transition-all">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Pending Payments</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-amber-950 tracking-tight">
            {formatINR(totalOutstanding)}
          </p>
          <div className="flex items-center gap-1.5 mt-2 text-xs text-slate-500">
            <span>Invoice due: {formatINR(pendingInvoiceDues)}</span>
          </div>
        </div>

        {/* Filled Cylinders In Stock & Purchases */}
        <div
          role={canOpen('inventory') ? 'button' : undefined}
          onClick={() => canOpen('inventory') && onNavigateTab('inventory')}
          className={`bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-emerald-400 transition-all ${canOpen('inventory') ? 'cursor-pointer' : ''}`}
          title={canOpen('inventory') ? 'Open Inventory / Stock' : undefined}
        >
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Stock / Purchases</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Flame className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-emerald-950 tracking-tight">
            {totalFilled} <span className="text-sm font-normal text-slate-500">Filled</span>
          </p>
          <div className="flex items-center gap-1.5 mt-2 text-xs text-emerald-700 font-medium">
            <span>Purchased: +{purchasedCylindersTotal} ({formatINR(totalPurchaseSpend)})</span>
          </div>
        </div>

        {/* Active Bookings & Empty Bottles */}
        <div
          role={canOpen('bookings') ? 'button' : undefined}
          onClick={() => canOpen('bookings') && onNavigateTab('bookings')}
          className={`bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-indigo-400 transition-all ${canOpen('bookings') ? 'cursor-pointer' : ''}`}
          title={canOpen('bookings') ? 'Open Bookings & Refills' : undefined}
        >
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Active Bookings / Empties</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-indigo-950 tracking-tight">
            {pendingBookedCylinders} <span className="text-sm font-normal text-slate-500">Pending Cyls</span>
          </p>
          <div className="flex items-center gap-1.5 mt-2 text-xs text-indigo-700 font-medium">
            <span>{pendingRefillBookings.length} active ({activeBookedCylinders} cyl booked) · {totalEmpty} empty</span>
          </div>
        </div>
      </div>

      {/* Cylinder Quick Preview — Filled vs Empty at a glance (click -> Inventory) */}
      <div
        role={canOpen('inventory') ? 'button' : undefined}
        onClick={() => canOpen('inventory') && onNavigateTab('inventory')}
        className={`bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs hover:border-amber-400 transition-all ${canOpen('inventory') ? 'cursor-pointer' : ''}`}
        title={canOpen('inventory') ? 'Open Inventory / Stock' : undefined}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
            <Flame className="w-4 h-4 text-orange-600" /> Cylinder Quick Preview
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Godown stock · live</span>
          </h3>
          {canOpen('inventory') && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-600">Open Stock <ArrowRight className="w-3.5 h-3.5" /></span>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3 text-center">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
            <p className="text-[10px] font-black uppercase text-emerald-800">● Filled Bottles</p>
            <p className="text-2xl font-black text-emerald-900 mt-0.5">{totalFilled} <span className="text-xs font-bold text-emerald-600">Nos</span></p>
          </div>
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3">
            <p className="text-[10px] font-black uppercase text-amber-800">○ Empty Bottles</p>
            <p className="text-2xl font-black text-amber-900 mt-0.5">{totalEmpty} <span className="text-xs font-bold text-amber-600">Nos</span></p>
          </div>
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
            <p className="text-[10px] font-black uppercase text-blue-800">In-Transit</p>
            <p className="text-2xl font-black text-blue-900 mt-0.5">{totalInTransit} <span className="text-xs font-bold text-blue-600">Nos</span></p>
          </div>
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
            <p className="text-[10px] font-black uppercase text-rose-800">Damaged</p>
            <p className="text-2xl font-black text-rose-900 mt-0.5">{totalDamaged} <span className="text-xs font-bold text-rose-600">Nos</span></p>
          </div>
        </div>

        {/* Filled vs Empty proportion bar */}
        <div className="mt-3">
          <div className="flex justify-between text-[10px] font-bold text-slate-500 mb-1">
            <span className="text-emerald-700">● {filledPct}% ready to sell</span>
            <span className="text-amber-700">○ {100 - filledPct}% empty awaiting refill</span>
          </div>
          <div className="h-2.5 rounded-full bg-amber-200 overflow-hidden flex">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${filledPct}%` }} />
          </div>
        </div>

        {/* Per-SKU mini rows */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
          {products.filter(p => p.category === 'LPG Cylinder').map(p => {
            const lowFilled = (Number(p.stockFilled) || 0) <= (Number(p.minStockAlert) || 0);
            return (
              <div key={p.id} className="flex items-center justify-between gap-2 bg-slate-50/70 border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-[11px] font-bold text-slate-800 truncate">{p.name}</span>
                <span className="flex items-center gap-2 shrink-0 text-[11px] font-black">
                  <span className="text-emerald-700" title="Filled">● {p.stockFilled}</span>
                  <span className="text-amber-700" title="Empty">○ {p.stockEmpty}</span>
                  {lowFilled && <span className="text-[9px] font-black text-rose-700 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded">LOW FILLED</span>}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tally Accounting Module — Dashboard (direct CSV / Excel / XML export) */}
      <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-[#3B0764] p-5 sm:p-6 rounded-2xl text-white shadow-lg space-y-4 border border-blue-400/30">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-orange-400 uppercase tracking-wider">Tally Prime Integration</p>
            <h3 className="font-black text-lg leading-tight mt-0.5">Tally Accounting Module</h3>
            <p className="text-xs text-slate-300 mt-1 max-w-xl">
              Export Tally CSV &amp; professional Excel sheet directly from the Dashboard — or download Tally XML
              for TallyPrime import. For date-wise tally, open the Tally Center calendar.
            </p>
          </div>
          <span className="inline-flex items-center gap-2 text-[11px] font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-400/30 px-3 py-1.5 rounded-full shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            Sync Ready · {activeInvoices.length} Vouchers
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-slate-400">Vouchers Ready</p>
            <p className="font-black text-white text-lg mt-0.5">{activeInvoices.length}</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-slate-400">Today&apos;s Vouchers</p>
            <p className="font-black text-white text-lg mt-0.5">{todayInvoices.length}</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-slate-400">CGST Payable</p>
            <p className="font-bold text-amber-200 text-sm mt-1">{formatINR(grandTallyCgst)}</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-slate-400">SGST Payable</p>
            <p className="font-bold text-amber-200 text-sm mt-1">{formatINR(grandTallySgst)}</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10 col-span-2 sm:col-span-1">
            <p className="text-[10px] uppercase font-bold text-slate-400">Grand Tally Total</p>
            <p className="font-black text-emerald-300 text-lg mt-0.5">{formatINR(grandTallyTotal)}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => handleTallyExport('csv')}
            className="flex items-center gap-2 bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs px-4 py-2.5 rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-emerald-700" />
            <span>Export Tally CSV</span>
          </button>
          <button
            type="button"
            onClick={() => handleTallyExport('excel')}
            className="flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Tally Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => handleTallyExport('xml')}
            className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            <span>Export Tally XML</span>
          </button>
          {canOpen('tally') && (
            <button
              type="button"
              onClick={() => onNavigateTab('tally')}
              className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-amber-100 font-bold text-xs px-4 py-2.5 rounded-xl border border-amber-300/30 transition-all active:scale-95 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Open Tally Center (Calendar)</span>
            </button>
          )}
        </div>

        {tallyErr && (
          <div className="bg-rose-500/15 border border-rose-400/40 text-rose-100 px-3.5 py-2.5 rounded-xl text-xs font-semibold">
            {tallyErr}
          </div>
        )}
        {tallyMsg && !tallyErr && (
          <div className="bg-emerald-500/15 border border-emerald-400/40 text-emerald-100 px-3.5 py-2.5 rounded-xl text-xs font-semibold">
            {tallyMsg}
          </div>
        )}
      </div>

      {/* Main Grid: LPG Stock Breakdown & Recent Invoices with WhatsApp */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Cylinder Stock Status by Weight (Reference: Business360) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Cylinder Inventory Status Cards */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Cylinder Warehouse Status (Karmdhara Godown)
                </h3>
                <p className="text-xs text-slate-500">
                  Live breakdown of filled stock vs empty returns collected from customers
                </p>
              </div>
              {canOpen('inventory') && (
                <button
                  onClick={() => onNavigateTab('inventory')}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                >
                  <span>Full Inventory</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {products.filter(p => p.category === 'LPG Cylinder').map(p => (
                <div
                  key={p.id}
                  role={canOpen('inventory') ? 'button' : undefined}
                  onClick={() => canOpen('inventory') && onNavigateTab('inventory')}
                  className={`p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition-colors ${canOpen('inventory') ? 'cursor-pointer' : ''}`}
                  title={canOpen('inventory') ? 'Open Inventory / Stock' : undefined}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-bold text-slate-900 text-xs">{p.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">HSN: {p.hsnCode} | GST: {p.gstRate}%</p>
                    </div>
                    <span className="font-extrabold text-blue-900 text-xs">
                      ₹{Number(p.sellingPrice ?? 0).toFixed(2)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-200/80 text-center">
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase font-bold text-slate-400">Filled</p>
                      <p className="font-extrabold text-sm text-emerald-700">{p.stockFilled}</p>
                    </div>
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase font-bold text-slate-400">Empty</p>
                      <p className="font-extrabold text-sm text-amber-700">{p.stockEmpty}</p>
                    </div>
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase font-bold text-slate-400">In-Transit</p>
                      <p className="font-extrabold text-sm text-blue-700">{p.stockInTransit}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Invoices Table with Direct WhatsApp Share */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Recent GST Invoices</h3>
                <p className="text-xs text-slate-500">Live invoices with WhatsApp bill dispatch</p>
              </div>
              {canOpen('invoices') && (
                <button
                  onClick={() => onNavigateTab('invoices')}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                >
                  <span>View All Invoices</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-semibold uppercase text-[10px]">
                    <th className="pb-2">Invoice No</th>
                    <th className="pb-2">Customer</th>
                    <th className="pb-2">Date</th>
                    <th className="pb-2 text-right">Amount</th>
                    <th className="pb-2 text-center">Status</th>
                    <th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeInvoices.slice(0, 5).map(inv => (
                    <tr key={inv.id} className="hover:bg-slate-50 group">
                      <td className="py-2.5 font-mono font-semibold text-blue-900">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-2.5">
                        <p className="font-semibold text-slate-900">{inv.customerName}</p>
                        <p className="text-[10px] text-slate-500">{inv.customerPhone}</p>
                      </td>
                      <td className="py-2.5 text-slate-600">{inv.date}</td>
                      <td className="py-2.5 text-right font-bold text-slate-900">
                        {formatINR(inv.grandTotal)}
                      </td>
                      <td className="py-2.5 text-center">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          inv.status === 'Paid' 
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                            : inv.status === 'Partially Paid'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {inv.status}
                        </span>
                        <span className="block text-[9px] font-semibold text-slate-500 mt-0.5">
                          {inv.paymentMode}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {/* Preview Invoice */}
                          <button
                            type="button"
                            onClick={() => onSelectInvoice(inv)}
                            className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                            title="View / Preview Tax Invoice"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {/* Edit Invoice in Ledger */}
                          {canOpen('invoices') && (
                            <button
                              type="button"
                              onClick={() => onNavigateTab('invoices')}
                              className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
                              title="Open Sales Ledger to Edit Invoice"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {/* Delete Invoice */}
                          <button
                            type="button"
                            onClick={async () => {
                              if (await confirmDialog(`Delete GST Invoice ${inv.invoiceNumber} (${inv.customerName})?`)) {
                                deleteInvoice(inv.id);
                              }
                            }}
                            className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-rose-600 hover:bg-rose-100 transition-colors cursor-pointer"
                            title="Delete Tax Invoice"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          {/* WhatsApp PDF CTA */}
                          <button
                            type="button"
                            onClick={() => onSendWhatsApp(inv)}
                            className="h-9 w-9 rounded-lg text-emerald-700 hover:bg-emerald-100 transition-colors inline-flex items-center justify-center cursor-pointer"
                            title="Send invoice in PDF file to WhatsApp"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right 1 Col: Quick Actions & Operational Alerts */}
        <div className="space-y-6">
          {/* Active Refill Bookings Box */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-slate-900 text-sm">Refill Bookings Queue</h3>
              <span className="text-xs bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">
                {activeBookings.length} Orders · {activeBookedCylinders} Cyl
              </span>
            </div>
            <p className="text-[11px] text-slate-500 -mt-1 mb-2">Cancelled bookings are excluded from counts &amp; cylinder totals.</p>

            <div className="space-y-2.5">
              {activeBookings.slice(0, 4).map(b => (
                <div key={b.id} className="p-3 rounded-xl border border-slate-200/90 bg-slate-50/50 hover:bg-slate-50 transition-colors text-xs">
                  <div className="flex justify-between items-start">
                    <p className="font-bold text-slate-900">{b.customerName}</p>
                    <span className="font-mono text-[10px] text-slate-500">{b.bookingNumber}</span>
                  </div>
                  <div className="flex justify-between items-center mt-2 text-[11px] text-slate-600">
                    <span>{b.productName} ({b.quantity} Nos)</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      b.status === 'Out for Delivery' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                    }`}>
                      {b.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {canOpen('bookings') && (
              <button
                onClick={() => onNavigateTab('bookings')}
                className="w-full mt-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors"
              >
                Manage All Bookings
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
