import { nextSequentialCode } from '../utils/numbering';
import React, { useState } from 'react';
import {
  Plus,
  Eye,
  Pencil,
  Trash2,
  X
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Product, InventoryMovement } from '../types';
import { showToast, confirmDialog } from '../utils/toast';

export const InventoryView: React.FC = () => {
  const { products, customers, movements, adjustStock, addProduct, updateProductWithStock, deleteProduct, deleteMovement, addMovement, updateMovement } = useLPGStore();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);
  const [previewMovement, setPreviewMovement] = useState<InventoryMovement | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Adjustment form state — explicit choice: which bottle type, add or remove, how many
  const [auditBottle, setAuditBottle] = useState<InventoryMovement['statusType']>('Filled');
  const [auditOperation, setAuditOperation] = useState<'add' | 'remove'>('add');
  const [auditQty, setAuditQty] = useState<number>(1);
  const [remarks, setRemarks] = useState<string>('Physical stock audit reconciliation');

  // Movement ledger filter + edit/new-entry form state
  const [movementFilter, setMovementFilter] = useState<'All' | InventoryMovement['statusType']>('All');
  const [editingMovement, setEditingMovement] = useState<InventoryMovement | null>(null);
  const [mvType, setMvType] = useState<InventoryMovement['type']>('Empty Return');
  const [mvBottle, setMvBottle] = useState<InventoryMovement['statusType']>('Empty');
  const [mvQty, setMvQty] = useState<number>(1);
  const [mvOperation, setMvOperation] = useState<'add' | 'remove'>('add');
  const [mvFrom, setMvFrom] = useState<string>('Customer');
  const [mvTo, setMvTo] = useState<string>('Karmdhara Main Godown');
  const [mvRemarks, setMvRemarks] = useState<string>('');

  const [showMovementForm, setShowMovementForm] = useState(false);
  const [neProductId, setNeProductId] = useState<string>('');
  const [neType, setNeType] = useState<InventoryMovement['type']>('Purchase Receipt');
  const [neBottle, setNeBottle] = useState<InventoryMovement['statusType']>('Filled');
  const [neQty, setNeQty] = useState<number>(1);
  const [neOperation, setNeOperation] = useState<'add' | 'remove'>('add');
  const [neFrom, setNeFrom] = useState<string>('Plant / Supplier');
  const [neTo, setNeTo] = useState<string>('Karmdhara Main Godown');
  const [neRemarks, setNeRemarks] = useState<string>('');
  const [neRef, setNeRef] = useState<string>('');

  // Product Add/Edit form state
  const [prodName, setProdName] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCategory, setProdCategory] = useState<Product['category']>('LPG Cylinder');
  const [prodHsn, setProdHsn] = useState('27111900');
  const [prodGst, setProdGst] = useState(18);
  const [prodPrice, setProdPrice] = useState(1780);
  const [prodUnit, setProdUnit] = useState('Cyl');
  const [prodMinAlert, setProdMinAlert] = useState(20);
  const [prodStockFilled, setProdStockFilled] = useState(0);
  const [prodStockEmpty, setProdStockEmpty] = useState(0);

  const openCreateProductModal = () => {
    setEditingProduct(null);
    setProdName('');
    setProdSku(nextSequentialCode(products.map(p => p.sku), n => `GOGAS-${n}`, 9));
    setProdCategory('LPG Cylinder');
    setProdHsn('27111900');
    setProdGst(18);
    setProdPrice(1780);
    setProdUnit('Cyl');
    setProdMinAlert(20);
    setProdStockFilled(0);
    setProdStockEmpty(0);
    setShowProductForm(true);
  };

  const openEditProductModal = (p: Product) => {
    setEditingProduct(p);
    setProdName(p.name);
    setProdSku(p.sku);
    setProdCategory(p.category);
    setProdHsn(p.hsnCode);
    setProdGst(p.gstRate);
    setProdPrice(p.sellingPrice);
    setProdUnit(p.unit);
    setProdMinAlert(p.minStockAlert);
    setProdStockFilled(p.stockFilled);
    setProdStockEmpty(p.stockEmpty);
    setShowProductForm(true);
  };

  const handleSaveProduct = () => {
    if (!prodName.trim()) return;
    const openFilled = Math.max(0, Number(prodStockFilled) || 0);
    const openEmpty = Math.max(0, Number(prodStockEmpty) || 0);
    if (editingProduct) {
      const filledDelta = openFilled - (Number(editingProduct.stockFilled) || 0);
      const emptyDelta = openEmpty - (Number(editingProduct.stockEmpty) || 0);
      const nextTrack = prodCategory === 'LPG Cylinder' || prodCategory === 'Accessory';
      updateProductWithStock(
        {
          ...editingProduct,
          name: prodName.trim(),
          sku: prodSku,
          category: prodCategory,
          hsnCode: prodHsn,
          gstRate: Number(prodGst) || 0,
          sellingPrice: Number(prodPrice) || 0,
          trackInventory: nextTrack,
          unit: prodUnit,
          minStockAlert: Number(prodMinAlert) || 0
        },
        filledDelta,
        emptyDelta,
        0,
        'Stock corrected from product edit'
      );
    } else {
      addProduct({
        id: `prod-${Date.now()}`,
        name: prodName,
        sku: prodSku || `SKU-${Date.now()}`,
        category: prodCategory,
        hsnCode: prodHsn,
        gstRate: Number(prodGst),
        sellingPrice: Number(prodPrice),
        isTaxInclusive: false,
        trackInventory: prodCategory === 'LPG Cylinder' || prodCategory === 'Accessory',
        stockFilled: openFilled,
        stockEmpty: openEmpty,
        stockDamaged: 0,
        stockInTransit: 0,
        minStockAlert: Number(prodMinAlert),
        unit: prodUnit,
        isActive: true
      });
    }
    setShowProductForm(false);
    setEditingProduct(null);
  };

  const handleDeleteProduct = async (p: Product) => {
    if (await confirmDialog(`Delete product "${p.name}" (${p.sku})?`)) {
      deleteProduct(p.id);
    }
  };

  const handleApplyAdjustment = () => {
    if (!selectedProduct) return;
    const qty = Math.abs(Number(auditQty) || 0);
    if (!qty) {
      showToast('Please enter a quantity greater than 0.');
      return;
    }
    const signed = auditOperation === 'add' ? qty : -qty;
    adjustStock(
      selectedProduct.id,
      auditBottle === 'Filled' ? signed : 0,
      auditBottle === 'Empty' ? signed : 0,
      auditBottle === 'Damaged' ? signed : 0,
      remarks
    );
    setSelectedProduct(null);
  };

  const openEditMovement = (m: InventoryMovement) => {
    setEditingMovement(m);
    setMvType(m.type);
    setMvBottle(m.statusType);
    setMvQty(m.quantity);
    setMvOperation(typeof m.stockDelta === 'number' && m.stockDelta < 0 ? 'remove' : 'add');
    setMvFrom(m.fromLocation);
    setMvTo(m.toLocation);
    setMvRemarks(m.remarks || '');
    setPreviewMovement(null);
  };

  const handleSaveMovementEdit = () => {
    if (!editingMovement) return;
    const qty = Math.abs(Number(mvQty) || 0);
    if (!qty) {
      showToast('Quantity must be greater than 0.');
      return;
    }
    updateMovement({
      ...editingMovement,
      type: mvType,
      statusType: mvBottle,
      quantity: qty,
      stockDelta: mvType === 'Adjustment' ? (mvOperation === 'remove' ? -qty : qty) : undefined,
      fromLocation: mvFrom.trim() || editingMovement.fromLocation,
      toLocation: mvTo.trim() || editingMovement.toLocation,
      remarks: mvRemarks.trim() || editingMovement.remarks
    });
    setEditingMovement(null);
  };

  const applyNeTypeDefaults = (t: InventoryMovement['type']) => {
    setNeType(t);
    if (t === 'Purchase Receipt') { setNeBottle('Filled'); setNeFrom('Plant / Supplier'); setNeTo('Karmdhara Main Godown'); }
    if (t === 'Empty Return') { setNeBottle('Empty'); setNeFrom('Customer'); setNeTo('Karmdhara Main Godown'); }
    if (t === 'Sales Dispatch') { setNeBottle('Filled'); setNeFrom('Karmdhara Main Godown'); setNeTo('Customer'); }
    if (t === 'Defective Tagged') { setNeBottle('Damaged'); setNeFrom('Karmdhara Main Godown'); setNeTo('Plant Test Area'); }
    if (t === 'Adjustment') { setNeFrom('Godown Stock'); setNeTo('Godown Stock'); }
    if (t === 'Refill Sent') { setNeBottle('In-Transit'); setNeFrom('Karmdhara Main Godown'); setNeTo('Plant / Refill Station'); }
  };

  const openNewMovementForm = () => {
    setNeProductId(products.find(p => p.trackInventory)?.id || products[0]?.id || '');
    setNeQty(1);
    setNeOperation('add');
    setNeRemarks('');
    setNeRef('');
    applyNeTypeDefaults('Purchase Receipt');
    setShowMovementForm(true);
  };

  const handleSaveNewMovement = () => {
    const prod = products.find(p => p.id === neProductId);
    if (!prod) {
      showToast('Please select a product first.');
      return;
    }
    const qty = Math.abs(Number(neQty) || 0);
    if (!qty) {
      showToast('Quantity must be greater than 0.');
      return;
    }
    addMovement({
      id: `mov-${Date.now()}`,
      date: new Date().toISOString().replace('T', ' ').substring(0, 16),
      productId: prod.id,
      productName: prod.name,
      type: neType,
      quantity: qty,
      // Adjustment entries carry their explicit signed delta (add/remove);
      // other types derive direction from the movement type in the store.
      stockDelta: neType === 'Adjustment' ? (neOperation === 'add' ? qty : -qty) : undefined,
      statusType: neBottle,
      fromLocation: neFrom.trim() || 'Godown Stock',
      toLocation: neTo.trim() || 'Godown Stock',
      referenceNo: neRef.trim() || undefined,
      performedBy: 'Godown Manager',
      remarks: neRemarks.trim() || `${neType} · ${qty} Nos ${neBottle}`
    });
    setShowMovementForm(false);
  };

  const filteredMovements = movementFilter === 'All'
    ? movements
    : movements.filter(m => m.statusType === movementFilter);

  const bottleBadgeClass = (st: InventoryMovement['statusType']) =>
    st === 'Filled' ? 'bg-emerald-100 text-emerald-800' :
    st === 'Empty' ? 'bg-amber-100 text-amber-800' :
    st === 'In-Transit' ? 'bg-blue-100 text-blue-800' : 'bg-rose-100 text-rose-800';

  const totalFilled = products.reduce((a, p) => a + (Number(p.stockFilled) || 0), 0);
  const totalEmpty = products.reduce((a, p) => a + (Number(p.stockEmpty) || 0), 0);
  const totalDamaged = products.reduce((a, p) => a + (Number(p.stockDamaged) || 0), 0);
  const totalInTransit = products.reduce((a, p) => a + (Number(p.stockInTransit) || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            LPG Cylinder Stock &amp; Godown Management
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Strict separation of Filled, Empty, In-Transit, and Defective cylinders at Karmdhara Godown
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 font-semibold bg-slate-100 px-3 py-2 rounded-xl border">
            Karmdhara Main Godown
          </span>
          <button
            onClick={openCreateProductModal}
            className="flex items-center gap-1.5 bg-gradient-to-r from-[#DC2626] to-[#EA580C] hover:from-[#B91C1C] hover:to-[#EA580C] text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Cylinder / SKU</span>
          </button>
        </div>
      </div>

      {/* 4 Stock Status Top Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Total Filled Ready</p>
          <p className="text-2xl font-black text-emerald-800 mt-1">{totalFilled} Nos</p>
          <p className="text-[11px] text-emerald-600 mt-1">Available for immediate sale</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Empty Cylinders</p>
          <p className="text-2xl font-black text-amber-800 mt-1">{totalEmpty} Nos</p>
          <p className="text-[11px] text-amber-600 mt-1">Collected from customers</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">In-Transit on Trucks</p>
          <p className="text-2xl font-black text-blue-800 mt-1">{totalInTransit} Nos</p>
          <p className="text-[11px] text-blue-600 mt-1">Dispatched with delivery staff</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold uppercase text-slate-400">Damaged / Defective</p>
          <p className="text-2xl font-black text-rose-800 mt-1">{totalDamaged} Nos</p>
          <p className="text-[11px] text-rose-600 mt-1">Segregated for plant test</p>
        </div>
      </div>

      {/* Products & Cylinder Catalog Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {products.map(p => (
          <div key={p.id} className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4 hover:border-amber-400 transition-all">
            <div>
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="text-[10px] uppercase font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200">
                    {p.category}
                  </span>
                  <h3 className="font-extrabold text-slate-900 text-sm mt-1.5">{p.name}</h3>
                  <p className="text-[11px] text-slate-500 font-mono">SKU: {p.sku} | HSN: {p.hsnCode}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-black text-blue-900">₹{Number(p.sellingPrice ?? 0).toFixed(2)}</p>
                  <p className="text-[10px] text-slate-500">GST: {p.gstRate}%</p>
                </div>
              </div>

              {p.trackInventory ? (
                <div className="grid grid-cols-3 gap-2 mt-4 text-center text-xs">
                  <div className="bg-emerald-50/70 p-2 rounded-xl border border-emerald-200">
                    <p className="text-[10px] uppercase font-bold text-emerald-800">Filled</p>
                    <p className="text-lg font-black text-emerald-900">{p.stockFilled}</p>
                  </div>
                  <div className="bg-amber-50/70 p-2 rounded-xl border border-amber-200">
                    <p className="text-[10px] uppercase font-bold text-amber-800">Empty</p>
                    <p className="text-lg font-black text-amber-900">{p.stockEmpty}</p>
                  </div>
                  <div className="bg-blue-50/70 p-2 rounded-xl border border-blue-200">
                    <p className="text-[10px] uppercase font-bold text-blue-800">Transit</p>
                    <p className="text-lg font-black text-blue-900">{p.stockInTransit}</p>
                  </div>
                </div>
              ) : (
                <div className="mt-4 p-3 bg-slate-50 rounded-xl text-center text-xs text-slate-500 font-medium">
                  Service / Package (No cylinder stock tracking)
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewProduct(p)}
                  className="inline-flex items-center justify-center h-9 w-9 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                  title="View / Preview Product Specs"
                >
                  <Eye className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditProductModal(p)}
                  className="inline-flex items-center justify-center h-9 w-9 rounded-xl text-amber-700 hover:bg-amber-50 cursor-pointer"
                  title="Edit Product / Rate / Stock"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteProduct(p)}
                  className="inline-flex items-center justify-center h-9 w-9 rounded-xl text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Delete Product"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {p.trackInventory && (
                <button
                  type="button"
                  onClick={() => {
                    // Fresh audit defaults per product — a cancelled audit must
                    // not leak its numbers onto the next SKU.
                    setAuditBottle('Filled');
                    setAuditOperation('add');
                    setAuditQty(1);
                    setRemarks('Physical stock audit reconciliation');
                    setSelectedProduct(p);
                  }}
                  className="min-h-9 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Stock Audit
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Cylinders with Customers (Live Synced from Customer Entries & Billing) */}
      {(() => {
        const custRows = customers
          .map(c => {
            const h19 = Number(c.cylinderHolding?.commercial19kg) || 0;
            const h14 = Number(c.cylinderHolding?.domestic14kg) || 0;
            const h47 = Number(c.cylinderHolding?.commercial47kg) || 0;
            const held = h19 + h14 + h47;
            const went = Number(c.cylinderHolding?.wentTotal) || held;
            const emptyCust = Number(c.cylinderHolding?.emptyWithCustomer) || 0;
            return { c, h19, h14, h47, held, went, emptyCust };
          })
          .filter(r => r.held > 0 || r.went > 0 || r.emptyCust > 0);
        const sumHeld = custRows.reduce((s, r) => s + r.held, 0);
        const sumWent = custRows.reduce((s, r) => s + r.went, 0);
        const sumEmptyCust = custRows.reduce((s, r) => s + r.emptyCust, 0);

        return (
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3 border-b pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900">Cylinders with Customers (Live Stock Sync)</h3>
                <p className="text-xs text-slate-500">Every cylinder entry filled in Customers or billed on Invoices appears here and in the movement ledger</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">Went: {sumWent} Nos</span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-900 border border-blue-200">Held by Customers: {sumHeld} Nos</span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">Empty at Customers: {sumEmptyCust} Nos</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                    <th className="pb-2">Customer / Firm</th>
                    <th className="pb-2 text-center">Cylinders Went</th>
                    <th className="pb-2 text-center">19kg</th>
                    <th className="pb-2 text-center">14.2kg</th>
                    <th className="pb-2 text-center">47.5kg</th>
                    <th className="pb-2 text-center">Customer Has (Held)</th>
                    <th className="pb-2 text-center">Empty with Customer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {custRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-5 text-center text-slate-400">
                        No customer cylinder entries yet. Update cylinders inside Customers &rarr; Preview/Edit Customer to sync here.
                      </td>
                    </tr>
                  ) : (
                    custRows.map(r => (
                      <tr key={r.c.id} className="hover:bg-slate-50">
                        <td className="py-2.5 font-bold text-slate-900">
                          {r.c.name}
                          <span className="block text-[10px] font-normal text-slate-500">{r.c.phone}</span>
                        </td>
                        <td className="py-2.5 text-center font-bold text-slate-700">{r.went}</td>
                        <td className="py-2.5 text-center text-slate-700">{r.h19}</td>
                        <td className="py-2.5 text-center text-slate-700">{r.h14}</td>
                        <td className="py-2.5 text-center text-slate-700">{r.h47}</td>
                        <td className="py-2.5 text-center font-black text-blue-900">{r.held} Nos</td>
                        <td className="py-2.5 text-center font-black text-amber-700">{r.emptyCust} Nos</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Stock Movement Ledger Table */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3 border-b pb-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Stock Movement Audit Ledger</h3>
            <p className="text-xs text-slate-500">Every sales dispatch, purchase receipt, and empty return recorded transactionally</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-mono bg-slate-100 px-2.5 py-1 rounded-lg">
              {movements.length} Total Logs
            </span>
            <button
              type="button"
              onClick={openNewMovementForm}
              className="inline-flex items-center gap-1.5 min-h-9 px-3.5 py-2 bg-gradient-to-r from-[#DC2626] to-[#EA580C] hover:from-[#B91C1C] hover:to-[#EA580C] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" /> New Stock Entry
            </button>
          </div>
        </div>

        {/* Bottle-type filter: quickly see only Filled or only Empty movements */}
        <div className="flex flex-wrap items-center gap-2">
          {(['All', 'Filled', 'Empty', 'In-Transit', 'Damaged'] as const).map(f => {
            const count = f === 'All' ? movements.length : movements.filter(m => m.statusType === f).length;
            const active = movementFilter === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setMovementFilter(f)}
                className={`min-h-8 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                  active
                    ? f === 'Filled' ? 'bg-emerald-600 text-white border-emerald-600'
                      : f === 'Empty' ? 'bg-amber-500 text-white border-amber-500'
                      : f === 'Damaged' ? 'bg-rose-600 text-white border-rose-600'
                      : f === 'In-Transit' ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-[#061A48] text-white border-[#061A48]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f === 'All' ? 'All Bottles' : `${f} Bottles`}
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>{count}</span>
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="pb-2">Date &amp; Time</th>
                <th className="pb-2">Movement Type</th>
                <th className="pb-2">Product Name</th>
                <th className="pb-2 text-center">Qty</th>
                <th className="pb-2">Status Type</th>
                <th className="pb-2">From &rarr; To Location</th>
                <th className="pb-2">Reference</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredMovements.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {movementFilter === 'All' ? 'No stock movements recorded yet.' : `No ${movementFilter} bottle movements yet.`}
                  </td>
                </tr>
              ) : filteredMovements.map(m => (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono text-slate-600 whitespace-nowrap">{m.date}</td>
                  <td className="py-2.5 font-semibold text-slate-900 whitespace-nowrap">{m.type}</td>
                  <td className="py-2.5 text-slate-800">{m.productName}</td>
                  <td className="py-2.5 text-center font-bold text-slate-900 whitespace-nowrap">{m.quantity} Nos</td>
                  <td className="py-2.5 whitespace-nowrap">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${bottleBadgeClass(m.statusType)}`}>
                      {m.statusType === 'Filled' ? '● Filled' : m.statusType === 'Empty' ? '○ Empty' : m.statusType}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-600">{m.fromLocation} &rarr; {m.toLocation}</td>
                  <td className="py-2.5 font-mono text-blue-900 whitespace-nowrap">{m.referenceNo || '-'}</td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewMovement(m)}
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-blue-50 border border-transparent hover:border-blue-200 cursor-pointer"
                        title="Preview Movement Log"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditMovement(m)}
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-amber-700 hover:bg-amber-50 border border-transparent hover:border-amber-200 cursor-pointer"
                        title="Edit Movement (qty / bottle type / type)"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await confirmDialog(`Delete stock movement log (${m.productName})? Stock will be reversed accordingly.`)) {
                            deleteMovement(m.id);
                          }
                        }}
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                        title="Delete Movement Log"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Preview Modal */}
      {previewProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl text-xs">
            <div className="bg-[#061A48] text-white px-5 py-4 flex justify-between items-center border-b border-amber-400/30">
              <div>
                <p className="text-[10px] text-amber-300 font-bold uppercase">{previewProduct.category}</p>
                <h3 className="font-black text-base">{previewProduct.name}</h3>
              </div>
              <button onClick={() => setPreviewProduct(null)} className="p-1 text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex justify-between"><span>SKU Code:</span><strong className="font-mono">{previewProduct.sku}</strong></div>
                <div className="flex justify-between"><span>HSN Code:</span><strong className="font-mono">{previewProduct.hsnCode}</strong></div>
                <div className="flex justify-between"><span>Selling Rate:</span><strong className="text-blue-900">₹{Number(previewProduct.sellingPrice ?? 0).toFixed(2)} / {previewProduct.unit}</strong></div>
                <div className="flex justify-between"><span>GST Tax Rate:</span><strong>{previewProduct.gstRate}%</strong></div>
                <div className="flex justify-between"><span>Min Stock Alert:</span><strong>{previewProduct.minStockAlert} {previewProduct.unit}</strong></div>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="p-2 bg-emerald-50 rounded-xl border border-emerald-200"><p className="text-[9px] font-bold">FILLED</p><p className="font-black text-sm">{previewProduct.stockFilled}</p></div>
                <div className="p-2 bg-amber-50 rounded-xl border border-amber-200"><p className="text-[9px] font-bold">EMPTY</p><p className="font-black text-sm">{previewProduct.stockEmpty}</p></div>
                <div className="p-2 bg-blue-50 rounded-xl border border-blue-200"><p className="text-[9px] font-bold">TRANSIT</p><p className="font-black text-sm">{previewProduct.stockInTransit}</p></div>
                <div className="p-2 bg-rose-50 rounded-xl border border-rose-200"><p className="text-[9px] font-bold">DAMAGED</p><p className="font-black text-sm">{previewProduct.stockDamaged}</p></div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button onClick={() => setPreviewProduct(null)} className="px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">Close</button>
                <button
                  onClick={() => {
                    const target = previewProduct;
                    setPreviewProduct(null);
                    openEditProductModal(target);
                  }}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold cursor-pointer"
                >
                  Edit Product
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Movement Preview Modal */}
      {previewMovement && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) setPreviewMovement(null); }}
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm text-slate-900">Stock Movement Voucher Preview</h3>
              <button type="button" onClick={() => setPreviewMovement(null)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {/* Bottle type — the key fact of this voucher, shown big */}
            <div className={`rounded-xl border p-3 flex items-center justify-between ${previewMovement.statusType === 'Filled' ? 'bg-emerald-50 border-emerald-300' : previewMovement.statusType === 'Empty' ? 'bg-amber-50 border-amber-300' : previewMovement.statusType === 'In-Transit' ? 'bg-blue-50 border-blue-300' : 'bg-rose-50 border-rose-300'}`}>
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-500">Bottle Type</p>
                <p className={`text-base font-black ${previewMovement.statusType === 'Filled' ? 'text-emerald-800' : previewMovement.statusType === 'Empty' ? 'text-amber-800' : previewMovement.statusType === 'In-Transit' ? 'text-blue-800' : 'text-rose-800'}`}>
                  {previewMovement.statusType === 'Filled' ? '● FILLED Bottle' : previewMovement.statusType === 'Empty' ? '○ EMPTY Bottle' : `${previewMovement.statusType} Bottle`}
                </p>
              </div>
              <span className={`px-2.5 py-1 rounded-lg text-sm font-black ${bottleBadgeClass(previewMovement.statusType)}`}>{previewMovement.quantity} Nos</span>
            </div>
            <div className="space-y-1.5 p-3 bg-slate-50 rounded-xl border">
              <div className="flex justify-between"><span>Product:</span><strong>{previewMovement.productName}</strong></div>
              <div className="flex justify-between"><span>Movement Type:</span><strong>{previewMovement.type}</strong></div>
              <div className="flex justify-between"><span>Date &amp; Time:</span><strong className="font-mono">{previewMovement.date}</strong></div>
              <div className="flex justify-between"><span>From:</span><strong>{previewMovement.fromLocation}</strong></div>
              <div className="flex justify-between"><span>To:</span><strong>{previewMovement.toLocation}</strong></div>
              <div className="flex justify-between"><span>Reference:</span><strong className="font-mono">{previewMovement.referenceNo || '-'}</strong></div>
              <div className="flex justify-between"><span>Handled By:</span><strong>{previewMovement.performedBy}</strong></div>
              <div className="pt-1 border-t"><span>Remarks:</span> <span className="text-slate-700">{previewMovement.remarks}</span></div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPreviewMovement(null)} className="min-h-9 px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">Close</button>
              <button
                type="button"
                onClick={() => openEditMovement(previewMovement)}
                className="inline-flex items-center gap-1.5 min-h-9 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Entry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Movement Modal — bottle type (Filled/Empty) + qty with stock reconciliation */}
      {editingMovement && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) setEditingMovement(null); }}
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-base text-slate-900">Edit Stock Entry</h3>
              <button type="button" onClick={() => setEditingMovement(null)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[11px] text-slate-500">
              {editingMovement.productName} · {editingMovement.date}. Changing quantity or bottle type automatically corrects godown stock.
            </p>
            {editingMovement.referenceNo && /^MAE\//i.test(editingMovement.referenceNo) && (
              <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Note: this entry came from invoice {editingMovement.referenceNo}. Editing it corrects godown stock &amp; this ledger row — the printed invoice itself is unchanged (edit it from Invoices if needed).
              </p>
            )}
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Bottle is: *</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['Filled', 'Empty', 'In-Transit', 'Damaged'] as const).map(b => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setMvBottle(b)}
                      className={`min-h-9 px-1 py-2 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${
                        mvBottle === b
                          ? b === 'Filled' ? 'bg-emerald-600 text-white border-emerald-600'
                            : b === 'Empty' ? 'bg-amber-500 text-white border-amber-500'
                            : b === 'In-Transit' ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {b === 'Filled' ? '● Filled' : b === 'Empty' ? '○ Empty' : b}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Movement Type:</label>
                  <select value={mvType} onChange={e => setMvType(e.target.value as InventoryMovement['type'])} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold outline-none">
                    <option value="Purchase Receipt">Purchase Receipt</option>
                    <option value="Sales Dispatch">Sales Dispatch</option>
                    <option value="Empty Return">Empty Return</option>
                    <option value="Refill Sent">Refill Sent</option>
                    <option value="Defective Tagged">Defective Tagged</option>
                    <option value="Adjustment">Adjustment</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantity (Nos): *</label>
                  <input type="number" min="1" value={mvQty} onChange={e => setMvQty(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold outline-none" />
                </div>
              </div>
              {mvType === 'Adjustment' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMvOperation('add')}
                    className={`min-h-9 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${mvOperation === 'add' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-300'}`}
                  >
                    + ADD bottles
                  </button>
                  <button
                    type="button"
                    onClick={() => setMvOperation('remove')}
                    className={`min-h-9 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${mvOperation === 'remove' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-600 border-slate-300'}`}
                  >
                    − REMOVE bottles
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">From Location:</label>
                  <input type="text" value={mvFrom} onChange={e => setMvFrom(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 outline-none" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">To Location:</label>
                  <input type="text" value={mvTo} onChange={e => setMvTo(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 outline-none" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Remarks:</label>
                <input type="text" value={mvRemarks} onChange={e => setMvRemarks(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 outline-none" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setEditingMovement(null)} className="min-h-9 px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">Cancel</button>
              <button type="button" onClick={handleSaveMovementEdit} className="min-h-9 px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer">Save Entry</button>
            </div>
          </div>
        </div>
      )}

      {/* New Stock Entry Modal — asks bottle type (Filled/Empty) + movement type first */}
      {showMovementForm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) setShowMovementForm(false); }}
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-base text-slate-900">New Stock Entry</h3>
              <button type="button" onClick={() => setShowMovementForm(false)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Product / Cylinder: *</label>
                <select value={neProductId} onChange={e => setNeProductId(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold outline-none">
                  {products.filter(p => p.trackInventory).map(p => (
                    <option key={p.id} value={p.id}>{p.name} (●{p.stockFilled} filled · ○{p.stockEmpty} empty)</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Movement Type: *</label>
                <select value={neType} onChange={e => applyNeTypeDefaults(e.target.value as InventoryMovement['type'])} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-semibold outline-none">
                  <option value="Purchase Receipt">Purchase Receipt (filled stock received)</option>
                  <option value="Empty Return">Empty Return (empty collected from customer)</option>
                  <option value="Sales Dispatch">Sales Dispatch (filled sent to customer)</option>
                  <option value="Refill Sent">Refill Sent (to plant)</option>
                  <option value="Defective Tagged">Defective Tagged (damaged/leaking)</option>
                  <option value="Adjustment">Adjustment (physical audit correction)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">These bottles are: *</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['Filled', 'Empty', 'In-Transit', 'Damaged'] as const).map(b => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setNeBottle(b)}
                      className={`min-h-9 px-1 py-2 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${
                        neBottle === b
                          ? b === 'Filled' ? 'bg-emerald-600 text-white border-emerald-600'
                            : b === 'Empty' ? 'bg-amber-500 text-white border-amber-500'
                            : b === 'In-Transit' ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {b === 'Filled' ? '● Filled' : b === 'Empty' ? '○ Empty' : b}
                    </button>
                  ))}
                </div>
              </div>
              {neType === 'Adjustment' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Stock operation:</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => setNeOperation('add')} className={`min-h-9 py-2 rounded-xl text-[11px] font-black border cursor-pointer ${neOperation === 'add' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>＋ ADD to stock</button>
                    <button type="button" onClick={() => setNeOperation('remove')} className={`min-h-9 py-2 rounded-xl text-[11px] font-black border cursor-pointer ${neOperation === 'remove' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>− REMOVE from stock</button>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantity (Nos): *</label>
                  <input type="number" min="1" value={neQty} onChange={e => setNeQty(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold outline-none" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reference (optional):</label>
                  <input type="text" value={neRef} onChange={e => setNeRef(e.target.value)} placeholder="e.g. MAE/2026-27/00029" className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono outline-none" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">From:</label>
                  <input type="text" value={neFrom} onChange={e => setNeFrom(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 outline-none" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">To:</label>
                  <input type="text" value={neTo} onChange={e => setNeTo(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 outline-none" />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Remarks:</label>
                <input type="text" value={neRemarks} onChange={e => setNeRemarks(e.target.value)} placeholder="Optional note for the ledger" className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 outline-none" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setShowMovementForm(false)} className="min-h-9 px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">Cancel</button>
              <button type="button" onClick={handleSaveNewMovement} className="min-h-9 px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer">Save Stock Entry</button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {showProductForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-base text-slate-900">
                {editingProduct ? `Edit Product (${editingProduct.sku})` : 'Add New LPG Product / SKU'}
              </h3>
              <button onClick={() => setShowProductForm(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Product / Cylinder Name:</label>
                <input type="text" value={prodName} onChange={e => setProdName(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">SKU Code:</label>
                  <input type="text" value={prodSku} onChange={e => setProdSku(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-mono outline-none" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category:</label>
                  <select value={prodCategory} onChange={e => setProdCategory(e.target.value as any)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none">
                    <option value="LPG Cylinder">LPG Cylinder</option>
                    <option value="New Connection">New Connection</option>
                    <option value="Accessory">Accessory</option>
                    <option value="Service">Service</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Rate (₹):</label>
                  <input type="number" step="0.01" value={prodPrice} onChange={e => setProdPrice(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold outline-none" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GST %:</label>
                  <select value={prodGst} onChange={e => setProdGst(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold outline-none">
                    <option value={5}>5%</option>
                    <option value={18}>18%</option>
                    <option value={0}>0%</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">HSN Code:</label>
                  <input type="text" value={prodHsn} onChange={e => setProdHsn(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-mono outline-none" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Unit:</label>
                  <input type="text" value={prodUnit} onChange={e => setProdUnit(e.target.value)} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 outline-none" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Min Stock Alert:</label>
                  <input type="number" value={prodMinAlert} onChange={e => setProdMinAlert(Number(e.target.value))} className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 outline-none" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5">
                  <label className="block font-bold text-emerald-800 mb-1">● Filled bottles (Nos):</label>
                  <input type="number" min="0" value={prodStockFilled} onChange={e => setProdStockFilled(Math.max(0, Number(e.target.value) || 0))} className="w-full bg-white border border-emerald-300 rounded-xl p-2 font-bold text-emerald-900 outline-none" />
                  <p className="text-[10px] text-emerald-700 mt-1">{editingProduct ? 'Current filled stock — change is recorded in the ledger.' : 'Opening filled stock for this product.'}</p>
                </div>
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5">
                  <label className="block font-bold text-amber-800 mb-1">○ Empty bottles (Nos):</label>
                  <input type="number" min="0" value={prodStockEmpty} onChange={e => setProdStockEmpty(Math.max(0, Number(e.target.value) || 0))} className="w-full bg-white border border-amber-300 rounded-xl p-2 font-bold text-amber-900 outline-none" />
                  <p className="text-[10px] text-amber-700 mt-1">{editingProduct ? 'Current empty stock — change is recorded in the ledger.' : 'Opening empty stock for this product.'}</p>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button onClick={() => setShowProductForm(false)} className="px-4 py-2 border rounded-xl font-semibold text-slate-600 cursor-pointer">Cancel</button>
              <button onClick={handleSaveProduct} className="px-4 py-2 bg-[#061A48] hover:bg-blue-900 text-white rounded-xl font-bold cursor-pointer">
                {editingProduct ? 'Update Product' : 'Save Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal — first ask: is the bottle Filled or Empty? */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedProduct(null); }}
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex justify-between items-center">
              <h3 className="font-extrabold text-base text-slate-900">Stock Audit: {selectedProduct.name}</h3>
              <button type="button" onClick={() => setSelectedProduct(null)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2"><p className="text-[9px] font-bold text-emerald-800 uppercase">Filled now</p><p className="font-black text-emerald-900">{selectedProduct.stockFilled}</p></div>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-2"><p className="text-[9px] font-bold text-amber-800 uppercase">Empty now</p><p className="font-black text-amber-900">{selectedProduct.stockEmpty}</p></div>
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2"><p className="text-[9px] font-bold text-rose-800 uppercase">Damaged</p><p className="font-black text-rose-900">{selectedProduct.stockDamaged}</p></div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">1. These bottles are: *</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Filled', 'Empty', 'Damaged'] as const).map(b => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setAuditBottle(b)}
                      className={`min-h-10 py-2 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${
                        auditBottle === b
                          ? b === 'Filled' ? 'bg-emerald-600 text-white border-emerald-600'
                            : b === 'Empty' ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {b === 'Filled' ? '● Filled' : b === 'Empty' ? '○ Empty' : 'Damaged'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">2. Operation:</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => setAuditOperation('add')} className={`min-h-10 py-2 rounded-xl text-[11px] font-black border cursor-pointer ${auditOperation === 'add' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>＋ ADD bottles</button>
                  <button type="button" onClick={() => setAuditOperation('remove')} className={`min-h-10 py-2 rounded-xl text-[11px] font-black border cursor-pointer ${auditOperation === 'remove' ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}>− REMOVE bottles</button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">3. Quantity (Nos): *</label>
                <input
                  type="number" min="1"
                  value={auditQty}
                  onChange={e => setAuditQty(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900 outline-none"
                />
                <p className="text-[11px] font-semibold text-slate-600 mt-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                  {auditBottle} stock will become:{' '}
                  <strong className="text-slate-900">
                    {Math.max(0, (auditBottle === 'Filled' ? selectedProduct.stockFilled : auditBottle === 'Empty' ? selectedProduct.stockEmpty : selectedProduct.stockDamaged) + (auditOperation === 'add' ? Math.abs(auditQty || 0) : -Math.abs(auditQty || 0)))} Nos
                  </strong>{' '}
                  ({auditOperation === 'add' ? '+' : '−'}{Math.abs(auditQty || 0)} {auditBottle.toLowerCase()})
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Reason / Remarks:</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={e => setRemarks(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-900 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={() => setSelectedProduct(null)} className="min-h-9 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 border rounded-xl cursor-pointer">Cancel</button>
              <button type="button" onClick={handleApplyAdjustment} className="min-h-9 px-4 py-2 text-xs font-bold bg-[#061A48] hover:bg-blue-900 text-white rounded-xl shadow-md cursor-pointer">Save Adjustment</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
