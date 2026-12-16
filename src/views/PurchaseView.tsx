import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Check,
  Eye,
  Pencil,
  Printer,
  Search,
  ShoppingCart,
  X
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { PurchaseBill, PurchaseItem } from '../types';
import { calculateLineGST, formatINR, numberToWordsINR } from '../utils/gstCalculator';
import { todayLocalISO } from '../utils/dateUtils';
import { getNextAvailableInvoiceNumber } from '../utils/numbering';
import { printElementById } from '../utils/printUtils';
import { supabaseRestService } from '../services/supabaseClient';
import { showToast, confirmDialog } from '../utils/toast';

interface PurchaseDraftItem {
  id: string;
  productId: string;
  quantityFilled: number;
  emptyReturnedQty: number;
  rate: number;
  gstRate: number;
}

const emptyDraftItem = (productId: string, rate: number, gstRate: number): PurchaseDraftItem => ({
  id: `pur-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  productId,
  quantityFilled: 1,
  emptyReturnedQty: 0,
  rate,
  gstRate
});

export const PurchaseView: React.FC = () => {
  const { products, purchases, addPurchase, updatePurchase, deletePurchase } = useLPGStore();

  const trackedProducts = products.filter(p => p.trackInventory);
  const firstProd = trackedProducts[0] || products[0];

  const [editingPurchase, setEditingPurchase] = useState<PurchaseBill | null>(null);
  const [supplierName, setSupplierName] = useState('Go Gas');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayLocalISO());
  const [vehicleNo, setVehicleNo] = useState('');
  const [isInterState, setIsInterState] = useState(false);
  const [paymentMode, setPaymentMode] = useState<PurchaseBill['paymentMode']>('Bank Transfer');
  const [amountPaidCustom, setAmountPaidCustom] = useState('');
  const [items, setItems] = useState<PurchaseDraftItem[]>([
    firstProd ? emptyDraftItem(firstProd.id, firstProd.sellingPrice, firstProd.gstRate) : { id: 'pur-item-1', productId: '', quantityFilled: 1, emptyReturnedQty: 0, rate: 0, gstRate: 18 }
  ]);
  const [saveToast, setSaveToast] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [previewPurchase, setPreviewPurchase] = useState<PurchaseBill | null>(null);

  const activePurchaseNumbers = purchases.filter(p => p.status !== 'Cancelled').map(p => p.purchaseNumber);
  const nextPurchaseNumber = getNextAvailableInvoiceNumber(activePurchaseNumbers, { prefix: 'PUR/2026-27/' });

  const calcItem = (it: PurchaseDraftItem) => {
    const calc = calculateLineGST(Number(it.quantityFilled) || 0, Number(it.rate) || 0, 0, Number(it.gstRate) || 0, isInterState);
    return { ...calc, lineTotal: calc.totalAmount };
  };

  const totals = useMemo(() => {
    let taxable = 0, cgst = 0, sgst = 0, igst = 0, tax = 0;
    items.forEach(it => {
      const c = calcItem(it);
      taxable += c.taxableAmount; cgst += c.cgstAmount; sgst += c.sgstAmount; igst += c.igstAmount; tax += c.totalTax;
    });
    const raw = taxable + tax;
    const grand = Math.round(raw);
    return {
      taxableTotal: Number(taxable.toFixed(2)),
      cgstTotal: Number(cgst.toFixed(2)),
      sgstTotal: Number(sgst.toFixed(2)),
      igstTotal: Number(igst.toFixed(2)),
      totalGst: Number(tax.toFixed(2)),
      roundOff: Number((grand - raw).toFixed(2)),
      grandTotal: grand
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, isInterState]);

  const rawPaidNumber = amountPaidCustom !== ''
    ? (Number.isFinite(Number(amountPaidCustom)) ? Number(amountPaidCustom) : NaN)
    : (paymentMode === 'Credit' ? 0 : totals.grandTotal);
  const amountPaidNumber = Number.isFinite(rawPaidNumber) ? Number(rawPaidNumber.toFixed(2)) : 0;
  const amountDue = Math.max(0, Number((totals.grandTotal - amountPaidNumber).toFixed(2)));
  const paymentStatus: PurchaseBill['paymentStatus'] = amountDue <= 0 ? 'PAID' : amountPaidNumber > 0 ? 'PARTIAL' : 'UNPAID';

  const updateDraftItem = (index: number, field: keyof PurchaseDraftItem, value: any) => {
    setItems(prev => prev.map((it, i) => {
      if (i !== index) return it;
      let val = value;
      if (field === 'gstRate') {
        const n = Number(value);
        val = Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
      } else if (field === 'quantityFilled' || field === 'emptyReturnedQty' || field === 'rate') {
        const n = Number(value);
        val = Number.isFinite(n) ? Math.max(0, n) : 0;
      }
      const next = { ...it, [field]: val };
      if (field === 'productId') {
        const prod = products.find(p => p.id === value);
        if (prod) {
          next.rate = prod.sellingPrice;
          next.gstRate = prod.gstRate;
        }
      }
      return next;
    }));
  };

  const resetForm = () => {
    setEditingPurchase(null);
    setSupplierName('Go Gas');
    setSupplierInvoiceNumber('');
    setVehicleNo('');
    setPurchaseDate(todayLocalISO());
    setPaymentMode('Bank Transfer');
    setAmountPaidCustom('');
    setIsInterState(false);
    setItems([firstProd ? emptyDraftItem(firstProd.id, firstProd.sellingPrice, firstProd.gstRate) : emptyDraftItem('', 0, 18)]);
  };

  const handleSavePurchase = async () => {
    if (!supplierName.trim()) {
      showToast('Please enter Supplier / Plant Name (default: Go Gas).');
      return;
    }
    if (items.length === 0) {
      showToast('Please add at least one cylinder line.');
      return;
    }
    const invalid = items.find(it => !it.productId || !(Number(it.quantityFilled) >= 0) || !(Number(it.emptyReturnedQty) >= 0) || !(Number(it.rate) >= 0));
    if (invalid) {
      showToast('Each line needs a product, quantities of 0 or more, and a valid rate.');
      return;
    }
    if (!items.some(it => (Number(it.quantityFilled) || 0) > 0)) {
      showToast('Please enter at least one filled cylinder purchased (Filled Qty > 0).');
      return;
    }
    if (!(totals.grandTotal > 0)) {
      showToast('Purchase total must be greater than ₹0.');
      return;
    }
    if (amountPaidCustom !== '' && !Number.isFinite(rawPaidNumber)) {
      showToast('Please enter a valid numeric Amount Paid.');
      return;
    }
    if (amountPaidNumber < 0) {
      showToast('Amount Paid cannot be negative.');
      return;
    }
    if (amountPaidNumber > totals.grandTotal) {
      showToast(`Amount Paid (₹${amountPaidNumber}) cannot exceed the purchase total (₹${totals.grandTotal}).`);
      return;
    }

    const latestPurchaseNumbers = (() => {
      try {
        const raw = localStorage.getItem('mae_lpg_purchases');
        const stored = raw ? JSON.parse(raw) : [];
        const arr = Array.isArray(stored) ? stored : [];
        const byNum = new Map<string, string>();
        [...arr, ...purchases].forEach((p: any) => {
          if (p?.purchaseNumber && p.status !== 'Cancelled') byNum.set(p.purchaseNumber, p.purchaseNumber);
        });
        return [...byNum.values()];
      } catch {
        return activePurchaseNumbers;
      }
    })();
    let purchaseNumber = editingPurchase?.purchaseNumber || getNextAvailableInvoiceNumber(latestPurchaseNumbers, { prefix: 'PUR/2026-27/' });
    if (!editingPurchase) {
      // Atomic DB claim (Phase 2): cross-device races resolve to next gapless number.
      const claimedFromDb = await supabaseRestService.fetchClaimedInvoiceNumbers('PUR/');
      const excluded = new Set<string>(claimedFromDb);
      let resolved = false;
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = getNextAvailableInvoiceNumber([...latestPurchaseNumbers, ...excluded], { prefix: 'PUR/2026-27/' });
        const claim = await supabaseRestService.claimInvoiceNumber(candidate, 'purchase');
        // Supabase unreachable -> keep the intentional local gapless fallback.
        if (claim.unavailable) { purchaseNumber = candidate; resolved = true; break; }
        if (claim.claimed) { purchaseNumber = candidate; resolved = true; break; }
        // claimed:false with unavailable:false -> another device won this
        // number; exclude it and try the next candidate. Never fall back to
        // a number that the claim explicitly proved was taken.
        excluded.add(candidate);
      }
      if (!resolved) {
        showToast('Number conflict: every purchase number was claimed by another device. Please retry.');
        return;
      }
    }
    const purchaseItems: PurchaseItem[] = items.map(it => {
      const prod = products.find(p => p.id === it.productId);
      const c = calcItem(it);
      return {
        id: it.id,
        productId: it.productId,
        productName: prod?.name || 'LPG Cylinder',
        hsnCode: prod?.hsnCode || '27111900',
        quantityFilled: Number(it.quantityFilled) || 0,
        emptyReturnedQty: Number(it.emptyReturnedQty) || 0,
        unit: prod?.unit || 'Cyl',
        rate: Number(it.rate) || 0,
        discount: 0,
        taxableAmount: c.taxableAmount,
        gstRate: Number(it.gstRate) || 0,
        cgstAmount: c.cgstAmount,
        sgstAmount: c.sgstAmount,
        igstAmount: c.igstAmount,
        totalTax: c.totalTax,
        lineTotal: c.lineTotal
      };
    });

    const record: PurchaseBill = {
      id: editingPurchase?.id || `pur-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      purchaseNumber,
      supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
      date: purchaseDate,
      supplierName: supplierName.trim(),
      vehicleNo: vehicleNo.trim() || undefined,
      isInterState,
      items: purchaseItems,
      taxableTotal: totals.taxableTotal,
      cgstTotal: totals.cgstTotal,
      sgstTotal: totals.sgstTotal,
      igstTotal: totals.igstTotal,
      totalGst: totals.totalGst,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      amountInWords: numberToWordsINR(totals.grandTotal),
      amountPaid: amountPaidNumber,
      amountDue,
      paymentMode,
      paymentStatus,
      paymentDate: amountPaidNumber > 0 ? purchaseDate : undefined,
      status: 'Active',
      createdBy: 'Purchase Operator',
      createdAt: editingPurchase?.createdAt || new Date().toISOString()
    };

    if (editingPurchase) {
      updatePurchase(record);
      setSaveToast(`Purchase #${purchaseNumber} saved successfully`);
      resetForm();
    } else {
      addPurchase(record);
      setSaveToast(`Purchase #${purchaseNumber} saved successfully`);
      resetForm();
    }
    window.setTimeout(() => setSaveToast(''), 4500);
  };

  const handleEditPurchase = (p: PurchaseBill) => {
    setEditingPurchase(p);
    setSupplierName(p.supplierName);
    setSupplierInvoiceNumber(p.supplierInvoiceNumber || '');
    setPurchaseDate(p.date);
    setVehicleNo(p.vehicleNo || '');
    setIsInterState(p.isInterState);
    setPaymentMode(p.paymentMode);
    setAmountPaidCustom(String(p.amountPaid ?? 0));
    setItems(p.items.map(it => ({
      id: it.id,
      productId: it.productId,
      quantityFilled: it.quantityFilled,
      emptyReturnedQty: it.emptyReturnedQty,
      rate: it.rate,
      gstRate: it.gstRate
    })));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeletePurchase = async (p: PurchaseBill) => {
    if (await confirmDialog(`Delete purchase ${p.purchaseNumber} (${p.supplierName})? Godown stock will be reversed.`)) {
      deletePurchase(p.id);
      if (previewPurchase?.id === p.id) setPreviewPurchase(null);
      if (editingPurchase?.id === p.id) resetForm();
    }
  };

  const filteredPurchases = purchases.filter(p => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQ = !q
      || (p.purchaseNumber || '').toLowerCase().includes(q)
      || (p.supplierName || '').toLowerCase().includes(q)
      || (p.supplierInvoiceNumber || '').toLowerCase().includes(q)
      || (p.vehicleNo || '').toLowerCase().includes(q);
    const matchesDate = (!dateFrom || p.date >= dateFrom) && (!dateTo || p.date <= dateTo);
    return matchesQ && matchesDate;
  });

  const totalFilledIn = purchases.filter(p => p.status === 'Active').reduce((a, p) => a + p.items.reduce((s, it) => s + (Number(it.quantityFilled) || 0), 0), 0);
  const totalEmptyReturned = purchases.filter(p => p.status === 'Active').reduce((a, p) => a + p.items.reduce((s, it) => s + (Number(it.emptyReturnedQty) || 0), 0), 0);

  const inputCls = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 font-semibold focus:border-blue-500 focus:bg-white outline-none';

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {saveToast && (
        <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 rounded-xl px-3.5 py-2.5">
          <Check className="w-4 h-4" /> {saveToast}
        </p>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-orange-600" /> Purchase Module — Incoming Cylinder Stock
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Supplier/plant purchases (Go Gas) with the same cylinder &amp; GST structure as sales. Saved filled qty goes straight into godown stock.
          </p>
        </div>
        <span className="font-mono font-bold bg-blue-50 text-blue-900 px-3 py-1.5 rounded-lg border border-blue-200 text-xs">
          {editingPurchase ? editingPurchase.purchaseNumber : nextPurchaseNumber}
        </span>
      </div>

      {/* Purchase form */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 text-xs">
        <h3 className="font-bold text-sm text-slate-800 border-b pb-2">1. Purchase Bill Details</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Supplier / Plant Name: *</label>
            <input type="text" value={supplierName} onChange={e => setSupplierName(e.target.value)} placeholder="Go Gas" className={inputCls} />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Supplier Invoice No:</label>
            <input type="text" value={supplierInvoiceNumber} onChange={e => setSupplierInvoiceNumber(e.target.value)} placeholder="Plant invoice no. (optional)" className={inputCls} />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Purchase Date:</label>
            <input type="date" value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Vehicle / Challan No:</label>
            <input type="text" value={vehicleNo} onChange={e => setVehicleNo(e.target.value)} placeholder="e.g. GJ-12-AB-1234" className={inputCls} />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Supply Type:</label>
            <select value={isInterState ? 'inter' : 'intra'} onChange={e => setIsInterState(e.target.value === 'inter')} className={inputCls}>
              <option value="intra">Intra-State (CGST + SGST)</option>
              <option value="inter">Inter-State (IGST)</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Payment Mode:</label>
            <div className="grid grid-cols-4 gap-1.5">
              {(['Credit', 'UPI', 'Cash', 'Bank Transfer'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => { setPaymentMode(mode); setAmountPaidCustom(''); }}
                  className={`min-h-9 py-2 text-[11px] font-bold rounded-xl border transition-all cursor-pointer ${paymentMode === mode ? 'bg-blue-600 border-blue-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'}`}
                >
                  {mode === 'Bank Transfer' ? 'Bank' : mode}
                </button>
              ))}
            </div>
          </div>
          {paymentMode !== 'Credit' && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">Amount Paid to Supplier (₹):</label>
              <input type="number" min="0" placeholder={String(totals.grandTotal)} value={amountPaidCustom} onChange={e => setAmountPaidCustom(e.target.value)} className={inputCls} />
            </div>
          )}
        </div>

        <div className="border-t pt-3 space-y-3">
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-sm text-slate-800">2. Cylinders Purchased</h3>
            <button
              type="button"
              onClick={() => firstProd && setItems(prev => [...prev, emptyDraftItem(firstProd.id, firstProd.sellingPrice, firstProd.gstRate)])}
              className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Item
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                  <th className="pb-2">Cylinder Type</th>
                  <th className="pb-2 text-center">Filled Qty</th>
                  <th className="pb-2 text-center">Empty Returned</th>
                  <th className="pb-2 text-right">Rate (₹)</th>
                  <th className="pb-2 text-center">GST %</th>
                  <th className="pb-2 text-right">Taxable</th>
                  <th className="pb-2 text-right">Total (₹)</th>
                  <th className="pb-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it, idx) => {
                  const c = calcItem(it);
                  return (
                    <tr key={it.id} className="align-middle">
                      <td className="py-2.5 pr-2 min-w-[210px]">
                        <select value={it.productId} onChange={e => updateDraftItem(idx, 'productId', e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 font-medium text-slate-900 focus:bg-white outline-none">
                          {trackedProducts.map(p => (
                            <option key={p.id} value={p.id}>{p.name} (●{p.stockFilled} filled)</option>
                          ))}
                          {trackedProducts.length === 0 && <option value="">No cylinder products — add from Inventory</option>}
                        </select>
                      </td>
                      <td className="py-2.5 px-1 text-center">
                        <input type="number" min="0" value={it.quantityFilled} onChange={e => updateDraftItem(idx, 'quantityFilled', Number(e.target.value))} className="w-20 text-center font-bold bg-emerald-50 border border-emerald-300 rounded-lg p-1.5 focus:bg-white outline-none" title="Filled cylinders received into stock" />
                      </td>
                      <td className="py-2.5 px-1 text-center">
                        <input type="number" min="0" value={it.emptyReturnedQty} onChange={e => updateDraftItem(idx, 'emptyReturnedQty', Number(e.target.value))} className="w-20 text-center font-bold bg-amber-50 border border-amber-300 rounded-lg p-1.5 focus:bg-white outline-none" title="Empty cylinders returned to supplier/plant" />
                      </td>
                      <td className="py-2.5 px-1 text-right">
                        <input type="number" step="0.01" min="0" value={it.rate} onChange={e => updateDraftItem(idx, 'rate', Number(e.target.value))} className="w-24 text-right font-medium bg-slate-50 border border-slate-300 rounded-lg p-1.5 focus:bg-white outline-none" />
                      </td>
                      <td className="py-2.5 px-1 text-center">
                        <input type="number" step="0.01" min="0" max="100" value={it.gstRate} onChange={e => updateDraftItem(idx, 'gstRate', Number(e.target.value))} className="w-16 text-center font-bold bg-slate-50 border border-slate-300 rounded-lg p-1.5 focus:bg-white outline-none" />
                      </td>
                      <td className="py-2.5 px-1 text-right font-medium text-slate-800 whitespace-nowrap">{formatINR(c.taxableAmount)}</td>
                      <td className="py-2.5 px-1 text-right font-black text-slate-900 whitespace-nowrap">{formatINR(c.lineTotal)}</td>
                      <td className="py-2.5 text-center">
                        <button type="button" onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))} disabled={items.length <= 1} className="inline-flex items-center justify-center h-9 w-9 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer" title="Remove line">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="flex justify-between"><span className="text-slate-600">Taxable Total:</span><span className="font-semibold">{formatINR(totals.taxableTotal)}</span></div>
            {isInterState ? (
              <div className="flex justify-between"><span className="text-slate-600">IGST:</span><span className="font-semibold">{formatINR(totals.igstTotal)}</span></div>
            ) : (
              <>
                <div className="flex justify-between"><span className="text-slate-600">CGST:</span><span className="font-semibold">{formatINR(totals.cgstTotal)}</span></div>
                <div className="flex justify-between"><span className="text-slate-600">SGST:</span><span className="font-semibold">{formatINR(totals.sgstTotal)}</span></div>
              </>
            )}
            <div className="flex justify-between font-black text-base text-blue-950 pt-1 border-t border-slate-200"><span>Purchase Total:</span><span>{formatINR(totals.grandTotal)}</span></div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Payment Status:</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-black ${paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : paymentStatus === 'PARTIAL' ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-rose-100 text-rose-800 border border-rose-300'}`}>{paymentStatus}</span>
            </div>
            <div className="flex justify-between text-emerald-700 font-semibold"><span>Amount Paid:</span><span>{formatINR(amountPaidNumber)}</span></div>
            <div className="flex justify-between text-amber-800 font-bold"><span>Balance Due to Supplier:</span><span>{formatINR(amountDue)}</span></div>
            <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/70">Filled qty adds to godown filled stock; empties returned reduce empty stock. Both entries appear in the Stock Ledger.</p>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {editingPurchase && (
            <button type="button" onClick={resetForm} className="min-h-10 px-4 py-2.5 border rounded-xl font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">Cancel Edit</button>
          )}
          <button
            type="button"
            onClick={handleSavePurchase}
            className="inline-flex items-center gap-2 min-h-10 px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-sm rounded-xl shadow-md cursor-pointer"
          >
            <Check className="w-4 h-4" /> {editingPurchase ? 'Save Purchase (Update)' : 'Save Purchase'}
          </button>
        </div>
      </div>

      {/* Purchase History */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b pb-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Purchase History / Purchase Bill Management</h3>
            <p className="text-xs text-slate-500">● {totalFilledIn} filled purchased · ○ {totalEmptyReturned} empties returned (all time, active purchases)</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search purchase / supplier…" className="pl-8 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold outline-none focus:bg-white w-52" />
            </div>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="py-2 px-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold outline-none" title="From date" />
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="py-2 px-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold outline-none" title="To date" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="pb-2">Purchase No</th>
                <th className="pb-2">Date</th>
                <th className="pb-2">Supplier / Vehicle</th>
                <th className="pb-2 text-center">● Filled In</th>
                <th className="pb-2 text-center">○ Empty Out</th>
                <th className="pb-2 text-right">Total</th>
                <th className="pb-2 text-center">Payment</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPurchases.length === 0 ? (
                <tr><td colSpan={8} className="py-8 text-center text-slate-400">No purchases recorded yet. Save your first purchase above.</td></tr>
              ) : filteredPurchases.map(p => {
                const filled = p.items.reduce((s, it) => s + (Number(it.quantityFilled) || 0), 0);
                const empties = p.items.reduce((s, it) => s + (Number(it.emptyReturnedQty) || 0), 0);
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-mono font-bold text-blue-900 whitespace-nowrap">{p.purchaseNumber}{p.supplierInvoiceNumber ? <span className="block text-[10px] font-normal text-slate-500">Supp: {p.supplierInvoiceNumber}</span> : null}</td>
                    <td className="py-2.5 whitespace-nowrap text-slate-600 font-mono">{p.date}</td>
                    <td className="py-2.5">
                      <p className="font-bold text-slate-900">{p.supplierName}</p>
                      {p.vehicleNo && <p className="text-[10px] text-slate-500 font-mono">{p.vehicleNo}</p>}
                    </td>
                    <td className="py-2.5 text-center font-black text-emerald-700">{filled}</td>
                    <td className="py-2.5 text-center font-black text-amber-700">{empties}</td>
                    <td className="py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">{formatINR(p.grandTotal)}</td>
                    <td className="py-2.5 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black ${p.paymentStatus === 'PAID' ? 'bg-emerald-100 text-emerald-800' : p.paymentStatus === 'PARTIAL' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>{p.paymentStatus}</span>
                      <span className="block text-[10px] text-slate-500 mt-0.5">{p.paymentMode} · Due {formatINR(p.amountDue)}</span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button type="button" onClick={() => setPreviewPurchase(p)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-blue-50 cursor-pointer" title="View / Print Purchase"><Eye className="w-4 h-4" /></button>
                        <button type="button" onClick={() => handleEditPurchase(p)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-amber-700 hover:bg-amber-50 cursor-pointer" title="Edit Purchase"><Pencil className="w-4 h-4" /></button>
                        <button type="button" onClick={() => handleDeletePurchase(p)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer" title="Delete Purchase (reverses stock)"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Purchase Preview / Print Modal */}
      {previewPurchase && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" onClick={(e) => { if (e.target === e.currentTarget) setPreviewPurchase(null); }}>
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden text-xs">
            <div className="no-print bg-slate-900 text-white px-5 py-3 flex items-center justify-between gap-3">
              <span className="font-bold text-sm">Purchase Preview: {previewPurchase.purchaseNumber}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => printElementById('purchase-print-root')} className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 cursor-pointer"><Printer className="w-3.5 h-3.5" /> Print (1 copy)</button>
                <button type="button" onClick={() => setPreviewPurchase(null)} className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-300 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
            </div>
            <div id="purchase-print-root" className="p-6 sm:p-8 bg-white text-slate-800">
              <div className="flex flex-col sm:flex-row justify-between gap-3 pb-4 border-b-2 border-[#061A48]">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">Purchase Bill</p>
                  <h3 className="text-xl font-black text-[#061A48]">{previewPurchase.purchaseNumber}</h3>
                  <p className="text-[11px] text-slate-600 mt-1">Supplier: <strong>{previewPurchase.supplierName}</strong>{previewPurchase.supplierInvoiceNumber ? ` · Supplier Inv: ${previewPurchase.supplierInvoiceNumber}` : ''}{previewPurchase.vehicleNo ? ` · Vehicle: ${previewPurchase.vehicleNo}` : ''}</p>
                </div>
                <div className="sm:text-right text-[11px] text-slate-600">
                  <p>Date: <strong>{previewPurchase.date}</strong></p>
                  <p>Supply: <strong>{previewPurchase.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)'}</strong></p>
                </div>
              </div>
              <table className="w-full text-left mt-4">
                <thead>
                  <tr className="border-b border-slate-300 text-slate-500 font-bold uppercase text-[10px]">
                    <th className="py-2">Cylinder</th>
                    <th className="py-2 text-center">● Filled</th>
                    <th className="py-2 text-center">○ Empty Ret.</th>
                    <th className="py-2 text-right">Rate</th>
                    <th className="py-2 text-right">Taxable</th>
                    <th className="py-2 text-right">GST</th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {previewPurchase.items.map(it => (
                    <tr key={it.id} className="border-b border-slate-100">
                      <td className="py-2 font-semibold">{it.productName}<span className="block text-[10px] font-normal text-slate-500 font-mono">HSN {it.hsnCode}</span></td>
                      <td className="py-2 text-center font-bold text-emerald-700">{it.quantityFilled}</td>
                      <td className="py-2 text-center font-bold text-amber-700">{it.emptyReturnedQty}</td>
                      <td className="py-2 text-right">{formatINR(it.rate)}</td>
                      <td className="py-2 text-right">{formatINR(it.taxableAmount)}</td>
                      <td className="py-2 text-right">{formatINR(it.totalTax)} ({it.gstRate}%)</td>
                      <td className="py-2 text-right font-bold">{formatINR(it.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                <div className="text-[11px] text-slate-600 space-y-1">
                  <p className="font-bold text-slate-800 uppercase text-[10px]">Payment Summary</p>
                  <p>Status: <strong>{previewPurchase.paymentStatus}</strong></p>
                  <p>Mode: <strong>{previewPurchase.paymentMode}</strong>{previewPurchase.paymentDate ? ` · ${previewPurchase.paymentDate}` : ''}</p>
                  <p>Amount Paid: <strong className="text-emerald-700">{formatINR(previewPurchase.amountPaid)}</strong></p>
                  <p>Balance Due: <strong className="text-amber-800">{formatINR(previewPurchase.amountDue)}</strong></p>
                </div>
                <div className="text-[11px] text-slate-600 space-y-1 sm:text-right">
                  <p>Taxable: {formatINR(previewPurchase.taxableTotal)}</p>
                  <p>Total GST: {formatINR(previewPurchase.totalGst)}</p>
                  <p className="text-base font-black text-blue-950 pt-1 border-t border-slate-300">Purchase Total: {formatINR(previewPurchase.grandTotal)}</p>
                  <p className="text-[10px] italic">{previewPurchase.amountInWords}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
