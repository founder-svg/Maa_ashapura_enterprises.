import { useState, useEffect, useCallback } from 'react';
import {
  AgencyProfile,
  AuditLogEntry,
  Booking,
  Customer,
  Delivery,
  DriveFileRecord,
  DriveId,
  Expense,
  InventoryMovement,
  Invoice,
  PaymentReceipt,
  Product,
  SalesAgentLocation,
  SalesVisitOrder,
  TallyMapping
} from '../types';
import {
  initialAgencyProfile,
  initialBookings,
  initialCustomers,
  initialDeliveries,
  initialExpenses,
  initialInvoices,
  initialMovements,
  initialProducts,
  initialReceipts,
  initialSalesTeam,
  initialSalesVisits
} from '../data/seedData';
import { defaultTallyMapping } from '../utils/tallyExporter';
import { driveService, initialDriveFiles } from '../services/driveService';
import { apiClient } from '../services/apiClient';
import { supabaseRestService } from '../services/supabaseClient';
import { githubDbService } from '../services/githubDbService';
import { MasterVaultPayload } from '../utils/disasterRecovery';

const STORAGE_KEYS = {
  AGENCY: 'mae_lpg_agency',
  CUSTOMERS: 'mae_lpg_customers',
  PRODUCTS: 'mae_lpg_products',
  INVOICES: 'mae_lpg_invoices',
  BOOKINGS: 'mae_lpg_bookings',
  DELIVERIES: 'mae_lpg_deliveries',
  MOVEMENTS: 'mae_lpg_movements',
  RECEIPTS: 'mae_lpg_receipts',
  EXPENSES: 'mae_lpg_expenses',
  SALES_TEAM: 'mae_lpg_sales_team',
  SALES_VISITS: 'mae_lpg_sales_visits',
  TALLY_MAP: 'mae_lpg_tally_map',
  DRIVE_FILES: 'mae_lpg_drive_files',
  AUDIT_LOGS: 'mae_lpg_audit_logs',
  LAST_SYNCED: 'mae_lpg_last_synced'
};

function getStored<T>(key: string, fallback: T): T {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : fallback;
  } catch {
    return fallback;
  }
}

function saveAndBroadcast<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mae-store-updated', { detail: { key } }));
    }
  } catch {}
}

/**
 * PHASE 1 GO-LIVE FACTORY RESET (runs exactly once, on first load after deploy):
 * clears all demo/test business data, keeps the agency profile, the product
 * catalog (opening stock) and all cloud backend connection keys
 * (GitHub DB / Supabase tokens), then writes a clean empty go-live state so
 * the app starts fresh for the client (first invoice = MAE/2026-27/00001).
 */
const FACTORY_EPOCH_KEY = 'mae_factory_epoch';
const FACTORY_EPOCH = 'phase1-golive-2026-12-06-v2';

function applyPhase1FactoryResetIfNeeded(): void {
  try {
    if (typeof window === 'undefined') return;
    if (localStorage.getItem(FACTORY_EPOCH_KEY) === FACTORY_EPOCH) return;

    let preservedAgency: AgencyProfile | null = null;
    try {
      const rawAgency = localStorage.getItem(STORAGE_KEYS.AGENCY);
      if (rawAgency) preservedAgency = JSON.parse(rawAgency) as AgencyProfile;
    } catch {}

    Object.values(STORAGE_KEYS).forEach((k) => localStorage.removeItem(k));
    const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

    write(STORAGE_KEYS.AGENCY, preservedAgency || initialAgencyProfile);
    write(STORAGE_KEYS.CUSTOMERS, []);
    write(STORAGE_KEYS.PRODUCTS, initialProducts);
    write(STORAGE_KEYS.INVOICES, []);
    write(STORAGE_KEYS.BOOKINGS, []);
    write(STORAGE_KEYS.DELIVERIES, []);
    write(STORAGE_KEYS.MOVEMENTS, []);
    write(STORAGE_KEYS.RECEIPTS, []);
    write(STORAGE_KEYS.EXPENSES, []);
    write(STORAGE_KEYS.SALES_TEAM, []);
    write(STORAGE_KEYS.SALES_VISITS, []);
    write(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping);
    write(STORAGE_KEYS.DRIVE_FILES, []);
    write(STORAGE_KEYS.AUDIT_LOGS, []);

    localStorage.setItem(FACTORY_EPOCH_KEY, FACTORY_EPOCH);
  } catch {}
}

applyPhase1FactoryResetIfNeeded();

