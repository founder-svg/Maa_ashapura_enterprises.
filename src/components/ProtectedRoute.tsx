import React from 'react';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { AuthUser, NavTab, canUserAccessTab, getDefaultLandingTab } from '../types/auth';

interface ProtectedRouteProps {
  user: AuthUser | null;
  tab: NavTab;
  onFallbackTab: (tab: NavTab) => void;
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  user,
  tab,
  onFallbackTab,
  children
}) => {
  if (!user || !canUserAccessTab(user, tab)) {
    const safeTab = getDefaultLandingTab(user);
    return (
      <div className="max-w-lg mx-auto mt-12 bg-white rounded-3xl border border-amber-200 p-8 text-center shadow-sm space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <div>
          <h3 className="text-base font-black text-slate-900">Protected Workspace Route</h3>
          <p className="text-xs text-slate-600 mt-1">
            Your role (<strong>{user?.role || 'Staff'}</strong>) does not have permission to open this module.
            Contact Proprietor <strong>Bharatbhai K. Patel</strong> if you require access.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onFallbackTab(safeTab)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#061A48] text-white text-xs font-bold hover:bg-[#092159] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Go to Allowed Workspace</span>
        </button>
      </div>
    );
  }

  return <>{children}</>;
};
