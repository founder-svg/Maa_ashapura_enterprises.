import React from 'react';
import { 
  Menu, 
  Search, 
  PlusCircle, 
  Share2, 
  RotateCcw,
  Smartphone,
  Monitor,
  Database
} from 'lucide-react';
import { NavTab } from './Sidebar';

interface HeaderProps {
  onOpenMobileSidebar: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onResetData: () => void;
  onOpenBackendModal: () => void;
  backendLabel: string;
  isCloudWriteReady: boolean;
  isMobileDeviceView: boolean;
  setIsMobileDeviceView: (v: boolean) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenMobileSidebar,
  onNavigateTab,
  onResetData,
  onOpenBackendModal,
  backendLabel,
  isCloudWriteReady,
  isMobileDeviceView,
  setIsMobileDeviceView
}) => {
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

        <div className="hidden sm:flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg text-slate-500 text-xs w-64 border border-slate-200 focus-within:border-blue-500 focus-within:bg-white transition-all">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input 
            type="text" 
            placeholder="Search invoice, customer, cylinder..." 
            className="bg-transparent outline-none w-full text-slate-800 placeholder-slate-400"
          />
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

        {/* Reset Demo Data */}
        <button
          onClick={() => {
            if (confirm('Reset all demo data to initial state?')) {
              onResetData();
            }
          }}
          className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          title="Reset Demo Data"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        {/* Quick New Bill CTA Button */}
        <button
          onClick={() => onNavigateTab('billing')}
          className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-4 py-2 rounded-xl text-xs font-extrabold shadow-md shadow-orange-600/30 border border-amber-300/40 transition-all active:scale-95 cursor-pointer"
        >
          <PlusCircle className="w-4 h-4 text-amber-200" />
          <span>New GST Bill</span>
          <kbd className="hidden sm:inline bg-black/25 px-1.5 py-0.5 rounded text-[10px] font-mono text-amber-200">F2</kbd>
        </button>
      </div>
    </header>
  );
};
