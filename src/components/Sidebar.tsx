import React from 'react';
import { 
  LayoutDashboard, 
  ReceiptText, 
  FileSpreadsheet, 
  Flame, 
  Truck, 
  Users, 
  CreditCard, 
  Building2, 
  FileText, 
  BarChart3, 
  Settings, 
  Database,
  CalendarCheck,
  Package,
  ExternalLink,
  HardDrive,
  DatabaseBackup,
  Navigation,
  LogOut,
  UserPlus,
  RefreshCw
} from 'lucide-react';
import logoCylinders from '../assets/logo-cylinders.png';
import wixfoxLogo from '../assets/wixfox-logo.png';
import { AuthUser, NavTab, canUserAccessTab } from '../types/auth';
import { reloadLatestVersion } from '../utils/appUpdate';

export type { NavTab };

interface SidebarProps {
  currentTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  isMobileOpen: boolean;
  setIsMobileOpen: (open: boolean) => void;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onTabChange,
  isMobileOpen,
  setIsMobileOpen,
  currentUser = null,
  onLogout
}) => {
  const navSections = [
    {
      title: 'CORE OPERATIONS',
      items: [
        { id: 'dashboard' as NavTab, label: 'Dashboard', icon: LayoutDashboard },
        { id: 'billing' as NavTab, label: 'Quick GST Billing', icon: ReceiptText, badge: 'F2' },
        { id: 'invoices' as NavTab, label: 'Invoices & Sales', icon: FileSpreadsheet },
        { id: 'tally' as NavTab, label: 'Tally Accounting Module', icon: Database, badge: 'XML' },
        { id: 'bookings' as NavTab, label: 'Bookings & Refills', icon: CalendarCheck },
        { id: 'deliveries' as NavTab, label: 'Delivery Runs', icon: Truck },
        { id: 'sales_tracking' as NavTab, label: 'Salesman GPS & Visits', icon: Navigation, badge: 'LIVE' },
      ]
    },
    {
      title: 'LPG INVENTORY',
      items: [
        { id: 'inventory' as NavTab, label: 'Cylinders & Stock', icon: Flame },
      ]
    },
    {
      title: 'CRM & FINANCIALS',
      items: [
        { id: 'add_customer' as NavTab, label: 'Add New Customer', icon: UserPlus, badge: 'NEW' },
        { id: 'customers' as NavTab, label: 'Customers', icon: Users },
        { id: 'payments' as NavTab, label: 'Payments & Receipts', icon: CreditCard },
        { id: 'expenses' as NavTab, label: 'Expenses & Cashbook', icon: Package },
      ]
    },
    {
      title: 'CLOUD & INSIGHTS',
      items: [
        { id: 'drives' as NavTab, label: 'Cloud Drives & Vault', icon: HardDrive, badge: '75GB' },
        { id: 'data' as NavTab, label: 'Data Manager', icon: DatabaseBackup, badge: 'NEW' },
        { id: 'reports' as NavTab, label: 'Reports & GST (GSTR-1)', icon: BarChart3 },
        { id: 'settings' as NavTab, label: 'Agency Settings', icon: Settings },
      ]
    }
  ];

  return (
    <>
      {/* Mobile backdrop */}
      {isMobileOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <aside className={`
        fixed top-0 bottom-0 left-0 z-50 w-64 bg-gradient-to-b from-[#04102E] via-[#061A48] to-[#030D24] text-slate-200 flex flex-col border-r border-amber-500/20 transition-transform duration-300 ease-in-out shadow-2xl
        ${isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Top Sacred Gold & Crimson Accent Strip */}
        <div className="h-1 w-full bg-gradient-to-r from-[#DC2626] via-[#FBBF24] to-[#EA580C]" />

        {/* Divine Glowing Brand Banner */}
        <div className="p-4 border-b border-amber-500/20 bg-gradient-to-br from-[#071D52] to-[#04102E]">
          <div className="flex items-center gap-3">
            <div className="relative w-14 h-14 rounded-2xl divine-logo-badge p-1 flex items-center justify-center border-2 border-amber-400/90 overflow-visible shrink-0">
              <img 
                src={logoCylinders} 
                alt="Maa Ashapura Mataji Divine Emblem" 
                className="w-full h-full object-contain divine-logo-glow"
              />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold text-amber-300 tracking-wider uppercase leading-none mb-1">
                || à¤œà¤¯ à¤¶à¥à¤°à¥€ à¤†à¤¶à¤¾à¤ªà¥à¤°à¤¾ à¤®à¤¾à¤ ||
              </p>
              <h1 className="font-black text-white text-sm tracking-tight leading-tight drop-shadow-xs">
                MAA ASHAPURA
              </h1>
              <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 text-[#061A48] text-[9px] font-black uppercase tracking-wider shadow-xs">
                Dealer For Go Gas
              </span>
              <span className="text-[9px] text-amber-100/80 flex items-center gap-1 mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse"></span>
                Anjar â€“ Kutch | FY 26-27
              </span>
            </div>
          </div>
        </div>

        {/* Navigation list (Protected Routes filtered by signed-in Role) */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {navSections
            .map(section => ({
              ...section,
              items: section.items.filter(item => !currentUser || canUserAccessTab(currentUser, item.id))
            }))
            .filter(section => section.items.length > 0)
            .map(section => (
            <div key={section.title}>
              <p className="px-3 text-[10px] font-bold tracking-wider text-slate-400 uppercase mb-2">
                {section.title}
              </p>
              <div className="space-y-1">
                {section.items.map(item => {
                  const Icon = item.icon;
                  const isActive = currentTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onTabChange(item.id);
                        setIsMobileOpen(false);
                      }}
                      className={`
                        w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-all group
                        ${isActive 
                          ? 'bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] text-white font-bold shadow-lg shadow-orange-600/30 border border-amber-300/40' 
                          : 'text-slate-200/90 hover:text-amber-200 hover:bg-white/10'}
                      `}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className={`w-4 h-4 transition-colors ${isActive ? 'text-amber-200' : 'text-amber-400/75 group-hover:text-amber-300'}`} />
                        <span>{item.label}</span>
                      </div>
                      {item.badge && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${isActive ? 'bg-black/25 text-amber-200' : 'bg-[#092159] text-amber-300 border border-amber-400/20'}`}>
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Agency quick footer info */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/60 space-y-2">
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-slate-800/50">
            <div className="w-7 h-7 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30 flex items-center justify-center font-bold text-xs shrink-0">
              {currentUser
                ? `${currentUser.firstName?.[0] || ''}${currentUser.lastName?.[0] || ''}`.toUpperCase() || 'MA'
                : 'BP'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {currentUser?.name || 'Bharatbhai Patel'}
              </p>
              <p className="text-[10px] text-amber-300/90 truncate">
                {currentUser?.role || 'Agency Proprietor'}
              </p>
            </div>
            {onLogout ? (
              <button
                type="button"
                onClick={onLogout}
                title="Sign Out"
                className="p-1.5 rounded-lg text-slate-300 hover:text-rose-400 hover:bg-slate-700/60 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="w-2 h-2 rounded-full bg-emerald-400" title="Cloud DB Connected"></span>
            )}
          </div>

          {/* Engineered by WixFox Digital Solutions */}
          <a
            href="https://www.wixfox.com"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 transition-all group"
            title="Visit WixFox Digital Solutions Official Website"
          >
            <div className="w-8 h-8 rounded-lg bg-slate-950 p-0.5 border border-slate-700/80 flex items-center justify-center shrink-0 overflow-hidden group-hover:border-orange-500/50 transition-colors">
              <img
                src={wixfoxLogo}
                alt="WixFox Digital Solutions Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[9px] text-slate-400 uppercase font-bold tracking-wider">Engineered By</p>
              <p className="text-xs font-extrabold text-white group-hover:text-orange-400 transition-colors truncate">
                WixFox Digital Solutions
              </p>
              <p className="text-[10px] text-slate-500 truncate flex items-center gap-1">
                <span>www.wixfox.com</span>
                <ExternalLink className="w-2.5 h-2.5 text-slate-400" />
              </p>
            </div>
          </a>

          <div className="flex items-center justify-center gap-1.5">
            <p className="text-[9px] text-slate-600 font-medium" title="Running build - use this to confirm the latest deploy">
              Build {typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : 'dev'}
            </p>
            <button
              type="button"
              onClick={reloadLatestVersion}
              title="Reload the latest version. Safe: your saved invoices, customers and stock are NOT deleted."
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold text-slate-300 bg-slate-800/80 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              Refresh
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
