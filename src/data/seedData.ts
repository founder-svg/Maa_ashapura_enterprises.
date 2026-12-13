import {
  AgencyProfile,
  Customer,
  Product,
  Invoice,
  Booking,
  Delivery,
  InventoryMovement,
  PaymentReceipt,
  Expense,
  SalesAgentLocation,
  SalesVisitOrder
} from '../types';

/**
 * Phase 1 Go-Live masters (clean factory state — 2026-12-06).
 * All demo/test transactional seed data has been removed.
 * The software starts completely empty for the client:
 * agency profile + product catalog only (stock starts at 0 —
 * the client enters opening physical stock in Cylinders & Stock).
 */

export const initialAgencyProfile: AgencyProfile = {
  name: 'Maa Ashapura Enterprise',
  tagline: 'Authorized Dealer For Go Gas LPG Cylinders',
  dealerFor: 'Go Gas (Confidence Petroleum India Ltd.)',
  proprietor: 'Mr. Bharatbhai K. Patel',
  phone: '7801921514',
  email: 'info@maaashapuraentrprises.online',
  address: 'Shop No. 33, Karmdhara, Bhuj-Bhachau Highway, Near Bharat Petroleum Pump, Anjar - Kutch',
  city: 'Anjar',
  state: 'Gujarat',
  stateCode: '24',
  pincode: '370110',
  gstin: '24AAECM4582K1Z9',
  pan: 'AAECM4582K',
  bankName: 'HDFC Bank Ltd., Anjar Branch',
  bankAccountNo: '50200084920145',
  bankIfsc: 'HDFC0001842',
  upiId: '7801921514@okbizaxis',
  terms: [
    'Goods once sold will not be taken back without valid inspection.',
    'Empty cylinders must be returned in sound condition with cap & seal check.',
    'Interest @ 18% p.a. will be charged on overdue commercial bills exceeding credit days.',
    'Subject to Anjar / Gandhidham jurisdiction only.'
  ]
};

export const initialProducts: Product[] = [
  {
    id: 'prod-01',
    name: 'Go Gas Commercial 19kg Cylinder',
    sku: 'GOGAS-COM-19',
    category: 'LPG Cylinder',
    cylinderWeight: '19kg',
    hsnCode: '27111900',
    gstRate: 18,
    sellingPrice: 1780.0,
    isTaxInclusive: false,
    trackInventory: true,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 30,
    unit: 'Cyl',
    isActive: true
  },
  {
    id: 'prod-02',
    name: 'Go Gas Domestic 14.2kg Refill',
    sku: 'GOGAS-DOM-14',
    category: 'LPG Cylinder',
    cylinderWeight: '14.2kg',
    hsnCode: '27111900',
    gstRate: 5,
    sellingPrice: 930.0,
    isTaxInclusive: false,
    trackInventory: true,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 50,
    unit: 'Cyl',
    isActive: true
  },
  {
    id: 'prod-03',
    name: 'Go Gas Industrial 47.5kg Cylinder (VOT/LOT)',
    sku: 'GOGAS-IND-47',
    category: 'LPG Cylinder',
    cylinderWeight: '47.5kg',
    hsnCode: '27111900',
    gstRate: 18,
    sellingPrice: 4450.0,
    isTaxInclusive: false,
    trackInventory: true,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 15,
    unit: 'Cyl',
    isActive: true
  },
  {
    id: 'prod-04',
    name: 'Go Gas Mini 5kg Cylinder',
    sku: 'GOGAS-MINI-05',
    category: 'LPG Cylinder',
    cylinderWeight: '5kg',
    hsnCode: '27111900',
    gstRate: 5,
    sellingPrice: 410.0,
    isTaxInclusive: false,
    trackInventory: true,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 15,
    unit: 'Cyl',
    isActive: true
  },
  {
    id: 'prod-05',
    name: 'Commercial High-Pressure Regulator',
    sku: 'ACC-REG-HP',
    category: 'Accessory',
    cylinderWeight: 'Accessories',
    hsnCode: '84818030',
    gstRate: 18,
    sellingPrice: 480.0,
    isTaxInclusive: false,
    trackInventory: true,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 10,
    unit: 'Nos',
    isActive: true
  },
  {
    id: 'prod-06',
    name: 'Suraksha Steel Braided Hose (1.5m)',
    sku: 'ACC-HOSE-15',
    category: 'Accessory',
    cylinderWeight: 'Accessories',
    hsnCode: '40092100',
    gstRate: 18,
    sellingPrice: 220.0,
    isTaxInclusive: false,
    trackInventory: true,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 20,
    unit: 'Nos',
    isActive: true
  },
  {
    id: 'prod-07',
    name: 'New Commercial Connection Deposit & Kit',
    sku: 'KIT-NEW-COM',
    category: 'New Connection',
    cylinderWeight: '19kg',
    hsnCode: '998719',
    gstRate: 18,
    sellingPrice: 3800.0,
    securityDeposit: 2500.0,
    isTaxInclusive: false,
    trackInventory: false,
    stockFilled: 0,
    stockEmpty: 0,
    stockDamaged: 0,
    stockInTransit: 0,
    minStockAlert: 0,
    unit: 'Pkg',
    isActive: true
  }
];

/* --- Clean go-live: no demo transactions. Collections start empty. --- */

export const initialCustomers: Customer[] = [];

export const initialInvoices: Invoice[] = [];

export const initialBookings: Booking[] = [];

export const initialDeliveries: Delivery[] = [];

export const initialMovements: InventoryMovement[] = [];

export const initialExpenses: Expense[] = [];

export const initialReceipts: PaymentReceipt[] = [];

export const initialSalesTeam: SalesAgentLocation[] = [];

export const initialSalesVisits: SalesVisitOrder[] = [];
