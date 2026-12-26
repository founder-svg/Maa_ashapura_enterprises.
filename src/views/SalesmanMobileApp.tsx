import { nextSequentialCode } from '../utils/numbering';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  MapPin,
  Navigation,
  Phone,
  LocateFixed,
  CheckCircle2,
  ClipboardList,
  Building2,
  Send,
  Eye,
  ExternalLink,
  LogOut,
  Radio,
  Smartphone,
  Database,
  X,
  Flame,
  Map as MapIcon,
  Users,
  UserPlus
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { AuthUser } from '../types/auth';
import { Booking, Customer, CustomerCategory, SalesAgentLocation, SalesVisitOrder } from '../types';
import {
  nativeGpsService,
  loadOfflineGpsQueue,
  enqueueOfflineGpsPing,
  replaceOfflineGpsQueue,
  clearOfflineGpsQueue,
  GpsPositionUpdate
} from '../services/nativeGpsService';
import { getSupabaseConfig, supabaseRestService } from '../services/supabaseClient';
import { LiveSalesMap } from '../components/LiveSalesMap';
import logoCylinders from '../assets/logo-cylinders.png';

interface SalesmanMobileAppProps {
  currentUser: AuthUser;
  onLogout: () => void;
  onOpenCloudModal: () => void;
}

type MobileTab = 'upload' | 'visits' | 'map' | 'customers';

const QUICK_ORDER_PRESETS = [
  '2 x Go Gas 19kg Commercial',
  '5 x Go Gas 19kg Commercial',
  '10 x Go Gas 19kg Commercial',
  '1 x Go Gas 47.5kg Industrial',
  '2 x Go Gas 14.2kg Domestic'
];

