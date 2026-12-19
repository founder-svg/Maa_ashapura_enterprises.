import React, { useState, useEffect } from 'react';
import {
  Plus, 
  Trash2, 
  Flame, 
  Check, 
  Share2, 
  Printer, 
  ReceiptText, 
  UserPlus, 
  AlertTriangle,
  RotateCcw,
  ChevronDown,
  Sparkles,
  Percent,
  Landmark,
  Save
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { Booking, Invoice, InvoiceItem } from '../types';
import { calculateLineGST, formatINR, numberToWordsINR } from '../utils/gstCalculator';
import { todayLocalISO } from '../utils/dateUtils';
import { getNextAvailableInvoiceNumber } from '../utils/numbering';
import { supabaseRestService } from '../services/supabaseClient';
import { showToast, confirmDialog } from '../utils/toast';

const GST_MEMORY_STORAGE_KEY = 'mae_gst_rate_memory_v1';

interface SavedGstRateEntry {
  rate: string;
  count: number;
  lastUsed: number;
}

const DEFAULT_GST_MEMORY: SavedGstRateEntry[] = [
  { rate: '18', count: 3, lastUsed: 3 },
  { rate: '5', count: 2, lastUsed: 2 },
  { rate: '12', count: 1, lastUsed: 1 },
  { rate: '28', count: 1, lastUsed: 0 },
];

function loadGstRateMemory(): SavedGstRateEntry[] {
  try {
    const raw = localStorage.getItem(GST_MEMORY_STORAGE_KEY);
    if (!raw) return DEFAULT_GST_MEMORY;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback cleanly if storage is unavailable
  }
  return DEFAULT_GST_MEMORY;
}

function saveGstRateToMemory(
  rateValue: number | string,
  prevMemory: SavedGstRateEntry[]
): SavedGstRateEntry[] {
  const numeric = Number(rateValue);
  if (isNaN(numeric) || numeric < 0 || numeric > 100) return prevMemory;
  const normalized = Number.isInteger(numeric) ? String(numeric) : String(Number(numeric.toFixed(2)));
  const existing = prevMemory.find(e => e.rate === normalized);
  let next: SavedGstRateEntry[];
  const now = Date.now();
  if (existing) {
    next = prevMemory.map(e =>
      e.rate === normalized ? { ...e, count: e.count + 1, lastUsed: now } : e
    );
  } else {
    next = [{ rate: normalized, count: 1, lastUsed: now }, ...prevMemory];
  }
  next.sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
  next = next.slice(0, 12);
  try {
    localStorage.setItem(GST_MEMORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

interface NewBillingViewProps {
  onInvoiceCreated: (inv: Invoice, openPreview?: boolean) => void;
  prefillBooking?: Booking | null;
  onConsumePrefillBooking?: () => void;
}

export const NewBillingView: React.FC<NewBillingViewProps> = ({
  onInvoiceCreated,
  prefillBooking,
  onConsumePrefillBooking
}) => {
  const {
    customers, products, agency, addInvoice, invoices, savedBankAccounts,
    addSavedBankAccount, deleteSavedBankAccount, setDefaultSavedBankAccount, gstProfiles
  } = useLPGStore();

  // Booking being billed (kept so the order can be marked Confirmed on invoice)
  const [sourceBooking, setSourceBooking] = useState<Booking | null>(null);

  // Selected customer state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const selectedCustomer = customers.find(c => c.id === selectedCustomerId) || customers[0];

  // GST: a saved supplier profile auto-loads the firm's GST identity; the
  // buyer GSTIN can be typed manually when the party record has none.
  const [selectedGstProfileId, setSelectedGstProfileId] = useState<string>('');
  const selectedGstProfile = gstProfiles.find(p => p.id === selectedGstProfileId)
    || gstProfiles.find(p => p.isDefault)
    || gstProfiles[0];
  const [manualGstinEnabled, setManualGstinEnabled] = useState<boolean>(false);
  const [manualCustomerGstin, setManualCustomerGstin] = useState<string>('');
  useEffect(() => {
    setManualCustomerGstin((selectedCustomer?.gstin || '').toUpperCase());
  }, [selectedCustomer?.id, selectedCustomer?.gstin]);
  const toggleManualGstin = (yes: boolean) => {
    setManualGstinEnabled(yes);
    if (!yes) setManualCustomerGstin(''); // fall back to the customer's saved GSTIN
  };

  // Keep selection valid when customers load/change (e.g. after factory reset)
  useEffect(() => {
    if (customers.length > 0 && !customers.some(c => c.id === selectedCustomerId)) {
      setSelectedCustomerId(customers[0].id);
    }
  }, [customers, selectedCustomerId]);

  // Invoice meta
  const todayStr = todayLocalISO(); // local date (UTC split made early-morning bills "yesterday")
  const [invoiceDate, setInvoiceDate] = useState<string>(todayStr);
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Bank Transfer' | 'Credit'>('Credit');
  const [isGstBill, setIsGstBill] = useState<boolean>(true);
  const [gstDrawerOpen, setGstDrawerOpen] = useState<boolean>(false);
  const [isInterState, setIsInterState] = useState<boolean>(false);
  const [emptyReturnedTotal, setEmptyReturnedTotal] = useState<number>(0);

  // Pre-fill customer, cylinder SKU & quantity when converting a Booking into a Bill
  useEffect(() => {
    if (!prefillBooking) return;
    setSourceBooking(prefillBooking);
    if (prefillBooking.customerId) {
      setSelectedCustomerId(prefillBooking.customerId);
    }
    const matchedProd =
      products.find(p => p.id === prefillBooking.productId) ||
      products.find(p => p.name.toLowerCase() === prefillBooking.productName.toLowerCase()) ||
      products[0];
    if (matchedProd) {
      const qty = Math.max(1, Number(prefillBooking.quantity) || 1);
      const effectiveGst = isGstBill ? matchedProd.gstRate : 0;
      const calc = calculateLineGST(qty, matchedProd.sellingPrice, 0, effectiveGst, isInterState);
      setItems([
        {
          id: `item-${Date.now()}`,
          productId: matchedProd.id,
          productName: matchedProd.name,
          hsnCode: matchedProd.hsnCode,
          quantity: qty,
          unit: matchedProd.unit,
          rate: matchedProd.sellingPrice,
          discount: 0,
          taxableAmount: calc.taxableAmount,
          gstRate: effectiveGst,
          cgstAmount: calc.cgstAmount,
          sgstAmount: calc.sgstAmount,
          igstAmount: calc.igstAmount,
          totalTax: calc.totalTax,
          lineTotal: calc.totalAmount,
          emptyCylindersReturned: 0,
        },
      ]);
    }
    onConsumePrefillBooking?.();
  }, [prefillBooking]);

  // Manual GST entry drafts & learned GST percentage memory
  const [gstRateMemory, setGstRateMemory] = useState<SavedGstRateEntry[]>(() => loadGstRateMemory());
  const [gstDrafts, setGstDrafts] = useState<Record<string, string>>({});
  const [totalDrafts, setTotalDrafts] = useState<Record<string, string>>({});
  const [activeGstRowId, setActiveGstRowId] = useState<string | null>(null);
  const [savedGstBackup, setSavedGstBackup] = useState<Record<string, number>>({});
  const [defaultGstRate, setDefaultGstRate] = useState<string>('18');

  // Apply one GST % to every line item (handy when client says "make it 5%" / "make it 18%")
  const applyGstToAllItems = (rawVal: string) => {
    setDefaultGstRate(rawVal);
    if (rawVal === '' || !isGstBill) return;
    const num = Math.min(100, Math.max(0, Number(rawVal)));
    if (isNaN(num)) return;
    const next = recalculateAllRows(
      items.map(it => ({ ...it, gstRate: num })),
      true,
      isInterState
    );
    setItems(next);
    setGstDrafts({});
    setTotalDrafts({});
    setGstRateMemory(prev => saveGstRateToMemory(num, prev));
  };

  // Line items
  const [items, setItems] = useState<InvoiceItem[]>([
    {
      id: 'item-1',
      productId: 'prod-01',
      productName: 'Go Gas Commercial 19kg Cylinder',
      hsnCode: '27111900',
      quantity: 4,
      unit: 'Cyl',
      rate: 1780.00,
      discount: 0,
      taxableAmount: 7120.00,
      gstRate: 18,
      cgstAmount: 640.80,
      sgstAmount: 640.80,
      igstAmount: 0,
      totalTax: 1281.60,
      lineTotal: 8401.60,
      emptyCylindersReturned: 0
    }
  ]);

  // Keep initial default line item aligned with live agency catalog if prod-01 does not exist
  useEffect(() => {
    if (sourceBooking || products.length === 0) return;
    if (items.length === 1 && items[0].id === 'item-1' && !products.some(p => p.id === items[0].productId)) {
      const defProd = products.find(p => p.category === 'LPG Cylinder') || products[0];
      const gstR = isGstBill ? defProd.gstRate : 0;
      const calc = calculateLineGST(1, defProd.sellingPrice, 0, gstR, isInterState);
      setItems([{
        id: 'item-1',
        productId: defProd.id,
        productName: defProd.name,
        hsnCode: defProd.hsnCode,
        quantity: 1,
        unit: defProd.unit,
        rate: defProd.sellingPrice,
        discount: 0,
        taxableAmount: calc.taxableAmount,
        gstRate: gstR,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalTax: calc.totalTax,
        lineTotal: calc.totalAmount,
        emptyCylindersReturned: 0
      }]);
    }
  }, [products]);

  // Payment amount
  const [amountPaidCustom, setAmountPaidCustom] = useState<string>('');

  // Bank details on bill (optional). Fields start EMPTY on every new bill —
  // the biller either picks a saved bank account or adds a new one (+ New).
  const [showBankDetailsOnBill, setShowBankDetailsOnBill] = useState<boolean>(true);
  const [bankMode, setBankMode] = useState<'saved' | 'manual' | 'none'>('none');
  const [selectedSavedBankId, setSelectedSavedBankId] = useState<string>('');
  const [bankFormOpen, setBankFormOpen] = useState<boolean>(false);
  const [bankLabelDraft, setBankLabelDraft] = useState<string>('');
  const [bankMakeDefault, setBankMakeDefault] = useState<boolean>(false);
  const [bankSaveForFuture, setBankSaveForFuture] = useState<boolean>(true);
  const [bankMsg, setBankMsg] = useState<string>('');
  const [bankAccountName, setBankAccountName] = useState<string>('');
  const [bankName, setBankName] = useState<string>('');
  const [bankAccountNo, setBankAccountNo] = useState<string>('');
  const [bankIfsc, setBankIfsc] = useState<string>('');
  const [bankUpiId, setBankUpiId] = useState<string>('');

  const clearBankFields = () => {
    setBankAccountName('');
    setBankName('');
    setBankAccountNo('');
    setBankIfsc('');
    setBankUpiId('');
    setSelectedSavedBankId('');
    setBankMode('none');
  };

  const applySavedBankDetails = (id?: string) => {
    const targetId = id || selectedSavedBankId || savedBankAccounts.find(b => b.isDefault)?.id || savedBankAccounts[0]?.id || '';
    const found = savedBankAccounts.find(b => b.id === targetId);
    if (!found) return;
    setBankAccountName(found.accountName || '');
    setBankName(found.bankName || '');
    setBankAccountNo(found.accountNo || '');
    setBankIfsc(found.ifsc || '');
    setBankUpiId(found.upiId || '');
    setSelectedSavedBankId(found.id);
    setBankMode('saved');
    setBankFormOpen(false);
    setBankMsg(`Using saved bank: ${found.label}`);
  };

  const handleSelectSavedBank = (id: string) => {
    setBankMsg('');
    if (!id) { clearBankFields(); return; }
    applySavedBankDetails(id);
  };

  const openNewBankForm = () => {
    clearBankFields();
    setBankLabelDraft('');
    setBankMakeDefault(false);
    setBankSaveForFuture(true);
    setBankMode('manual');
    setBankFormOpen(true);
    setBankMsg('Enter the new bank details — Save will store it for future bills.');
  };

  const markBankManual = () => {
    setBankMode('manual');
    setSelectedSavedBankId('');
    setBankMsg('');
  };

  const currentBankDetails = () => ({
    accountName: bankAccountName.trim(),
    bankName: bankName.trim(),
    accountNo: bankAccountNo.replace(/\s+/g, ''),
    ifsc: bankIfsc.replace(/\s+/g, '').toUpperCase(),
    upiId: bankUpiId.trim() || undefined
  });

  const handleSaveNewBankAccount = () => {
    const d = currentBankDetails();
    if (!d.accountName || !d.bankName || !d.accountNo || !d.ifsc) {
      setBankMsg('Please fill Account Name, Bank Name, Account Number and IFSC to save this bank account.');
      return;
    }
    const saved = addSavedBankAccount(d, { label: bankLabelDraft.trim() || undefined, makeDefault: bankMakeDefault });
    setSelectedSavedBankId(saved.id);
    setBankMode('saved');
    setBankFormOpen(false);
    setBankMsg(`Saved "${saved.label}" — it will appear in the saved list for future bills.`);
  };

  const handleDeleteSavedBank = async (id: string) => {
    const target = savedBankAccounts.find(b => b.id === id);
    if (!target) return;
    if (!await confirmDialog(`Remove saved bank "${target.label}"? Past invoices already printed keep their bank details.`)) return;
    deleteSavedBankAccount(id);
    if (selectedSavedBankId === id) clearBankFields();
    setBankMsg(`Removed saved bank "${target.label}".`);
  };

  // Helper to recalculate all rows cleanly when GST toggle or Supply Type changes
  const recalculateAllRows = (rows: InvoiceItem[], gstEnabled: boolean, interState: boolean): InvoiceItem[] =>
    rows.map(row => {
      const effectiveGst = gstEnabled ? (Number(row.gstRate) || 0) : 0;
      const calc = calculateLineGST(
        Number(row.quantity) || 0,
        Number(row.rate) || 0,
        Number(row.discount) || 0,
        effectiveGst,
        interState
      );
      return {
        ...row,
        gstRate: effectiveGst,
        taxableAmount: calc.taxableAmount,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalTax: calc.totalTax,
        lineTotal: calc.totalAmount,
      };
    });

  const handleToggleGstBill = (choice: boolean) => {
    setGstDrawerOpen(false);
    if (choice === isGstBill) return;
    setIsGstBill(choice);

    if (!choice) {
      // Save current per-row GST rates so switching back to Yes restores them
      const backup: Record<string, number> = {};
      items.forEach(it => {
        backup[it.id] = it.gstRate;
      });
      setSavedGstBackup(backup);
      setGstDrafts({});
      setTotalDrafts({});
      setActiveGstRowId(null);
      setItems(recalculateAllRows(items, false, isInterState));
    } else {
      const restored = items.map(it => {
        const prod = products.find(p => p.id === it.productId);
        const restoredRate = savedGstBackup[it.id] ?? prod?.gstRate ?? 18;
        return { ...it, gstRate: restoredRate };
      });
      setGstDrafts({});
      setTotalDrafts({});
      setItems(recalculateAllRows(restored, true, isInterState));
    }
  };

  const handleSupplyTypeChange = (interState: boolean) => {
    setIsInterState(interState);
    setTotalDrafts({});
    setItems(recalculateAllRows(items, isGstBill, interState));
  };

  // Handle product selection or changes
  const handleItemChange = (index: number, field: keyof InvoiceItem, value: any) => {
    const updated = [...items];
    const current = { ...updated[index], [field]: value };

    setTotalDrafts(prev => {
      if (!(current.id in prev)) return prev;
      const next = { ...prev };
      delete next[current.id];
      return next;
    });

    if (field === 'productId') {
      const prod = products.find(p => p.id === value);
      if (prod) {
        current.productName = prod.name;
        current.hsnCode = prod.hsnCode;
        current.rate = prod.sellingPrice;
        current.gstRate = isGstBill ? prod.gstRate : 0;
        current.unit = prod.unit;
        setGstDrafts(prev => {
          const next = { ...prev };
          delete next[current.id];
          return next;
        });
      }
    }

    const qty = Number(current.quantity) || 0;
    const rate = Number(current.rate) || 0;
    const disc = Number(current.discount) || 0;
    const gstRate = isGstBill ? (Number(current.gstRate) || 0) : 0;
    // CRITICAL FIX: write the coerced NUMBERS back onto the row. Previously
    // the raw input string (e.target.value) stayed on quantity/rate, which
    // later crashed the print modal/PDF (item.rate.toFixed is not a
    // function) and corrupted report totals via string concatenation.
    current.quantity = qty;
    current.rate = rate;
    current.discount = disc;
    current.gstRate = gstRate;

    const calc = calculateLineGST(qty, rate, disc, gstRate, isInterState);
    current.taxableAmount = calc.taxableAmount;
    current.cgstAmount = calc.cgstAmount;
    current.sgstAmount = calc.sgstAmount;
    current.igstAmount = calc.igstAmount;
    current.totalTax = calc.totalTax;
    current.lineTotal = calc.totalAmount;

    updated[index] = current;
    setItems(updated);
  };

  // Direct editable Line Total -> reverse-calculates Rate, Taxable & GST cleanly
  const handleManualTotalInput = (index: number, itemId: string, rawVal: string) => {
    if (rawVal !== '' && !/^\d*(\.\d{0,2})?$/.test(rawVal)) return;
    setTotalDrafts(prev => ({ ...prev, [itemId]: rawVal }));

    const targetTotal = rawVal === '' ? 0 : Math.max(0, Number(rawVal));
    const updated = [...items];
    const current = { ...updated[index] };

    const qty = Number(current.quantity) || 0;
    const disc = Number(current.discount) || 0;
    const gstRate = isGstBill ? (Number(current.gstRate) || 0) : 0;

    const lineTotal = Number(targetTotal.toFixed(2));
    const taxableAmount = gstRate > 0 ? Number((lineTotal / (1 + gstRate / 100)).toFixed(2)) : lineTotal;
    const totalTax = Number((lineTotal - taxableAmount).toFixed(2));
    const cgstAmount = isInterState ? 0 : Number((totalTax / 2).toFixed(2));
    const sgstAmount = isInterState ? 0 : Number((totalTax - cgstAmount).toFixed(2));
    const igstAmount = isInterState ? totalTax : 0;
    const derivedRate = qty > 0 ? Number(((taxableAmount + disc) / qty).toFixed(2)) : 0;

    current.rate = derivedRate;
    current.taxableAmount = taxableAmount;
    current.cgstAmount = cgstAmount;
    current.sgstAmount = sgstAmount;
    current.igstAmount = igstAmount;
    current.totalTax = totalTax;
    current.lineTotal = lineTotal;

    updated[index] = current;
    setItems(updated);
  };

  const handleManualGstInput = (index: number, itemId: string, rawVal: string) => {
    // Allow clean numeric + single decimal typing
    if (rawVal !== '' && !/^\d{0,2}(\.\d{0,2})?$|^100$/.test(rawVal)) return;
    setGstDrafts(prev => ({ ...prev, [itemId]: rawVal }));
    setActiveGstRowId(itemId);
    const parsed = rawVal === '' ? 0 : Math.min(100, Math.max(0, Number(rawVal)));
    handleItemChange(index, 'gstRate', parsed);
  };

  const applyGstRecommendation = (index: number, itemId: string, rateStr: string) => {
    const numRate = Number(rateStr) || 0;
    setGstDrafts(prev => ({ ...prev, [itemId]: rateStr }));
    handleItemChange(index, 'gstRate', numRate);
    setGstRateMemory(prev => saveGstRateToMemory(rateStr, prev));
    setActiveGstRowId(null);
  };

  const commitManualGstRow = (item: InvoiceItem) => {
    const draft = gstDrafts[item.id];
    const effective = draft !== undefined && draft !== '' ? Number(draft) : item.gstRate;
    if (isGstBill && !isNaN(effective)) {
      setGstRateMemory(prev => saveGstRateToMemory(effective, prev));
    }
    setActiveGstRowId(prev => (prev === item.id ? null : prev));
  };

  const addItemRow = () => {
    const prod = products[0];
    if (!prod) {
      showToast('No products available. Please add a product from Inventory first.');
      return;
    }
    const initialGst = isGstBill ? prod.gstRate : 0;
    const calc = calculateLineGST(1, prod.sellingPrice, 0, initialGst, isInterState);
    const newItem: InvoiceItem = {
      id: `item-${Date.now()}`,
      productId: prod.id,
      productName: prod.name,
      hsnCode: prod.hsnCode,
      quantity: 1,
      unit: prod.unit,
      rate: prod.sellingPrice,
      discount: 0,
      taxableAmount: calc.taxableAmount,
      gstRate: initialGst,
      cgstAmount: calc.cgstAmount,
      sgstAmount: calc.sgstAmount,
      igstAmount: calc.igstAmount,
      totalTax: calc.totalTax,
      lineTotal: calc.totalAmount,
      emptyCylindersReturned: 0
    };
    setItems([...items, newItem]);
  };

  const removeItemRow = (index: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== index));
  };

  // Calculations (Number-guarded so a legacy string field can never
  // string-concatenate into NaN/concatenated totals)
  const taxableTotal = Number(items.reduce((acc, i) => acc + (Number(i.taxableAmount) || 0), 0).toFixed(2));
  const cgstTotal = Number(items.reduce((acc, i) => acc + (Number(i.cgstAmount) || 0), 0).toFixed(2));
  const sgstTotal = Number(items.reduce((acc, i) => acc + (Number(i.sgstAmount) || 0), 0).toFixed(2));
  const igstTotal = Number(items.reduce((acc, i) => acc + (Number(i.igstAmount) || 0), 0).toFixed(2));
  const totalGst = Number(items.reduce((acc, i) => acc + (Number(i.totalTax) || 0), 0).toFixed(2));
  const rawGrandTotal = taxableTotal + totalGst;
  const roundedGrandTotal = Math.round(rawGrandTotal);
  const roundOff = Number((roundedGrandTotal - rawGrandTotal).toFixed(2));

  // Determine paid vs due
  const totalDueCalculated = roundedGrandTotal;
  const rawPaidNumber = amountPaidCustom !== ''
    ? (Number.isFinite(Number(amountPaidCustom)) ? Number(amountPaidCustom) : NaN)
    : (paymentMode === 'Credit' ? 0 : roundedGrandTotal);
  const amountPaidNumber = Number.isFinite(rawPaidNumber) ? Number(rawPaidNumber.toFixed(2)) : 0;
  const amountDue = Math.max(0, Number((roundedGrandTotal - amountPaidNumber).toFixed(2)));

  // Gapless GST numbering: LOWEST missing number among active (non-Cancelled)
  // invoices — deleting 003 makes the next bill 003 again, never a skip.
  const activeInvoiceNumbers = invoices.filter(inv => inv.status !== 'Cancelled').map(inv => inv.invoiceNumber);
  const newInvoiceNumber = getNextAvailableInvoiceNumber(activeInvoiceNumbers);
  const [saveToast, setSaveToast] = useState<string>('');

  useEffect(() => {
    if (!saveToast) return;
    const t = window.setTimeout(() => setSaveToast(''), 4500);
    return () => window.clearTimeout(t);
  }, [saveToast]);

  const handleGenerateInvoice = async (openPreview = true) => {
    if (!selectedCustomer) {
      showToast('Please add a customer first (left menu: Add New Customer), then create the bill.');
      return;
    }
    if (items.length === 0) {
      showToast('Please add at least one line item.');
      return;
    }

    // Validation (bugfix): previously qty 0/negative, cleared rates and
    // overpayments silently produced ₹0 or wrong invoices and consumed a
    // GST invoice number.
    const invalidItem = items.find(it => !(Number(it.quantity) > 0) || !(Number(it.rate) >= 0));
    if (invalidItem) {
      showToast('Each line item needs Quantity of at least 1 and a valid Rate (0 or more). Please fix the row and try again.');
      return;
    }
    if (!(roundedGrandTotal > 0)) {
      showToast('Invoice total must be greater than ₹0. Please add a valid item/rate.');
      return;
    }
    if (amountPaidCustom !== '' && !Number.isFinite(rawPaidNumber)) {
      showToast('Please enter a valid numeric Amount Paid.');
      return;
    }
    if (!Number.isFinite(amountPaidNumber) || amountPaidNumber < 0) {
      showToast('Amount Paid cannot be negative.');
      return;
    }
    if (amountPaidNumber > roundedGrandTotal) {
      showToast(`Amount Paid (₹${amountPaidNumber}) cannot exceed the invoice total (₹${roundedGrandTotal}).`);
      return;
    }
    // Bank block: empty is fine (nothing prints). Partially filled is not.
    if (showBankDetailsOnBill) {
      const anyBankTyped = Boolean(bankAccountName.trim() || bankName.trim() || bankAccountNo.trim() || bankIfsc.trim() || bankUpiId.trim());
      if (anyBankTyped && !(bankAccountNo.trim() && bankIfsc.trim())) {
        showToast('Bank details are partially filled. Please enter Account Number + IFSC, pick a saved bank, or turn Bank Details to "No".');
        return;
      }
    }

    // Final number recomputed AT SAVE from the latest persisted invoices
    // (localStorage is authoritative — another tab/device may have billed in
    // between): lowest missing active number, gapless even after deletions.
    const latestNumbers = (() => {
      try {
        const raw = localStorage.getItem('mae_lpg_invoices');
        const stored = raw ? JSON.parse(raw) : [];
        const arr = Array.isArray(stored) ? stored : [];
        const byNumber = new Map<string, string>();
        [...arr, ...invoices].forEach((inv: any) => {
          if (inv?.invoiceNumber && inv.status !== 'Cancelled') byNumber.set(inv.invoiceNumber, inv.invoiceNumber);
        });
        return [...byNumber.values()];
      } catch {
        return invoices.filter(inv => inv.status !== 'Cancelled').map(inv => inv.invoiceNumber);
      }
    })();
    const emptyBottlesCollected = Math.max(0, Number(emptyReturnedTotal) || 0);
    const cylinderIdx = items.findIndex(it => products.find(p => p.id === it.productId)?.category === 'LPG Cylinder');
    if (emptyBottlesCollected > 0 && cylinderIdx < 0) {
      showToast('Empty Cylinders Returned requires at least one LPG Cylinder line item on the invoice (or set Empty Returned to 0).');
      return;
    }

    // Atomic DB claim (Phase 2): if two devices save in the same second, only
    // one wins each number; the loser recomputes the next gapless number.
    // When Supabase/the claims table is unreachable we fall back to the local
    // gapless computation above (previous behaviour).
    let finalInvoiceNumber = getNextAvailableInvoiceNumber(latestNumbers);
    {
      const claimedFromDb = await supabaseRestService.fetchClaimedInvoiceNumbers('MAE/');
      const excluded = new Set<string>(claimedFromDb);
      let resolved = false;
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = getNextAvailableInvoiceNumber([...latestNumbers, ...excluded]);
        const claim = await supabaseRestService.claimInvoiceNumber(candidate, 'invoice');
        // Supabase unreachable -> keep the intentional local gapless fallback.
        if (claim.unavailable) { finalInvoiceNumber = candidate; resolved = true; break; }
        if (claim.claimed) { finalInvoiceNumber = candidate; resolved = true; break; }
        // claimed:false with unavailable:false -> another device won this
        // number; exclude it and try the next candidate. Never fall back to
        // a number that the claim explicitly proved was taken.
        excluded.add(candidate);
      }
      if (!resolved) {
        showToast('Number conflict: every candidate was claimed by another device. Please retry.');
        return;
      }
    }

    const updatedItems = items.map((it, idx) =>
      idx === cylinderIdx ? { ...it, emptyCylindersReturned: emptyBottlesCollected } : { ...it, emptyCylindersReturned: 0 }
    );

    if (isGstBill) {
      let nextMem = gstRateMemory;
      updatedItems.forEach(it => {
        nextMem = saveGstRateToMemory(it.gstRate, nextMem);
      });
      setGstRateMemory(nextMem);
    }

    const newInv: Invoice = {
      id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      invoiceNumber: finalInvoiceNumber,
      date: invoiceDate,
      dueDate: invoiceDate,
      type: isGstBill ? 'GST Tax Invoice' : 'Cash Memo',
      customerId: selectedCustomer.id,
      customerName: selectedCustomer.name,
      customerPhone: selectedCustomer.phone,
      customerAddress: selectedCustomer.address,
      customerGstin: manualGstinEnabled && manualCustomerGstin.trim()
        ? manualCustomerGstin.trim().toUpperCase()
        : selectedCustomer.gstin,
      supplierGstProfileId: selectedGstProfile?.id,
      supplierGstin: selectedGstProfile?.gstin,
      supplierLegalName: selectedGstProfile?.legalName,
      supplierTradeName: selectedGstProfile?.tradeName,
      supplierAddress: [selectedGstProfile?.addressLine1, selectedGstProfile?.addressLine2, selectedGstProfile?.city, selectedGstProfile?.pinCode]
        .filter(Boolean).join(', '),
      supplierStateCode: selectedGstProfile?.stateCode,
      customerState: selectedCustomer.state,
      customerStateCode: selectedCustomer.stateCode,
      placeOfSupply: `${selectedCustomer.state} (${selectedCustomer.stateCode})`,
      isInterState,
      items: updatedItems,
      taxableTotal,
      cgstTotal,
      sgstTotal,
      igstTotal,
      totalGst,
      roundOff,
      grandTotal: roundedGrandTotal,
      amountInWords: numberToWordsINR(roundedGrandTotal),
      amountPaid: amountPaidNumber,
      amountDue,
      paymentMode,
      paymentStatus: amountDue <= 0 ? 'PAID' : (amountPaidNumber > 0 ? 'PARTIAL' : 'UNPAID'),
      paymentDate: amountPaidNumber > 0 ? invoiceDate : undefined,
      status: amountDue <= 0 ? 'Paid' : (amountPaidNumber > 0 ? 'Partially Paid' : 'Unpaid'),
      emptyReturnedTotal: emptyBottlesCollected,
      createdBy: 'Billing Operator (Harish)',
      createdAt: new Date().toISOString(),
      bookingId: sourceBooking?.id,
      showBankDetails: showBankDetailsOnBill && Boolean(bankAccountNo.trim() && bankIfsc.trim()),
      bankDetails: showBankDetailsOnBill && bankAccountNo.trim() && bankIfsc.trim() ? {
        accountName: (bankAccountName || agency.name || '').trim(),
        bankName: bankName.trim(),
        accountNo: bankAccountNo.replace(/\s+/g, ''),
        ifsc: bankIfsc.replace(/\s+/g, '').toUpperCase(),
        upiId: bankUpiId.trim() || undefined,
      } : undefined,
      savedBankAccountId: bankMode === 'saved' && selectedSavedBankId ? selectedSavedBankId : undefined,
    };

    // A manually typed bank account can be saved for future bills (opt-out tickbox).
    if (newInv.showBankDetails && newInv.bankDetails && bankMode === 'manual' && bankSaveForFuture
      && newInv.bankDetails.accountName && newInv.bankDetails.bankName) {
      const saved = addSavedBankAccount(newInv.bankDetails, {
        label: bankLabelDraft.trim() || undefined,
        makeDefault: bankMakeDefault
      });
      newInv.savedBankAccountId = saved.id;
    }

    addInvoice(newInv);
    const toastMsg = `Bill #${finalInvoiceNumber} saved`;
    setSaveToast(`${toastMsg} successfully`);
    window.dispatchEvent(new CustomEvent('mae-toast', { detail: { text: toastMsg } }));
    setAmountPaidCustom('');

    // Billing confirmation is handled atomically inside addInvoice via newInv.bookingId.
    if (sourceBooking) {
      setSourceBooking(null);
    }

    if (!openPreview) {
      const defProd = products.find(p => p.category === 'LPG Cylinder') || products[0];
      if (defProd) {
        const gstR = isGstBill ? defProd.gstRate : 0;
        const c = calculateLineGST(1, defProd.sellingPrice, 0, gstR, isInterState);
        setItems([{
          id: `item-${Date.now()}`,
          productId: defProd.id,
          productName: defProd.name,
          hsnCode: defProd.hsnCode,
          quantity: 1,
          unit: defProd.unit,
          rate: defProd.sellingPrice,
          discount: 0,
          taxableAmount: c.taxableAmount,
          gstRate: gstR,
          cgstAmount: c.cgstAmount,
          sgstAmount: c.sgstAmount,
          igstAmount: c.igstAmount,
          totalTax: c.totalTax,
          lineTotal: c.totalAmount,
          emptyCylindersReturned: 0
        }]);
      }
      setEmptyReturnedTotal(0);
      setGstDrafts({});
      setTotalDrafts({});
    }

    onInvoiceCreated(newInv, openPreview);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center font-bold">
              <ReceiptText className="w-4 h-4" />
            </div>
            <h2 className="text-lg font-black text-slate-900 tracking-tight">
              {isGstBill ? 'Create GST Tax Invoice' : 'Create Non-GST Bill (Cash Memo)'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isGstBill
              ? 'Fast billing with manual GST % & saved rate suggestions, stock deduction, and WhatsApp dispatch'
              : 'Billing without GST tax calculation — clean Cash Memo / Estimate bill'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* Interactive "Is this GST Bill?" Yes/No Drawer */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setGstDrawerOpen(o => !o)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border font-bold shadow-xs transition-all cursor-pointer ${
                isGstBill
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                  : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
              }`}
              title="Click to choose Yes or No for GST billing"
            >
              <Percent className="w-3.5 h-3.5" />
              <span>Is this GST Bill?</span>
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-black uppercase ${
                isGstBill ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
              }`}>
                {isGstBill ? 'Yes' : 'No'}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${gstDrawerOpen ? 'rotate-180' : ''}`} />
            </button>

            {gstDrawerOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setGstDrawerOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 p-2 space-y-1.5">
                <p className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Select Billing Tax Mode
                </p>
                <button
                  type="button"
                  onClick={() => handleToggleGstBill(true)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                    isGstBill
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                      : 'bg-white border-slate-100 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div>
                    <p className="font-extrabold text-xs">Yes — GST Tax Bill</p>
                    <p className="text-[10px] text-slate-500">Enter GST % manually with saved suggestions</p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold text-[10px]">YES</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleGstBill(false)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                    !isGstBill
                      ? 'bg-amber-50 border-amber-400 text-amber-950'
                      : 'bg-white border-slate-100 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div>
                    <p className="font-extrabold text-xs">No — Without GST</p>
                    <p className="text-[10px] text-slate-500">Generate bill without GST (0% tax)</p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-amber-600 text-white font-bold text-[10px]">NO</span>
                </button>
                </div>
              </>
            )}
          </div>

          {isGstBill && (
            <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
              <span className="font-bold text-slate-700 whitespace-nowrap">Default GST % (all items):</span>
              <div className="relative flex items-center">
                <input
                  type="text"
                  inputMode="decimal"
                  value={defaultGstRate}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v !== '' && !/^\d{0,2}(\.\d{0,2})?$|^100$/.test(v)) return;
                    applyGstToAllItems(v);
                  }}
                  className="w-16 text-center font-bold bg-white border border-blue-300 rounded-lg py-1 pl-2 pr-5 text-slate-900 focus:border-blue-500 outline-none"
                  title="Type a GST % to apply to all line items at once"
                />
                <span className="absolute right-2 text-[11px] font-bold text-slate-400 pointer-events-none">%</span>
              </div>
              <div className="hidden sm:flex items-center gap-1">
                {['0','5','12','18','28'].map(r => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => applyGstToAllItems(r)}
                    className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${defaultGstRate === r ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-100'}`}
                    title={`Set all items to ${r}% GST`}
                  >
                    {r}%
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-500">Invoice No:</span>
            <span className="font-mono font-bold bg-blue-50 text-blue-900 px-2.5 py-1.5 rounded-lg border border-blue-200">
              {newInvoiceNumber}
            </span>
          </div>
        </div>
      </div>

      {/* Customer Selection & Meta Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <h3 className="font-bold text-sm text-slate-800 border-b pb-2">
          1. Party / Customer Details
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          {/* Customer Dropdown */}
          <div className="md:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">
              Select Customer / Business Party:
            </label>
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-semibold focus:border-blue-500 focus:bg-white outline-none"
            >
              {customers.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.category}) - Outstanding: ₹{c.outstandingBalance}
                </option>
              ))}
              {customers.length === 0 && (
                <option value="">No customers yet — add a customer first</option>
              )}
            </select>
            {customers.length === 0 && (
              <p className="mt-2 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                No customers yet. Please add your first customer from the left menu (Add New Customer), then create the bill.
              </p>
            )}
            <div className="flex justify-between items-center mt-1 text-[11px] text-slate-500">
              <span><strong>Phone:</strong> {selectedCustomer ? selectedCustomer.phone || '-' : '—'}</span>
              {selectedCustomer?.gstin && (
                <span className="text-blue-900 font-semibold">GSTIN: {selectedCustomer.gstin}</span>
              )}
            </div>
          </div>

          {/* Supplier GST profile (auto-loaded) + manual buyer GSTIN */}
          <div className="md:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Supplier GST Details (auto-load):</label>
            <select
              value={selectedGstProfile?.id || ''}
              onChange={(e) => setSelectedGstProfileId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-semibold focus:border-blue-500 outline-none"
            >
              {gstProfiles.length === 0 && <option value="">No GST profile — add one in Settings</option>}
              {gstProfiles.map(p => (
                <option key={p.id} value={p.id}>{p.label} — {p.gstin || 'no GSTIN'}</option>
              ))}
            </select>
            <div className="flex flex-col sm:flex-row gap-2 mt-2">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <label className="font-bold text-slate-700 text-[11px]">Buyer GSTIN (manual entry):</label>
                  <select
                    value={manualGstinEnabled ? 'yes' : 'no'}
                    onChange={(e) => toggleManualGstin(e.target.value === 'yes')}
                    className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-black text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={manualCustomerGstin}
                  onChange={(e) => setManualCustomerGstin(e.target.value.toUpperCase())}
                  disabled={!manualGstinEnabled}
                  maxLength={15}
                  placeholder={manualGstinEnabled ? 'Enter 15-digit GSTIN' : (selectedCustomer?.gstin || 'Using customer record GSTIN')}
                  className={`w-full border rounded-xl px-3 py-2 font-mono font-bold text-xs outline-none ${
                    manualGstinEnabled
                      ? 'bg-white border-emerald-400 text-slate-900 focus:border-blue-500'
                      : 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                  }`}
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  {manualGstinEnabled
                    ? 'Type the buyer GSTIN for this bill (max 15 characters).'
                    : `Using the GSTIN saved on ${selectedCustomer?.name || 'the customer'} record.`}
                </p>
              </div>
              {selectedGstProfile && (
                <div className="flex-1 text-[11px] text-slate-600 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                  <strong>{selectedGstProfile.tradeName || selectedGstProfile.legalName}</strong>
                  <br />GSTIN {selectedGstProfile.gstin || '—'} · {selectedGstProfile.state} ({selectedGstProfile.stateCode})
                </div>
              )}
            </div>
          </div>

          {/* Invoice Date */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">Invoice Date:</label>
            <input 
              type="date" 
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium focus:border-blue-500 outline-none"
            />
          </div>

          {/* Place of Supply / Inter-state toggle */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">Supply Type:</label>
            <select
              value={isInterState ? 'inter' : 'intra'}
              disabled={!isGstBill}
              onChange={(e) => handleSupplyTypeChange(e.target.value === 'inter')}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium focus:border-blue-500 outline-none disabled:opacity-60"
            >
              <option value="intra">Intra-State (Gujarat 24 - CGST+SGST)</option>
              <option value="inter">Inter-State (IGST)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Items Table */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex justify-between items-center border-b pb-2">
          <h3 className="font-bold text-sm text-slate-800">
            2. LPG Cylinders & Goods
          </h3>
          <button
            onClick={addItemRow}
            className="flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Item</span>
          </button>
        </div>

        <div className="overflow-visible">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="pb-2 w-2/5">Item / Cylinder Variant</th>
                <th className="pb-2 text-center w-24">HSN</th>
                <th className="pb-2 text-center w-28">Qty (Filled)</th>
                <th className="pb-2 text-right w-28">Rate (₹)</th>
                <th className="pb-2 text-center w-28">GST %</th>
                <th className="pb-2 text-right w-32">Total (₹)</th>
                <th className="pb-2 text-center w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item, idx) => {
                const currentProd = products.find(p => p.id === item.productId);
                return (
                  <tr key={item.id} className="align-middle">
                    <td className="py-2.5 pr-2">
                      <select
                        value={item.productId}
                        onChange={(e) => handleItemChange(idx, 'productId', e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2 font-medium text-slate-900 focus:bg-white outline-none"
                      >
                        {products.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Stock: {p.stockFilled} Filled) - ₹{p.sellingPrice}
                          </option>
                        ))}
                      </select>
                      {currentProd && currentProd.stockFilled < item.quantity && (
                        <span className="text-[10px] text-amber-600 flex items-center gap-1 mt-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          Low godown stock (Only {currentProd.stockFilled} available)
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-2 text-center font-mono text-[11px] text-slate-600">
                      {item.hsnCode}
                    </td>

                    <td className="py-2.5 px-2 text-center">
                      <input 
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                        className="w-20 text-center font-bold bg-slate-50 border border-slate-300 rounded-lg p-1.5 focus:bg-white outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-2 text-right">
                      <input 
                        type="number"
                        step="0.01"
                        value={item.rate}
                        onChange={(e) => handleItemChange(idx, 'rate', e.target.value)}
                        className="w-24 text-right font-medium bg-slate-50 border border-slate-300 rounded-lg p-1.5 focus:bg-white outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-2 text-center">
                      {!isGstBill ? (
                        <span className="inline-block px-2 py-1 rounded-lg bg-slate-100 text-slate-400 font-semibold text-[11px]">
                          0% (No GST)
                        </span>
                      ) : (
                        <div className="relative inline-block">
                          {(() => {
                            const displayVal = gstDrafts[item.id] !== undefined ? gstDrafts[item.id] : String(item.gstRate);
                            const query = (gstDrafts[item.id] ?? '').trim();
                            const suggestions = gstRateMemory.filter(entry =>
                              query === '' ? true : entry.rate.startsWith(query)
                            );
                            const isOpen = activeGstRowId === item.id;
                            return (
                              <>
                                <div className="relative flex items-center">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={displayVal}
                                    onFocus={() => setActiveGstRowId(item.id)}
                                    onBlur={() => {
                                      setTimeout(() => commitManualGstRow(item), 150);
                                    }}
                                    onChange={(e) => handleManualGstInput(idx, item.id, e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && suggestions.length > 0 && isOpen) {
                                        e.preventDefault();
                                        applyGstRecommendation(idx, item.id, suggestions[0].rate);
                                      } else if (e.key === 'Escape') {
                                        setActiveGstRowId(null);
                                      }
                                    }}
                                    placeholder="%"
                                    className="w-20 text-center font-bold bg-slate-50 border border-slate-300 rounded-lg py-1.5 pl-2 pr-5 text-slate-800 focus:bg-white focus:border-blue-500 outline-none"
                                    title="Enter manual GST % (saved percentages auto-recommend)"
                                  />
                                  <span className="absolute right-2 text-[11px] font-bold text-slate-400 pointer-events-none">%</span>
                                </div>

                                {isOpen && suggestions.length > 0 && (
                                  <div className="absolute left-1/2 -translate-x-1/2 mt-1.5 w-44 bg-white rounded-xl border border-slate-200 shadow-xl z-40 p-1.5 text-left">
                                    <div className="flex items-center gap-1 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                                      <Sparkles className="w-3 h-3 text-amber-500" />
                                      <span>Saved GST Rates</span>
                                    </div>
                                    <div className="max-h-40 overflow-y-auto space-y-0.5">
                                      {suggestions.map(entry => (
                                        <button
                                          key={entry.rate}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            applyGstRecommendation(idx, item.id, entry.rate);
                                          }}
                                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-blue-50 text-xs font-bold text-slate-800 cursor-pointer"
                                        >
                                          <span>{entry.rate}% GST</span>
                                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                                            {entry.count > 1 ? `Used ${entry.count}×` : 'Saved'}
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 pl-2 text-right">
                      <div className="relative inline-flex items-center">
                        <span className="absolute left-2 text-xs font-bold text-slate-400 pointer-events-none">₹</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={
                            totalDrafts[item.id] !== undefined
                              ? totalDrafts[item.id]
                              : item.lineTotal.toFixed(2)
                          }
                          onFocus={(e) => {
                            setTotalDrafts(prev => ({ ...prev, [item.id]: String(item.lineTotal) }));
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => {
                            setTotalDrafts(prev => {
                              const next = { ...prev };
                              delete next[item.id];
                              return next;
                            });
                          }}
                          onChange={(e) => handleManualTotalInput(idx, item.id, e.target.value)}
                          className="w-28 text-right font-black bg-slate-50 border border-slate-300 rounded-lg py-1.5 pl-5 pr-2 text-slate-900 focus:bg-white focus:border-blue-500 outline-none"
                          title="Edit Total (₹) directly — Rate & GST automatically reverse-calculate"
                        />
                      </div>
                    </td>

                    <td className="py-2.5 text-center">
                      <button
                        onClick={() => removeItemRow(idx)}
                        disabled={items.length <= 1}
                        className="text-slate-400 hover:text-rose-600 disabled:opacity-30 p-1"
                      >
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

      {/* Payment & Grand Total Card */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Payment Configuration */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <h3 className="font-bold text-sm text-slate-800 border-b pb-2">
            3. Payment Settlement
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Bill Payment Status:</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (paymentMode === 'Credit') setPaymentMode('Cash');
                    setAmountPaidCustom(String(roundedGrandTotal));
                  }}
                  className={`py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    roundedGrandTotal > 0 && amountDue <= 0
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  Paid (Full Amount)
                </button>
                <button
                  type="button"
                  onClick={() => setAmountPaidCustom('0')}
                  className={`py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    amountPaidNumber <= 0
                      ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-rose-50'
                  }`}
                >
                  Unpaid (Due)
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Payment Mode:</label>
              <div className="grid grid-cols-4 gap-2">
                {(['Credit', 'UPI', 'Cash', 'Bank Transfer'] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setPaymentMode(mode);
                      setAmountPaidCustom('');
                    }}
                    className={`py-2 text-xs font-bold rounded-xl border transition-all ${
                      paymentMode === mode 
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs' 
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {paymentMode !== 'Credit' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Amount Received Now (₹):
                  </label>
                  <input 
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={String(roundedGrandTotal)}
                    value={amountPaidCustom}
                    onChange={(e) => setAmountPaidCustom(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-bold focus:border-blue-500 outline-none"
                  />
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Empty Bottles Received (Nos):
                </label>
                <input 
                  type="number"
                  min="0"
                  value={emptyReturnedTotal}
                  onChange={(e) => setEmptyReturnedTotal(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl px-3 py-2 font-bold focus:bg-white outline-none"
                  title="Empty bottles/cylinders returned by customer during delivery or credit billing"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600">Amount Paid:</span>
                <span className="font-bold text-emerald-700">{formatINR(amountPaidNumber)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Balance Due (Credit):</span>
                <span className="font-bold text-amber-700">{formatINR(amountDue)}</span>
              </div>
              <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/70">
                Tracked internally in CRM Ledger &amp; Receipts only (not shown on customer bill).
              </p>
            </div>

            {/* Bank Details Option (shown at bottom of bill) — fields start EMPTY */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="flex items-center gap-1.5 font-bold text-slate-700"><Landmark className="w-4 h-4 text-blue-800" /> Bank Details on Bill (Bottom Section)</label>
                  <p className="text-[10px] text-slate-500">Fields stay empty until you pick a saved bank or add a new one. Saved banks can be reused on every bill.</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowBankDetailsOnBill(true)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${showBankDetailsOnBill ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBankDetailsOnBill(false)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${!showBankDetailsOnBill ? 'bg-slate-700 text-white border-slate-700' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
                  >
                    No
                  </button>
                </div>
              </div>

              {showBankDetailsOnBill && (
                <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-[11px] font-bold text-slate-700" htmlFor="saved-bank-select">Use saved bank:</label>
                    <select
                      id="saved-bank-select"
                      value={selectedSavedBankId}
                      onChange={e => handleSelectSavedBank(e.target.value)}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-800 outline-none focus:border-blue-500 min-w-[220px]"
                    >
                      <option value="">— Select saved bank (none) —</option>
                      {savedBankAccounts.map(b => (
                        <option key={b.id} value={b.id}>{b.label}{b.isDefault ? ' ★ Default' : ''}</option>
                      ))}
                    </select>
                    {selectedSavedBankId && (
                      <>
                        <button type="button" onClick={() => { setDefaultSavedBankAccount(selectedSavedBankId); setBankMsg('Saved as the default bank for future bills.'); }} className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border bg-white text-slate-700 border-slate-300 hover:bg-slate-50 cursor-pointer">★ Make Default</button>
                        <button type="button" onClick={() => handleDeleteSavedBank(selectedSavedBankId)} className="px-2 py-1.5 rounded-lg text-[11px] font-bold border bg-white text-rose-600 border-rose-200 hover:bg-rose-50 cursor-pointer" title="Remove this saved bank"><Trash2 className="w-3.5 h-3.5" /></button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={openNewBankForm}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border bg-amber-600 text-white border-amber-600 hover:bg-amber-500 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> New Bank Details
                    </button>
                  </div>

                  {bankMsg && (
                    <p className={`text-[11px] font-semibold rounded-lg px-2.5 py-1.5 border ${bankMsg.startsWith('Please') ? 'text-rose-700 bg-rose-50 border-rose-200' : 'text-emerald-700 bg-emerald-50 border-emerald-200'}`}>{bankMsg}</p>
                  )}

                  {bankMode === 'saved' && selectedSavedBankId && !bankFormOpen && (
                    <div className="text-[11px] text-slate-700 bg-white/80 border border-blue-100 rounded-lg p-2.5">
                      <p className="font-bold text-blue-900 mb-1">Saved bank selected — will print on this bill:</p>
                      <p><span className="text-slate-500">Bank:</span> <span className="font-semibold">{bankName}</span> &nbsp; <span className="text-slate-500">A/C Name:</span> <span className="font-semibold">{bankAccountName}</span></p>
                      <p><span className="text-slate-500">A/C No:</span> <span className="font-semibold font-mono">{bankAccountNo}</span> &nbsp; <span className="text-slate-500">IFSC:</span> <span className="font-semibold font-mono">{bankIfsc}</span>{bankUpiId ? <> &nbsp; <span className="text-slate-500">UPI:</span> <span className="font-semibold font-mono">{bankUpiId}</span></> : null}</p>
                    </div>
                  )}

                  {(bankFormOpen || bankMode === 'manual') && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Account Name *</label>
                          <input type="text" value={bankAccountName} onChange={e => { setBankAccountName(e.target.value); markBankManual(); }} placeholder="Account holder name" className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 outline-none focus:border-blue-500" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Bank Name *</label>
                          <input type="text" value={bankName} onChange={e => { setBankName(e.target.value); markBankManual(); }} placeholder="Bank name" className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 outline-none focus:border-blue-500" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Account Number *</label>
                          <input type="text" value={bankAccountNo} onChange={e => { setBankAccountNo(e.target.value); markBankManual(); }} placeholder="Account number" className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 font-mono outline-none focus:border-blue-500" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">IFSC Code *</label>
                          <input type="text" value={bankIfsc} onChange={e => { setBankIfsc(e.target.value); markBankManual(); }} placeholder="IFSC" className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 font-mono uppercase outline-none focus:border-blue-500" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">UPI ID (optional)</label>
                          <input type="text" value={bankUpiId} onChange={e => { setBankUpiId(e.target.value); markBankManual(); }} placeholder="e.g. business@upi" className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 font-mono outline-none focus:border-blue-500" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600 mb-1">Label for saved list (optional)</label>
                          <input type="text" value={bankLabelDraft} onChange={e => setBankLabelDraft(e.target.value)} placeholder="e.g. HDFC Current Account" className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 outline-none focus:border-blue-500" />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={bankSaveForFuture} onChange={e => setBankSaveForFuture(e.target.checked)} className="rounded" />
                          Save this bank for future bills
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" checked={bankMakeDefault} onChange={e => setBankMakeDefault(e.target.checked)} className="rounded" />
                          Make default bank
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={handleSaveNewBankAccount} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-bold bg-blue-600 text-white hover:bg-blue-500 cursor-pointer">
                          <Save className="w-3.5 h-3.5" /> Save Bank Account
                        </button>
                        <button type="button" onClick={() => { setBankFormOpen(false); clearBankFields(); setBankMsg(''); }} className="px-3 py-2 rounded-lg text-[11px] font-bold bg-white text-slate-600 border border-slate-300 hover:bg-slate-50 cursor-pointer">
                          Cancel
                        </button>
                        <span className="text-[10px] text-slate-500">Typing manually still works for this bill only — tick “Save” to reuse next time.</span>
                      </div>
                    </div>
                  )}

                  {bankMode === 'none' && !bankFormOpen && (
                    <p className="text-[11px] text-slate-500 bg-white/70 border border-dashed border-slate-300 rounded-lg px-2.5 py-2">
                      No bank selected — fields are empty. Pick a saved bank above, or click “+ New Bank Details” to add and save a new one. Leave empty to print the bill without bank details.
                    </p>
                  )}
                  <p className="text-[10px] text-slate-500">These details print at the bottom of the invoice/PDF only for this bill's snapshot.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* GST Tax Summary & Submit */}
        <div className="bg-gradient-to-br from-[#04102E] via-[#061A48] to-[#0B2259] text-white p-5 rounded-2xl shadow-xl border border-amber-400/30 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="font-bold text-sm text-amber-300 border-b border-amber-400/20 pb-2">
              Invoice Summary
            </h3>

            <div className="space-y-1.5 text-xs text-slate-200 mt-3">
              <div className="flex justify-between">
                <span>{isGstBill ? 'Taxable Base Value:' : 'Bill Subtotal (Non-GST):'}</span>
                <span className="font-medium text-white">{formatINR(taxableTotal)}</span>
              </div>
              {isGstBill ? (
                !isInterState ? (
                  <>
                    <div className="flex justify-between">
                      <span>Central GST (CGST):</span>
                      <span className="font-medium text-white">{formatINR(cgstTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>State GST (SGST):</span>
                      <span className="font-medium text-white">{formatINR(sgstTotal)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span>Integrated GST (IGST):</span>
                    <span className="font-medium text-white">{formatINR(igstTotal)}</span>
                  </div>
                )
              ) : (
                <div className="flex justify-between text-amber-200/90">
                  <span>GST Tax:</span>
                  <span className="font-semibold">Without GST (₹0.00)</span>
                </div>
              )}
              {roundOff !== 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>Round Off:</span>
                  <span>{roundOff.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-lg font-black text-white pt-2 border-t border-amber-400/25">
                <span>Grand Total:</span>
                <span className="text-amber-400">{formatINR(roundedGrandTotal)}</span>
              </div>
            </div>
          </div>

          {/* Save Bill actions */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => handleGenerateInvoice(false)}
              className="w-full bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#D97706] hover:from-[#B91C1C] hover:to-[#EA580C] text-white font-extrabold text-sm py-3 rounded-xl shadow-lg shadow-orange-600/35 border border-amber-300/40 transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Check className="w-5 h-5 text-amber-200" />
              <span>Save Bill</span>
            </button>
            <button
              type="button"
              onClick={() => handleGenerateInvoice(true)}
              className="w-full bg-white/10 hover:bg-white/20 text-amber-200 font-bold text-xs py-2.5 rounded-xl border border-amber-300/30 transition-all active:scale-98 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{isGstBill ? 'Save Bill & Preview Tax Invoice' : 'Save Bill & Preview Non-GST Bill'}</span>
            </button>
          </div>
          {saveToast && (
            <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 rounded-xl px-3 py-2">
              <Check className="w-4 h-4" /> {saveToast}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
