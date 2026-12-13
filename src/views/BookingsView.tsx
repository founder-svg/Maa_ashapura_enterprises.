import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import {
  Plus,
  FileText,
  Eye,
  Pencil,
  Trash2,
  X,
  Phone,
  MapPin,
  Calendar,
  User,
  Navigation,
  ExternalLink,
  Building2,
  ClipboardList,
  CheckCircle2,
  BadgeCheck
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Booking } from '../types';
import { nativeGpsService } from '../services/nativeGpsService';
import { showToast, confirmDialog } from '../utils/toast';

interface BookingsViewProps {
  onConvertBookingToBill: (b: Booking) => void;
}

export const BookingsView: React.FC<BookingsViewProps> = ({ onConvertBookingToBill }) => {
  const { bookings, customers, products, addBooking, updateBooking, updateBookingStatus, deleteBooking } = useLPGStore();
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [previewBooking, setPreviewBooking] = useState<Booking | null>(null);
  const [statusFilter, setStatusFilter] = useState<'All' | Booking['status']>('All');

  const statusCounts = React.useMemo(() => {
    const counts: Record<string, number> = { All: bookings.length };
    bookings.forEach(b => { counts[b.status] = (counts[b.status] || 0) + 1; });
    return counts;
  }, [bookings]);

  const visibleBookings = statusFilter === 'All'
    ? bookings
    : bookings.filter(b => b.status === statusFilter);

  const filterTabs: Array<{ key: 'All' | Booking['status']; label: string }> = [
    { key: 'All', label: 'All Orders' },
    { key: 'New', label: 'New' },
    { key: 'Confirmed', label: '✅ Confirmed Orders' },
    { key: 'Assigned', label: 'Assigned' },
    { key: 'Out for Delivery', label: 'Out for Delivery' },
    { key: 'Delivered', label: 'Delivered' },
    { key: 'Cancelled', label: 'Cancelled' }
  ];

  // Booking form state (Create / Edit)
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [hotelName, setHotelName] = useState(customers[0]?.name || '');
  const [mobileNumber, setMobileNumber] = useState(customers[0]?.phone || '');
  const [address, setAddress] = useState(customers[0]?.address || '');
  const [locationLabel, setLocationLabel] = useState('');
  const [latitude, setLatitude] = useState<string>('23.1128');
  const [longitude, setLongitude] = useState<string>('70.0264');
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [orderDetails, setOrderDetails] = useState('');
  const [requestedDate, setRequestedDate] = useState(todayLocalISO());
  const [source, setSource] = useState<Booking['source']>('WhatsApp');
  const [status, setStatus] = useState<Booking['status']>('New');
  const [assignedStaff, setAssignedStaff] = useState('');
  const [notes, setNotes] = useState('');
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');
  const [gpsAccMeters, setGpsAccMeters] = useState<number | undefined>(undefined);
  const [gpsCapturedAt, setGpsCapturedAt] = useState<string | undefined>(undefined);

  const handleSelectCustomerForBooking = (cid: string) => {
    setCustomerId(cid);
    const c = customers.find(x => x.id === cid);
    if (c) {
      setHotelName(c.name);
      setMobileNumber(c.phone);
      setAddress(`${c.address}${c.city ? ', ' + c.city : ''}`);
      if (!locationLabel) setLocationLabel(`${c.city || 'Anjar'} - Kutch`);
    }
  };

  const captureCurrentGpsForBooking = async () => {
    setGpsStatusMsg('Acquiring GPS...');
    try {
      const pos = await nativeGpsService.getCurrentPosition();
      const lat = pos.latitude.toFixed(5);
      const lng = pos.longitude.toFixed(5);
      setLatitude(lat);
      setLongitude(lng);
      setGpsAccMeters(pos.accuracyMeters);
      setGpsCapturedAt(new Date(pos.time || Date.now()).toISOString());
      setLocationLabel(prev => prev ? `${prev.replace(/\s*\([^)]*\)$/, '')} (${lat}, ${lng})` : `Live GPS (${lat}, ${lng})`);
      setGpsStatusMsg(`GPS Locked: ${lat}, ${lng} (±${pos.accuracyMeters}m)`);
    } catch (err: any) {
      setGpsStatusMsg(err?.message || 'GPS unavailable — enter landmark manually or Retry GPS.');
    }
  };

  const openCreateModal = () => {
    setEditingBooking(null);
    setCustomerId('');
    setHotelName('');
    setMobileNumber('');
    setAddress('');
    setLocationLabel('Anjar - Kutch Highway');
    setLatitude('23.1128');
    setLongitude('70.0264');
    setGpsAccMeters(undefined);
    setGpsCapturedAt(undefined);
    const defaultProd = products.find(p => p.category === 'LPG Cylinder') || products[0];
    setProductId(defaultProd?.id || '');
    setQuantity(1);
    setOrderDetails(defaultProd ? `1 x ${defaultProd.name}` : '');
    setRequestedDate(todayLocalISO());
    setSource('WhatsApp');
    setStatus('New');
    setAssignedStaff('');
    setNotes('');
    setGpsStatusMsg('');
    setShowFormModal(true);
  };

  const openEditModal = (b: Booking) => {
    setEditingBooking(b);
    setCustomerId(b.customerId);
    setHotelName(b.hotelName || b.customerName);
    setMobileNumber(b.customerPhone);
    setAddress(b.customerAddress);
    setLocationLabel(b.locationLabel || b.customerAddress);
    setLatitude(b.latitude ? String(b.latitude) : '23.1128');
    setLongitude(b.longitude ? String(b.longitude) : '70.0264');
    setGpsAccMeters(b.accuracy);
    setGpsCapturedAt(b.capturedAt);
    setProductId(b.productId);
    setQuantity(b.quantity);
    setOrderDetails(b.orderDetails || `${b.quantity} x ${b.productName}`);
    setRequestedDate(b.requestedDate || b.bookingDate);
    setSource(b.source);
    setStatus(b.status);
    setAssignedStaff(b.assignedDeliveryStaff || '');
    setNotes(b.notes || '');
    setGpsStatusMsg('');
    setShowFormModal(true);
  };

  const handleSaveBooking = () => {
    const cust = customers.find(c => c.id === customerId);
    const prod = products.find(p => p.id === productId);
    const cleanHotel = hotelName.trim();
    const cleanPhone = mobileNumber.trim() || cust?.phone || '';
    const cleanAddr = address.trim() || cust?.address || '';
    const safeQty = Math.max(1, Number(quantity) || 0);
    if (!prod || !cleanHotel) {
      showToast('Please enter Hotel / Party Name and select a Cylinder product.');
      return;
    }
    if (!cleanPhone) {
      showToast('Please enter a valid Mobile Number.');
      return;
    }
    if (!(Number(quantity) > 0)) {
      showToast('Quantity must be greater than 0.');
      return;
    }

    const cleanLat = Number(latitude) || undefined;
    const cleanLng = Number(longitude) || undefined;
    const cleanMapsUrl = cleanLat && cleanLng ? `https://maps.google.com/?q=${cleanLat},${cleanLng}` : undefined;
    const cleanOrderDetails = orderDetails.trim() || `${safeQty} x ${prod.name}`;

    if (editingBooking) {
      updateBooking({
        ...editingBooking,
        customerId: cust?.id || (editingBooking.customerName === cleanHotel ? editingBooking.customerId : `walkin-${Date.now()}`),
        customerName: cleanHotel,
        hotelName: cleanHotel,
        customerPhone: cleanPhone,
        customerAddress: cleanAddr,
        locationLabel: locationLabel.trim() || undefined,
        latitude: cleanLat,
        longitude: cleanLng,
        accuracy: gpsAccMeters ?? editingBooking.accuracy,
        capturedAt: gpsCapturedAt ?? editingBooking.capturedAt,
        mapsUrl: cleanMapsUrl || editingBooking.mapsUrl,
        productId: prod.id,
        productName: prod.name,
        quantity: safeQty,
        orderDetails: cleanOrderDetails,
        requestedDate,
        source,
        status,
        assignedDeliveryStaff: assignedStaff || undefined,
        notes: notes || undefined
      });
    } else {
      addBooking({
        id: `bk-${Date.now()}`,
        bookingNumber: nextSequentialCode(bookings.map(b => b.bookingNumber), n => `BK-2026-${String(n).padStart(3, '0')}`, 91),
        customerId: cust?.id || `walkin-${Date.now()}`,
        customerName: cleanHotel,
        hotelName: cleanHotel,
        customerPhone: cleanPhone,
        customerAddress: cleanAddr,
        locationLabel: locationLabel.trim() || undefined,
        latitude: cleanLat,
        longitude: cleanLng,
        accuracy: gpsAccMeters,
        capturedAt: gpsCapturedAt || (cleanLat && cleanLng ? new Date().toISOString() : undefined),
        mapsUrl: cleanMapsUrl,
        productId: prod.id,
        productName: prod.name,
        quantity: safeQty,
        orderDetails: cleanOrderDetails,
        bookingDate: todayLocalISO(),
        requestedDate,
        status,
        source,
        assignedDeliveryStaff: assignedStaff || undefined,
        notes: notes || undefined
      });
    }
    setShowFormModal(false);
    setEditingBooking(null);
    if (status === 'Confirmed') setStatusFilter('Confirmed');
    window.dispatchEvent(new CustomEvent('mae-toast', { detail: { text: editingBooking ? `Booking ${editingBooking.bookingNumber} updated` : 'Booking saved' } }));
  };

  const handleDelete = async (b: Booking) => {
    if (await confirmDialog(`Delete booking ${b.bookingNumber} (${b.customerName})?`)) {
      deleteBooking(b.id);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            LPG Refill Bookings & Orders
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Incoming customer cylinder bookings via WhatsApp, Phone, and Walk-in counter. Billing an order — or confirming it here — moves it to Confirmed Orders instantly.
          </p>
          {(statusCounts['Confirmed'] || 0) > 0 && (
            <span className="inline-flex items-center gap-1 mt-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
              <BadgeCheck className="w-3.5 h-3.5" /> {statusCounts['Confirmed']} Confirmed Order{(statusCounts['Confirmed'] || 0) === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <button
          onClick={openCreateModal}
          className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] to-[#EA580C] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Refill Booking</span>
        </button>
      </div>

      {/* Status filter tabs — Confirmed Orders list updates the moment an order is confirmed/billed */}
      <div className="flex flex-wrap items-center gap-2">
        {filterTabs.map(tab => {
          const active = statusFilter === tab.key;
          const isConfirmedTab = tab.key === 'Confirmed';
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                active
                  ? isConfirmedTab
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-[#061A48] text-white border-[#061A48] shadow-xs'
                  : isConfirmedTab
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
                {statusCounts[tab.key] || 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bookings Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="py-3 px-4">Booking ID</th>
                <th className="py-3 px-4">Hotel Name &amp; Mobile</th>
                <th className="py-3 px-4">Address &amp; Location</th>
                <th className="py-3 px-4">Order Details</th>
                <th className="py-3 px-4 text-center">Source</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Delivery Staff</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleBookings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {statusFilter === 'Confirmed'
                      ? 'No confirmed orders yet. Confirm a New order (or bill it) and it appears here instantly.'
                      : statusFilter === 'All'
                        ? 'No refill bookings recorded.'
                        : `No ${statusFilter} orders right now.`}
                  </td>
                </tr>
              ) : (
                visibleBookings.map(b => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-bold text-blue-900">
                      {b.bookingNumber}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{b.hotelName || b.customerName}</p>
                      <p className="text-[11px] font-mono text-slate-600">{b.customerPhone}</p>
                    </td>
                    <td className="py-3 px-4 max-w-[210px]">
                      <p className="text-slate-700 truncate font-medium" title={b.customerAddress}>{b.customerAddress}</p>
                      {(b.locationLabel || b.mapsUrl || (b.latitude && b.longitude)) && (
                        <a
                          href={b.mapsUrl || (b.latitude && b.longitude ? `https://maps.google.com/?q=${b.latitude},${b.longitude}` : `https://maps.google.com/?q=${encodeURIComponent(b.locationLabel || b.customerAddress)}`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:underline mt-0.5"
                          title="View on Map"
                        >
                          <MapPin className="w-3 h-3 text-rose-500" />
                          <span className="truncate max-w-[165px]">{b.locationLabel || 'View on Map'}</span>
                        </a>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{b.orderDetails || `${b.quantity} x ${b.productName}`}</p>
                      <p className="text-[10px] text-slate-500">Qty: {b.quantity} Nos</p>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        b.source === 'WhatsApp' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {b.source}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="inline-flex flex-col items-center gap-1">
                        <select
                          value={b.status}
                          onChange={(e) => updateBookingStatus(b.id, e.target.value as any)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border outline-none cursor-pointer ${
                            b.status === 'Confirmed' ? 'bg-emerald-600 text-white border-emerald-600' :
                            b.status === 'Delivered' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                            b.status === 'Cancelled' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                            b.status === 'Out for Delivery' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                            'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          <option value="New">New</option>
                          <option value="Confirmed">Confirmed</option>
                          <option value="Assigned">Assigned</option>
                          <option value="Out for Delivery">Out for Delivery</option>
                          <option value="Delivered">Delivered</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                        {b.status === 'Confirmed' && (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black text-emerald-700 uppercase tracking-wide">
                            <CheckCircle2 className="w-3 h-3" /> Order Confirmed
                          </span>
                        )}
                        {b.status === 'New' && (
                          <button
                            type="button"
                            onClick={() => updateBookingStatus(b.id, 'Confirmed')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs cursor-pointer"
                          >
                            <BadgeCheck className="w-3 h-3" /> Confirm Order
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {b.assignedDeliveryStaff || <span className="text-slate-400 italic">Unassigned</span>}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setPreviewBooking(b)}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                          title="View / Preview Booking"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openEditModal(b)}
                          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer"
                          title="Edit Booking"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(b)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Booking"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => onConvertBookingToBill(b)}
                          disabled={Boolean(b.convertedToInvoiceId) || b.status === 'Cancelled'}
                          title={b.convertedToInvoiceId ? 'Already converted to GST Invoice' : b.status === 'Cancelled' ? 'Cannot bill a Cancelled booking' : 'Convert booking to GST Invoice'}
                          className="inline-flex items-center gap-1 bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold px-2.5 py-1.5 rounded-lg text-xs shadow-xs transition-all cursor-pointer ml-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">{b.convertedToInvoiceId ? 'Billed' : 'Bill'}</span>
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

      {/* Booking Preview Modal */}
      {previewBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex justify-between items-center border-b border-amber-400/30">
              <div>
                <p className="text-[10px] text-amber-300 font-bold uppercase">Booking Preview</p>
                <h3 className="font-black text-base">{previewBooking.bookingNumber}</h3>
              </div>
              <button onClick={() => setPreviewBooking(null)} className="p-1 text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-slate-400">Hotel / Customer Party</p>
                <p className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-blue-800" />
                  <span>{previewBooking.hotelName || previewBooking.customerName}</span>
                </p>
                <p className="text-slate-600 flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-emerald-600" /> {previewBooking.customerPhone}</p>
                <p className="text-slate-600 flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-rose-500" /> {previewBooking.customerAddress}</p>
                {(previewBooking.locationLabel || (previewBooking.latitude && previewBooking.longitude)) && (
                  <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-200/70">
                    <span className="text-[11px] font-semibold text-blue-900">
                      Location: {previewBooking.locationLabel || `${previewBooking.latitude}, ${previewBooking.longitude}`}
                    </span>
                    <a
                      href={
                        previewBooking.mapsUrl ||
                        (previewBooking.latitude && previewBooking.longitude
                          ? `https://maps.google.com/?q=${previewBooking.latitude},${previewBooking.longitude}`
                          : `https://maps.google.com/?q=${encodeURIComponent(previewBooking.locationLabel || previewBooking.customerAddress)}`)
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 text-white font-bold text-[10px] hover:bg-blue-700"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>View on Map</span>
                    </a>
                  </div>
                )}
              </div>
              <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200">
                <p className="text-[10px] text-amber-800 font-bold uppercase flex items-center gap-1">
                  <ClipboardList className="w-3 h-3" /> Order Details
                </p>
                <p className="font-bold text-slate-900 mt-0.5">
                  {previewBooking.orderDetails || `${previewBooking.quantity} x ${previewBooking.productName}`}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 bg-blue-50/70 rounded-xl border border-blue-200">
                  <p className="text-[10px] text-blue-800 font-bold uppercase">Quantity &amp; Source</p>
                  <p className="font-bold text-slate-900">{previewBooking.quantity} Nos ({previewBooking.source})</p>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] text-slate-500 font-bold uppercase flex items-center gap-1"><Calendar className="w-3 h-3" /> Requested Date</p>
                  <p className="font-semibold text-slate-900">{previewBooking.requestedDate}</p>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] text-slate-500 font-bold uppercase flex items-center gap-1"><User className="w-3 h-3" /> Assigned Staff</p>
                  <p className="font-semibold text-slate-900">{previewBooking.assignedDeliveryStaff || 'Unassigned'}</p>
                </div>
              </div>
              {previewBooking.notes && (
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <p className="text-[10px] text-slate-500 font-bold uppercase">Notes</p>
                  <p className="text-slate-700">{previewBooking.notes}</p>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t">
                <button onClick={() => setPreviewBooking(null)} className="px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">
                  Close
                </button>
                <button
                  onClick={() => {
                    const target = previewBooking;
                    setPreviewBooking(null);
                    openEditModal(target);
                  }}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  Edit Booking
                </button>
                <button
                  onClick={() => {
                    const target = previewBooking;
                    setPreviewBooking(null);
                    onConvertBookingToBill(target);
                  }}
                  disabled={Boolean(previewBooking.convertedToInvoiceId) || previewBooking.status === 'Cancelled'}
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-xl font-bold cursor-pointer"
                >
                  {previewBooking.convertedToInvoiceId ? 'Already Billed' : 'Convert to Bill'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Booking Modal */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingBooking ? `Edit Booking (${editingBooking.bookingNumber})` : 'New Customer Cylinder Refill Booking'}
              </h3>
              <button onClick={() => setShowFormModal(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto pr-1">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Quick-Fill Existing Customer (Optional):</label>
                <select
                  value={customerId}
                  onChange={(e) => handleSelectCustomerForBooking(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                >
                  <option value="">— Walk-in / New Hotel Party (Type Below) —</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>{c.name} - {c.phone}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hotel / Party Name *</label>
                  <input
                    type="text"
                    required
                    value={hotelName}
                    onChange={(e) => setHotelName(e.target.value)}
                    placeholder="e.g. Hotel / Party Name"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    type="text"
                    required
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="9825123456"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-mono font-semibold text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Address *</label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Shop/Hotel Street, Area, City"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-blue-950">GPS / Google Maps Location Pin</label>
                  <button
                    type="button"
                    onClick={captureCurrentGpsForBooking}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] cursor-pointer"
                  >
                    <Navigation className="w-3 h-3" />
                    <span>{gpsStatusMsg.includes('Retry') ? 'Retry GPS' : 'Capture Live GPS'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="Landmark or Area (e.g. Anjar Highway Cross Road)"
                  className="w-full bg-white border border-blue-200 rounded-xl p-2 text-slate-900 outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="Lat (23.1128)"
                    className="w-full bg-white border border-blue-200 rounded-lg px-2 py-1 font-mono text-[11px] outline-none"
                  />
                  <input
                    type="text"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="Lng (70.0264)"
                    className="w-full bg-white border border-blue-200 rounded-lg px-2 py-1 font-mono text-[11px] outline-none"
                  />
                </div>
                {gpsStatusMsg && (
                  <p className={`text-[10px] font-bold ${gpsStatusMsg.startsWith('GPS Locked') ? 'text-emerald-700' : gpsStatusMsg.startsWith('Acquiring') ? 'text-blue-700' : 'text-rose-700'}`}>
                    {gpsStatusMsg}
                  </p>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Cylinder Type:</label>
                <select
                  value={productId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setProductId(pid);
                    const p = products.find(x => x.id === pid);
                    if (p) setOrderDetails(`${quantity} x ${p.name}`);
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                >
                  {products.filter(p => p.trackInventory || p.id === productId).map(p => (
                    <option key={p.id} value={p.id}>{p.name} (₹{p.sellingPrice})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Order Details Summary *</label>
                <input
                  type="text"
                  value={orderDetails}
                  onChange={(e) => setOrderDetails(e.target.value)}
                  placeholder="e.g. 4 x 19kg Commercial Cylinder + 1 Regulator"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantity:</label>
                  <input
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={(e) => {
                      const nextQty = Math.max(1, Number(e.target.value) || 1);
                      setQuantity(nextQty);
                      const p = products.find(x => x.id === productId);
                      if (p && (!orderDetails.trim() || /^\d+\s*x\s*/i.test(orderDetails.trim()))) {
                        setOrderDetails(`${nextQty} x ${p.name}`);
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Booking Source:</label>
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  >
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Phone">Phone Call</option>
                    <option value="Walk-in">Walk-in Counter</option>
                    <option value="Staff Entry">Staff Entry</option>
                    <option value="Sales App">Sales APK App</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Order Status:</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as Booking['status'])}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                >
                  <option value="New">New</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Assigned">Assigned</option>
                  <option value="Out for Delivery">Out for Delivery</option>
                  <option value="Delivered">Delivered</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
                {status === 'Confirmed' && (
                  <p className="text-[10px] font-bold text-emerald-700 mt-1">This order will appear instantly in the Confirmed Orders list.</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Requested Date:</label>
                  <input
                    type="date"
                    value={requestedDate}
                    onChange={(e) => setRequestedDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Assigned Staff:</label>
                  <input
                    type="text"
                    placeholder="e.g. Vikrambhai Ahir"
                    value={assignedStaff}
                    onChange={(e) => setAssignedStaff(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Remarks / Notes:</label>
                <input
                  type="text"
                  placeholder="e.g. Urgent delivery required"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setShowFormModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveBooking}
                className="px-4 py-2 text-xs font-bold bg-[#061A48] hover:bg-blue-900 text-white rounded-xl shadow-md cursor-pointer"
              >
                {editingBooking ? 'Update Booking' : 'Save Booking'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
