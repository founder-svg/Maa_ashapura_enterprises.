import { nextSequentialCode } from '../utils/numbering';
import { todayLocalISO } from '../utils/dateUtils';
import React, { useState } from 'react';
import {
  Truck,
  MapPin,
  Phone,
  Plus,
  Eye,
  Pencil,
  Trash2,
  X
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Delivery } from '../types';
import { formatINR } from '../utils/gstCalculator';

export const DeliveriesView: React.FC = () => {
  const { deliveries, customers, products, addDelivery, updateDelivery, deleteDelivery, completeDelivery } = useLPGStore();
  const [activeDelivery, setActiveDelivery] = useState<Delivery | null>(null);
  const [previewDelivery, setPreviewDelivery] = useState<Delivery | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingDelivery, setEditingDelivery] = useState<Delivery | null>(null);

  // Reconcile state
  const [emptyCount, setEmptyCount] = useState<number>(1);
  const [paymentAmount, setPaymentAmount] = useState<number>(0);

  // Add/Edit form state
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [assignedStaff, setAssignedStaff] = useState('Vikrambhai Ahir');
  const [vehicleNo, setVehicleNo] = useState('GJ-12-BV-4821');
  const [productName, setProductName] = useState(products[0]?.name || 'Go Gas Commercial 19kg Cylinder');
  const [quantity, setQuantity] = useState(1);
  const [status, setStatus] = useState<Delivery['status']>('Pending');
  const [paymentMethod, setPaymentMethod] = useState<Delivery['paymentMethod']>('UPI');
  const [remarks, setRemarks] = useState('');

  const openCreateModal = () => {
    setEditingDelivery(null);
    const defaultCust = customers[0];
    setCustomerName(defaultCust?.name || '');
    setAddress(defaultCust?.address || 'Anjar - Kutch');
    setAssignedStaff('Vikrambhai Ahir');
    setVehicleNo('GJ-12-BV-4821');
    setProductName(products[0]?.name || 'Go Gas Commercial 19kg Cylinder');
    setQuantity(1);
    setStatus('Pending');
    setPaymentMethod('UPI');
    setRemarks('');
    setShowFormModal(true);
  };

  const openEditModal = (d: Delivery) => {
    setEditingDelivery(d);
    setCustomerName(d.customerName);
    setAddress(d.address);
    setAssignedStaff(d.assignedStaff);
    setVehicleNo(d.vehicleNo);
    setProductName(d.productName);
    setQuantity(d.quantity);
    setStatus(d.status);
    setPaymentMethod(d.paymentMethod);
    setRemarks(d.remarks || '');
    setShowFormModal(true);
  };

  const handleSaveDelivery = () => {
    if (!customerName.trim() || !assignedStaff.trim()) {
      window.alert('Please enter both Customer / Party Name and Driver Name.');
      return;
    }
    const safeQty = Math.max(1, Number(quantity) || 1);

    if (editingDelivery) {
      updateDelivery({
        ...editingDelivery,
        customerName: customerName.trim(),
        address: address.trim(),
        assignedStaff: assignedStaff.trim(),
        vehicleNo: vehicleNo.trim(),
        productName,
        quantity: safeQty,
        filledDelivered: status === 'Delivered' ? (editingDelivery.filledDelivered || safeQty) : editingDelivery.filledDelivered,
        status,
        paymentMethod,
        remarks: remarks.trim() || undefined
      });
    } else {
      const matchedCustomer = customers.find(
        c => c.name.toLowerCase() === customerName.trim().toLowerCase()
      );
      addDelivery({
        id: `del-${Date.now()}`,
        deliveryNumber: nextSequentialCode(deliveries.map(d => d.deliveryNumber), n => `DEL-${String(n).padStart(3, '0')}`, 44),
        customerId: matchedCustomer?.id || `cust-walkin-${Date.now()}`,
        customerName: customerName.trim(),
        customerPhone: matchedCustomer?.phone || '9825000000',
        address: address.trim(),
        assignedStaff: assignedStaff.trim(),
        driverPhone: '9825100000',
        vehicleNo: vehicleNo.trim(),
        deliveryDate: todayLocalISO(),
        productName,
        quantity: safeQty,
        status,
        filledDelivered: status === 'Delivered' ? safeQty : 0,
        emptyCollected: 0,
        paymentCollected: 0,
        paymentMethod,
        remarks: remarks.trim() || undefined
      });
    }
    setShowFormModal(false);
    setEditingDelivery(null);
  };

  const handleConfirmDelivery = () => {
    if (!activeDelivery) return;
    completeDelivery(
      activeDelivery.id,
      Math.max(0, Number(emptyCount) || 0),
      Math.max(0, Number(paymentAmount) || 0)
    );
    setActiveDelivery(null);
  };

  const handleDelete = (d: Delivery) => {
    if (confirm(`Delete delivery run ${d.deliveryNumber} (${d.customerName})?`)) {
      deleteDelivery(d.id);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            Delivery Operations &amp; Run Reconciliation
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Vehicle loads, route dispatch, empty cylinder returns, and UPI/Cash collections
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
          <span className="bg-emerald-50 text-emerald-800 px-3 py-2 rounded-xl border border-emerald-200">
            Active Vehicles: 2 (Anjar &amp; Gandhidham)
          </span>
          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] to-[#EA580C] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-3.5 py-2 rounded-xl font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Delivery Run</span>
          </button>
        </div>
      </div>

      {/* Deliveries List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {deliveries.map(d => (
          <div key={d.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
            <div>
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded">
                    {d.deliveryNumber}
                  </span>
                  <h3 className="font-bold text-slate-900 text-sm mt-1">{d.customerName}</h3>
                  <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    <span>{d.address}</span>
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold mr-1 ${
                    d.status === 'Delivered' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}>
                    {d.status}
                  </span>
                  <button
                    onClick={() => setPreviewDelivery(d)}
                    className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                    title="View / Preview Delivery Run"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => openEditModal(d)}
                    className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer"
                    title="Edit Delivery Run"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(d)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Delete Delivery Run"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Delivery Details */}
              <div className="mt-3 p-3 bg-slate-50 rounded-xl space-y-1.5 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Product Dispatched:</span>
                  <strong className="text-slate-900">{d.productName} ({d.quantity} Nos)</strong>
                </div>
                <div className="flex justify-between">
                  <span>Assigned Driver &amp; Vehicle:</span>
                  <strong>{d.assignedStaff} ({d.vehicleNo})</strong>
                </div>
                {d.status === 'Delivered' && (
                  <>
                    <div className="flex justify-between text-emerald-800 font-semibold pt-1 border-t border-slate-200">
                      <span>Empty Cylinders Collected:</span>
                      <span>{d.emptyCollected} Nos</span>
                    </div>
                    <div className="flex justify-between text-emerald-800 font-semibold">
                      <span>Payment Collected:</span>
                      <span>{formatINR(d.paymentCollected)} ({d.paymentMethod})</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {d.status !== 'Delivered' && (
              <button
                onClick={() => {
                  setActiveDelivery(d);
                  setEmptyCount(d.quantity);
                  // Reset stale payment from a previous reconcile session —
                  // otherwise a cancelled ₹5,000 entry is confirmed against
                  // the next delivery.
                  setPaymentAmount(0);
                }}
                className="w-full py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                Reconcile &amp; Confirm Delivery
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Delivery Preview Modal */}
      {previewDelivery && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex justify-between items-center border-b border-amber-400/30">
              <div>
                <p className="text-[10px] text-amber-300 font-bold uppercase">Delivery Run Sheet Preview</p>
                <h3 className="font-black text-base">{previewDelivery.deliveryNumber}</h3>
              </div>
              <button onClick={() => setPreviewDelivery(null)} className="p-1 text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <p className="font-extrabold text-sm text-slate-900">{previewDelivery.customerName}</p>
                <p className="text-slate-600 flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {previewDelivery.address}</p>
              </div>
              <div className="space-y-1.5 p-3 bg-slate-50 rounded-xl border border-slate-200">
                <div className="flex justify-between"><span>Product:</span><strong>{previewDelivery.productName}</strong></div>
                <div className="flex justify-between"><span>Qty Dispatched:</span><strong>{previewDelivery.quantity} Nos</strong></div>
                <div className="flex justify-between"><span>Driver / Staff:</span><strong>{previewDelivery.assignedStaff}</strong></div>
                <div className="flex justify-between"><span>Vehicle No:</span><strong className="font-mono">{previewDelivery.vehicleNo}</strong></div>
                <div className="flex justify-between"><span>Status:</span><strong>{previewDelivery.status}</strong></div>
                <div className="flex justify-between"><span>Payment Method:</span><strong>{previewDelivery.paymentMethod}</strong></div>
                <div className="flex justify-between"><span>Empty Collected:</span><strong>{previewDelivery.emptyCollected} Nos</strong></div>
                <div className="flex justify-between"><span>Payment Collected:</span><strong>{formatINR(previewDelivery.paymentCollected)}</strong></div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button onClick={() => setPreviewDelivery(null)} className="px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">Close</button>
                <button
                  onClick={() => {
                    const target = previewDelivery;
                    setPreviewDelivery(null);
                    openEditModal(target);
                  }}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  Edit Run
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Delivery Modal */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingDelivery ? `Edit Delivery (${editingDelivery.deliveryNumber})` : 'Assign New Delivery Run'}
              </h3>
              <button onClick={() => setShowFormModal(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer / Party Name:</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Delivery Address:</label>
                <input
                  type="text"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Driver Name:</label>
                  <input
                    type="text"
                    value={assignedStaff}
                    onChange={e => setAssignedStaff(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Vehicle No:</label>
                  <input
                    type="text"
                    value={vehicleNo}
                    onChange={e => setVehicleNo(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-mono outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Product:</label>
                  <select
                    value={productName}
                    onChange={e => setProductName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none"
                  >
                    {products.filter(p => p.category === 'LPG Cylinder').map(p => (
                      <option key={p.id} value={p.name}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantity (Nos):</label>
                  <input
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={e => setQuantity(Math.max(1, Number(e.target.value)))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status:</label>
                  <select
                    value={status}
                    onChange={e => setStatus(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none"
                  >
                    <option value="Pending">Pending</option>
                    <option value="Out for Delivery">Out for Delivery</option>
                    <option value="Delivered">Delivered</option>
                    <option value="Returned">Returned</option>
                    <option value="Failed">Failed</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Mode:</label>
                  <select
                    value={paymentMethod}
                    onChange={e => setPaymentMethod(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Credit">Credit</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Remarks / Notes:</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={e => setRemarks(e.target.value)}
                  placeholder="Optional driver instructions"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button onClick={() => setShowFormModal(false)} className="px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button onClick={handleSaveDelivery} className="px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer">
                {editingDelivery ? 'Update Run' : 'Assign Delivery'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {activeDelivery && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">
              Confirm Delivery: {activeDelivery.customerName}
            </h3>
            <p className="text-xs text-slate-500">
              Reconcile empty cylinders collected and payment received by driver.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Empty Cylinders Collected Back (Nos):
                </label>
                <input
                  type="number"
                  min="0"
                  value={emptyCount}
                  onChange={(e) => setEmptyCount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Payment Collected (₹):
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => { setActiveDelivery(null); setPaymentAmount(0); }}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelivery}
                className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-md cursor-pointer"
              >
                Confirm &amp; Record Return
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
