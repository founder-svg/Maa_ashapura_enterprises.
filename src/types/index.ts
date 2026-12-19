// LPG Agency CRM & GST Billing System - Type Definitions

export type CustomerCategory = 'Domestic' | 'Commercial' | 'Industrial' | 'Bulk' | 'Walk-in';

export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string;
  altPhone?: string;
  email?: string;
  category: CustomerCategory;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstin?: string;
  pan?: string;
  cylinderHolding: {
    domestic14kg: number;
    commercial19kg: number;
    commercial47kg: number;
    wentTotal?: number;
    emptyWithCustomer?: number;
  };
  securityDeposit: number;
  creditLimit: number;
  creditDays: number;
  outstandingBalance: number;
  status: 'Active' | 'Inactive';
  createdAt: string;
  updatedAt?: string;
}

export type CylinderWeight = '14.2kg' | '19kg' | '47.5kg' | '5kg' | 'Accessories';

export interface Product {
  id: string;
  name: string;
  sku: string;
  category: 'LPG Cylinder' | 'New Connection' | 'Accessory' | 'Service';
  cylinderWeight?: CylinderWeight;
  hsnCode: string; // e.g. 27111900 for LPG, 8481 for Regulators
  gstRate: number; // 5% for domestic, 18% for commercial/accessories
  sellingPrice: number; // Tax exclusive or inclusive
  isTaxInclusive: boolean;
  securityDeposit?: number; // for new connection
  trackInventory: boolean;
  stockFilled: number;
  stockEmpty: number;
  stockDamaged: number;
  stockInTransit: number;
  minStockAlert: number;
  unit: string;
  isActive: boolean;
  updatedAt?: string;
}

export interface InvoiceItem {
  id: string;
  productId: string;
  productName: string;
  hsnCode: string;
  quantity: number;
  unit: string;
  rate: number;
  discount: number;
  taxableAmount: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  lineTotal: number;
  emptyCylindersReturned?: number;
}

export type InvoiceStatus = 'Draft' | 'Paid' | 'Partially Paid' | 'Unpaid' | 'Cancelled';
export type InvoiceType = 'GST Tax Invoice' | 'Cash Memo' | 'Delivery Challan' | 'Credit Note';

export interface InvoiceBankDetails {
  accountName: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  upiId?: string;
}

/** A bank account saved once and reused on future bills (Settings/agency default is seeded as the first one). */
export interface SavedBankAccount extends InvoiceBankDetails {
  id: string;
  /** Friendly label e.g. "HDFC Current ··1234". */
  label: string;
  isDefault?: boolean;
  createdAt: string;
  lastUsedAt?: string;
  usageCount?: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string; // e.g. MAE/2026-27/00001
  date: string;
  dueDate: string;
  type: InvoiceType;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerGstin?: string;
  /** Supplier GST identity selected at billing time (survives later settings edits). */
  supplierGstProfileId?: string;
  supplierGstin?: string;
  supplierLegalName?: string;
  supplierTradeName?: string;
  supplierAddress?: string;
  supplierStateCode?: string;
  customerState: string;
  customerStateCode: string;
  placeOfSupply: string;
  isInterState: boolean;
  items: InvoiceItem[];
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  totalGst: number;
  roundOff: number;
  grandTotal: number;
  amountInWords: string;
  amountPaid: number;
  amountDue: number;
  paymentMode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque' | 'Credit';
  paymentReference?: string;
  /** Derived payment state shown on the invoice: PAID / PARTIAL / UNPAID. */
  paymentStatus?: 'PAID' | 'PARTIAL' | 'UNPAID';
  /** Date the amountPaid was collected (billing date when paid at billing). */
  paymentDate?: string;
  status: InvoiceStatus;
  notes?: string;
  emptyReturnedTotal: number;
  createdBy: string;
  createdAt: string;
  showBankDetails?: boolean;
  bankDetails?: InvoiceBankDetails;
  /** Booking this invoice was billed from (set when converting an order to a bill). */
  bookingId?: string;
  /** Saved bank account used for this bill, if any. */
  savedBankAccountId?: string;
  updatedAt?: string;
}

