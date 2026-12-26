import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Navigation,
  Phone,
  Plus,
  Eye,
  Pencil,
  Trash2,
  X,
  Radio,
  Smartphone,
  Building2,
  ClipboardList,
  ExternalLink,
  Truck,
  BatteryCharging,
  CheckCircle2,
  Search,
  UserPlus,
  FileText,
  LocateFixed
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Booking, SalesAgentLocation, SalesVisitOrder } from '../types';
import { LiveSalesMap } from '../components/LiveSalesMap';
import {
  nativeGpsService,
  loadOfflineGpsQueue,
  enqueueOfflineGpsPing,
  clearOfflineGpsQueue
} from '../services/nativeGpsService';
import { supabaseRestService, getSupabaseConfig } from '../services/supabaseClient';
import { AuthUser } from '../types/auth';
import { confirmDialog } from '../utils/toast';

interface SalesTrackingViewProps {
  onConvertVisitToBill?: (booking: Booking) => void;
  currentUser?: AuthUser | null;
}

export const SalesTrackingView: React.FC<SalesTrackingViewProps> = ({
  onConvertVisitToBill,
  currentUser = null
}) => {
  const {
    salesTeam,
    salesVisits,
    products,
    customers,
    addSalesAgent,
    updateSalesAgent,
    updateSalesAgentLocation,
    deleteSalesAgent,
    addSalesVisit,
    updateSalesVisit,
    deleteSalesVisit,
    bookings,
    addBooking,
    syncPullFromCloud,
    pullSalesGpsFromCloud
  } = useLPGStore();

  // Latest lightweight GPS pull in a ref so the realtime effect (mounted once)
  // never calls a stale closure.
  const pullGpsRef = useRef(pullSalesGpsFromCloud);
  pullGpsRef.current = pullSalesGpsFromCloud;

  const isSalesmanLocked = currentUser?.accountType === 'salesman';
  const matchedSalesman = currentUser
    ? salesTeam.find((a) => {
        if (currentUser.salesAgentId && a.id === currentUser.salesAgentId) return true;
        // Substring first-name matching mis-attributed GPS/visits ("Raj" ->
        // "Rajesh", and '' matches everyone). Require a real name key.
        const firstNameKey = (currentUser.firstName || '').trim().toLowerCase();
        if (firstNameKey.length >= 3 && (a.name || '').toLowerCase().includes(firstNameKey)) return true;
        const userPhoneDigits = (currentUser.phone || '').replace(/\D/g, '');
        if (userPhoneDigits.length >= 10 && (a.phone || '').replace(/\D/g, '').endsWith(userPhoneDigits.slice(-8))) return true;
        return false;
      })
    : undefined;

  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    matchedSalesman?.id || salesTeam[0]?.id || ''
  );
  const [mapFocus, setMapFocus] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('All');
  const [bannerMsg, setBannerMsg] = useState<string>('');

  // Live Native APK / Browser GPS Beacon + Offline Highway Queue
  const [beaconAgentId, setBeaconAgentId] = useState<string>(
    matchedSalesman?.id || salesTeam[0]?.id || ''
  );
  const [isBeaconActive, setIsBeaconActive] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(() => loadOfflineGpsQueue().length);
  const stopBeaconRef = useRef<(() => Promise<void>) | null>(null);
  const isNativeApk = nativeGpsService.isAndroidNativeApk();
  const isRealtimeReady = getSupabaseConfig().configured;

  // Modals
  const [showVisitModal, setShowVisitModal] = useState(false);
  const [editingVisit, setEditingVisit] = useState<SalesVisitOrder | null>(null);
  const [previewVisit, setPreviewVisit] = useState<SalesVisitOrder | null>(null);

  const [showAgentModal, setShowAgentModal] = useState(false);
  const [editingAgent, setEditingAgent] = useState<SalesAgentLocation | null>(null);
  const [previewAgent, setPreviewAgent] = useState<SalesAgentLocation | null>(null);

  // Visit Form State (Order details, Hotel name, Address, Mobile number, Location)
  const [vSalesmanId, setVSalesmanId] = useState(salesTeam[0]?.id || '');
  const [vHotelName, setVHotelName] = useState('');
  const [vAddress, setVAddress] = useState('');
  const [vMobile, setVMobile] = useState('');
  const [vLocationText, setVLocationText] = useState('');
  const [vLat, setVLat] = useState('23.1129');
  const [vLng, setVLng] = useState('70.0268');
  const [vProductId, setVProductId] = useState(products[0]?.id || 'prod-01');
  const [vQty, setVQty] = useState(2);
  const [vOrderDetails, setVOrderDetails] = useState('');
  const [vOutcome, setVOutcome] = useState<SalesVisitOrder['visitOutcome']>('Order Confirmed');
  const [vNotes, setVNotes] = useState('');
  const [vGpsMsg, setVGpsMsg] = useState('');

  // Agent Form State
  const [aName, setAName] = useState('');
  const [aPhone, setAPhone] = useState('');
  const [aRole, setARole] = useState<SalesAgentLocation['role']>('Field Salesman');
  const [aVehicle, setAVehicle] = useState('');
  const [aArea, setAArea] = useState('Anjar – Gandhidham Route');
  const [aStatus, setAStatus] = useState<SalesAgentLocation['status']>('Live Tracking');
  const [aDevice, setADevice] = useState('Android Sales APK');

  const safeNum = (val: unknown, fallback = 0): number => {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };

  const hasGpsCoords = (lat: unknown, lng: unknown): boolean => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    return Number.isFinite(nLat) && Number.isFinite(nLng) && !(nLat === 0 && nLng === 0);
  };

  // Keep selected/beacon agent IDs aligned when salesTeam loads asynchronously from cloud
  useEffect(() => {
    if (matchedSalesman?.id) {
      setBeaconAgentId(matchedSalesman.id);
      if (!selectedAgentId) setSelectedAgentId(matchedSalesman.id);
      return;
    }
    if (salesTeam.length > 0) {
      const preferredAgent = salesTeam.find(a => hasGpsCoords(a.latitude, a.longitude)) || salesTeam[0];
      if (!salesTeam.some(a => a.id === selectedAgentId)) setSelectedAgentId(preferredAgent.id);
      if (!salesTeam.some(a => a.id === beaconAgentId)) setBeaconAgentId(preferredAgent.id);
    }
  }, [salesTeam, matchedSalesman?.id]);

  const selectedAgent = salesTeam.find(a => a.id === selectedAgentId) || salesTeam[0];
  const fallbackGpsAgent = salesTeam.find(a => hasGpsCoords(a.latitude, a.longitude));
  const activeMapPoint = mapFocus || (selectedAgent && hasGpsCoords(selectedAgent.latitude, selectedAgent.longitude)
    ? { lat: Number(selectedAgent.latitude), lng: Number(selectedAgent.longitude), label: `${selectedAgent.name} — ${selectedAgent.areaName}` }
    : fallbackGpsAgent
      ? { lat: Number(fallbackGpsAgent.latitude), lng: Number(fallbackGpsAgent.longitude), label: `${fallbackGpsAgent.name} — ${fallbackGpsAgent.areaName}` }
      : { lat: 23.1182, lng: 70.0391, label: 'Maa Ashapura Enterprise (Karmdhara Godown)' });

  // Subscribe to Supabase Realtime updates + auto-flush Offline GPS queue when back online.
  // Realtime events trigger a LIGHTWEIGHT GPS pull (sales_team + sales_visits only);
  // a 10s interval repeats it as a fallback if the realtime channel/publication is down.
  const lastBeaconCloudPushRef = useRef<number>(0);
  const salesTeamRef = useRef(salesTeam);
  salesTeamRef.current = salesTeam;
  useEffect(() => {
    const unsubRealtime = supabaseRestService.subscribeToSalesGps(() => {
      void pullGpsRef.current().catch(() => {});
    });
    void pullGpsRef.current().catch(() => {});
    const gpsPollId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void pullGpsRef.current().catch(() => {});
    }, 10000);

    const handleOnlineFlush = async () => {
      const queued = loadOfflineGpsQueue();
      if (queued.length === 0) return;
      const latest = queued[0];
      const roster = salesTeamRef.current;
      const target = roster.find(a => a.id === latest.agentId) || roster[0];
      const area = `Synced Offline Ping (${latest.latitude.toFixed(4)}, ${latest.longitude.toFixed(4)})`;
      if (target) {
        const res = await supabaseRestService.pushSalesLocationRow({
          ...target,
          latitude: latest.latitude,
          longitude: latest.longitude,
          accuracyMeters: latest.accuracyMeters,
          areaName: area,
          status: 'Live Tracking',
          lastUpdatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
        }).catch(() => ({ ok: false }));
        if (getSupabaseConfig().configured && !res.ok) return;
      }
      updateSalesAgentLocation(latest.agentId, {
        latitude: latest.latitude,
        longitude: latest.longitude,
        accuracyMeters: latest.accuracyMeters,
        areaName: area,
        status: 'Live Tracking'
      });
      for (const ping of [...queued].reverse()) {
        await supabaseRestService.pushSalesPing({
          salesAgentId: ping.agentId,
          salesmanName: target?.name || '',
          latitude: ping.latitude,
          longitude: ping.longitude,
          accuracyMeters: ping.accuracyMeters,
          areaName: `Highway Ping (${ping.latitude.toFixed(4)}, ${ping.longitude.toFixed(4)})`
        }).catch(() => {});
      }
      clearOfflineGpsQueue();
      setOfflineQueueCount(0);
      setBannerMsg(`Back online! Synced ${queued.length} offline GPS coordinate ping(s) to cloud.`);
    };

    window.addEventListener('online', handleOnlineFlush);
    return () => {
      window.clearInterval(gpsPollId);
      unsubRealtime();
      window.removeEventListener('online', handleOnlineFlush);
      if (stopBeaconRef.current) {
        const fn = stopBeaconRef.current;
        stopBeaconRef.current = null;
        fn().catch(() => {});
      }
    };
  }, []);

  const toggleLiveBeacon = async () => {
    if (isBeaconActive) {
      if (stopBeaconRef.current) {
        await stopBeaconRef.current().catch(() => {});
        stopBeaconRef.current = null;
      }
      setIsBeaconActive(false);
      setBannerMsg('Live GPS Beacon stopped.');
      return;
    }

    const targetAgent = salesTeam.find(a => a.id === beaconAgentId) || salesTeam[0];
    if (!targetAgent) return;

    try {
      setIsBeaconActive(true);
      setSelectedAgentId(targetAgent.id);
      setBannerMsg(
        isNativeApk
          ? `Native Android Background GPS Service started for ${targetAgent.name} (tracks even with screen locked!).`
          : `Live GPS Beacon started for ${targetAgent.name} — syncing coordinates to Boss Map...`
      );

      stopBeaconRef.current = await nativeGpsService.startContinuousTracking(
        (pos) => {
          const areaLabel = `Live GPS (${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)})`;
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            const nextQueue = enqueueOfflineGpsPing({
              ...pos,
              agentId: targetAgent.id,
              queuedAt: new Date().toISOString()
            });
            setOfflineQueueCount(nextQueue.length);
          } else {
            const nowMs = Date.now();
            const due = nowMs - lastBeaconCloudPushRef.current >= 15000;
            if (due) {
              lastBeaconCloudPushRef.current = nowMs;
              updateSalesAgentLocation(targetAgent.id, {
                latitude: pos.latitude,
                longitude: pos.longitude,
                accuracyMeters: pos.accuracyMeters,
                areaName: areaLabel,
                status: 'Live Tracking'
              });
              supabaseRestService.pushSalesLocationRow({
                ...targetAgent,
                latitude: pos.latitude,
                longitude: pos.longitude,
                accuracyMeters: pos.accuracyMeters,
                areaName: areaLabel,
                status: 'Live Tracking',
                lastUpdatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
              }).catch(() => {});
              supabaseRestService.pushSalesPing({
                salesAgentId: targetAgent.id, salesmanName: targetAgent.name,
                latitude: pos.latitude, longitude: pos.longitude, accuracyMeters: pos.accuracyMeters,
                areaName: areaLabel
              }).catch(() => {});
            } else {
              updateSalesAgentLocation(targetAgent.id, {
                latitude: pos.latitude,
                longitude: pos.longitude,
                accuracyMeters: pos.accuracyMeters,
                areaName: areaLabel,
                status: 'Live Tracking'
              }, { syncCloud: false });
            }
          }
          setMapFocus({ lat: pos.latitude, lng: pos.longitude, label: `${targetAgent.name} (LIVE ±${pos.accuracyMeters}m)` });
        },
        (errMsg) => {
          if (stopBeaconRef.current) {
            const fn = stopBeaconRef.current;
            stopBeaconRef.current = null;
            fn().catch(() => {});
          }
          setBannerMsg(`GPS Notice: ${errMsg}`);
          setIsBeaconActive(false);
        }
      );
    } catch (err: any) {
      if (stopBeaconRef.current) {
        const fn = stopBeaconRef.current;
        stopBeaconRef.current = null;
        fn().catch(() => {});
      }
      setBannerMsg(err?.message || 'Unable to start GPS service.');
      setIsBeaconActive(false);
    }
  };

  const handleSinglePing = async (agent: SalesAgentLocation) => {
    try {
      const pos = await nativeGpsService.getCurrentPosition();
      const areaLabel = `GPS Pin (${pos.latitude.toFixed(4)}, ${pos.longitude.toFixed(4)})`;
      updateSalesAgentLocation(agent.id, {
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyMeters: pos.accuracyMeters,
        areaName: areaLabel,
        status: 'Live Tracking'
      });
      supabaseRestService.pushSalesLocationRow({
        ...agent,
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyMeters: pos.accuracyMeters,
        areaName: areaLabel,
        status: 'Live Tracking',
        lastUpdatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
      }).catch(() => {});
      supabaseRestService.pushSalesPing({
        salesAgentId: agent.id,
        salesmanName: agent.name,
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyMeters: pos.accuracyMeters,
        areaName: areaLabel
      }).catch(() => {});
      setSelectedAgentId(agent.id);
      setMapFocus(null); // follow this agent live from store coords
      setBannerMsg(`Updated live GPS pin for ${agent.name}: ${pos.latitude}, ${pos.longitude}`);
    } catch {
      setBannerMsg(`Unable to read device GPS for ${agent.name} — showing last recorded coordinates.`);
    }
  };

  const captureVisitGps = async () => {
    setVGpsMsg('Acquiring GPS coordinates...');
    try {
      const pos = await nativeGpsService.getCurrentPosition();
      const lat = pos.latitude.toFixed(5);
      const lng = pos.longitude.toFixed(5);
      setVLat(lat);
      setVLng(lng);
      setVLocationText(prev => prev ? `${prev.replace(/\s*\([^)]*\)$/, '')} (${lat}, ${lng})` : `GPS Pin (${lat}, ${lng})`);
      setVGpsMsg(`GPS Locked: ${lat}, ${lng} (±${pos.accuracyMeters}m · ${pos.source === 'android_apk_background' ? 'Native Android GPS' : 'Browser GPS'})`);
    } catch (err: any) {
      setVGpsMsg(err?.message || 'GPS unavailable — enter landmark text manually.');
    }
  };

  const openNewVisitModal = () => {
    setEditingVisit(null);
    const defaultAgent = (isSalesmanLocked && matchedSalesman) ? matchedSalesman : salesTeam[0];
    const defaultProd = products.find(p => p.category === 'LPG Cylinder') || products[0];
    setVSalesmanId(defaultAgent?.id || '');
    setVHotelName('');
    setVAddress('');
    setVMobile('');
    setVLocationText('Anjar – Bhuj Highway');
    setVLat(defaultAgent ? String(defaultAgent.latitude) : '23.1129');
    setVLng(defaultAgent ? String(defaultAgent.longitude) : '70.0268');
    setVProductId(defaultProd?.id || 'prod-01');
    setVQty(2);
    setVOrderDetails(defaultProd ? `2 x ${defaultProd.name}` : '');
    setVOutcome('Order Confirmed');
    setVNotes('');
    setVGpsMsg('');
    setShowVisitModal(true);
  };

  const openEditVisitModal = (v: SalesVisitOrder) => {
    setEditingVisit(v);
    setVSalesmanId(v.salesmanId);
    setVHotelName(v.hotelName);
    setVAddress(v.address);
    setVMobile(v.mobileNumber);
    setVLocationText(v.locationText);
    setVLat(v.latitude ? String(v.latitude) : '23.1129');
    setVLng(v.longitude ? String(v.longitude) : '70.0268');
    setVProductId(v.productId || products[0]?.id || 'prod-01');
    setVQty(v.quantity || 1);
    setVOrderDetails(v.orderDetails);
    setVOutcome(v.visitOutcome);
    setVNotes(v.notes || '');
    setVGpsMsg('');
    setShowVisitModal(true);
  };

  const handleSaveVisit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vHotelName.trim() || !vMobile.trim()) return;
    const agent = salesTeam.find(a => a.id === vSalesmanId) || salesTeam[0];
    const prod = products.find(p => p.id === vProductId);
    const cleanOrder = vOrderDetails.trim() || `${vQty} x ${prod?.name || 'Go Gas Cylinder'}`;
    const latNum = Number(vLat) || undefined;
    const lngNum = Number(vLng) || undefined;
    const mapsUrl = latNum && lngNum ? `https://maps.google.com/?q=${latNum},${lngNum}` : undefined;
    const capturedAt = latNum && lngNum ? new Date().toISOString() : undefined;

    if (editingVisit) {
      updateSalesVisit({
        ...editingVisit,
        salesmanId: agent?.id || editingVisit.salesmanId,
        salesmanName: agent?.name || editingVisit.salesmanName,
        salesmanPhone: agent?.phone || editingVisit.salesmanPhone,
        hotelName: vHotelName.trim(),
        address: vAddress.trim(),
        mobileNumber: vMobile.trim(),
        locationText: vLocationText.trim() || vAddress.trim(),
        latitude: latNum,
        longitude: lngNum,
        capturedAt: editingVisit.capturedAt || capturedAt,
        mapsUrl: mapsUrl || editingVisit.mapsUrl,
        productId: prod?.id,
        quantity: Number(vQty) || 1,
        orderDetails: cleanOrder,
        visitOutcome: vOutcome,
        notes: vNotes.trim() || undefined,
      });
      setBannerMsg(`Updated field order ${editingVisit.visitNumber} (${vHotelName.trim()}).`);
    } else {
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const newVisit: SalesVisitOrder = {
        id: `sv-${Date.now()}`,
        visitNumber: nextSequentialCode(salesVisits.map(v => v.visitNumber), n => `SV-2026-${String(n).padStart(3, '0')}`, 100),
        salesmanId: agent?.id || 'sales-01',
        salesmanName: agent?.name || 'Field Salesman',
        salesmanPhone: agent?.phone || '',
        hotelName: vHotelName.trim(),
        address: vAddress.trim(),
        mobileNumber: vMobile.trim(),
        locationText: vLocationText.trim() || vAddress.trim(),
        latitude: latNum,
        longitude: lngNum,
        capturedAt,
        mapsUrl,
        productId: prod?.id,
        quantity: Number(vQty) || 1,
        orderDetails: cleanOrder,
        visitOutcome: vOutcome,
        visitTime: nowStr,
        notes: vNotes.trim() || undefined,
      };
      addSalesVisit(newVisit);
      setBannerMsg(`Recorded field visit & order ${newVisit.visitNumber} for ${newVisit.hotelName}.`);
    }
    setShowVisitModal(false);
    setEditingVisit(null);
  };

  const openNewAgentModal = () => {
    setEditingAgent(null);
    setAName('');
    setAPhone('');
    setARole('Field Salesman');
    setAVehicle('GJ-12-');
    setAArea('Anjar – Gandhidham Highway');
    setAStatus('Live Tracking');
    setADevice('Android Sales APK');
    setShowAgentModal(true);
  };

  const openEditAgentModal = (agent: SalesAgentLocation) => {
    setEditingAgent(agent);
    setAName(agent.name);
    setAPhone(agent.phone);
    setARole(agent.role);
    setAVehicle(agent.vehicleNo || '');
    setAArea(agent.areaName);
    setAStatus(agent.status);
    setADevice(agent.deviceLabel || 'Android Sales APK');
    setShowAgentModal(true);
  };

  const handleSaveAgent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aName.trim() || !aPhone.trim()) return;
    if (editingAgent) {
      updateSalesAgent({
        ...editingAgent,
        name: aName.trim(),
        phone: aPhone.trim(),
        role: aRole,
        vehicleNo: aVehicle.trim() || undefined,
        areaName: aArea.trim(),
        status: aStatus,
        deviceLabel: aDevice.trim() || undefined
      });
    } else {
      const created: SalesAgentLocation = {
        id: `sales-${Date.now()}`,
        name: aName.trim(),
        phone: aPhone.trim(),
        role: aRole,
        vehicleNo: aVehicle.trim() || undefined,
        status: aStatus,
        latitude: 23.1128,
        longitude: 70.0264,
        accuracyMeters: 15,
        areaName: aArea.trim(),
        lastUpdatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
        batteryPercent: 95,
        ordersBookedToday: 0,
        visitsToday: 0,
        apkLinked: true,
        deviceLabel: aDevice.trim() || 'Android Sales APK'
      };
      addSalesAgent(created);
      setSelectedAgentId(created.id);
    }
    setShowAgentModal(false);
    setEditingAgent(null);
  };

  const handleCreateBookingOrBill = (v: SalesVisitOrder, toBill: boolean) => {
    // Idempotency: a visit can be converted only once. Previously every
    // click created a fresh booking/bill draft.
    if (v.convertedBookingId) {
      setBannerMsg(`Visit ${v.visitNumber} (${v.hotelName}) was already converted — duplicate conversion blocked.`);
      return;
    }
    const hotelKey = (v.hotelName || '').trim().toLowerCase();
    const phoneDigits = (v.mobileNumber || '').replace(/\D/g, '').slice(-10);
    const matchedCust = customers.find(c =>
      (hotelKey && (c.name || '').trim().toLowerCase() === hotelKey) ||
      (phoneDigits.length >= 10 && (c.phone || '').replace(/\D/g, '').slice(-10) === phoneDigits)
    );
    const matchedProd = products.find(p => p.id === v.productId) || products[0];
    const newBooking: Booking = {
      id: `bk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      bookingNumber: nextSequentialCode(bookings.map(b => b.bookingNumber), n => `BK-2026-${String(n).padStart(3, '0')}`, 91),
      customerId: matchedCust?.id || `walkin-${Date.now()}`,
      customerName: v.hotelName,
      hotelName: v.hotelName,
      customerPhone: v.mobileNumber,
      customerAddress: v.address,
      locationLabel: v.locationText,
      latitude: v.latitude,
      longitude: v.longitude,
      productId: matchedProd?.id || 'prod-01',
      productName: matchedProd?.name || 'Go Gas Commercial 19kg Cylinder',
      quantity: v.quantity || 2,
      orderDetails: v.orderDetails,
      bookingDate: todayLocalISO(),
      requestedDate: todayLocalISO(),
      status: 'Confirmed',
      source: 'Sales App',
      assignedDeliveryStaff: v.salesmanName,
      notes: `From Field Visit ${v.visitNumber}: ${v.notes || v.locationText}`
    };

    // ALWAYS save the Confirmed booking first — previously the bill path
    // skipped addBooking(), so the confirmed order never appeared in Bookings.
    addBooking(newBooking);
    if (toBill && onConvertVisitToBill) {
      onConvertVisitToBill(newBooking);
      setBannerMsg(`Visit ${v.visitNumber} converted: Confirmed Booking ${newBooking.bookingNumber} saved — now billing it.`);
    } else {
      setBannerMsg(`Converted visit ${v.visitNumber} (${v.hotelName}) to Confirmed Refill Booking ${newBooking.bookingNumber}!`);
    }
    // Mark the visit converted so further clicks cannot duplicate it.
    updateSalesVisit({ ...v, convertedBookingId: newBooking.id });
  };

  const filteredVisits = salesVisits.filter(v => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQ =
      !q ||
      (v.hotelName || '').toLowerCase().includes(q) ||
      (v.address || '').toLowerCase().includes(q) ||
      (v.mobileNumber || '').includes(q) ||
      (v.salesmanName || '').toLowerCase().includes(q) ||
      (v.orderDetails || '').toLowerCase().includes(q) ||
      (v.locationText || '').toLowerCase().includes(q);
    const matchesOutcome = outcomeFilter === 'All' || v.visitOutcome === outcomeFilter;
    return matchesQ && matchesOutcome;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Command Header */}
      <div className="bg-gradient-to-br from-[#04102E] via-[#061A48] to-[#58121B] text-white p-5 sm:p-6 rounded-2xl shadow-lg border border-amber-400/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider">
              <Radio className="w-3 h-3 animate-pulse" />
              <span>Boss Live GPS Control</span>
            </span>
            <span className="inline-flex items-center gap-1 bg-amber-400/20 text-amber-200 border border-amber-300/30 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
              <Smartphone className="w-3 h-3" />
              <span>{isNativeApk ? 'Native Android Background GPS' : 'Capacitor Android APK Ready'}</span>
            </span>
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
              isRealtimeReady
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                : 'bg-white/10 text-slate-200 border-white/20'
            }`}>
              <span>{isRealtimeReady ? 'Supabase Realtime ON' : 'Leaflet Multi-Pin Map ON'}</span>
            </span>
            {offlineQueueCount > 0 && (
              <span className="inline-flex items-center gap-1 bg-rose-500/30 text-rose-100 border border-rose-300/40 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                <span>{offlineQueueCount} Offline Ping(s) Queued</span>
              </span>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-black tracking-tight">
            Salesman Activity &amp; Live GPS Tracking Module
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Monitor field salesmen live coordinates, hotel &amp; dhaba visits, mobile numbers, street addresses, GPS location pins, and daily cylinder order bookings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {!isSalesmanLocked && (
            <button
              type="button"
              onClick={openNewAgentModal}
              className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-3.5 py-2 rounded-xl font-bold border border-white/20 transition cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-amber-300" />
              <span>+ Add Salesman</span>
            </button>
          )}

          <button
            type="button"
            onClick={openNewVisitModal}
            className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-4 py-2 rounded-xl font-extrabold shadow-md border border-amber-300/40 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Log Field Visit &amp; Order</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMsg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
          <button onClick={() => setBannerMsg('')} className="text-blue-600 hover:text-blue-900 font-bold cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Salesman Device Live GPS Beacon Strip (Used by Salesman on Android / Browser) */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            isBeaconActive ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-50 text-blue-700'
          }`}>
            <LocateFixed className={`w-5 h-5 ${isBeaconActive ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <p className="font-extrabold text-slate-900">
              Salesman Device Live GPS Beacon (For Field Phone / Sales APK)
            </p>
            <p className="text-[11px] text-slate-500">
              Select the logged-in salesman on an Android phone and start GPS streaming so Boss sees real-time movement here.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={beaconAgentId}
            onChange={(e) => setBeaconAgentId(e.target.value)}
            disabled={isBeaconActive || isSalesmanLocked}
            className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-bold text-slate-800 outline-none disabled:opacity-70"
          >
            {salesTeam.map(a => (
              <option key={a.id} value={a.id}>{a.name} ({a.phone})</option>
            ))}
          </select>

          <button
            type="button"
            onClick={toggleLiveBeacon}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl font-extrabold text-white shadow-xs transition cursor-pointer ${
              isBeaconActive
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{isBeaconActive ? 'Stop Live GPS Broadcast' : 'Start Live GPS Tracking'}</span>
          </button>
        </div>
      </div>

      {/* Live Team Grid + Interactive Map Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left 5 Cols: Active Salesman Roster */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="font-black text-slate-900 text-sm">
              Field Sales Team ({salesTeam.length} Active)
            </h3>
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
              {salesTeam.reduce((s, a) => s + a.ordersBookedToday, 0)} Orders Today
            </span>
          </div>

          {salesTeam.map(agent => {
            const isSelected = selectedAgent?.id === agent.id;
            return (
              <div
                key={agent.id}
                onClick={() => {
                  setSelectedAgentId(agent.id);
                  // Clear the static snapshot so the map FOLLOWS this agent live.
                  setMapFocus(null);
                }}
                className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-2.5 ${
                  isSelected
                    ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                    : 'bg-white border-slate-200 hover:border-blue-300 shadow-xs'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        agent.status === 'Live Tracking' ? 'bg-emerald-100 text-emerald-800' :
                        agent.status === 'On Field Visit' ? 'bg-blue-100 text-blue-800' :
                        agent.status === 'Idle' ? 'bg-amber-100 text-amber-800' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {agent.status}
                      </span>
                      {agent.batteryPercent !== undefined && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-500">
                          <BatteryCharging className="w-3 h-3 text-emerald-600" />
                          {agent.batteryPercent}%
                        </span>
                      )}
                    </div>
                    <h4 className="font-black text-slate-900 text-sm mt-1">{agent.name}</h4>
                    <p className="text-[11px] text-slate-500 font-semibold">{agent.role} • {agent.phone}</p>
                  </div>

                  <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setPreviewAgent(agent)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-bold text-[10px] cursor-pointer"
                      title="Preview Salesman Full Order Details, Hotels & Addresses"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSinglePing(agent)}
                      className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      title="Update GPS from Current Device"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                    </button>
                    {!isSalesmanLocked && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditAgentModal(agent)}
                          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 cursor-pointer"
                          title="Edit Salesman Details"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmDialog(`Remove salesman "${agent.name}" from GPS tracking?`)) {
                              deleteSalesAgent(agent.id);
                            }
                          }}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 cursor-pointer"
                          title="Remove Salesman"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-slate-700 bg-white/80 border border-slate-200/80 rounded-xl p-2.5 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    <span className="truncate">{agent.areaName || (hasGpsCoords(agent.latitude, agent.longitude) ? 'GPS Locked' : 'Awaiting GPS Ping')}</span>
                  </p>
                  <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-500">
                    {hasGpsCoords(agent.latitude, agent.longitude) ? (
                      <>
                        <span className="font-mono">
                          GPS: {Number(agent.latitude).toFixed(4)}, {Number(agent.longitude).toFixed(4)} (±{agent.accuracyMeters || 15}m)
                        </span>
                        <span>Updated: {agent.lastUpdatedAt || 'Just now'}</span>
                      </>
                    ) : (
                      <span className="italic text-slate-400">
                        Awaiting first live GPS signal from salesman APK
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1">
                  <span className="font-semibold text-slate-600 flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5 text-slate-400" />
                    {agent.vehicleNo || 'Two-Wheeler'} • {agent.visitsToday} Visits / {agent.ordersBookedToday} Orders
                  </span>
                  {hasGpsCoords(agent.latitude, agent.longitude) ? (
                    <a
                      href={`https://maps.google.com/?q=${agent.latitude},${agent.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      className="inline-flex items-center gap-1 font-bold text-blue-700 hover:underline"
                    >
                      <span>Google Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-400">No GPS Pin Yet</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right 7 Cols: Live GPS Map Preview */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Live Location Radar Pin</p>
              <h4 className="font-black text-slate-900 text-sm">{activeMapPoint.label}</h4>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`https://maps.google.com/maps/dir/23.1182,70.0391/${activeMapPoint.lat},${activeMapPoint.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold inline-flex items-center gap-1"
              >
                <Navigation className="w-3.5 h-3.5 text-blue-600" />
                <span>Route from Godown</span>
              </a>
              <a
                href={`https://maps.google.com/?q=${activeMapPoint.lat},${activeMapPoint.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Google Maps</span>
              </a>
            </div>
          </div>

          <div className="relative flex-1 min-h-[350px] bg-slate-100">
            <LiveSalesMap
              salesTeam={salesTeam}
              salesVisits={salesVisits}
              focusPoint={activeMapPoint}
              onSelectAgent={(agent) => {
                setSelectedAgentId(agent.id);
                setMapFocus(null); // follow live
              }}
            />
            <div className="pointer-events-none absolute bottom-3 left-3 z-20 bg-slate-900/85 text-white px-3 py-1.5 rounded-xl text-[11px] font-mono backdrop-blur-xs shadow-lg">
              LAT {safeNum(activeMapPoint.lat, 23.1182).toFixed(5)} • LNG {safeNum(activeMapPoint.lng, 70.0391).toFixed(5)}
            </div>
          </div>
        </div>
      </div>

      {/* Field Visits & Hotel Order Details Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <h3 className="font-black text-slate-900 text-sm">
              Field Sales Visits &amp; Hotel Order Details ({filteredVisits.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Complete log with Hotel Name, Address, Mobile Number, GPS Location Pin &amp; Order Details
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 w-60">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search hotel, mobile, order..."
                className="bg-transparent outline-none w-full text-slate-800"
              />
            </div>

            <select
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-semibold text-slate-700 outline-none"
            >
              <option value="All">All Outcomes</option>
              <option value="Order Confirmed">Order Confirmed</option>
              <option value="New Hotel Lead">New Hotel Lead</option>
              <option value="Follow-up Quoted">Follow-up Quoted</option>
              <option value="Empty Cylinder Pickup">Empty Cylinder Pickup</option>
              <option value="Payment Collected">Payment Collected</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="py-3 px-4">Visit / Salesman</th>
                <th className="py-3 px-4">Hotel Name &amp; Mobile Number</th>
                <th className="py-3 px-4">Address</th>
                <th className="py-3 px-4">GPS Location</th>
                <th className="py-3 px-4">Order Details</th>
                <th className="py-3 px-4 text-center">Outcome</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVisits.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No field visits logged matching this filter.
                  </td>
                </tr>
              ) : (
                filteredVisits.map(v => (
                  <tr key={v.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <p className="font-mono font-bold text-blue-900">{v.visitNumber}</p>
                      <p className="font-bold text-slate-900">{v.salesmanName}</p>
                      <p className="text-[10px] text-slate-500">{v.visitTime}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-extrabold text-slate-900">{v.hotelName}</p>
                      <p className="font-mono text-[11px] text-emerald-700 font-bold flex items-center gap-1 mt-0.5">
                        <Phone className="w-3 h-3" /> {v.mobileNumber}
                      </p>
                    </td>
                    <td className="py-3 px-4 max-w-[200px] text-slate-700 font-medium">
                      {v.address}
                    </td>
                    <td className="py-3 px-4 max-w-[200px]">
                      <p className="text-slate-800 font-semibold truncate" title={v.locationText}>{v.locationText}</p>
                      {v.latitude && v.longitude && (
                        <div className="flex items-center gap-2 mt-0.5">
                          <button
                            type="button"
                            onClick={() => setMapFocus({ lat: v.latitude!, lng: v.longitude!, label: `${v.hotelName} (${v.visitNumber})` })}
                            className="text-[10px] font-bold text-blue-700 hover:underline cursor-pointer"
                          >
                            Focus Map
                          </button>
                          <a
                            href={v.mapsUrl || `https://maps.google.com/?q=${v.latitude},${v.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] font-bold text-emerald-700 hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>View on Map</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-[220px]">
                      <p className="font-bold text-slate-900">{v.orderDetails}</p>
                      {v.notes && <p className="text-[10px] text-slate-500 truncate mt-0.5">{v.notes}</p>}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        v.visitOutcome === 'Order Confirmed' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                        v.visitOutcome === 'New Hotel Lead' ? 'bg-blue-50 text-blue-800 border-blue-200' :
                        'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        {v.visitOutcome}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewVisit(v)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-bold text-[11px] cursor-pointer"
                          title="Preview Full Order Details, Hotel Name, Address & Location"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditVisitModal(v)}
                          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer"
                          title="Edit Order & Location Details"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmDialog(`Delete visit ${v.visitNumber} (${v.hotelName})?`)) {
                              deleteSalesVisit(v.id);
                            }
                          }}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Visit Log"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!!v.convertedBookingId}
                          onClick={() => handleCreateBookingOrBill(v, true)}
                          className="inline-flex items-center gap-1 bg-orange-600 hover:bg-orange-700 text-white font-bold px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer ml-1 disabled:opacity-40 disabled:cursor-not-allowed"
                          title={v.convertedBookingId ? 'Already converted' : 'Convert Order Details straight to GST Invoice'}
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">Bill</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Field Visit Order Modal */}
      {previewVisit && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between border-b border-amber-400/30">
              <div>
                <p className="text-[10px] text-amber-300 font-bold uppercase">Field Visit &amp; Order Preview</p>
                <h3 className="font-black text-base">{previewVisit.visitNumber} • {previewVisit.hotelName}</h3>
              </div>
              <button onClick={() => setPreviewVisit(null)} className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[75vh] overflow-y-auto">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                <p className="font-black text-sm text-slate-900 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-blue-800" />
                  <span>{previewVisit.hotelName}</span>
                </p>
                <p className="text-slate-700"><strong>Address:</strong> {previewVisit.address}</p>
                <p className="text-slate-700"><strong>Mobile Number:</strong> <span className="font-mono font-bold text-emerald-800">{previewVisit.mobileNumber}</span></p>
                <p className="text-slate-700"><strong>Location:</strong> {previewVisit.locationText}</p>
              </div>
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                <p className="text-[10px] font-bold uppercase text-amber-800 flex items-center gap-1">
                  <ClipboardList className="w-3.5 h-3.5" /> Order Details
                </p>
                <p className="font-bold text-slate-900 text-sm">{previewVisit.orderDetails}</p>
                {previewVisit.notes && <p className="text-slate-700">{previewVisit.notes}</p>}
              </div>
              {previewVisit.latitude && previewVisit.longitude && (
                <div className="rounded-xl overflow-hidden border border-slate-200 h-40">
                  <iframe
                    title="Order Location Preview Pin"
                    className="w-full h-full border-0"
                    loading="lazy"
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${(previewVisit.longitude - 0.008).toFixed(4)},${(previewVisit.latitude - 0.006).toFixed(4)},${(previewVisit.longitude + 0.008).toFixed(4)},${(previewVisit.latitude + 0.006).toFixed(4)}&layer=mapnik&marker=${previewVisit.latitude},${previewVisit.longitude}`}
                  />
                </div>
              )}
              <div className="flex justify-between text-[11px] text-slate-500 px-1">
                <span>Salesman: <strong className="text-slate-800">{previewVisit.salesmanName} ({previewVisit.salesmanPhone})</strong></span>
                <span>{previewVisit.visitTime}</span>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-end gap-2">
              {(previewVisit.mapsUrl || (previewVisit.latitude && previewVisit.longitude)) && (
                <a
                  href={previewVisit.mapsUrl || `https://maps.google.com/?q=${previewVisit.latitude},${previewVisit.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 font-bold inline-flex items-center gap-1"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>View on Map</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = previewVisit;
                  setPreviewVisit(null);
                  openEditVisitModal(target);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
              >
                Edit Order
              </button>
              <button
                type="button"
                disabled={!!previewVisit.convertedBookingId}
                onClick={() => handleCreateBookingOrBill(previewVisit, false)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {previewVisit.convertedBookingId ? 'Already in Bookings' : 'Save to Bookings'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewVisit(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Salesman Profile & Full Orders Preview Modal */}
      {previewAgent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl text-xs my-auto">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between border-b border-amber-400/30">
              <div>
                <p className="text-[10px] text-amber-300 font-bold uppercase">Salesman Profile &amp; Field Orders Preview</p>
                <h3 className="font-black text-base">{previewAgent.name} • {previewAgent.role}</h3>
              </div>
              <button type="button" onClick={() => setPreviewAgent(null)} className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Mobile</p>
                  <p className="font-mono font-bold text-slate-900 mt-0.5">{previewAgent.phone}</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Status</p>
                  <p className="font-bold text-emerald-700 mt-0.5">{previewAgent.status}</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Visits / Orders</p>
                  <p className="font-black text-blue-900 mt-0.5">{previewAgent.visitsToday} / {previewAgent.ordersBookedToday}</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Vehicle / Device</p>
                  <p className="font-bold text-slate-800 truncate mt-0.5">{previewAgent.vehicleNo || previewAgent.deviceLabel}</p>
                </div>
              </div>

              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-blue-950">Current GPS Area: {previewAgent.areaName}</p>
                  <p className="font-mono text-[11px] text-slate-600">
                    {hasGpsCoords(previewAgent.latitude, previewAgent.longitude)
                      ? `LAT ${Number(previewAgent.latitude).toFixed(5)} • LNG ${Number(previewAgent.longitude).toFixed(5)} • Last Ping: ${previewAgent.lastUpdatedAt || '—'}`
                      : 'No live GPS ping yet — awaiting location from this salesman’s Android APK'}
                  </p>
                </div>
                {hasGpsCoords(previewAgent.latitude, previewAgent.longitude) && (
                  <a
                    href={`https://maps.google.com/?q=${previewAgent.latitude},${previewAgent.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Track on Maps</span>
                  </a>
                )}
              </div>

              <div>
                <p className="font-black text-slate-900 text-sm mb-2">
                  All Orders &amp; Hotel Visits by {previewAgent.name} ({salesVisits.filter(v => v.salesmanId === previewAgent.id).length})
                </p>
                <div className="space-y-2.5">
                  {salesVisits.filter(v => v.salesmanId === previewAgent.id).length === 0 ? (
                    <p className="py-6 text-center text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
                      No field visit orders logged yet by this salesman.
                    </p>
                  ) : (
                    salesVisits
                      .filter(v => v.salesmanId === previewAgent.id)
                      .map(v => (
                        <div key={v.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-sm text-slate-900">
                              {v.hotelName} <span className="font-mono text-[11px] text-blue-800">({v.visitNumber})</span>
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              {v.visitOutcome}
                            </span>
                          </div>
                          <p className="text-slate-700"><strong>Order Details:</strong> {v.orderDetails}</p>
                          <p className="text-slate-600"><strong>Address:</strong> {v.address}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono font-bold text-emerald-700">Mobile: {v.mobileNumber}</span>
                            <span className="text-slate-600">Location: {v.locationText}</span>
                          </div>
                          <div className="flex justify-end gap-2 pt-1.5 border-t border-slate-200/70">
                            {v.latitude && v.longitude && (
                              <a
                                href={`https://maps.google.com/?q=${v.latitude},${v.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-bold text-blue-700 hover:bg-blue-50"
                              >
                                Map Pin
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={!!v.convertedBookingId}
                              onClick={() => {
                                setPreviewAgent(null);
                                handleCreateBookingOrBill(v, true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {v.convertedBookingId ? 'Converted' : 'Convert to Bill'}
                            </button>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = previewAgent;
                  setPreviewAgent(null);
                  openEditAgentModal(target);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
              >
                Edit Salesman
              </button>
              <button
                type="button"
                onClick={() => setPreviewAgent(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Field Visit & Order Modal */}
      {showVisitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveVisit} className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl text-xs my-auto">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="font-black text-sm">
                {editingVisit ? `Edit Field Order (${editingVisit.visitNumber})` : 'Log Field Visit & Hotel Order'}
              </h3>
              <button type="button" onClick={() => setShowVisitModal(false)} className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Salesman *</label>
                  <select
                    value={vSalesmanId}
                    onChange={e => setVSalesmanId(e.target.value)}
                    disabled={isSalesmanLocked}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-bold outline-none disabled:opacity-70"
                  >
                    {salesTeam.map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Visit Outcome</label>
                  <select
                    value={vOutcome}
                    onChange={e => setVOutcome(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold outline-none"
                  >
                    <option value="Order Confirmed">Order Confirmed</option>
                    <option value="New Hotel Lead">New Hotel Lead</option>
                    <option value="Follow-up Quoted">Follow-up Quoted</option>
                    <option value="Empty Cylinder Pickup">Empty Cylinder Pickup</option>
                    <option value="Payment Collected">Payment Collected</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hotel Name *</label>
                  <input
                    type="text"
                    required
                    value={vHotelName}
                    onChange={e => setVHotelName(e.target.value)}
                    placeholder="e.g. Hotel Crown Highway"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={vMobile}
                    onChange={e => setVMobile(e.target.value)}
                    placeholder="9825XXXXXX"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono font-bold outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Address *</label>
                <input
                  type="text"
                  required
                  value={vAddress}
                  onChange={e => setVAddress(e.target.value)}
                  placeholder="Full Street / Highway Address"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                />
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-blue-950">GPS Location &amp; Coordinates</label>
                  <button
                    type="button"
                    onClick={captureVisitGps}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] cursor-pointer"
                  >
                    <Navigation className="w-3 h-3" />
                    <span>Capture Live GPS</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={vLocationText}
                  onChange={e => setVLocationText(e.target.value)}
                  placeholder="Location landmark + GPS pin"
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={vLat}
                    onChange={e => setVLat(e.target.value)}
                    placeholder="Latitude"
                    className="w-full px-2.5 py-1.5 bg-white border border-blue-200 rounded-lg font-mono text-[11px]"
                  />
                  <input
                    type="text"
                    value={vLng}
                    onChange={e => setVLng(e.target.value)}
                    placeholder="Longitude"
                    className="w-full px-2.5 py-1.5 bg-white border border-blue-200 rounded-lg font-mono text-[11px]"
                  />
                </div>
                {vGpsMsg && <p className="text-[10px] font-bold text-emerald-700">{vGpsMsg}</p>}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Cylinder Variant</label>
                  <select
                    value={vProductId}
                    onChange={e => {
                      const pid = e.target.value;
                      setVProductId(pid);
                      const p = products.find(x => x.id === pid);
                      if (p) setVOrderDetails(`${vQty} x ${p.name}`);
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold outline-none"
                  >
                    {products.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Qty</label>
                  <input
                    type="number"
                    min="1"
                    value={vQty}
                    onChange={e => {
                      const q = Math.max(1, Number(e.target.value));
                      setVQty(q);
                      const p = products.find(x => x.id === vProductId);
                      if (p) setVOrderDetails(`${q} x ${p.name}`);
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-bold text-center outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Order Details *</label>
                <input
                  type="text"
                  required
                  value={vOrderDetails}
                  onChange={e => setVOrderDetails(e.target.value)}
                  placeholder="e.g. 6 x 19kg Commercial Cylinder + 2 Regulators"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={vNotes}
                  onChange={e => setVNotes(e.target.value)}
                  placeholder="Delivery timing / empty pickup remarks"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVisitModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer"
              >
                {editingVisit ? 'Update Visit Order' : 'Save Field Visit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Salesman Modal */}
      {showAgentModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleSaveAgent} className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="font-black text-sm">
                {editingAgent ? `Edit Salesman: ${editingAgent.name}` : 'Add Field Salesman'}
              </h3>
              <button type="button" onClick={() => setShowAgentModal(false)} className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Salesman Name *</label>
                  <input
                    type="text"
                    required
                    value={aName}
                    onChange={e => setAName(e.target.value)}
                    placeholder="e.g. Alpeshbhai Patel"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={aPhone}
                    onChange={e => setAPhone(e.target.value)}
                    placeholder="9825XXXXXX"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono font-bold outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Role</label>
                  <select
                    value={aRole}
                    onChange={e => setARole(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold outline-none"
                  >
                    <option value="Field Salesman">Field Salesman</option>
                    <option value="Senior Sales Executive">Senior Sales Executive</option>
                    <option value="Delivery & Sales Rider">Delivery &amp; Sales Rider</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GPS Status</label>
                  <select
                    value={aStatus}
                    onChange={e => setAStatus(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold outline-none"
                  >
                    <option value="Live Tracking">Live Tracking</option>
                    <option value="On Field Visit">On Field Visit</option>
                    <option value="Idle">Idle</option>
                    <option value="Offline">Offline</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Vehicle Number</label>
                  <input
                    type="text"
                    value={aVehicle}
                    onChange={e => setAVehicle(e.target.value)}
                    placeholder="GJ-12-XX-0000"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono uppercase outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Android Device Label</label>
                  <input
                    type="text"
                    value={aDevice}
                    onChange={e => setADevice(e.target.value)}
                    placeholder="Samsung / Redmi Sales APK"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Assigned Beat / Route Area</label>
                <input
                  type="text"
                  value={aArea}
                  onChange={e => setAArea(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl outline-none"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAgentModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer"
              >
                {editingAgent ? 'Update Salesman' : 'Save Salesman'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
