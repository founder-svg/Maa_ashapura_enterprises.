import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Sidebar, NavTab } from './components/Sidebar';
import { Header } from './components/Header';
import { InvoicePrintModal } from './components/InvoicePrintModal';
import { WhatsAppModal } from './components/WhatsAppModal';
import { PublicBillView } from './components/PublicBillView';
import { DashboardView } from './views/DashboardView';
import { NewBillingView } from './views/NewBillingView';
// Code-split views (Phase 2): heavy modules load on demand instead of bloating
// the first-load bundle (Tally, Leaflet map, Cloud Drive, Reports…).
const InvoicesListView = lazy(() => import('./views/InvoicesListView').then(m => ({ default: m.InvoicesListView })));
const InventoryView = lazy(() => import('./views/InventoryView').then(m => ({ default: m.InventoryView })));
const BookingsView = lazy(() => import('./views/BookingsView').then(m => ({ default: m.BookingsView })));
const PurchaseView = lazy(() => import('./views/PurchaseView').then(m => ({ default: m.PurchaseView })));
const SalesTrackingView = lazy(() => import('./views/SalesTrackingView').then(m => ({ default: m.SalesTrackingView })));
const CustomersView = lazy(() => import('./views/CustomersView').then(m => ({ default: m.CustomersView })));
const AddCustomerView = lazy(() => import('./views/AddCustomerView').then(m => ({ default: m.AddCustomerView })));
const PaymentsView = lazy(() => import('./views/PaymentsView').then(m => ({ default: m.PaymentsView })));
const ExpensesView = lazy(() => import('./views/ExpensesView').then(m => ({ default: m.ExpensesView })));
const TallyCenterView = lazy(() => import('./views/TallyCenterView').then(m => ({ default: m.TallyCenterView })));
const CloudDriveView = lazy(() => import('./views/CloudDriveView').then(m => ({ default: m.CloudDriveView })));
const DataView = lazy(() => import('./views/DataView').then(m => ({ default: m.DataView })));
const ReportsView = lazy(() => import('./views/ReportsView').then(m => ({ default: m.ReportsView })));
const SettingsView = lazy(() => import('./views/SettingsView').then(m => ({ default: m.SettingsView })));
import { CloudBackendModal } from './components/CloudBackendModal';
import { AuthScreen } from './components/AuthScreen';
import { ProtectedRoute } from './components/ProtectedRoute';
const SalesmanMobileApp = lazy(() => import('./views/SalesmanMobileApp').then(m => ({ default: m.SalesmanMobileApp })));
import { FeedbackHost } from './components/FeedbackHost';
import { supabaseRestService } from './services/supabaseClient';
import { showToast } from './utils/toast';
import { StaffApprovalView } from './views/StaffApprovalView';
import { UpdateModal } from './components/UpdateModal';
import { UPDATE_DOWNLOAD_LINKS } from './data/crmSettings';
import { useLPGStore } from './store/useLPGStore';
import { apiClient } from './services/apiClient';
import { authService } from './services/authService';
import { nativeGpsService } from './services/nativeGpsService';
import { Invoice, Booking, Customer } from './types';
import { AuthUser, canUserAccessTab, getDefaultLandingTab } from './types/auth';