export interface Booking {
  id: string;
  bookingNumber: string;
  customerId: string;
  customerName: string;
  hotelName?: string;
  customerPhone: string;
  customerAddress: string;
  locationLabel?: string;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  capturedAt?: string;
  mapsUrl?: string;
  productId: string;
  productName: string;
  quantity: number;
  orderDetails?: string;
  bookingDate: string;
  requestedDate: string;
  status: 'New' | 'Confirmed' | 'Assigned' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
  source: 'Phone' | 'Walk-in' | 'WhatsApp' | 'Staff Entry' | 'Sales App';
  assignedDeliveryStaff?: string;
  convertedToInvoiceId?: string;
  notes?: string;
  updatedAt?: string;
}

export interface Delivery {
  id: string;
  deliveryNumber: string;
  bookingId?: string;
  invoiceId?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  address: string;
  quantity: number;
  productName: string;
  assignedStaff: string;
  driverPhone: string;
  vehicleNo: string;
  deliveryDate: string;
  status: 'Pending' | 'Out for Delivery' | 'Delivered' | 'Returned' | 'Failed';
  filledDelivered: number;
  emptyCollected: number;
  paymentCollected: number;
  paymentMethod: 'Cash' | 'UPI' | 'Credit';
  deliveredAt?: string;
  remarks?: string;
}

export interface InventoryMovement {
  id: string;
  date: string;
  productId: string;
  productName: string;
  type: 'Purchase Receipt' | 'Sales Dispatch' | 'Empty Return' | 'Defective Tagged' | 'Adjustment' | 'Refill Sent';
  quantity: number;
  /** Signed stock delta recorded at creation for Adjustment/manual entries (+add / −remove in the statusType bucket). Absent on legacy movements. */
  stockDelta?: number;
  statusType: 'Filled' | 'Empty' | 'Damaged' | 'In-Transit';
  fromLocation: string;
  toLocation: string;
  referenceNo?: string;
  performedBy: string;
  remarks: string;
}

export interface PaymentReceipt {
  id: string;
  receiptNumber: string; // REC-0082
  date: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';
  referenceNo?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  emptyCylindersReturned?: number;
  cylinderProductId?: string;
  cylinderProductName?: string;
  notes?: string;
  receivedBy: string;
  isAutoBilling?: boolean;
  updatedAt?: string;
}

export interface Expense {
  id: string;
  date: string;
  category: 'Fuel & Transport' | 'Driver Salary' | 'Godown Rent' | 'Electricity & Utility' | 'Cylinder Maintenance' | 'Office & Tea' | 'Misc';
  description: string;
  amount: number;
  paidTo: string;
  paymentMode: 'Cash' | 'UPI' | 'Bank';
  voucherNo: string;
  updatedAt?: string;
}

/** Whole-CRM preferences, saved once and synced to every user/device. */
export interface CrmSettings {
  version: string;
  whatsNew: string;
  billing: {
    invoiceTitle: string;
    showLogo: boolean;
    showGstin: boolean;
    showTerms: boolean;
    showSignature: boolean;
    bankDetailsByDefault: boolean;
    defaultGstRate: number;
    invoicePrefix: string;
    receiptPrefix: string;
    roundOff: boolean;
    fontScale: number;
  };
  print: {
    paper: 'A4' | 'Letter' | '80mm';
    fontSize: number;
    marginMm: number;
    headerText: string;
    footerText: string;
    watermarkText: string;
  };
  updatedAt?: string;
}

/** Reusable GST registration details (preloaded from the certificate or entered manually). */
export interface GstProfile {
  id: string;
  label: string;
  gstin: string;
  legalName: string;
  tradeName: string;
  constitution?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  district?: string;
  state?: string;
  stateCode?: string;
  pinCode?: string;
  registrationType?: string;
  validityFrom?: string;
  validityTo?: string;
  issueDate?: string;
  certificateUrl?: string;
  isDefault?: boolean;
  updatedAt?: string;
}

export interface AgencyProfile {
  name: string;
  tagline: string;
  dealerFor: string;
  proprietor: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstin: string;
  pan: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  upiId: string;
  terms: string[];
  /** Optional base64 (JPEG) logo data URL for PDF branding. */
  logoDataUrl?: string;
  /** Optional explicit logo width/height (pt) for PDF rendering. */
  logoWidth?: number;
  logoHeight?: number;
}