export function useLPGStore() {
  const [agency, setAgencyState] = useState<AgencyProfile>(() => getStored(STORAGE_KEYS.AGENCY, initialAgencyProfile));
  const [customers, setCustomers] = useState<Customer[]>(() => getStored(STORAGE_KEYS.CUSTOMERS, initialCustomers));
  const [products, setProducts] = useState<Product[]>(() => getStored(STORAGE_KEYS.PRODUCTS, initialProducts));
  const [invoices, setInvoices] = useState<Invoice[]>(() => getStored(STORAGE_KEYS.INVOICES, initialInvoices));
  const [bookings, setBookings] = useState<Booking[]>(() => getStored(STORAGE_KEYS.BOOKINGS, initialBookings));
  const [deliveries, setDeliveries] = useState<Delivery[]>(() => getStored(STORAGE_KEYS.DELIVERIES, initialDeliveries));
  const [movements, setMovements] = useState<InventoryMovement[]>(() => getStored(STORAGE_KEYS.MOVEMENTS, initialMovements));
  const [receipts, setReceipts] = useState<PaymentReceipt[]>(() => getStored(STORAGE_KEYS.RECEIPTS, initialReceipts));
  const [expenses, setExpenses] = useState<Expense[]>(() => getStored(STORAGE_KEYS.EXPENSES, initialExpenses));
  const [salesTeam, setSalesTeam] = useState<SalesAgentLocation[]>(() => getStored(STORAGE_KEYS.SALES_TEAM, initialSalesTeam));
  const [salesVisits, setSalesVisits] = useState<SalesVisitOrder[]>(() => getStored(STORAGE_KEYS.SALES_VISITS, initialSalesVisits));
  const [tallyMapping, setTallyMappingState] = useState<TallyMapping>(() => getStored(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping));
  const [driveFiles, setDriveFiles] = useState<DriveFileRecord[]>(() => getStored(STORAGE_KEYS.DRIVE_FILES, initialDriveFiles));
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => getStored(STORAGE_KEYS.AUDIT_LOGS, []));
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() => localStorage.getItem(STORAGE_KEYS.LAST_SYNCED) || '');

  // Keep sibling hook consumers synchronized when another view updates localStorage
  useEffect(() => {
    const onStoreEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const key = detail?.key;
      if (!key || key === STORAGE_KEYS.AGENCY) setAgencyState(getStored(STORAGE_KEYS.AGENCY, initialAgencyProfile));
      if (!key || key === STORAGE_KEYS.CUSTOMERS) setCustomers(getStored(STORAGE_KEYS.CUSTOMERS, initialCustomers));
      if (!key || key === STORAGE_KEYS.PRODUCTS) setProducts(getStored(STORAGE_KEYS.PRODUCTS, initialProducts));
      if (!key || key === STORAGE_KEYS.INVOICES) setInvoices(getStored(STORAGE_KEYS.INVOICES, initialInvoices));
      if (!key || key === STORAGE_KEYS.BOOKINGS) setBookings(getStored(STORAGE_KEYS.BOOKINGS, initialBookings));
      if (!key || key === STORAGE_KEYS.DELIVERIES) setDeliveries(getStored(STORAGE_KEYS.DELIVERIES, initialDeliveries));
      if (!key || key === STORAGE_KEYS.MOVEMENTS) setMovements(getStored(STORAGE_KEYS.MOVEMENTS, initialMovements));
      if (!key || key === STORAGE_KEYS.RECEIPTS) setReceipts(getStored(STORAGE_KEYS.RECEIPTS, initialReceipts));
      if (!key || key === STORAGE_KEYS.EXPENSES) setExpenses(getStored(STORAGE_KEYS.EXPENSES, initialExpenses));
      if (!key || key === STORAGE_KEYS.SALES_TEAM) setSalesTeam(getStored(STORAGE_KEYS.SALES_TEAM, initialSalesTeam));
      if (!key || key === STORAGE_KEYS.SALES_VISITS) setSalesVisits(getStored(STORAGE_KEYS.SALES_VISITS, initialSalesVisits));
      if (!key || key === STORAGE_KEYS.TALLY_MAP) setTallyMappingState(getStored(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping));
      if (!key || key === STORAGE_KEYS.DRIVE_FILES) setDriveFiles(getStored(STORAGE_KEYS.DRIVE_FILES, initialDriveFiles));
      if (!key || key === STORAGE_KEYS.AUDIT_LOGS) setAuditLogs(getStored(STORAGE_KEYS.AUDIT_LOGS, []));
    };
    window.addEventListener('mae-store-updated', onStoreEvent);
    return () => window.removeEventListener('mae-store-updated', onStoreEvent);
  }, []);

  const recordAudit = useCallback((module: string, action: string, itemTitle: string, details: string) => {
    const entry: AuditLogEntry = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor_name: agency.proprietor || 'Bharatbhai Patel',
      actor_role: 'Owner / Operator',
      module,
      action,
      item_title: itemTitle,
      details,
      created_at: new Date().toISOString()
    };
    setAuditLogs(prev => {
      const next = [entry, ...prev].slice(0, 300);
      saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, next);
      apiClient.syncCollection('audit_logs', next, `Audit: ${action} ${itemTitle}`).catch(() => {});
      return next;
    });
  }, [agency.proprietor]);

  const setAgency = (nextAgency: AgencyProfile) => {
    setAgencyState(nextAgency);
    saveAndBroadcast(STORAGE_KEYS.AGENCY, nextAgency);
    apiClient.syncCollection('agency', nextAgency, 'Update agency profile').catch(() => {});
  };

  const setTallyMapping = (nextMap: TallyMapping) => {
    setTallyMappingState(nextMap);
    saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, nextMap);
    apiClient.syncCollection('tally_mapping', nextMap, 'Update Tally ledger mappings').catch(() => {});
  };

  // Create new invoice + trigger inventory/ledger updates + auto-archive PDF + sync backend
  const addInvoice = (newInv: Invoice) => {
    setInvoices(prev => {
      const next = [newInv, ...prev];
      saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
      apiClient.syncCollection('invoices', next, `Create GST Invoice ${newInv.invoiceNumber}`).catch(() => {});
      return next;
    });

    // 1. Update customer outstanding balance
    if (newInv.amountDue > 0) {
      setCustomers(prev => {
        const next = prev.map(c =>
          c.id === newInv.customerId
            ? { ...c, outstandingBalance: c.outstandingBalance + newInv.amountDue }
            : c
        );
        saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
        apiClient.syncCollection('customers', next, `Update balance for ${newInv.customerName}`).catch(() => {});
        return next;
      });
    }

    // 2. Adjust product inventory & log movements
    const newMovements: InventoryMovement[] = [];
    setProducts(prev => {
      const next = prev.map(prod => {
        const lineItem = newInv.items.find(i => i.productId === prod.id);
        if (lineItem && prod.trackInventory) {
          const emptyReturned = lineItem.emptyCylindersReturned || 0;
          newMovements.push({
            id: `mov-${Date.now()}-${prod.id}`,
            date: new Date().toISOString().replace('T', ' ').substring(0, 16),
            productId: prod.id,
            productName: prod.name,
            type: 'Sales Dispatch',
            quantity: lineItem.quantity,
            statusType: 'Filled',
            fromLocation: 'Karmdhara Main Godown',
            toLocation: `Customer (${newInv.customerName})`,
            referenceNo: newInv.invoiceNumber,
            performedBy: newInv.createdBy,
            remarks: 'Automated dispatch on invoice generation'
          });
          if (emptyReturned > 0) {
            newMovements.push({
              id: `mov-${Date.now()}-emp-${prod.id}`,
              date: new Date().toISOString().replace('T', ' ').substring(0, 16),
              productId: prod.id,
              productName: prod.name,
              type: 'Empty Return',
              quantity: emptyReturned,
              statusType: 'Empty',
              fromLocation: `Customer (${newInv.customerName})`,
              toLocation: 'Karmdhara Main Godown',
              referenceNo: newInv.invoiceNumber,
              performedBy: newInv.createdBy,
              remarks: 'Sound empty cylinders received back'
            });
          }
          return {
            ...prod,
            stockFilled: Math.max(0, prod.stockFilled - lineItem.quantity),
            stockEmpty: prod.stockEmpty + emptyReturned
          };
        }
        return prod;
      });
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Stock dispatch for ${newInv.invoiceNumber}`).catch(() => {});
      return next;
    });

    if (newMovements.length > 0) {
      setMovements(prev => {
        const next = [...newMovements, ...prev];
        saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
        apiClient.syncCollection('movements', next, `Cylinder movements for ${newInv.invoiceNumber}`).catch(() => {});
        return next;
      });
    }

    // 3. Record payment receipt if paid
    if (newInv.amountPaid > 0) {
      setReceipts(prev => {
        const newRec: PaymentReceipt = {
          id: `rec-${Date.now()}`,
          receiptNumber: `REC-${String(prev.length + 83).padStart(4, '0')}`,
          date: newInv.date,
          customerId: newInv.customerId,
          customerName: newInv.customerName,
          amount: newInv.amountPaid,
          paymentMode: newInv.paymentMode === 'Credit' ? 'Cash' : newInv.paymentMode,
          referenceNo: newInv.paymentReference || 'Direct Billing',
          invoiceNumber: newInv.invoiceNumber,
          receivedBy: newInv.createdBy
        };
        const next = [newRec, ...prev];
        saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
        apiClient.syncCollection('receipts', next, `Receipt for ${newInv.invoiceNumber}`).catch(() => {});
        return next;
      });
    }

    // 4. Auto-archive <10 KB Invoice Vector PDF into Cloud Drive & GitHub `archive/invoices/`
    driveService.archiveInvoicePdfRecord(newInv).then(driveRec => {
      if (driveRec) {
        setDriveFiles(prev => {
          const next = [driveRec, ...prev];
          saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
          apiClient.syncCollection('drive_files', next, `Drive archive index for ${newInv.invoiceNumber}`).catch(() => {});
          return next;
        });
      }
    }).catch(() => {});

    recordAudit('Billing', 'INVOICE_CREATED', newInv.invoiceNumber, `Billed ₹${newInv.grandTotal.toFixed(2)} to ${newInv.customerName}`);
  };

  const addPaymentReceipt = (receipt: PaymentReceipt, invoiceId?: string) => {
    setReceipts(prev => {
      const next = [receipt, ...prev];
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Receipt ${receipt.receiptNumber}`).catch(() => {});
      return next;
    });

    setCustomers(prev => {
      const next = prev.map(c =>
        c.id === receipt.customerId
          ? { ...c, outstandingBalance: Math.max(0, c.outstandingBalance - receipt.amount) }
          : c
      );
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Payment received from ${receipt.customerName}`).catch(() => {});
      return next;
    });

    // Update linked invoice if provided
    if (invoiceId) {
      setInvoices(prev => {
        const next = prev.map(inv => {
          if (inv.id === invoiceId) {
            const newPaid = inv.amountPaid + receipt.amount;
            const newDue = Math.max(0, inv.grandTotal - newPaid);
            const newStatus: Invoice['status'] = newDue <= 0 ? 'Paid' : 'Partially Paid';
            return { ...inv, amountPaid: newPaid, amountDue: newDue, status: newStatus };
          }
          return inv;
        });
        saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
        apiClient.syncCollection('invoices', next, `Update invoice payment ${receipt.receiptNumber}`).catch(() => {});
        return next;
      });
    }

    // Update Godown Empty Cylinder Stock if empty bottles were collected during payment
    const emptiesCollected = Number(receipt.emptyCylindersReturned) || 0;
    if (emptiesCollected > 0) {
      const targetProdId = receipt.cylinderProductId || products.find(p => p.category === 'LPG Cylinder')?.id;
      const targetProd = products.find(p => p.id === targetProdId);
      if (targetProd) {
        setProducts(prev => {
          const next = prev.map(p =>
            p.id === targetProd.id
              ? { ...p, stockEmpty: p.stockEmpty + emptiesCollected }
              : p
          );
          saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
          apiClient.syncCollection('products', next, `Empty bottle return during payment ${receipt.receiptNumber}`).catch(() => {});
          return next;
        });

        const emptyMovement: InventoryMovement = {
          id: `mov-${Date.now()}-pay-emp`,
          date: new Date().toISOString().replace('T', ' ').substring(0, 16),
          productId: targetProd.id,
          productName: targetProd.name,
          type: 'Empty Return',
          quantity: emptiesCollected,
          statusType: 'Empty',
          fromLocation: `Customer (${receipt.customerName})`,
          toLocation: 'Karmdhara Main Godown',
          referenceNo: receipt.receiptNumber,
          performedBy: receipt.receivedBy,
          remarks: `Empty bottles collected at payment (${receipt.paymentMode})`
        };
        setMovements(prev => {
          const next = [emptyMovement, ...prev];
          saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
          apiClient.syncCollection('movements', next, `Empty return movement ${receipt.receiptNumber}`).catch(() => {});
          return next;
        });
      }
    }

    recordAudit('Payments', 'RECEIPT_RECORDED', receipt.receiptNumber, `Collected ₹${receipt.amount} from ${receipt.customerName}${emptiesCollected > 0 ? ` + ${emptiesCollected} empty bottle(s)` : ''}`);
  };

  const addCustomer = (customer: Customer) => {
    setCustomers(prev => {
      const next = [customer, ...prev];
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Add customer ${customer.name}`).catch(() => {});
      return next;
    });
    recordAudit('Customers', 'CUSTOMER_ADDED', customer.name, `Registered ${customer.category} customer`);

    // Also archive a customer record into Drive memory (system + cloud/drive)
    const driveRecord: DriveFileRecord = {
      id: `df-cust-${Date.now()}`,
      title: `Customer Master - ${customer.name}`,
      file_name: `Customer_${customer.code || customer.id}_${customer.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`,
      folder_category: 'Customer Records',
      drive_id: 'drive_a',
      drive_provider: githubDbService.isWriteEnabled() ? 'github_drive' : 'local_drive',
      file_size_kb: 2,
      uploaded_by: agency.proprietor || 'CRM Operator',
      uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
      is_deleted: false,
      entity_type: 'customer',
      entity_id: customer.id,
      web_view_link: 'https://github.com/founder-svg/Maa_ashapura_enterprises./tree/main/database/data'
    };
    // Save to drive index (and sync drive_files to cloud/GitHub DB)
    setDriveFiles(prev => {
      const next = [driveRecord, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Add drive document ${driveRecord.file_name}`).catch(() => {});
      return next;
    });
  };

  const updateCustomer = (updated: Customer) => {
    setCustomers(prev => {
      const next = prev.map(c => c.id === updated.id ? updated : c);
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Update customer ${updated.name}`).catch(() => {});
      return next;
    });
    recordAudit('Customers', 'CUSTOMER_UPDATED', updated.name, `Updated customer profile (${updated.phone})`);
  };

  const deleteCustomer = (customerId: string) => {
    const target = customers.find(c => c.id === customerId);
    setCustomers(prev => {
      const next = prev.filter(c => c.id !== customerId);
      saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, next);
      apiClient.syncCollection('customers', next, `Delete customer ${target?.name || customerId}`).catch(() => {});
      return next;
    });
    recordAudit('Customers', 'CUSTOMER_DELETED', target?.name || customerId, 'Removed customer record');
  };

  const updateInvoice = (updated: Invoice) => {
    setInvoices(prev => {
      const next = prev.map(i => i.id === updated.id ? updated : i);
      saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
      apiClient.syncCollection('invoices', next, `Update invoice ${updated.invoiceNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Billing', 'INVOICE_UPDATED', updated.invoiceNumber, `Edited invoice total ₹${updated.grandTotal.toFixed(2)}`);
  };

  const deleteInvoice = (invoiceId: string) => {
    const target = invoices.find(i => i.id === invoiceId);
    setInvoices(prev => {
      const next = prev.filter(i => i.id !== invoiceId);
      saveAndBroadcast(STORAGE_KEYS.INVOICES, next);
      apiClient.syncCollection('invoices', next, `Delete invoice ${target?.invoiceNumber || invoiceId}`).catch(() => {});
      return next;
    });
    recordAudit('Billing', 'INVOICE_DELETED', target?.invoiceNumber || invoiceId, 'Deleted GST invoice');
  };

  const addProduct = (product: Product) => {
    setProducts(prev => {
      const next = [product, ...prev];
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Add product ${product.name}`).catch(() => {});
      return next;
    });
    recordAudit('Inventory', 'PRODUCT_ADDED', product.name, `Added ${product.category} (${product.sku})`);
  };

  const updateProduct = (updated: Product) => {
    setProducts(prev => {
      const next = prev.map(p => p.id === updated.id ? updated : p);
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Update product ${updated.name}`).catch(() => {});
      return next;
    });
    recordAudit('Inventory', 'PRODUCT_UPDATED', updated.name, `Updated rate ₹${updated.sellingPrice}`);
  };

  const deleteProduct = (productId: string) => {
    const target = products.find(p => p.id === productId);
    setProducts(prev => {
      const next = prev.filter(p => p.id !== productId);
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Delete product ${target?.name || productId}`).catch(() => {});
      return next;
    });
    recordAudit('Inventory', 'PRODUCT_DELETED', target?.name || productId, 'Deleted product SKU');
  };

  const deleteMovement = (movementId: string) => {
    setMovements(prev => {
      const next = prev.filter(m => m.id !== movementId);
      saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
      apiClient.syncCollection('movements', next, `Delete stock movement ${movementId}`).catch(() => {});
      return next;
    });
  };

  const updatePaymentReceipt = (updated: PaymentReceipt) => {
    setReceipts(prev => {
      const next = prev.map(r => r.id === updated.id ? updated : r);
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Update receipt ${updated.receiptNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Payments', 'RECEIPT_UPDATED', updated.receiptNumber, `Updated receipt ₹${updated.amount} (${updated.paymentMode})`);
  };

  const deletePaymentReceipt = (receiptId: string) => {
    const target = receipts.find(r => r.id === receiptId);
    setReceipts(prev => {
      const next = prev.filter(r => r.id !== receiptId);
      saveAndBroadcast(STORAGE_KEYS.RECEIPTS, next);
      apiClient.syncCollection('receipts', next, `Delete receipt ${target?.receiptNumber || receiptId}`).catch(() => {});
      return next;
    });
    recordAudit('Payments', 'RECEIPT_DELETED', target?.receiptNumber || receiptId, 'Deleted payment receipt');
  };

  const adjustStock = (productId: string, deltaFilled: number, deltaEmpty: number, deltaDamaged: number, remarks: string) => {
    let prodName = '';
    setProducts(prev => {
      const next = prev.map(p => {
        if (p.id === productId) {
          prodName = p.name;
          return {
            ...p,
            stockFilled: Math.max(0, p.stockFilled + deltaFilled),
            stockEmpty: Math.max(0, p.stockEmpty + deltaEmpty),
            stockDamaged: Math.max(0, p.stockDamaged + deltaDamaged)
          };
        }
        return p;
      });
      saveAndBroadcast(STORAGE_KEYS.PRODUCTS, next);
      apiClient.syncCollection('products', next, `Adjust stock for ${prodName || productId}`).catch(() => {});
      return next;
    });

    const prod = products.find(p => p.id === productId);
    if (prod) {
      const movement: InventoryMovement = {
        id: `mov-${Date.now()}`,
        date: new Date().toISOString().replace('T', ' ').substring(0, 16),
        productId,
        productName: prod.name,
        type: 'Adjustment',
        quantity: Math.abs(deltaFilled || deltaEmpty || deltaDamaged),
        statusType: deltaFilled !== 0 ? 'Filled' : (deltaEmpty !== 0 ? 'Empty' : 'Damaged'),
        fromLocation: 'Godown Stock',
        toLocation: 'Godown Stock',
        performedBy: 'Godown Manager',
        remarks: remarks || 'Stock physical audit & verification'
      };
      setMovements(prev => {
        const next = [movement, ...prev];
        saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, next);
        apiClient.syncCollection('movements', next, `Stock audit movement for ${prod.name}`).catch(() => {});
        return next;
      });
      recordAudit('Inventory', 'STOCK_ADJUSTED', prod.name, remarks || 'Manual stock adjustment');
    }
  };

  const addBooking = (b: Booking) => {
    setBookings(prev => {
      const next = [b, ...prev];
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `New booking ${b.bookingNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Bookings', 'BOOKING_CREATED', b.bookingNumber, `${b.customerName} (${b.quantity}x ${b.productName})`);
  };

  const updateBookingStatus = (id: string, status: Booking['status']) => {
    setBookings(prev => {
      const next = prev.map(b => b.id === id ? { ...b, status } : b);
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Booking ${id} -> ${status}`).catch(() => {});
      return next;
    });
  };

  const updateBooking = (updated: Booking) => {
    setBookings(prev => {
      const next = prev.map(b => b.id === updated.id ? updated : b);
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Update booking ${updated.bookingNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Bookings', 'BOOKING_UPDATED', updated.bookingNumber, `Updated booking (${updated.customerName})`);
  };

  const deleteBooking = (bookingId: string) => {
    const target = bookings.find(b => b.id === bookingId);
    setBookings(prev => {
      const next = prev.filter(b => b.id !== bookingId);
      saveAndBroadcast(STORAGE_KEYS.BOOKINGS, next);
      apiClient.syncCollection('bookings', next, `Delete booking ${target?.bookingNumber || bookingId}`).catch(() => {});
      return next;
    });
    recordAudit('Bookings', 'BOOKING_DELETED', target?.bookingNumber || bookingId, 'Deleted booking');
  };

  const addDelivery = (d: Delivery) => {
    setDeliveries(prev => {
      const next = [d, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Delivery run ${d.deliveryNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Deliveries', 'DELIVERY_CREATED', d.deliveryNumber, `Assigned ${d.quantity}x ${d.productName} to ${d.assignedStaff}`);
  };

  const updateDelivery = (updated: Delivery) => {
    setDeliveries(prev => {
      const next = prev.map(d => d.id === updated.id ? updated : d);
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Update delivery ${updated.deliveryNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Deliveries', 'DELIVERY_UPDATED', updated.deliveryNumber, `Updated delivery run (${updated.status})`);
  };

  const deleteDelivery = (deliveryId: string) => {
    const target = deliveries.find(d => d.id === deliveryId);
    setDeliveries(prev => {
      const next = prev.filter(d => d.id !== deliveryId);
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Delete delivery ${target?.deliveryNumber || deliveryId}`).catch(() => {});
      return next;
    });
    recordAudit('Deliveries', 'DELIVERY_DELETED', target?.deliveryNumber || deliveryId, 'Deleted delivery run');
  };

  const completeDelivery = (deliveryId: string, emptyCollected: number, paymentCollected: number) => {
    setDeliveries(prev => {
      const next = prev.map(d =>
        d.id === deliveryId
          ? {
              ...d,
              status: 'Delivered' as const,
              filledDelivered: d.quantity,
              emptyCollected,
              paymentCollected,
              deliveredAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          : d
      );
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Complete delivery ${deliveryId}`).catch(() => {});
      return next;
    });
  };

  const addExpense = (e: Expense) => {
    setExpenses(prev => {
      const next = [e, ...prev];
      saveAndBroadcast(STORAGE_KEYS.EXPENSES, next);
      apiClient.syncCollection('expenses', next, `Record expense ${e.category}`).catch(() => {});
      return next;
    });
    recordAudit('Expenses', 'EXPENSE_ADDED', e.voucherNo, `₹${e.amount} - ${e.description}`);
  };

  const updateExpense = (updated: Expense) => {
    setExpenses(prev => {
      const next = prev.map(e => e.id === updated.id ? updated : e);
      saveAndBroadcast(STORAGE_KEYS.EXPENSES, next);
      apiClient.syncCollection('expenses', next, `Update expense ${updated.voucherNo}`).catch(() => {});
      return next;
    });
    recordAudit('Expenses', 'EXPENSE_UPDATED', updated.voucherNo, `Updated expense ₹${updated.amount}`);
  };

  const deleteExpense = (expenseId: string) => {
    const target = expenses.find(e => e.id === expenseId);
    setExpenses(prev => {
      const next = prev.filter(e => e.id !== expenseId);
      saveAndBroadcast(STORAGE_KEYS.EXPENSES, next);
      apiClient.syncCollection('expenses', next, `Delete expense ${target?.voucherNo || expenseId}`).catch(() => {});
      return next;
    });
    recordAudit('Expenses', 'EXPENSE_DELETED', target?.voucherNo || expenseId, 'Deleted expense voucher');
  };

  // Salesman Team & Live GPS Field Tracking
  const addSalesAgent = (agent: SalesAgentLocation) => {
    setSalesTeam(prev => {
      const next = [agent, ...prev];
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Add salesman ${agent.name}`).catch(() => {});
      return next;
    });
    recordAudit('Sales Tracking', 'SALESMAN_ADDED', agent.name, `Registered field executive (${agent.phone})`);
  };

  const updateSalesAgent = (updated: SalesAgentLocation) => {
    setSalesTeam(prev => {
      const next = prev.map(a => a.id === updated.id ? updated : a);
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Update salesman ${updated.name}`).catch(() => {});
      return next;
    });
  };

  const updateSalesAgentLocation = (
    agentId: string,
    coords: { latitude: number; longitude: number; accuracyMeters?: number; areaName?: string; status?: SalesAgentLocation['status'] }
  ) => {
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    setSalesTeam(prev => {
      const next = prev.map(a =>
        a.id === agentId
          ? {
              ...a,
              latitude: Number(coords.latitude.toFixed(6)),
              longitude: Number(coords.longitude.toFixed(6)),
              accuracyMeters: coords.accuracyMeters ?? a.accuracyMeters,
              areaName: coords.areaName || a.areaName,
              status: coords.status || 'Live Tracking',
              lastUpdatedAt: timestamp
            }
          : a
      );
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `GPS Ping ${agentId} @ ${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}`).catch(() => {});
      return next;
    });
  };

  const deleteSalesAgent = (agentId: string) => {
    const target = salesTeam.find(a => a.id === agentId);
    setSalesTeam(prev => {
      const next = prev.filter(a => a.id !== agentId);
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Remove salesman ${target?.name || agentId}`).catch(() => {});
      return next;
    });
    recordAudit('Sales Tracking', 'SALESMAN_DELETED', target?.name || agentId, 'Removed salesman from GPS tracker');
  };

  const addSalesVisit = (visit: SalesVisitOrder) => {
    setSalesVisits(prev => {
      const next = [visit, ...prev];
      saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
      apiClient.syncCollection('sales_visits', next, `Field visit ${visit.visitNumber} (${visit.hotelName})`).catch(() => {});
      return next;
    });
    // Increment salesman visit counter + update latest GPS if provided
    setSalesTeam(prev => {
      const next = prev.map(a =>
        a.id === visit.salesmanId
          ? {
              ...a,
              visitsToday: a.visitsToday + 1,
              ordersBookedToday: visit.visitOutcome === 'Order Confirmed' ? a.ordersBookedToday + 1 : a.ordersBookedToday,
              latitude: visit.latitude ?? a.latitude,
              longitude: visit.longitude ?? a.longitude,
              areaName: visit.locationText || a.areaName,
              status: 'On Field Visit' as const,
              lastUpdatedAt: visit.visitTime
            }
          : a
      );
      saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, next);
      apiClient.syncCollection('sales_team', next, `Check-in by ${visit.salesmanName}`).catch(() => {});
      return next;
    });
    supabaseRestService.pushSalesVisitRow(visit).catch(() => {});
    recordAudit('Sales Tracking', 'FIELD_VISIT_LOGGED', visit.hotelName, `${visit.salesmanName} • ${visit.orderDetails}`);
  };

  const updateSalesVisit = (updated: SalesVisitOrder) => {
    setSalesVisits(prev => {
      const next = prev.map(v => v.id === updated.id ? updated : v);
      saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
      apiClient.syncCollection('sales_visits', next, `Update field visit ${updated.visitNumber}`).catch(() => {});
      return next;
    });
    recordAudit('Sales Tracking', 'FIELD_VISIT_UPDATED', updated.visitNumber, `Updated order/location for ${updated.hotelName}`);
  };

  const deleteSalesVisit = (visitId: string) => {
    const target = salesVisits.find(v => v.id === visitId);
    setSalesVisits(prev => {
      const next = prev.filter(v => v.id !== visitId);
      saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, next);
      apiClient.syncCollection('sales_visits', next, `Delete field visit ${target?.visitNumber || visitId}`).catch(() => {});
      return next;
    });
    recordAudit('Sales Tracking', 'FIELD_VISIT_DELETED', target?.visitNumber || visitId, 'Deleted field visit log');
  };

  const updateDriveFile = (fileId: string, updates: Partial<DriveFileRecord>) => {
    setDriveFiles(prev => {
      const next = prev.map(f => f.id === fileId ? { ...f, ...updates } : f);
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Update drive record ${fileId}`).catch(() => {});
      return next;
    });
  };

  // Cloud Drive File Management
  const addDriveFile = (record: DriveFileRecord) => {
    setDriveFiles(prev => {
      const next = [record, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Add drive document ${record.file_name}`).catch(() => {});
      return next;
    });
  };

  const moveDriveFile = (fileId: string, targetDriveId: DriveId) => {
    setDriveFiles(prev => {
      const next = prev.map(f => f.id === fileId ? { ...f, drive_id: targetDriveId, is_deleted: targetDriveId === 'recycle_bin' } : f);
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Move file ${fileId} -> ${targetDriveId}`).catch(() => {});
      return next;
    });
  };

  const deleteDriveFile = (fileId: string, permanent = false) => {
    setDriveFiles(prev => {
      const target = prev.find(f => f.id === fileId);
      let next: DriveFileRecord[];
      if (!target) return prev;
      if (permanent || target.is_deleted || target.drive_id === 'recycle_bin') {
        next = prev.filter(f => f.id !== fileId);
      } else {
        next = prev.map(f =>
          f.id === fileId
            ? {
                ...f,
                is_deleted: true,
                original_drive: f.drive_id,
                drive_id: 'recycle_bin' as DriveId,
                deleted_at: new Date().toISOString().replace('T', ' ').slice(0, 16)
              }
            : f
        );
      }
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Delete file ${target.file_name}`).catch(() => {});
      return next;
    });
  };

  const restoreDriveFile = (fileId: string) => {
    setDriveFiles(prev => {
      const next = prev.map(f =>
        f.id === fileId
          ? {
              ...f,
              is_deleted: false,
              drive_id: f.original_drive || ('drive_a' as DriveId),
              deleted_at: undefined
            }
          : f
      );
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, `Restore file ${fileId}`).catch(() => {});
      return next;
    });
  };

  const emptyRecycleBin = () => {
    setDriveFiles(prev => {
      const next = prev.filter(f => !f.is_deleted && f.drive_id !== 'recycle_bin');
      saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, next);
      apiClient.syncCollection('drive_files', next, 'Empty Recycle Bin').catch(() => {});
      return next;
    });
  };

  // Full Cloud Pull (from GitHub Raw/API, Express, or Supabase)
  const syncPullFromCloud = async (): Promise<{ ok: boolean; source: string; updatedCount: number }> => {
    setSyncStatus('syncing');
    try {
      const pairs: Array<[string, (v: any) => void, string]> = [
        ['agency', setAgencyState, STORAGE_KEYS.AGENCY],
        ['customers', setCustomers, STORAGE_KEYS.CUSTOMERS],
        ['products', setProducts, STORAGE_KEYS.PRODUCTS],
        ['invoices', setInvoices, STORAGE_KEYS.INVOICES],
        ['bookings', setBookings, STORAGE_KEYS.BOOKINGS],
        ['deliveries', setDeliveries, STORAGE_KEYS.DELIVERIES],
        ['movements', setMovements, STORAGE_KEYS.MOVEMENTS],
        ['receipts', setReceipts, STORAGE_KEYS.RECEIPTS],
        ['expenses', setExpenses, STORAGE_KEYS.EXPENSES],
        ['sales_team', setSalesTeam, STORAGE_KEYS.SALES_TEAM],
        ['sales_visits', setSalesVisits, STORAGE_KEYS.SALES_VISITS],
        ['tally_mapping', setTallyMappingState, STORAGE_KEYS.TALLY_MAP],
        ['drive_files', setDriveFiles, STORAGE_KEYS.DRIVE_FILES],
        ['audit_logs', setAuditLogs, STORAGE_KEYS.AUDIT_LOGS]
      ];

      let updatedCount = 0;
      let lastSource = 'none';
      for (const [col, setter, lsKey] of pairs) {
        const res = await apiClient.pullCollection<any>(col);
        if (res.data !== null) {
          setter(res.data);
          saveAndBroadcast(lsKey, res.data);
          updatedCount++;
          lastSource = res.source;
        }
      }

      const now = new Date().toISOString();
      localStorage.setItem(STORAGE_KEYS.LAST_SYNCED, now);
      setLastSyncedAt(now);
      setSyncStatus(updatedCount > 0 ? 'synced' : 'error');
      return { ok: updatedCount > 0, source: lastSource, updatedCount };
    } catch {
      setSyncStatus('error');
      return { ok: false, source: 'error', updatedCount: 0 };
    }
  };

  // Full Cloud Push (commits all JSON collections to GitHub / Express / Supabase)
  const syncPushAllToCloud = async (): Promise<{ ok: boolean; synced: number; errors: string[] }> => {
    setSyncStatus('syncing');
    const collections: Array<[string, unknown]> = [
      ['agency', agency],
      ['customers', customers],
      ['products', products],
      ['invoices', invoices],
      ['bookings', bookings],
      ['deliveries', deliveries],
      ['movements', movements],
      ['receipts', receipts],
      ['expenses', expenses],
      ['sales_team', salesTeam],
      ['sales_visits', salesVisits],
      ['tally_mapping', tallyMapping],
      ['drive_files', driveFiles],
      ['audit_logs', auditLogs]
    ];

    let synced = 0;
    const errors: string[] = [];
    for (const [name, payload] of collections) {
      const res = await apiClient.syncCollection(name, payload, `Full CRM Cloud Sync: ${name}`);
      if (res.ok && res.target !== 'local_cache') {
        synced++;
      } else if (res.error) {
        errors.push(`${name}: ${res.error}`);
      }
    }

    const now = new Date().toISOString();
    localStorage.setItem(STORAGE_KEYS.LAST_SYNCED, now);
    setLastSyncedAt(now);
    setSyncStatus(errors.length === 0 ? 'synced' : 'error');
    return { ok: errors.length === 0 && synced > 0, synced, errors };
  };

  // Restore full system from Disaster Recovery Vault JSON
  const restoreFromVault = (vault: Partial<MasterVaultPayload>) => {
    if (vault.agency) { setAgencyState(vault.agency); saveAndBroadcast(STORAGE_KEYS.AGENCY, vault.agency); }
    if (vault.customers) { setCustomers(vault.customers); saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, vault.customers); }
    if (vault.products) { setProducts(vault.products); saveAndBroadcast(STORAGE_KEYS.PRODUCTS, vault.products); }
    if (vault.invoices) { setInvoices(vault.invoices); saveAndBroadcast(STORAGE_KEYS.INVOICES, vault.invoices); }
    if (vault.bookings) { setBookings(vault.bookings); saveAndBroadcast(STORAGE_KEYS.BOOKINGS, vault.bookings); }
    if (vault.deliveries) { setDeliveries(vault.deliveries); saveAndBroadcast(STORAGE_KEYS.DELIVERIES, vault.deliveries); }
    if (vault.movements) { setMovements(vault.movements); saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, vault.movements); }
    if (vault.receipts) { setReceipts(vault.receipts); saveAndBroadcast(STORAGE_KEYS.RECEIPTS, vault.receipts); }
    if (vault.expenses) { setExpenses(vault.expenses); saveAndBroadcast(STORAGE_KEYS.EXPENSES, vault.expenses); }
    if ((vault as any).salesTeam) { setSalesTeam((vault as any).salesTeam); saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, (vault as any).salesTeam); }
    if ((vault as any).salesVisits) { setSalesVisits((vault as any).salesVisits); saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, (vault as any).salesVisits); }
    if (vault.tallyMapping) { setTallyMappingState(vault.tallyMapping); saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, vault.tallyMapping); }
    if (vault.driveFiles) { setDriveFiles(vault.driveFiles); saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, vault.driveFiles); }
    if ((vault as any).auditLogs) { setAuditLogs((vault as any).auditLogs); saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, (vault as any).auditLogs); }
    recordAudit('Disaster Recovery', 'VAULT_RESTORED', 'Master Database Backup', `Restored ${vault.invoices?.length || 0} invoices & ${vault.customers?.length || 0} customers`);
  };

  // Reset only demo data keys (preserving cloud backend connection tokens!)
  const resetDemoData = () => {
    Object.values(STORAGE_KEYS).forEach(k => localStorage.removeItem(k));
    setAgencyState(initialAgencyProfile);
    setCustomers(initialCustomers);
    setProducts(initialProducts);
    setInvoices(initialInvoices);
    setBookings(initialBookings);
    setDeliveries(initialDeliveries);
    setMovements(initialMovements);
    setReceipts(initialReceipts);
    setExpenses(initialExpenses);
    setSalesTeam(initialSalesTeam);
    setSalesVisits(initialSalesVisits);
    setTallyMappingState(defaultTallyMapping);
    setDriveFiles(initialDriveFiles);
    setAuditLogs([]);
    saveAndBroadcast(STORAGE_KEYS.INVOICES, initialInvoices);
  };

  // Factory reset for go-live: clears ALL business data (keeps cloud/backend connection keys + product catalog)
  const factoryResetAllData = () => {
    Object.values(STORAGE_KEYS).forEach(k => localStorage.removeItem(k));
    const emptyAgency = { ...initialAgencyProfile, name: agency.name || initialAgencyProfile.name };
    setAgencyState(emptyAgency);
    setCustomers([]);
    setProducts(initialProducts);
    setInvoices([]);
    setBookings([]);
    setDeliveries([]);
    setMovements([]);
    setReceipts([]);
    setExpenses([]);
    setSalesTeam([]);
    setSalesVisits([]);
    setTallyMappingState(defaultTallyMapping);
    setDriveFiles([]);
    setAuditLogs([]);
    saveAndBroadcast(STORAGE_KEYS.AGENCY, emptyAgency);
    saveAndBroadcast(STORAGE_KEYS.CUSTOMERS, []);
    saveAndBroadcast(STORAGE_KEYS.PRODUCTS, initialProducts);
    saveAndBroadcast(STORAGE_KEYS.INVOICES, []);
    saveAndBroadcast(STORAGE_KEYS.BOOKINGS, []);
    saveAndBroadcast(STORAGE_KEYS.DELIVERIES, []);
    saveAndBroadcast(STORAGE_KEYS.MOVEMENTS, []);
    saveAndBroadcast(STORAGE_KEYS.RECEIPTS, []);
    saveAndBroadcast(STORAGE_KEYS.EXPENSES, []);
    saveAndBroadcast(STORAGE_KEYS.SALES_TEAM, []);
    saveAndBroadcast(STORAGE_KEYS.SALES_VISITS, []);
    saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, defaultTallyMapping);
    saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, []);
    saveAndBroadcast(STORAGE_KEYS.AUDIT_LOGS, []);
  };

  return {
    agency,
    setAgency,
    customers,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    products,
    addProduct,
    updateProduct,
    deleteProduct,
    adjustStock,
    invoices,
    addInvoice,
    updateInvoice,
    deleteInvoice,
    bookings,
    addBooking,
    updateBooking,
    updateBookingStatus,
    deleteBooking,
    deliveries,
    addDelivery,
    updateDelivery,
    deleteDelivery,
    completeDelivery,
    movements,
    deleteMovement,
    receipts,
    addPaymentReceipt,
    updatePaymentReceipt,
    deletePaymentReceipt,
    expenses,
    addExpense,
    updateExpense,
    deleteExpense,
    salesTeam,
    addSalesAgent,
    updateSalesAgent,
    updateSalesAgentLocation,
    deleteSalesAgent,
    salesVisits,
    addSalesVisit,
    updateSalesVisit,
    deleteSalesVisit,
    tallyMapping,
    setTallyMapping,
    driveFiles,
    addDriveFile,
    updateDriveFile,
    moveDriveFile,
    deleteDriveFile,
    restoreDriveFile,
    emptyRecycleBin,
    auditLogs,
    syncStatus,
    lastSyncedAt,
    syncPullFromCloud,
    syncPushAllToCloud,
    restoreFromVault,
    resetDemoData,
    factoryResetAllData
  };
}
