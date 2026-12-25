import React from 'react';
import { RefreshCw, Download, X } from 'lucide-react';

interface UpdateModalProps {
  version: string;
  note?: string;
  installerUrl?: string;
  apkUrl?: string;
  onUpdate: () => void;
  onDismiss: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  version, note, installerUrl, apkUrl, onUpdate, onDismiss
}) => (
  <div className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
    <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-amber-300 overflow-hidden">
      <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2 font-black text-sm">
          <RefreshCw className="w-4 h-4 text-amber-400" /> CRM Update Available
        </div>
        <button type="button" onClick={onDismiss} aria-label="Close" className="p-1 rounded-lg hover:bg-white/10 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-5 space-y-3">
        <p className="text-xs text-slate-700">
          A newer version of Maa Ashapura CRM (<strong>v{version}</strong>) is ready.
          Tap <strong>Update Now</strong> to load the latest software on this device.
        </p>
        {note && <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">{note}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={onUpdate}
            className="flex-1 min-h-10 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
          >
            Update Now
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-10 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black cursor-pointer"
          >
            Later
          </button>
        </div>
        {(installerUrl || apkUrl) && (
          <div className="border-t border-slate-100 pt-3 flex flex-wrap gap-3 text-[11px] font-bold">
            {installerUrl && (
              <a href={installerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 underline">
                <Download className="w-3.5 h-3.5" /> Windows Setup (.exe)
              </a>
            )}
            {apkUrl && (
              <a href={apkUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-700 underline">
                <Download className="w-3.5 h-3.5" /> Salesman APK
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  </div>
);