export const SalesmanMobileApp: React.FC<SalesmanMobileAppProps> = ({
  currentUser,
  onLogout,
  onOpenCloudModal
}) => {
  const {
    salesTeam,
    salesVisits,
    products,
    customers,
    addSalesAgent,
    updateSalesAgentLocation,
    addSalesVisit,
    addBooking,
    addCustomer,
    syncPullFromCloud
  } = useLPGStore();

  const [activeTab, setActiveTab] = useState<MobileTab>('upload');

  // Resolve matching salesman agent record for this signed-in user (or auto-provision one)
  const matchedAgent: SalesAgentLocation =
    salesTeam.find((a) => {
      if (currentUser.salesAgentId && a.id === currentUser.salesAgentId) return true;
      // Guarded matching (see SalesTrackingView): empty/short first names
      // must never substring-match an arbitrary roster agent.
      const firstNameKey = (currentUser.firstName || '').trim().toLowerCase();
      if (firstNameKey.length >= 3 && (a.name || '').toLowerCase().includes(firstNameKey)) return true;
      const userPhoneDigits = (currentUser.phone || '').replace(/\D/g, '');
      if (userPhoneDigits.length >= 10 && (a.phone || '').replace(/\D/g, '').endsWith(userPhoneDigits.slice(-8))) return true;
      return false;
    }) || {
      id: currentUser.salesAgentId || `sa-${currentUser.id}`,
      name: currentUser.name || `${currentUser.firstName} ${currentUser.lastName}`.trim(),
      phone: currentUser.phone || '7801921514',
      role: 'Field Salesman',
      vehicleNo: 'GJ-12-SALES',
      status: 'Live Tracking',
      latitude: 23.1182,
      longitude: 70.0391,
      accuracyMeters: 20,
      areaName: 'Anjar – Highway Route',
      lastUpdatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
      batteryPercent: 100,
      ordersBookedToday: 0,
      visitsToday: 0,
      apkLinked: true,
      deviceLabel: 'Salesman Android APK'
    };

  // Sync from cloud first before deciding whether to auto-provision a fallback roster row
  const autoSyncStartedRef = useRef(false);
  const [cloudSyncedOnce, setCloudSyncedOnce] = useState(false);
  useEffect(() => {
    if (autoSyncStartedRef.current) return;
    autoSyncStartedRef.current = true;
    const pull = () => {
      void syncPullFromCloud({ silent: true })
        .catch(() => {})
        .finally(() => setCloudSyncedOnce(true));
    };
    pull();
    const onVisible = () => { if (document.visibilityState === 'visible') pull(); };
    window.addEventListener('focus', pull);
    window.addEventListener('online', pull);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', pull);
      window.removeEventListener('online', pull);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Link this Supabase login to the roster agent id (profiles.sales_agent_id).
  const linkedAgentRef = useRef<string>('');
  useEffect(() => {
    if (!cloudSyncedOnce || !matchedAgent.id || linkedAgentRef.current === matchedAgent.id) return;
    linkedAgentRef.current = matchedAgent.id;
    supabaseRestService.linkOwnSalesAgentId(matchedAgent.id).catch(() => {});
  }, [cloudSyncedOnce, matchedAgent.id]);

  // Auto-register salesman into salesTeam roster ONLY after initial cloud pull completes
  const ensuredAgentRef = useRef(false);
  useEffect(() => {
    if (!cloudSyncedOnce || ensuredAgentRef.current) return;
    if (!salesTeam.some((a) => a.id === matchedAgent.id)) {
      ensuredAgentRef.current = true;
      addSalesAgent(matchedAgent);
    } else {
      ensuredAgentRef.current = true;
    }
  }, [cloudSyncedOnce, salesTeam, matchedAgent.id]);

  // Live Native Background GPS state
  const isNativeApk = nativeGpsService.isAndroidNativeApk();
  const isSupabaseReady = getSupabaseConfig().configured;
  const [isGpsTracking, setIsGpsTracking] = useState(false);
  const [offlineCount, setOfflineCount] = useState(() => loadOfflineGpsQueue().length);
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number; acc: number }>({
    lat: matchedAgent.latitude || 23.1182,
    lng: matchedAgent.longitude || 70.0391,
    acc: matchedAgent.accuracyMeters || 15
  });
  const stopWatcherRef = useRef<(() => Promise<void>) | null>(null);
  const gpsWatchdogRef = useRef<number | null>(null);
  const gpsPosHandlerRef = useRef<((pos: GpsPositionUpdate) => void) | null>(null);
  const lastFixAtRef = useRef<number>(0);
  const [lastFixAt, setLastFixAt] = useState<string>('');

  // ONLY the 5 requested Salesman Upload Fields:
  // 1. Order details  2. Hotel name  3. Address  4. Mobile number  5. Location
  const [orderDetails, setOrderDetails] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [hotelName, setHotelName] = useState('');
  const [address, setAddress] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [locationText, setLocationText] = useState('');
  const [hasCloudAuth, setHasCloudAuth] = useState(true);

  useEffect(() => {
    if (!isSupabaseReady) return;
    supabaseRestService.hasAuthSession().then(setHasCloudAuth).catch(() => {});
  }, [isSupabaseReady, cloudSyncedOnce]);

  const applyExistingCustomerToOrder = (c: Customer) => {
    setSelectedCustomerId(c.id);
    setHotelName(c.name || '');
    setAddress(`${c.address || ''}${c.city ? `, ${c.city}` : ''}`.replace(/^,\s*/, ''));
    setMobileNumber(c.phone || '');
    if (!locationText.trim() && c.city) {
      setLocationText(`${c.city} – Kutch`);
    }
    setActiveTab('upload');
  };

  const [capturingGps, setCapturingGps] = useState(false);
  const [gpsState, setGpsState] = useState<'acquiring' | 'locked' | 'error'>('acquiring');
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string>('');
  const [gpsCapturedAt, setGpsCapturedAt] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewVisit, setPreviewVisit] = useState<SalesVisitOrder | null>(null);

  // Clean form-mount GPS acquisition (never blocks form submission on desktop)
  useEffect(() => {
    let active = true;
    setGpsState('acquiring');
    setGpsErrorMsg('');
    nativeGpsService.getCurrentPosition()
      .then((pos) => {
        if (!active) return;
        setLiveCoords({ lat: pos.latitude, lng: pos.longitude, acc: pos.accuracyMeters });
        setGpsCapturedAt(new Date(pos.time || Date.now()).toISOString());
        setGpsState('locked');
      })
      .catch((err: any) => {
        if (!active) return;
        setGpsState('error');
        setGpsErrorMsg(err?.message || 'GPS unavailable on this device. Enter landmark manually or tap Retry GPS.');
      });
    return () => { active = false; };
  }, []);

  // Phase-1: salesman-side Customer Management. Salesman can register a
  // customer found during a visit; the add flows through the same store action
  // -> cloud `customers` collection -> Boss/Admin Customer module sync.
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustCategory, setNewCustCategory] = useState<CustomerCategory>('Walk-in');

  const handleAddCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCustName.trim();
    const phone = newCustPhone.trim();
    if (!name) {
      setStatusBanner({ ok: false, text: 'Customer name is required.' });
      return;
    }
    if (!phone) {
      setStatusBanner({ ok: false, text: 'Mobile number is required.' });
      return;
    }
    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      code: nextSequentialCode(customers.map((c) => c.code), (n) => `MAE-C-${String(n).padStart(3, '0')}`, 100),
      name,
      phone,
      category: newCustCategory,
      address: newCustAddress.trim() || name,
      city: 'Anjar',
      state: 'Gujarat',
      stateCode: '24',
      pincode: '370110',
      cylinderHolding: { domestic14kg: 0, commercial19kg: 0, commercial47kg: 0 },
      securityDeposit: 0,
      creditLimit: 30000,
      creditDays: 15,
      outstandingBalance: 0,
      status: 'Active',
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 10)
    };
    addCustomer(newCustomer);
    setShowAddCustomer(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustCategory('Walk-in');
    setStatusBanner({ ok: true, text: `Customer "${name}" added — synced to Boss / Admin Customer Management.` });
  };

  const customerList = customers;

  // --- GPS cloud-push throttle + trail (sales_pings) + real battery level ---
  const lastCloudPushRef = useRef<{ at: number; lat: number; lng: number }>({ at: 0, lat: 0, lng: 0 });
  const batteryRef = useRef<number | undefined>(undefined);
  const trackingActiveRef = useRef(false);
  const gpsSessionIdRef = useRef(0);
  const salesTeamRef = useRef(salesTeam);
  salesTeamRef.current = salesTeam;

  const refreshBattery = async () => {
    try {
      const nav: any = typeof navigator !== 'undefined' ? navigator : undefined;
      if (nav?.getBattery) {
        const batt = await nav.getBattery();
        if (typeof batt?.level === 'number') batteryRef.current = Math.round(batt.level * 100);
      }
    } catch { /* Battery API unavailable — last known value is kept. */ }
  };

  const distanceMeters = (lat1: number, lng1: number, lat2: number, lng2: number) => {
    const R = 6371000;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };

  /** Pushes one heartbeat to sales_team (live position) AND sales_pings (trail). */
  const pushGpsHeartbeat = (agent: SalesAgentLocation, pos: { latitude: number; longitude: number; accuracyMeters: number }) => {
    const gpsArea = `GPS ${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)}`;
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
    supabaseRestService.pushSalesLocationRow({
      ...agent,
      latitude: pos.latitude,
      longitude: pos.longitude,
      accuracyMeters: pos.accuracyMeters,
      areaName: gpsArea,
      status: 'Live Tracking',
      batteryPercent: batteryRef.current,
      lastUpdatedAt: nowStr
    }).catch(() => {});
    supabaseRestService.pushSalesPing({
      salesAgentId: agent.id,
      salesmanName: agent.name,
      latitude: pos.latitude,
      longitude: pos.longitude,
      accuracyMeters: pos.accuracyMeters,
      areaName: gpsArea,
      batteryPercent: batteryRef.current
    }).catch(() => {});
  };

  const startGpsTracking = async () => {
    if (trackingActiveRef.current) return true;
    const sessionId = ++gpsSessionIdRef.current;
    try {
      trackingActiveRef.current = true;
      setIsGpsTracking(true);
      setStatusBanner({
        ok: true,
        text: isNativeApk
          ? 'Background GPS Active — Continues tracking even when phone screen is locked!'
          : 'Live GPS Tracking Started — Sharing coordinates with Boss CRM!'
      });
      void refreshBattery();
      // Retry the profile link here too: at first mount the Supabase session
      // may not be restored yet, which would leave sales_pings RLS-blocked.
      supabaseRestService.linkOwnSalesAgentId(matchedAgent.id).catch(() => {});

      const handlePos = (pos: GpsPositionUpdate) => {
          if (!trackingActiveRef.current || gpsSessionIdRef.current !== sessionId) return;
          lastFixAtRef.current = Date.now();
          setLastFixAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
          setLiveCoords({ lat: pos.latitude, lng: pos.longitude, acc: pos.accuracyMeters });
          setGpsState('locked');
          setGpsErrorMsg('');
          setGpsCapturedAt(new Date(pos.time || Date.now()).toISOString());
          const gpsArea = `GPS ${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)}`;

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            const nextQueue = enqueueOfflineGpsPing({ ...pos, agentId: matchedAgent.id, queuedAt: new Date().toISOString() });
            setOfflineCount(nextQueue.length);
            return;
          }

          const agentNow = salesTeamRef.current.find(a => a.id === matchedAgent.id) || matchedAgent;
          // Cloud heartbeat at most every ~25s (or on a >250m move); between
          // heartbeats only local state updates, so pings don't storm the cloud.
          const now = Date.now();
          const last = lastCloudPushRef.current;
          const moved = last.at ? distanceMeters(last.lat, last.lng, pos.latitude, pos.longitude) : Infinity;
          const due = now - last.at >= 25000 || moved > 250;
          if (due) {
            lastCloudPushRef.current = { at: now, lat: pos.latitude, lng: pos.longitude };
            updateSalesAgentLocation(agentNow.id, {
              latitude: pos.latitude, longitude: pos.longitude, accuracyMeters: pos.accuracyMeters,
              areaName: gpsArea, status: 'Live Tracking', batteryPercent: batteryRef.current
            });
            pushGpsHeartbeat(agentNow, pos);
          } else {
            updateSalesAgentLocation(agentNow.id, {
              latitude: pos.latitude, longitude: pos.longitude, accuracyMeters: pos.accuracyMeters,
              areaName: gpsArea, status: 'Live Tracking', batteryPercent: batteryRef.current
            }, { syncCloud: false });
          }
      };
      gpsPosHandlerRef.current = handlePos;

      const stopFn = await nativeGpsService.startContinuousTracking(
        handlePos,
        (errMsg, isFatalPermissionError) => {
          if (gpsSessionIdRef.current !== sessionId) return;
          if (isFatalPermissionError) {
            void stopGpsTracking(true).finally(() => {
              setStatusBanner({ ok: false, text: errMsg });
            });
          } else {
            // Transient timeout / signal drop: keep Live GPS running and let watchdog/next fix recover
            setStatusBanner({ ok: false, text: `${errMsg} (Keeping GPS active — waiting for next fix)` });
          }
        }
      );

      // If stopped/unmounted while awaiting startContinuousTracking, tear down immediately
      if (!trackingActiveRef.current || gpsSessionIdRef.current !== sessionId) {
        await stopFn().catch(() => {});
        return false;
      }
      stopWatcherRef.current = stopFn;

      if (gpsWatchdogRef.current) window.clearInterval(gpsWatchdogRef.current);
      gpsWatchdogRef.current = window.setInterval(() => {
        if (!trackingActiveRef.current || gpsSessionIdRef.current !== sessionId) return;
        void refreshBattery();
        if (Date.now() - lastFixAtRef.current < 55000) return;
        nativeGpsService.getCurrentPosition()
          .then((p) => { if (trackingActiveRef.current && gpsSessionIdRef.current === sessionId) handlePos(p); })
          .catch(() => { /* transient GPS miss — next tick retries */ });
      }, 60000);
      return true;
    } catch (err: any) {
      await stopGpsTracking(true);
      setStatusBanner({ ok: false, text: err?.message || 'Unable to start GPS. Enable Location permission on phone.' });
      return false;
    }
  };

  const stopGpsTracking = async (silent = false) => {
    gpsSessionIdRef.current += 1;
    trackingActiveRef.current = false;
    if (gpsWatchdogRef.current) { window.clearInterval(gpsWatchdogRef.current); gpsWatchdogRef.current = null; }
    gpsPosHandlerRef.current = null;
    if (stopWatcherRef.current) {
      const fn = stopWatcherRef.current;
      stopWatcherRef.current = null;
      await fn().catch(() => {});
    }
    setIsGpsTracking(false);
    if (!silent) setStatusBanner({ ok: true, text: 'Live GPS tracking paused.' });
  };

  // Flush ALL queued highway GPS pings chronologically when back online + cleanup on agent change/unmount.
  useEffect(() => {
    const handleOnlineFlush = async () => {
      const queued = loadOfflineGpsQueue();
      if (queued.length === 0) return;
      const latest = queued[0];
      const area = `Live Highway GPS (${latest.latitude.toFixed(4)}, ${latest.longitude.toFixed(4)})`;
      const agentNow = salesTeamRef.current.find(a => a.id === matchedAgent.id) || matchedAgent;
      const res = await supabaseRestService.pushSalesLocationRow({
        ...agentNow,
        latitude: latest.latitude, longitude: latest.longitude, accuracyMeters: latest.accuracyMeters,
        areaName: area, status: 'Live Tracking', batteryPercent: batteryRef.current,
        lastUpdatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
      }).catch(() => ({ ok: false }));
      if (!res.ok) {
        setOfflineCount(loadOfflineGpsQueue().length);
        return; // keep the queue — retry on the next 'online' event
      }
      updateSalesAgentLocation(agentNow.id, {
        latitude: latest.latitude, longitude: latest.longitude, accuracyMeters: latest.accuracyMeters,
        areaName: area, status: 'Live Tracking', batteryPercent: batteryRef.current
      });
      // Push trail oldest -> newest; retain only pings whose push fails
      const failedChronological: typeof queued = [];
      let syncedPings = 0;
      for (const ping of [...queued].reverse()) {
        const pingRes = await supabaseRestService.pushSalesPing({
          salesAgentId: ping.agentId || agentNow.id,
          salesmanName: agentNow.name,
          latitude: ping.latitude,
          longitude: ping.longitude,
          accuracyMeters: ping.accuracyMeters,
          areaName: `Highway Ping (${ping.latitude.toFixed(4)}, ${ping.longitude.toFixed(4)})`,
          batteryPercent: batteryRef.current
        }).catch(() => ({ ok: false }));
        if (pingRes && (pingRes as any).ok === false) {
          failedChronological.push(ping);
        } else {
          syncedPings += 1;
        }
      }
      if (failedChronological.length === 0) {
        clearOfflineGpsQueue();
        setOfflineCount(0);
        setStatusBanner({ ok: true, text: `Back online! Synced ${syncedPings} queued highway GPS ping(s) to Boss.` });
      } else {
        replaceOfflineGpsQueue([...failedChronological].reverse());
        setOfflineCount(failedChronological.length);
        setStatusBanner({ ok: false, text: `Synced ${syncedPings} ping(s); ${failedChronological.length} still pending retry.` });
      }
    };

    window.addEventListener('online', handleOnlineFlush);
    return () => {
      window.removeEventListener('online', handleOnlineFlush);
      gpsSessionIdRef.current += 1;
      trackingActiveRef.current = false;
      setIsGpsTracking(false);
      if (gpsWatchdogRef.current) { window.clearInterval(gpsWatchdogRef.current); gpsWatchdogRef.current = null; }
      if (stopWatcherRef.current) {
        const fn = stopWatcherRef.current;
        stopWatcherRef.current = null;
        void fn().catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchedAgent.id]);

  // Auto-start tracking on salesman login once roster ID is settled
  const autoStartedForAgentRef = useRef<string>('');
  useEffect(() => {
    if (!cloudSyncedOnce) return;
    if (autoStartedForAgentRef.current === matchedAgent.id || trackingActiveRef.current) return;
    autoStartedForAgentRef.current = matchedAgent.id;
    void startGpsTracking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNativeApk, cloudSyncedOnce, matchedAgent.id]);

  // Fresh fix the moment the salesman returns to the tab/app (browsers throttle
  // watchPosition in background tabs, so the first visible moment re-acquires).
  useEffect(() => {
    const freshFix = () => {
      if (!trackingActiveRef.current || !gpsPosHandlerRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void refreshBattery();
      nativeGpsService.getCurrentPosition()
        .then((p) => { if (trackingActiveRef.current) gpsPosHandlerRef.current?.(p); })
        .catch(() => {});
    };
    const onVisible = () => { if (document.visibilityState === 'visible') freshFix(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', freshFix);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', freshFix);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle Continuous Native Background GPS Tracking
  const handleToggleGpsTracking = async () => {
    if (trackingActiveRef.current || stopWatcherRef.current) {
      await stopGpsTracking();
    } else {
      await startGpsTracking();
    }
  };

  // 1-Tap Capture / Retry GPS Location for the Visit Form
  const handleCaptureLocation = async () => {
    setCapturingGps(true);
    setGpsState('acquiring');
    setGpsErrorMsg('');
    try {
      const pos = await nativeGpsService.getCurrentPosition();
      setLiveCoords({ lat: pos.latitude, lng: pos.longitude, acc: pos.accuracyMeters });
      setGpsState('locked');
      setGpsCapturedAt(new Date(pos.time || Date.now()).toISOString());
      const formatted = `GPS: ${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}`;
      setLocationText((prev) => (prev && !prev.startsWith('GPS:') ? `${prev} (${formatted})` : formatted));
      updateSalesAgentLocation(matchedAgent.id, {
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyMeters: pos.accuracyMeters,
        areaName: formatted,
        status: 'On Field Visit',
        batteryPercent: batteryRef.current
      });
      void refreshBattery();
      supabaseRestService.pushSalesPing({
        salesAgentId: matchedAgent.id, salesmanName: matchedAgent.name,
        latitude: pos.latitude, longitude: pos.longitude, accuracyMeters: pos.accuracyMeters,
        areaName: formatted, batteryPercent: batteryRef.current
      }).catch(() => {});
      setStatusBanner({
        ok: true,
        text: `GPS Locked: ${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)} (±${pos.accuracyMeters}m)`
      });
    } catch (err: any) {
      const msg = err?.message || 'Turn on Phone GPS / Location to capture coordinates.';
      setGpsState('error');
      setGpsErrorMsg(msg);
      setStatusBanner({
        ok: false,
        text: msg
      });
    } finally {
      setCapturingGps(false);
    }
  };

  // Upload ONLY the 5 Salesman Details -> Synced to Boss CRM + Bookings + Live Map
  const handleUploadOrderDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderDetails.trim()) {
      setStatusBanner({ ok: false, text: 'Please enter Order Details.' });
      return;
    }
    if (!hotelName.trim()) {
      setStatusBanner({ ok: false, text: 'Please enter Hotel Name.' });
      return;
    }
    if (!address.trim()) {
      setStatusBanner({ ok: false, text: 'Please enter Address.' });
      return;
    }
    if (!mobileNumber.trim()) {
      setStatusBanner({ ok: false, text: 'Please enter Mobile Number.' });
      return;
    }

    // Acquire fresh GPS if not locked yet — never blocks desktop/offline submit when landmark is typed
    let lat: number | undefined = gpsState === 'locked' ? liveCoords.lat : undefined;
    let lng: number | undefined = gpsState === 'locked' ? liveCoords.lng : undefined;
    let acc: number | undefined = gpsState === 'locked' ? liveCoords.acc : undefined;
    let capturedAt: string | undefined = gpsState === 'locked' ? (gpsCapturedAt || new Date().toISOString()) : undefined;
    let finalLocation = locationText.trim();
    if (lat === undefined || lng === undefined || !finalLocation) {
      try {
        const fresh = await nativeGpsService.getCurrentPosition();
        lat = fresh.latitude;
        lng = fresh.longitude;
        acc = fresh.accuracyMeters;
        capturedAt = new Date(fresh.time || Date.now()).toISOString();
        setLiveCoords({ lat, lng, acc });
        setGpsState('locked');
        setGpsCapturedAt(capturedAt);
        if (!finalLocation) finalLocation = `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      } catch {
        if (!finalLocation && matchedAgent.latitude && matchedAgent.longitude) {
          lat = matchedAgent.latitude;
          lng = matchedAgent.longitude;
          finalLocation = matchedAgent.areaName || `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        } else if (!finalLocation) {
          finalLocation = address.trim();
        }
      }
    }
    const mapsUrl = typeof lat === 'number' && typeof lng === 'number'
      ? `https://maps.google.com/?q=${lat},${lng}`
      : undefined;

    const nowTime = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const visitNo = nextSequentialCode(salesVisits.map(v => v.visitNumber), n => `SV-${String(n).padStart(4, '0')}`, 100);

    // Parse quantity + matching product from orderDetails text (e.g. "5 x Go Gas 19kg Commercial")
    const detailsText = orderDetails.trim();
    const lowerDetails = detailsText.toLowerCase();
    const qtyMatch = detailsText.match(/(\d+)\s*(?:x|nos?|cylinders?|bottles?|units?)?/i);
    const parsedQty = Math.max(1, Number(qtyMatch?.[1]) || 1);
    const matchedProd =
      products.find(p => {
        const pName = (p.name || '').toLowerCase();
        return (
          (p.cylinderWeight && lowerDetails.includes(p.cylinderWeight.toLowerCase().replace('.0', ''))) ||
          (lowerDetails.includes('19kg') && pName.includes('19kg')) ||
          (lowerDetails.includes('47.5kg') && pName.includes('47.5kg')) ||
          (lowerDetails.includes('14.2kg') && pName.includes('14.2kg')) ||
          (lowerDetails.includes('5kg') && pName.includes('5kg'))
        );
      }) || products[0];

    const linkedBookingId = `bk-sales-${Date.now()}`;

    const newVisit: SalesVisitOrder = {
      id: `sv-${Date.now()}`,
      visitNumber: visitNo,
      salesmanId: matchedAgent.id,
      salesmanName: matchedAgent.name,
      salesmanPhone: matchedAgent.phone,
      hotelName: hotelName.trim(),
      address: address.trim(),
      mobileNumber: mobileNumber.trim(),
      locationText: finalLocation,
      latitude: lat,
      longitude: lng,
      accuracy: acc,
      capturedAt,
      mapsUrl,
      orderDetails: detailsText,
      productId: matchedProd?.id || 'prod-01',
      quantity: parsedQty,
      visitOutcome: 'Order Confirmed',
      visitTime: nowTime,
      convertedBookingId: linkedBookingId
    };

    const linkedBooking: Booking = {
      id: linkedBookingId,
      bookingNumber: `BK-${visitNo}`,
      customerId: selectedCustomerId || `walkin-${Date.now()}`,
      customerName: hotelName.trim(),
      hotelName: hotelName.trim(),
      customerPhone: mobileNumber.trim(),
      customerAddress: address.trim(),
      locationLabel: finalLocation,
      latitude: lat,
      longitude: lng,
      accuracy: acc,
      capturedAt,
      mapsUrl,
      productId: matchedProd?.id || 'prod-01',
      productName: matchedProd?.name || 'Go Gas Commercial 19kg Cylinder',
      quantity: parsedQty,
      orderDetails: detailsText,
      bookingDate: nowTime.slice(0, 10),
      requestedDate: nowTime.slice(0, 10),
      status: 'Confirmed',
      source: 'Sales App',
      assignedDeliveryStaff: matchedAgent.name,
      notes: `Uploaded via Salesman APK (${visitNo})`
    };

    const [visitUploaded, bookingUploaded] = await Promise.all([
      addSalesVisit(newVisit),
      addBooking(linkedBooking)
    ]);
    if (typeof lat === 'number' && typeof lng === 'number') {
      supabaseRestService
        .pushSalesLocationRow({
          ...matchedAgent,
          latitude: lat,
          longitude: lng,
          accuracyMeters: acc ?? matchedAgent.accuracyMeters,
          areaName: finalLocation,
          status: 'On Field Visit',
          lastUpdatedAt: nowTime
        })
        .catch(() => {});
    }

    // Clear 5 form fields & confirm upload
    setOrderDetails('');
    setSelectedCustomerId('');
    setHotelName('');
    setAddress('');
    setMobileNumber('');
    setLocationText('');
    setStatusBanner({
      ok: visitUploaded && bookingUploaded,
      text: visitUploaded && bookingUploaded
        ? `Uploaded ${visitNo} (${newVisit.hotelName})! Boss can now see the order & live GPS pin.`
        : `Saved ${visitNo} on this phone. Cloud upload will auto-retry when online — keep the app open until it succeeds.`
    });
  };

  // Only show visits uploaded by this salesman (or all if salesman ID matches)
  const myVisits = useMemo(
    () =>
      salesVisits.filter(
        (v) =>
          v.salesmanId === matchedAgent.id ||
          v.salesmanName.toLowerCase() === matchedAgent.name.toLowerCase()
      ),
    [salesVisits, matchedAgent.id, matchedAgent.name]
  );

  const mapTeamProp = useMemo(
    () => [{ ...matchedAgent, latitude: liveCoords.lat, longitude: liveCoords.lng }],
    [matchedAgent, liveCoords.lat, liveCoords.lng]
  );

  const mapFocusProp = useMemo(
    () => ({ lat: liveCoords.lat, lng: liveCoords.lng, label: matchedAgent.name }),
    [liveCoords.lat, liveCoords.lng, matchedAgent.name]
  );

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col max-w-md mx-auto shadow-2xl border-x border-slate-200 pb-20">
      {/* Top Native Android App Bar */}
      <header className="bg-gradient-to-r from-[#04102E] via-[#061A48] to-[#7F1D1D] text-white px-4 pt-3.5 pb-4 shadow-md sticky top-0 z-30">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-amber-400/70 p-1 shrink-0 flex items-center justify-center">
              <img src={logoCylinders} alt="Maa Ashapura" className="w-full h-full object-contain" />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-bold text-amber-300 uppercase tracking-widest leading-none">
                Maa Ashapura Salesman APK
              </p>
              <h1 className="text-sm font-black truncate mt-0.5">{matchedAgent.name}</h1>
              <p className="text-[10px] text-slate-300 truncate">{matchedAgent.phone}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCloudModal}
              title="Supabase Cloud Status"
              className={`p-2 rounded-xl border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                isSupabaseReady
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-white/10 border-white/20 text-amber-200'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              className="p-2 rounded-xl bg-white/10 hover:bg-rose-600/80 border border-white/20 text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Integrated Live GPS Control Strip */}
        <div className="mt-3 p-3 rounded-2xl bg-black/30 border border-white/15 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  isGpsTracking ? 'bg-emerald-400 animate-ping' : 'bg-amber-400'
                }`}
              />
              <span className="text-[11px] font-black tracking-wide uppercase text-white">
                {isGpsTracking ? 'Live GPS Tracking ON' : 'GPS Tracking Paused'}
              </span>
            </div>
            <p className="text-[10px] font-mono text-amber-200/90 mt-0.5 truncate">
              {liveCoords.lat.toFixed(5)}, {liveCoords.lng.toFixed(5)} (±{liveCoords.acc}m)
              {lastFixAt ? <> · fix {lastFixAt}</> : null}
            </p>
            {isGpsTracking && !lastFixAt && (
              <p className="text-[10px] font-bold text-amber-300 mt-0.5 animate-pulse">Acquiring GPS… (allow location permission &amp; stay outdoors)</p>
            )}
            {!isNativeApk && isGpsTracking && (
              <p className="text-[9px] text-slate-300/80 mt-0.5">Browser mode: keep this tab open for continuous tracking.</p>
            )}
            {offlineCount > 0 && (
              <p className="text-[10px] text-rose-300 font-bold mt-0.5">
                {offlineCount} offline GPS ping(s) queued
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={async () => {
              try {
                const p = await nativeGpsService.getCurrentPosition();
                if (gpsPosHandlerRef.current) {
                  gpsPosHandlerRef.current(p);
                } else {
                  setLiveCoords({ lat: p.latitude, lng: p.longitude, acc: p.accuracyMeters });
                  setLastFixAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
                  updateSalesAgentLocation(matchedAgent.id, {
                    latitude: p.latitude, longitude: p.longitude, accuracyMeters: p.accuracyMeters,
                    areaName: `GPS: ${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`, status: 'On Field Visit',
                    batteryPercent: batteryRef.current
                  });
                }
                setStatusBanner({ ok: true, text: `GPS Locked (±${p.accuracyMeters}m): ${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}` });
              } catch (err: any) {
                setStatusBanner({ ok: false, text: err?.message || 'Unable to read GPS. Turn on Location and tap Retry GPS.' });
              }
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl font-black text-[11px] shadow-md bg-white/10 hover:bg-white/20 text-white border border-white/20 transition cursor-pointer shrink-0 min-h-9"
            title="Retry / refresh GPS fix now"
          >
            <LocateFixed className="w-3.5 h-3.5" /> Retry GPS
          </button>
          <button
            type="button"
            onClick={handleToggleGpsTracking}
            className={`px-3.5 py-2 rounded-xl font-black text-[11px] shadow-md flex items-center gap-1.5 shrink-0 cursor-pointer transition ${
              isGpsTracking
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-emerald-500 hover:bg-emerald-600 text-slate-950'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>{isGpsTracking ? 'Stop GPS' : 'Start GPS'}</span>
          </button>
        </div>
      </header>

      {/* Main Mobile Screen Content */}
      <main className="flex-1 p-4 space-y-4">
        {isSupabaseReady && !hasCloudAuth && (
          <div className="p-3 rounded-2xl border border-amber-300 bg-amber-50 text-amber-950 text-[11px] font-semibold flex items-center justify-between gap-2">
            <span>Cloud Live Sync inactive for this local session. Sign out and sign in again to sync GPS &amp; Billing CRM orders live.</span>
            <button type="button" onClick={onLogout} className="px-2.5 py-1 rounded-lg bg-[#061A48] text-white font-bold shrink-0 cursor-pointer">
              Re-Sign In
            </button>
          </div>
        )}
        {statusBanner && (
          <div
            className={`p-3 rounded-2xl border text-xs font-semibold flex items-start justify-between gap-2 ${
              statusBanner.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-2">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  statusBanner.ok ? 'text-emerald-600' : 'text-rose-600'
                }`}
              />
              <span>{statusBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: UPLOAD ORDER DETAILS (EXACT 5 FIELDS ONLY) */}
        {activeTab === 'upload' && (
          <form
            onSubmit={handleUploadOrderDetails}
            className="bg-white rounded-3xl border border-slate-200 shadow-sm p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-[#DC2626]" />
                  <span>Upload Hotel Order Details</span>
                </h2>
                <p className="text-[11px] text-slate-500">
                  Instant sync to Maa Ashapura Office &amp; Boss Map
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black">
                5 Quick Fields
              </span>
            </div>

            {customers.length > 0 && (
              <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-2.5">
                <label className="block text-[10px] font-black uppercase tracking-wider text-blue-900 mb-1">
                  Pick Billing CRM Customer (Auto-Fill)
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    if (!cid) { setSelectedCustomerId(''); return; }
                    const c = customers.find(x => x.id === cid);
                    if (c) applyExistingCustomerToOrder(c);
                  }}
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl text-xs font-bold text-slate-900 outline-none"
                >
                  <option value="">— New / Walk-in Hotel (Enter Manually) —</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                  ))}
                </select>
              </div>
            )}

            {/* 1. Order Details */}
            <div>
              <label className="block text-xs font-black text-slate-800 mb-1.5">
                1. Order Details *
              </label>
              <textarea
                rows={2}
                required
                value={orderDetails}
                onChange={(e) => setOrderDetails(e.target.value)}
                placeholder="e.g. 5 x Go Gas 19kg Commercial + 2 Empty Return"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {QUICK_ORDER_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOrderDetails(preset)}
                    className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[10px] font-bold text-amber-900 cursor-pointer"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Hotel Name */}
            <div>
              <label className="block text-xs font-black text-slate-800 mb-1.5">
                2. Hotel Name *
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={hotelName}
                  onChange={(e) => setHotelName(e.target.value)}
                  placeholder="Enter Hotel / Dhaba / Restaurant Name"
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                />
              </div>
            </div>

            {/* 3. Address */}
            <div>
              <label className="block text-xs font-black text-slate-800 mb-1.5">
                3. Address *
              </label>
              <textarea
                rows={2}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Highway / Shop No / Area Address"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
              />
            </div>

            {/* 4. Mobile Number */}
            <div>
              <label className="block text-xs font-black text-slate-800 mb-1.5">
                4. Mobile Number *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="10-digit Mobile Number"
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-mono font-bold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                />
              </div>
            </div>

            {/* 5. Location (with 1-Tap GPS Capture & Live Status) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-black text-slate-800">5. Location (GPS Pin) *</label>
                <button
                  type="button"
                  onClick={handleCaptureLocation}
                  disabled={capturingGps}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-[11px] font-bold cursor-pointer"
                >
                  <LocateFixed className={`w-3.5 h-3.5 ${capturingGps ? 'animate-spin' : ''}`} />
                  <span>{capturingGps ? 'Acquiring GPS...' : gpsState === 'error' ? 'Retry GPS' : 'Capture Live GPS'}</span>
                </button>
              </div>
              <div className="relative">
                <MapPin className="w-4 h-4 text-rose-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={locationText}
                  onChange={(e) => setLocationText(e.target.value)}
                  placeholder={gpsState === 'locked'
                    ? `GPS Locked (${liveCoords.lat.toFixed(5)}, ${liveCoords.lng.toFixed(5)}) — or type landmark`
                    : 'Tap "Retry GPS" or type landmark / address manually'}
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] font-bold px-1">
                {gpsState === 'acquiring' && (
                  <span className="text-blue-700 animate-pulse">Acquiring GPS coordinates...</span>
                )}
                {gpsState === 'locked' && (
                  <span className="text-emerald-700">
                    GPS Locked: {liveCoords.lat.toFixed(5)}, {liveCoords.lng.toFixed(5)} (±{liveCoords.acc}m)
                  </span>
                )}
                {gpsState === 'error' && (
                  <span className="text-rose-700 leading-snug">{gpsErrorMsg}</span>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:brightness-105 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-orange-600/30 flex items-center justify-center gap-2 cursor-pointer active:scale-98 transition"
            >
              <Send className="w-4 h-4" />
              <span>Upload Order &amp; GPS Location</span>
            </button>
          </form>
        )}

        {/* TAB 2: CUSTOMER DIRECTORY (salesman <-> boss/admin sync) */}
        {activeTab === 'customers' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-slate-900">
                Customer Directory ({customers.length})
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void syncPullFromCloud()}
                  className="px-2.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-bold cursor-pointer hover:bg-slate-50"
                >
                  Sync
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(true)}
                  className="px-3 py-2 rounded-xl bg-[#061A48] text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Customer</span>
                </button>
              </div>
            </div>

            {showAddCustomer && (
              <form
                onSubmit={handleAddCustomerSubmit}
                className="bg-white rounded-3xl border border-slate-200 shadow-sm p-4 space-y-3"
              >
                <p className="text-xs font-black text-slate-900">Register New Customer</p>
                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">Customer / Party Name *</label>
                  <input
                    type="text"
                    required
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder="e.g. Shiv Surya Hotel / Ramesh Kumar"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder="10-digit Mobile Number"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">Address (optional)</label>
                  <input
                    type="text"
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    placeholder="Hotel / Shop address"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black text-slate-800 mb-1">Category</label>
                  <select
                    value={newCustCategory}
                    onChange={(e) => setNewCustCategory(e.target.value as CustomerCategory)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-semibold text-slate-900 focus:border-[#061A48] focus:bg-white outline-none"
                  >
                    <option value="Walk-in">Walk-in</option>
                    <option value="Domestic">Domestic</option>
                    <option value="Commercial">Commercial</option>
                    <option value="Industrial">Industrial</option>
                    <option value="Bulk">Bulk</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:brightness-105 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-orange-600/30 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Save Customer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddCustomer(false)}
                    className="px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {customers.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">No customers synced yet.</p>
                <p className="text-[11px] text-slate-400">Customers added by the Boss / Admin panel will appear here automatically.</p>
              </div>
            ) : (
              customers.map((c) => (
                <div key={c.id} className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-black text-slate-900 truncate">{c.name}</h3>
                      <p className="text-[10px] font-mono font-bold text-slate-500">{c.code}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        c.status === 'Active' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      <strong>Mobile:</strong> {c.phone}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-black">
                      {c.category}
                    </span>
                  </div>
                  {c.address ? <p className="text-[11px] text-slate-600"><strong>Address:</strong> {c.address}</p> : null}
                  <div className="flex items-center justify-between pt-1">
                    <p className="text-[11px] text-slate-600">
                      Outstanding: <strong className={c.outstandingBalance > 0 ? 'text-rose-600' : 'text-emerald-600'}>₹{(Number(c.outstandingBalance) || 0).toLocaleString()}</strong>
                    </p>
                    <button
                      type="button"
                      onClick={() => applyExistingCustomerToOrder(c)}
                      className="px-2.5 py-1 rounded-lg bg-[#061A48] text-white text-[10px] font-black cursor-pointer hover:bg-blue-900"
                    >
                      Book Order &rarr;
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 2: MY UPLOADED VISITS */}
        {activeTab === 'visits' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-slate-900">
                My Uploaded Orders ({myVisits.length})
              </h2>

            </div>

            {myVisits.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
                <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">No hotel orders uploaded today yet.</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('upload')}
                  className="px-4 py-2 rounded-xl bg-[#061A48] text-white text-xs font-bold"
                >
                  Upload First Order
                </button>
              </div>
            ) : (
              myVisits.map((v) => (
                <div
                  key={v.id}
                  className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">
                        {v.visitNumber} • {v.visitTime}
                      </span>
                      <h3 className="text-sm font-black text-slate-900 mt-1 truncate">
                        {v.hotelName}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewVisit(v)}
                      className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-amber-100 text-slate-800 font-bold text-[11px] flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                  </div>

                  <p className="p-2 rounded-xl bg-amber-50 border border-amber-200 font-bold text-amber-950">
                    Order: {v.orderDetails}
                  </p>

                  <p className="text-[11px] text-slate-600">
                    <strong>Address:</strong> {v.address}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span>
                      <strong>Mobile:</strong> {v.mobileNumber}
                    </span>
                    {(v.mapsUrl || (v.latitude && v.longitude)) && (
                      <a
                        href={v.mapsUrl || `https://maps.google.com/?q=${v.latitude},${v.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 font-bold hover:underline"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>View on Map</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: LIVE GPS MAP */}
        {activeTab === 'map' && (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-3 flex items-center justify-between text-xs">
              <div>
                <p className="font-black text-slate-900">Live Route &amp; Hotel Pins</p>
                <p className="text-[11px] text-slate-500">
                  {matchedAgent.areaName || `${liveCoords.lat.toFixed(4)}, ${liveCoords.lng.toFixed(4)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCaptureLocation}
                className="px-3 py-1.5 rounded-xl bg-[#061A48] text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5 text-amber-300" />
                <span>Refresh GPS</span>
              </button>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
              <LiveSalesMap
                salesTeam={mapTeamProp}
                salesVisits={myVisits}
                focusPoint={mapFocusProp}
              />
            </div>

            <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200 text-[11px] text-blue-900 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-blue-700 shrink-0" />
              <span>
                {isNativeApk
                  ? 'Running in Native Android APK Mode with Foreground Background GPS notification.'
                  : 'Running in Mobile Salesman View. Install Maa-Ashapura-Sales-Tracker.apk on Android for screen-off GPS tracking.'}
              </span>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Native Mobile Tab Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-white border-t border-slate-200 px-1.5 py-1.5 grid grid-cols-4 gap-1 z-30 shadow-lg">
        <button
          type="button"
          onClick={() => setActiveTab('upload')}
          className={`flex flex-col items-center gap-0.5 px-1.5 py-1.5 rounded-2xl text-[10px] font-bold cursor-pointer transition ${
            activeTab === 'upload'
              ? 'bg-[#061A48] text-amber-300'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <Send className="w-4 h-4" />
          <span className="truncate max-w-full">Order</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('visits')}
          className={`flex flex-col items-center gap-0.5 px-1.5 py-1.5 rounded-2xl text-[10px] font-bold cursor-pointer transition ${
            activeTab === 'visits'
              ? 'bg-[#061A48] text-amber-300'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          <span className="truncate max-w-full">Visits ({myVisits.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`flex flex-col items-center gap-0.5 px-1.5 py-1.5 rounded-2xl text-[10px] font-bold cursor-pointer transition ${
            activeTab === 'customers'
              ? 'bg-[#061A48] text-amber-300'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="truncate max-w-full">Customers</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('map')}
          className={`flex flex-col items-center gap-0.5 px-1.5 py-1.5 rounded-2xl text-[10px] font-bold cursor-pointer transition ${
            activeTab === 'map'
              ? 'bg-[#061A48] text-amber-300'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <MapIcon className="w-4 h-4" />
          <span className="truncate max-w-full">Live Map</span>
        </button>
      </nav>

      {/* Full Order Preview Modal */}
      {previewVisit && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 space-y-3 shadow-2xl border border-amber-200">
            <div className="flex items-center justify-between border-b pb-2.5">
              <div>
                <p className="text-[10px] font-mono font-bold text-blue-700">
                  {previewVisit.visitNumber} • {previewVisit.visitTime}
                </p>
                <h3 className="text-base font-black text-slate-900">{previewVisit.hotelName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVisit(null)}
                className="p-1.5 rounded-xl bg-slate-100 text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-[10px] font-bold uppercase text-amber-700">Order Details</p>
                <p className="font-bold text-slate-900 mt-0.5">{previewVisit.orderDetails}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[10px] font-bold uppercase text-slate-500">Address</p>
                <p className="font-semibold text-slate-800 mt-0.5">{previewVisit.address}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[10px] font-bold uppercase text-slate-500">Mobile Number</p>
                <p className="font-mono font-bold text-slate-900 mt-0.5">{previewVisit.mobileNumber}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Location</p>
                  <p className="font-semibold text-slate-800 mt-0.5">{previewVisit.locationText}</p>
                </div>
                {(previewVisit.mapsUrl || (previewVisit.latitude && previewVisit.longitude)) && (
                  <a
                    href={previewVisit.mapsUrl || `https://maps.google.com/?q=${previewVisit.latitude},${previewVisit.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 text-white font-bold text-[11px] shrink-0"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>View on Map</span>
                  </a>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPreviewVisit(null)}
              className="w-full py-2.5 rounded-xl bg-[#061A48] text-white font-bold text-xs"
            >
              Close Preview
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