export type PurchasePaymentStatus = 'PAID' | 'PARTIAL' | 'UNPAID';

export interface PurchaseItem {
  id: string;
  productId: string;
  productName: string;
  hsnCode: string;
  /** Filled cylinders purchased (received into filled stock). */
  quantityFilled: number;
  /** Empty cylinders returned to supplier/plant with this purchase. */
  emptyReturnedQty: number;
  unit: string;
  rate: number;
  discount: number;
  taxableAmount: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  lineTotal: number;
}

/** Incoming cylinder purchase from supplier/plant (mirrors the sales invoice structure). */
export interface PurchaseBill {
  id: string;
  /** Purchase bill / supplier invoice number, e.g. PUR/2026-27/001 or supplier's own number. */
  purchaseNumber: string;
  supplierInvoiceNumber?: string;
  date: string;
  supplierName: string;
  vehicleNo?: string;
  isInterState: boolean;
  items: PurchaseItem[];
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  totalGst: number;
  roundOff: number;
  grandTotal: number;
  amountInWords: string;
  amountPaid: number;
  amountDue: number;
  paymentMode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque' | 'Credit';
  paymentStatus: PurchasePaymentStatus;
  paymentDate?: string;
  status: 'Active' | 'Cancelled';
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface TallyMapping {
  salesLedger: string;
  cgstLedger: string;
  sgstLedger: string;
  igstLedger: string;
  cashLedger: string;
  bankLedger: string;
  partyLedgerPrefix: string;
  roundOffLedger: string;
  purchaseLedger: string;
}

export type DriveId = 'drive_a' | 'drive_b' | 'drive_c' | 'drive_d' | 'recycle_bin';

export interface DriveTierConfig {
  id: DriveId;
  name: string;
  label: string;
  total_gb: number;
  email: string;
  folder_id: string;
  color: 'blue' | 'emerald' | 'purple' | 'amber' | 'rose';
  is_recycle_bin: boolean;
}

export interface DriveFileRecord {
  id: string;
  title: string;
  file_name: string;
  folder_category: 'Invoices' | 'Tally XML' | 'Stock Vouchers' | 'Delivery Sheets' | 'Backups' | string;
  drive_id: DriveId;
  original_drive?: DriveId;
  drive_provider: 'github_drive' | 'google_drive' | 'supabase' | 'cloudinary' | 'local_drive';
  file_size_kb: number;
  uploaded_by: string;
  uploaded_at: string;
  is_deleted: boolean;
  deleted_at?: string;
  entity_type?: string;
  entity_id?: string;
  web_view_link?: string;
  github_commit_sha?: string;
}

export interface AuditLogEntry {
  id: string;
  actor_name: string;
  actor_role: string;
  module: string;
  action: string;
  item_title: string;
  details: string;
  created_at: string;
}

export type BackendMode = 'github' | 'express' | 'supabase' | 'local';

export interface SalesAgentLocation {
  id: string;
  name: string;
  phone: string;
  role: 'Field Salesman' | 'Senior Sales Executive' | 'Delivery & Sales Rider';
  vehicleNo?: string;
  status: 'Live Tracking' | 'On Field Visit' | 'Idle' | 'Offline';
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  areaName: string;
  lastUpdatedAt: string;
  batteryPercent?: number;
  ordersBookedToday: number;
  visitsToday: number;
  apkLinked: boolean;
  deviceLabel?: string;
}

export interface SalesVisitOrder {
  id: string;
  visitNumber: string;
  salesmanId: string;
  salesmanName: string;
  salesmanPhone: string;
  hotelName: string;
  address: string;
  mobileNumber: string;
  locationText: string;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  capturedAt?: string;
  mapsUrl?: string;
  orderDetails: string;
  productId?: string;
  quantity?: number;
  visitOutcome: 'Order Confirmed' | 'Follow-up Quoted' | 'New Hotel Lead' | 'Empty Cylinder Pickup' | 'Payment Collected';
  visitTime: string;
  notes?: string;
  convertedBookingId?: string;
  updatedAt?: string;
}