const TAB_LABELS: Partial<Record<NavTab, string>> = {
  dashboard: 'Dashboard', billing: 'New Billing', invoices: 'Invoices', bookings: 'Bookings',
  purchases: 'Purchases', sales_tracking: 'Sales Tracking', inventory: 'Inventory',
  customers: 'Customers', add_customer: 'Add New Customer', payments: 'Payments',
  expenses: 'Expenses', tally: 'Tally Center', drives: 'Cloud Drive', data: 'Data Manager', reports: 'Reports',
  settings: 'Settings'
};

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => authService.getActiveUser());
  const [currentTab, setCurrentTab] = useState<NavTab>(() => getDefaultLandingTab(authService.getActiveUser()));
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [isMobileDeviceView, setIsMobileDeviceView] = useState(false);
  const [showBackendModal, setShowBackendModal] = useState(false);
  const [accessNotice, setAccessNotice] = useState('');
  const [backendInfo, setBackendInfo] = useState(() => apiClient.getConnectionInfo());
  const [updateInfo, setUpdateInfo] = useState<{ version: string; note?: string } | null>(null);

  // WhatsApp Share Modal State
  const [whatsappInvoice, setWhatsappInvoice] = useState<Invoice | null>(null);
  const [whatsappCustomer, setWhatsappCustomer] = useState<Customer | null>(null);

  // Public Online Bill Viewer State (opened from WhatsApp link)
  const [publicBillInvoice, setPublicBillInvoice] = useState<Invoice | null>(null);
  const [bookingDraft, setBookingDraft] = useState<Booking | null>(null);
  // Toasts are rendered centrally by <FeedbackHost /> (mae-toast events).

  // Instant boss alert: new OTP / staff approval requests arrive via Realtime —
  // visible immediately even if email delivery is slow.
  useEffect(() => {
    if (!currentUser || !authService.isBossUser(currentUser)) return;
    const unsub = supabaseRestService.subscribeStaffRequests((row: any) => {
      const name = `${row?.first_name || ''} ${row?.last_name || ''}`.trim() || row?.email || 'A user';
      const otpHint = row?.otp_code ? ` — OTP: ${row.otp_code}` : '';
      showToast(
        `New ${row?.kind === 'reset' ? 'password reset' : 'signup'} request from ${name}${otpHint}. Check Settings \u2192 Pending Staff Approvals.`,
        'info'
      );
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.email, currentUser?.accountType]);

  const {
    agency,
    invoices,
    lastSyncedAt,
    crmSettings,
    syncPullFromCloud,
    syncPushAllToCloud,
    resetDemoData
  } = useLPGStore();

  // Announce synced CRM updates once per version on every account/device.
  useEffect(() => {
    if (!crmSettings?.version || !crmSettings?.whatsNew) return;
    const key = `${crmSettings.version}:${crmSettings.whatsNew}`;
    try {
      if (localStorage.getItem('mae_seen_app_update') === key) return;
      localStorage.setItem('mae_seen_app_update', key);
    } catch { }
    showToast(`Update ${crmSettings.version}: ${crmSettings.whatsNew}`, 'info');
  }, [crmSettings?.version, crmSettings?.whatsNew]);

  // Update popup: shown whenever a newer cloud version or bundle is detected.
  // Clicking Update Now clears stale caches/service worker and loads the latest CRM.
  useEffect(() => {
    const version = crmSettings?.version || '';
    if (!version) return;
    const note = crmSettings?.whatsNew;
    const show = (bundle?: string) => {
      const key = `mae_update_dismissed_${bundle || 'version'}_${version}`;
      try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch {}
      setUpdateInfo({ version, note });
    };
    try {
      const prev = localStorage.getItem('mae_seen_crm_version');
      if (prev && prev !== version) show();
      localStorage.setItem('mae_seen_crm_version', version);
    } catch {}
    const onBundle = (e: Event) => show((e as CustomEvent)?.detail?.bundle);
    window.addEventListener('mae-bundle-update-ready', onBundle);
    return () => window.removeEventListener('mae-bundle-update-ready', onBundle);
  }, [crmSettings?.version, crmSettings?.whatsNew]);

  useEffect(() => {
    const refreshBackendInfo = () => setBackendInfo(apiClient.getConnectionInfo());
    window.addEventListener('mae-backend-config-updated', refreshBackendInfo);
    return () => window.removeEventListener('mae-backend-config-updated', refreshBackendInfo);
  }, []);

  // Sync login session + cloud user directory (auto-enforces Boss device revocation)
  useEffect(() => {
    const onAuthChanged = () => {
      const next = authService.getActiveUser();
      setCurrentUser(next);
      if (next) {
        setCurrentTab((prev) => (canUserAccessTab(next, prev) ? prev : getDefaultLandingTab(next)));
      }
    };
    authService.syncUsersFromCloud();
    const onFocusSync = () => authService.syncUsersFromCloud();
    window.addEventListener('mae-auth-changed', onAuthChanged);
    window.addEventListener('focus', onFocusSync);
    window.addEventListener('online', onFocusSync);
    return () => {
      window.removeEventListener('mae-auth-changed', onAuthChanged);
      window.removeEventListener('focus', onFocusSync);
      window.removeEventListener('online', onFocusSync);
    };
  }, []);

  // Check URL parameters for direct public invoice link (?bill=INV-xxx or ?d=base64).
  // Parsed ONCE (ref guard): every background invoices update otherwise
  // re-created the public-bill object and re-triggered its auto-download.
  const publicBillParsedRef = useRef(false);
  useEffect(() => {
    if (publicBillParsedRef.current) return;
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const billNo = params.get('bill');
        const b64Data = params.get('d');

        if (b64Data) {
          const bytes = Uint8Array.from(atob(b64Data), c => c.charCodeAt(0));
          const jsonStr = new TextDecoder().decode(bytes);
          const parsed = JSON.parse(jsonStr) as Invoice;
          setPublicBillInvoice(parsed);
          publicBillParsedRef.current = true;
        } else if (billNo) {
          const matched = invoices.find(
            i => (i.invoiceNumber || '').toLowerCase() === billNo.toLowerCase()
          );
          if (matched) {
            setPublicBillInvoice(matched);
            publicBillParsedRef.current = true;
          }
        }
      } catch (err) {
        console.warn('Could not parse public invoice link:', err);
      }
    }
  }, [invoices]);

  // F2 keyboard shortcut for instant billing (respects protected role permissions)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        if (currentUser && canUserAccessTab(currentUser, 'billing')) {
          e.preventDefault();
          setCurrentTab('billing');
        }
      } else if (e.key === 'Escape') {
        if (whatsappInvoice || whatsappCustomer) {
          setWhatsappInvoice(null);
          setWhatsappCustomer(null);
        } else {
          setSelectedInvoice(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentUser, whatsappInvoice, whatsappCustomer, selectedInvoice]);

  const navigateTab = (tab: NavTab) => {
    if (!currentUser) return;
    if (canUserAccessTab(currentUser, tab)) {
      setCurrentTab(tab);
      setAccessNotice('');
    } else {
      setAccessNotice(
        `Your role (${currentUser.role || 'Staff'}) does not have access to ${TAB_LABELS[tab] || tab}. Contact the proprietor if you need this module.`
      );
    }
  };

  const handleLogout = async () => {
    await authService.signOut();
    setCurrentUser(null);
  };

  const handleSendWhatsApp = (inv: Invoice) => {
    setWhatsappInvoice(inv);
  };

  const handleShareCustomerStatement = (cust: Customer) => {
    setWhatsappCustomer(cust);
  };

  const handleInvoiceCreated = (inv: Invoice, openPreview = true) => {
    if (openPreview) {
      setSelectedInvoice(inv);
    }
  };

  const handleConvertBookingToBill = (b: Booking) => {
    setBookingDraft(b);
    navigateTab('billing');
  };

  // Boss email Approve/Reject links land here (no login needed — token-verified).
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('staff-decision')) {
    return <StaffApprovalView />;
  }

  // If viewing a public bill opened directly from WhatsApp link:
  if (publicBillInvoice) {
    return (
      <PublicBillView
        invoice={publicBillInvoice}
        agency={agency}
        onBackToApp={() => {
          if (typeof window !== 'undefined') {
            window.history.pushState({}, '', window.location.pathname);
          }
          setPublicBillInvoice(null);
        }}
      />
    );
  }

  const applyLatestUpdate = async () => {
    try { await (window as any).__maeHardReset?.(); } catch {}
    window.location.replace(`${window.location.pathname}?crm-update=${Date.now()}`);
  };
  const renderUpdateModal = () => updateInfo ? (
    <UpdateModal
      version={updateInfo.version}
      note={updateInfo.note}
      installerUrl={UPDATE_DOWNLOAD_LINKS.installer}
      apkUrl={UPDATE_DOWNLOAD_LINKS.apk}
      onUpdate={applyLatestUpdate}
      onDismiss={() => setUpdateInfo(null)}
    />
  ) : null;

  // Protected App Auth Gate (requires verified staff/Boss sign in)
  if (!currentUser) {
    return (
      <>
        <AuthScreen
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            setCurrentTab(getDefaultLandingTab(user));
          }}
          onOpenCloudModal={() => setShowBackendModal(true)}
        />
        <CloudBackendModal
          isOpen={showBackendModal}
          onClose={() => setShowBackendModal(false)}
          onPullFromCloud={syncPullFromCloud}
          onPushToCloud={syncPushAllToCloud}
          lastSyncedAt={lastSyncedAt}
        />
        <FeedbackHost />
        {renderUpdateModal()}
      </>
    );
  }

  // Dedicated Salesman-Only Interface inside Android APK or when Salesman signs in
  if (nativeGpsService.isAndroidNativeApk() || currentUser.accountType === 'salesman') {
    return (
      <>
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm font-bold text-slate-600 bg-slate-100">Loading salesman app…</div>}>
          <SalesmanMobileApp
            currentUser={currentUser}
            onLogout={handleLogout}
            onOpenCloudModal={() => setShowBackendModal(true)}
          />
        </Suspense>
        <CloudBackendModal
          isOpen={showBackendModal}
          onClose={() => setShowBackendModal(false)}
          onPullFromCloud={syncPullFromCloud}
          onPushToCloud={syncPushAllToCloud}
          lastSyncedAt={lastSyncedAt}
        />
        <FeedbackHost />
        {renderUpdateModal()}
      </>
    );
  }

  const renderProtectedTab = (tab: NavTab, element: React.ReactNode) => (
    <ProtectedRoute user={currentUser} tab={tab} onFallbackTab={navigateTab}>
      {element}
    </ProtectedRoute>
  );

  const renderContent = () => {
    switch (currentTab) {
      case 'dashboard':
        return renderProtectedTab(
          'dashboard',
          <DashboardView
            onNavigateTab={navigateTab}
            onSelectInvoice={setSelectedInvoice}
            onSendWhatsApp={handleSendWhatsApp}
            currentUser={currentUser}
          />
        );
      case 'billing':
        return renderProtectedTab(
          'billing',
          <NewBillingView
            onInvoiceCreated={handleInvoiceCreated}
            prefillBooking={bookingDraft}
            onConsumePrefillBooking={() => setBookingDraft(null)}
          />
        );
      case 'invoices':
        return renderProtectedTab(
          'invoices',
          <InvoicesListView
            onSelectInvoice={setSelectedInvoice}
            onSendWhatsApp={handleSendWhatsApp}
            onNewBill={() => navigateTab('billing')}
            onOpenTally={() => navigateTab('tally')}
          />
        );
      case 'inventory':
        return renderProtectedTab('inventory', <InventoryView />);
      case 'bookings':
        return renderProtectedTab('bookings', <BookingsView onConvertBookingToBill={handleConvertBookingToBill} />);
      case 'purchases':
        return renderProtectedTab('purchases', <PurchaseView />);
      case 'sales_tracking':
        return renderProtectedTab(
          'sales_tracking',
          <SalesTrackingView
            currentUser={currentUser}
            onConvertVisitToBill={
              canUserAccessTab(currentUser, 'billing') ? handleConvertBookingToBill : undefined
            }
          />
        );
      case 'customers':
        return renderProtectedTab(
          'customers',
          <CustomersView
            onShareStatement={handleShareCustomerStatement}
            onAddNewCustomer={() => navigateTab('add_customer')}
          />
        );
      case 'add_customer':
        return renderProtectedTab(
          'add_customer',
          <AddCustomerView
            onViewCustomers={() => navigateTab('customers')}
            onSaved={() => { /* stay on form; user can add more */ }}
          />
        );
      case 'payments':
        return renderProtectedTab('payments', <PaymentsView />);
      case 'expenses':
        return renderProtectedTab('expenses', <ExpensesView />);
      case 'tally':
        return renderProtectedTab('tally', <TallyCenterView />);
      case 'drives':
        return renderProtectedTab('drives', <CloudDriveView onOpenBackendModal={() => setShowBackendModal(true)} />);
      case 'reports':
        return renderProtectedTab('reports', <ReportsView />);
      case 'data':
        return renderProtectedTab('data', <DataView />);
      case 'settings':
        return renderProtectedTab('settings', <SettingsView currentUser={currentUser} />);
      default:
        return renderProtectedTab(
          'dashboard',
          <DashboardView
            onNavigateTab={navigateTab}
            onSelectInvoice={setSelectedInvoice}
            onSendWhatsApp={handleSendWhatsApp}
            currentUser={currentUser}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#FDF9F0] text-slate-900 flex">
      {/* Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={navigateTab}
        isMobileOpen={isMobileOpen}
        setIsMobileOpen={setIsMobileOpen}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        <Header
          onOpenMobileSidebar={() => setIsMobileOpen(true)}
          onNavigateTab={navigateTab}
          onSelectInvoice={setSelectedInvoice}
          onResetData={resetDemoData}
          onOpenBackendModal={() => setShowBackendModal(true)}
          backendLabel={
            backendInfo.mode === 'supabase'
              ? 'Supabase Live'
              : backendInfo.mode === 'express'
                ? 'Express API'
                : backendInfo.githubWriteReady
                  ? 'GitHub DB Sync ON'
                  : 'GitHub DB (Read)'
          }
          isCloudWriteReady={backendInfo.githubWriteReady || backendInfo.supabaseReady}
          isMobileDeviceView={isMobileDeviceView}
          setIsMobileDeviceView={setIsMobileDeviceView}
          currentUser={currentUser}
          onLogout={handleLogout}
        />

        <main className={`flex-1 p-4 sm:p-6 lg:p-8 transition-all ${isMobileDeviceView ? 'flex justify-center bg-slate-800/80 py-6' : ''
          }`}>
          {accessNotice && (
            <div className="max-w-4xl mx-auto mb-4 bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-3">
              <span>{accessNotice}</span>
              <button onClick={() => setAccessNotice('')} className="text-amber-800 font-bold underline shrink-0">Dismiss</button>
            </div>
          )}
          {isMobileDeviceView ? (
            /* Android Mockup Frame for Client Demo */
            <div className="w-[390px] h-[780px] bg-slate-100 rounded-[40px] shadow-2xl border-[10px] border-slate-900 overflow-hidden flex flex-col relative">
              {/* Speaker & Camera notch */}
              <div className="h-6 bg-slate-900 w-full flex items-center justify-center">
                <div className="w-16 h-3 bg-slate-800 rounded-full"></div>
              </div>
              {/* Screen Content */}
              <div className="flex-1 overflow-y-auto p-3 text-xs">
                <Suspense fallback={<div className="p-6 text-center text-xs font-bold text-slate-500">Loading module…</div>}>{renderContent()}</Suspense>
              </div>
            </div>
          ) : (
            <Suspense fallback={<div className="p-8 text-center text-sm font-bold text-slate-500">Loading module…</div>}>{renderContent()}</Suspense>
          )}
        </main>
      </div>

      {/* Global Invoice Print Modal */}
      {selectedInvoice && (
        <InvoicePrintModal
          invoice={selectedInvoice}
          agency={agency}
          onClose={() => setSelectedInvoice(null)}
        />
      )}

      {/* Global Dedicated WhatsApp PDF Share Modal */}
      {(whatsappInvoice || whatsappCustomer) && (
        <WhatsAppModal
          isOpen={!!whatsappInvoice || !!whatsappCustomer}
          onClose={() => {
            setWhatsappInvoice(null);
            setWhatsappCustomer(null);
          }}
          invoice={whatsappInvoice}
          customer={whatsappCustomer}
          customerInvoices={invoices}
          agency={agency}
        />
      )}

      {/* Global Cloud Backend & GitHub Database Modal */}
      <CloudBackendModal
        isOpen={showBackendModal}
        onClose={() => setShowBackendModal(false)}
        onPullFromCloud={syncPullFromCloud}
        onPushToCloud={syncPushAllToCloud}
        lastSyncedAt={lastSyncedAt}
      />

      <FeedbackHost />
      {renderUpdateModal()}
    </div>
  );
};

export default App;
