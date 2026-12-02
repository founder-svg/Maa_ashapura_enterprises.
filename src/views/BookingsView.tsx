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
  User
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Booking } from '../types';

interface BookingsViewProps {
  onConvertBookingToBill: (b: Booking) => void;
}

export const BookingsView: React.FC<BookingsViewProps> = ({ onConvertBookingToBill }) => {
  const { bookings, customers, products, addBooking, updateBooking, updateBookingStatus, deleteBooking } = useLPGStore();
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [previewBooking, setPreviewBooking] = useState<Booking | null>(null);

  // Booking form state (Create / Edit)
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [requestedDate, setRequestedDate] = useState(new Date().toISOString().split('T')[0]);
  const [source, setSource] = useState<Booking['source']>('WhatsApp');
  const [status, setStatus] = useState<Booking['status']>('New');
  const [assignedStaff, setAssignedStaff] = useState('');
  const [notes, setNotes] = useState('');

  const openCreateModal = () => {
    setEditingBooking(null);
    setCustomerId(customers[0]?.id || '');
    setProductId(products.find(p => p.category === 'LPG Cylinder')?.id || products[0]?.id || '');
    setQuantity(1);
    setRequestedDate(new Date().toISOString().split('T')[0]);
    setSource('WhatsApp');
    setStatus('New');
    setAssignedStaff('');
    setNotes('');
    setShowFormModal(true);
  };

  const openEditModal = (b: Booking) => {
    setEditingBooking(b);
    setCustomerId(b.customerId);
    setProductId(b.productId);
    setQuantity(b.quantity);
    setRequestedDate(b.requestedDate || b.bookingDate);
    setSource(b.source);
    setStatus(b.status);
    setAssignedStaff(b.assignedDeliveryStaff || '');
    setNotes(b.notes || '');
    setShowFormModal(true);
  };

  const handleSaveBooking = () => {
    const cust = customers.find(c => c.id === customerId);
    const prod = products.find(p => p.id === productId);
    if (!cust || !prod) return;

    if (editingBooking) {
      updateBooking({
        ...editingBooking,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        customerAddress: cust.address,
        productId: prod.id,
        productName: prod.name,
        quantity,
        requestedDate,
        source,
        status,
        assignedDeliveryStaff: assignedStaff || undefined,
        notes: notes || undefined
      });
    } else {
      addBooking({
        id: `bk-${Date.now()}`,
        bookingNumber: `BK-2026-${String(bookings.length + 92).padStart(3, '0')}`,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        customerAddress: cust.address,
        productId: prod.id,
        productName: prod.name,
        quantity,
        bookingDate: new Date().toISOString().split('T')[0],
        requestedDate,
        status,
        source,
        assignedDeliveryStaff: assignedStaff || undefined,
        notes: notes || undefined
      });
    }
    setShowFormModal(false);
    setEditingBooking(null);
  };

  const handleDelete = (b: Booking) => {
    if (confirm(`Delete booking ${b.bookingNumber} (${b.customerName})?`)) {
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
            Incoming customer cylinder bookings via WhatsApp, Phone, and Walk-in counter
          </p>
        </div>

        <button
          onClick={openCreateModal}
          className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] to-[#EA580C] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Refill Booking</span>
        </button>
      </div>

      {/* Bookings Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="py-3 px-4">Booking ID</th>
                <th className="py-3 px-4">Customer Details</th>
                <th className="py-3 px-4">Cylinder Product</th>
                <th className="py-3 px-4 text-center">Qty</th>
                <th className="py-3 px-4 text-center">Source</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Delivery Staff</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bookings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No refill bookings recorded.
                  </td>
                </tr>
              ) : (
                bookings.map(b => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-bold text-blue-900">
                      {b.bookingNumber}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{b.customerName}</p>
                      <p className="text-[11px] text-slate-500">{b.customerPhone}</p>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-800">
                      {b.productName}
                    </td>
                    <td className="py-3 px-4 text-center font-bold text-slate-900">
                      {b.quantity} Nos
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        b.source === 'WhatsApp' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {b.source}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <select
                        value={b.status}
                        onChange={(e) => updateBookingStatus(b.id, e.target.value as any)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border outline-none ${
                          b.status === 'Delivered' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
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
                          className="inline-flex items-center gap-1 bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 text-white font-bold px-2.5 py-1.5 rounded-lg text-xs shadow-xs transition-all cursor-pointer ml-1"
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

      {/* Booking Preview Modal */}
      {previewBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl text-xs">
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
                <p className="font-extrabold text-sm text-slate-900">{previewBooking.customerName}</p>
                <p className="text-slate-600 flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> {previewBooking.customerPhone}</p>
                <p className="text-slate-600 flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> {previewBooking.customerAddress}</p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 bg-amber-50/70 rounded-xl border border-amber-200">
                  <p className="text-[10px] text-amber-800 font-bold uppercase">Cylinder</p>
                  <p className="font-bold text-slate-900">{previewBooking.productName}</p>
                </div>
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
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  Convert to Bill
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

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Select Customer:</label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold text-slate-900 outline-none"
                >
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>{c.name} - {c.phone}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Cylinder Type:</label>
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold text-slate-900 outline-none"
                >
                  {products.filter(p => p.category === 'LPG Cylinder').map(p => (
                    <option key={p.id} value={p.id}>{p.name} (₹{p.sellingPrice})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantity:</label>
                  <input
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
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
                    <option value="Portal">Online Portal</option>
                  </select>
                </div>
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
