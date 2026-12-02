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
  initialReceipts
} from '../data/seedData';
import { defaultTallyMapping } from '../utils/tallyExporter';
import { driveService, initialDriveFiles } from '../services/driveService';
import { apiClient } from '../services/apiClient';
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

  const addDelivery = (d: Delivery) => {
    setDeliveries(prev => {
      const next = [d, ...prev];
      saveAndBroadcast(STORAGE_KEYS.DELIVERIES, next);
      apiClient.syncCollection('deliveries', next, `Delivery run ${d.deliveryNumber}`).catch(() => {});
      return next;
    });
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
    if (vault.tallyMapping) { setTallyMappingState(vault.tallyMapping); saveAndBroadcast(STORAGE_KEYS.TALLY_MAP, vault.tallyMapping); }
    if (vault.driveFiles) { setDriveFiles(vault.driveFiles); saveAndBroadcast(STORAGE_KEYS.DRIVE_FILES, vault.driveFiles); }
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
    setTallyMappingState(defaultTallyMapping);
    setDriveFiles(initialDriveFiles);
    setAuditLogs([]);
    saveAndBroadcast(STORAGE_KEYS.INVOICES, initialInvoices);
  };

  return {
    agency,
    setAgency,
    customers,
    addCustomer,
    products,
    adjustStock,
    invoices,
    addInvoice,
    bookings,
    addBooking,
    updateBookingStatus,
    deliveries,
    addDelivery,
    completeDelivery,
    movements,
    receipts,
    addPaymentReceipt,
    expenses,
    addExpense,
    tallyMapping,
    setTallyMapping,
    driveFiles,
    addDriveFile,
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
    resetDemoData
  };
}
