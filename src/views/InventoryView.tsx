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

export const InventoryView: React.FC = () => {
  const { products, movements, adjustStock, addProduct, updateProduct, deleteProduct, deleteMovement } = useLPGStore();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [previewProduct, setPreviewProduct] = useState<Product | null>(null);
  const [previewMovement, setPreviewMovement] = useState<InventoryMovement | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Adjustment form state
  const [deltaFilled, setDeltaFilled] = useState<number>(0);
  const [deltaEmpty, setDeltaEmpty] = useState<number>(0);
  const [deltaDamaged, setDeltaDamaged] = useState<number>(0);
  const [remarks, setRemarks] = useState<string>('Physical stock audit reconciliation');

  // Product Add/Edit form state
  const [prodName, setProdName] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCategory, setProdCategory] = useState<Product['category']>('LPG Cylinder');
  const [prodHsn, setProdHsn] = useState('27111900');
  const [prodGst, setProdGst] = useState(18);
  const [prodPrice, setProdPrice] = useState(1780);
  const [prodUnit, setProdUnit] = useState('Cyl');
  const [prodMinAlert, setProdMinAlert] = useState(20);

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
    setShowProductForm(true);
  };

  const handleSaveProduct = () => {
    if (!prodName.trim()) return;
    if (editingProduct) {
      updateProduct({
        ...editingProduct,
        name: prodName,
        sku: prodSku,
        category: prodCategory,
        hsnCode: prodHsn,
        gstRate: Number(prodGst),
        sellingPrice: Number(prodPrice),
        unit: prodUnit,
        minStockAlert: Number(prodMinAlert)
      });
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
        stockFilled: 0,
        stockEmpty: 0,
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

  const handleDeleteProduct = (p: Product) => {
    if (confirm(`Delete product "${p.name}" (${p.sku})?`)) {
      deleteProduct(p.id);
    }
  };

  const handleApplyAdjustment = () => {
    if (!selectedProduct) return;
    adjustStock(selectedProduct.id, deltaFilled, deltaEmpty, deltaDamaged, remarks);
    setSelectedProduct(null);
    setDeltaFilled(0);
    setDeltaEmpty(0);
    setDeltaDamaged(0);
  };

  const totalFilled = products.reduce((a, p) => a + p.stockFilled, 0);
  const totalEmpty = products.reduce((a, p) => a + p.stockEmpty, 0);
  const totalDamaged = products.reduce((a, p) => a + p.stockDamaged, 0);
  const totalInTransit = products.reduce((a, p) => a + p.stockInTransit, 0);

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
                  <p className="text-sm font-black text-blue-900">₹{p.sellingPrice.toFixed(2)}</p>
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
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPreviewProduct(p)}
                  className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                  title="View / Preview Product Specs"
                >
                  <Eye className="w-4 h-4" />
                </button>
                <button
                  onClick={() => openEditProductModal(p)}
                  className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer"
                  title="Edit Product / Rate"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDeleteProduct(p)}
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Delete Product"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {p.trackInventory && (
                <button
                  onClick={() => {
                    // Fresh deltas per product — a cancelled audit must not
                    // leak its numbers onto the next SKU.
                    setDeltaFilled(0);
                    setDeltaEmpty(0);
                    setDeltaDamaged(0);
                    setSelectedProduct(p);
                  }}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Stock Audit
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Stock Movement Ledger Table */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex justify-between items-center border-b pb-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Stock Movement Audit Ledger</h3>
            <p className="text-xs text-slate-500">Every sales dispatch, purchase receipt, and empty return recorded transactionally</p>
          </div>
          <span className="text-xs text-slate-500 font-mono bg-slate-100 px-2.5 py-1 rounded-lg">
            {movements.length} Total Logs
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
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
              {movements.map(m => (
                <tr key={m.id} className="hover:bg-slate-50">
                  <td className="py-2.5 font-mono text-slate-600">{m.date}</td>
                  <td className="py-2.5 font-semibold text-slate-900">{m.type}</td>
                  <td className="py-2.5 text-slate-800">{m.productName}</td>
                  <td className="py-2.5 text-center font-bold text-slate-900">{m.quantity} Nos</td>
                  <td className="py-2.5">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      m.statusType === 'Filled' ? 'bg-emerald-100 text-emerald-800' :
                      m.statusType === 'Empty' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {m.statusType}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-600">{m.fromLocation} &rarr; {m.toLocation}</td>
                  <td className="py-2.5 font-mono text-blue-900">{m.referenceNo || '-'}</td>
                  <td className="py-2.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => setPreviewMovement(m)}
                        className="p-1 text-slate-600 hover:text-blue-700 hover:bg-slate-100 rounded cursor-pointer"
                        title="Preview Movement Log"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          if (confirm(`Delete stock movement log (${m.productName})?`)) {
                            deleteMovement(m.id);
                          }
                        }}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        title="Delete Movement Log"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl text-xs">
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
                <div className="flex justify-between"><span>Selling Rate:</span><strong className="text-blue-900">₹{previewProduct.sellingPrice.toFixed(2)} / {previewProduct.unit}</strong></div>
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-extrabold text-sm text-slate-900">Stock Movement Voucher Preview</h3>
              <button onClick={() => setPreviewMovement(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5 p-3 bg-slate-50 rounded-xl border">
              <div className="flex justify-between"><span>Product:</span><strong>{previewMovement.productName}</strong></div>
              <div className="flex justify-between"><span>Type:</span><strong>{previewMovement.type} ({previewMovement.statusType})</strong></div>
              <div className="flex justify-between"><span>Quantity:</span><strong>{previewMovement.quantity} Nos</strong></div>
              <div className="flex justify-between"><span>From:</span><strong>{previewMovement.fromLocation}</strong></div>
              <div className="flex justify-between"><span>To:</span><strong>{previewMovement.toLocation}</strong></div>
              <div className="flex justify-between"><span>Reference:</span><strong className="font-mono">{previewMovement.referenceNo || '-'}</strong></div>
              <div className="flex justify-between"><span>Handled By:</span><strong>{previewMovement.performedBy}</strong></div>
              <div className="pt-1 border-t"><span>Remarks:</span> <span className="text-slate-700">{previewMovement.remarks}</span></div>
            </div>
            <div className="flex justify-end">
              <button onClick={() => setPreviewMovement(null)} className="px-4 py-2 bg-[#061A48] text-white rounded-xl font-bold cursor-pointer">Close</button>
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

      {/* Stock Adjustment Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-extrabold text-base text-slate-900">
              Stock Adjustment: {selectedProduct.name}
            </h3>
            <p className="text-xs text-slate-500">
              Enter adjustment deltas (+ for addition, - for removal).
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Adjust Filled Stock (Currently {selectedProduct.stockFilled}):
                </label>
                <input
                  type="number"
                  value={deltaFilled}
                  onChange={(e) => setDeltaFilled(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Adjust Empty Stock (Currently {selectedProduct.stockEmpty}):
                </label>
                <input
                  type="number"
                  value={deltaEmpty}
                  onChange={(e) => setDeltaEmpty(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Adjust Damaged / Leaking (Currently {selectedProduct.stockDamaged}):
                </label>
                <input
                  type="number"
                  value={deltaDamaged}
                  onChange={(e) => setDeltaDamaged(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Reason / Remarks:</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                onClick={() => {
                  setSelectedProduct(null);
                  setDeltaFilled(0);
                  setDeltaEmpty(0);
                  setDeltaDamaged(0);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleApplyAdjustment}
                className="px-4 py-2 text-xs font-bold bg-[#061A48] hover:bg-blue-900 text-white rounded-xl shadow-md cursor-pointer"
              >
                Save Adjustment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
