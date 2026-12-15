const githubDb = require('../utils/githubDbAdapter');
const microPdf = require('../utils/microPdfGenerator');

// Collections stored as JSON objects (all others must be arrays).
const OBJECT_COLLECTIONS = ['agency', 'meta', 'tally_mapping'];

const ALLOWED_COLLECTIONS = [
  'agency',
  'customers',
  'products',
  'invoices',
  'purchases',
  'bookings',
  'deliveries',
  'movements',
  'receipts',
  'expenses',
  'drive_files',
  'tally_mapping',
  'saved_bank_accounts',
  'audit_logs',
  'meta',
  'sales_team',
  'sales_visits'
];

exports.getBootstrapData = async (req, res, next) => {
  try {
    const entries = await Promise.all(
      ALLOWED_COLLECTIONS.map(async (col) => [col, await githubDb.readCollection(col)])
    );
    const data = Object.fromEntries(entries);
    res.json({ success: true, engine: 'github_repo_db', data });
  } catch (err) {
    next(err);
  }
};

exports.getCollection = async (req, res, next) => {
  try {
    const { collection } = req.params;
    if (!ALLOWED_COLLECTIONS.includes(collection)) {
      return res.status(400).json({ success: false, message: `Unknown collection: ${collection}` });
    }
    const records = await githubDb.readCollection(collection);
    res.json({ success: true, collection, data: records });
  } catch (err) {
    next(err);
  }
};

exports.saveCollection = async (req, res, next) => {
  try {
    const { collection } = req.params;
    if (!ALLOWED_COLLECTIONS.includes(collection)) {
      return res.status(400).json({ success: false, message: `Unknown collection: ${collection}` });
    }
    const payload = req.body.data ?? req.body;
    // Validate shape before persisting: array collections must be arrays and
    // object collections must be plain objects. A poisoned payload would
    // otherwise crash every subsequent read of that collection.
    const isValidShape = OBJECT_COLLECTIONS.includes(collection)
      ? payload !== null && typeof payload === 'object' && !Array.isArray(payload)
      : Array.isArray(payload);
    if (!isValidShape) {
      return res.status(400).json({
        success: false,
        message: OBJECT_COLLECTIONS.includes(collection)
          ? `Collection "${collection}" expects a JSON object payload.`
          : `Collection "${collection}" expects a JSON array payload.`
      });
    }
    const syncInfo = await githubDb.writeCollection(
      collection,
      payload,
      req.body.commitMessage || `Sync ${collection} from Maa Ashapura Backend`
    );
    res.json({ success: true, collection, sync: syncInfo });
  } catch (err) {
    next(err);
  }
};

exports.createInvoiceAndArchivePdf = async (req, res, next) => {
  try {
    const invoice = req.body;
    if (!invoice || typeof invoice !== 'object' || !invoice.id || !invoice.invoiceNumber) {
      return res.status(400).json({
        success: false,
        message: 'A valid invoice object with id and invoiceNumber is required.'
      });
    }
    // Order matters (bugfix): generate + archive the PDF FIRST. Previously
    // the invoice was persisted before PDF generation, so a PDF failure
    // returned 500 while the invoice existed — client retries then created
    // duplicates. An orphaned PDF (if the invoice write later fails) is
    // harmless by comparison.
    const { buffer, sizeKB } = microPdf.generateInvoicePdf(invoice);
    const cleanNo = (invoice.invoiceNumber || 'INV').replace(/[^a-zA-Z0-9-_]/g, '_');
    const pdfPath = `archive/invoices/Invoice_${cleanNo}.pdf`;
    const pdfArchive = await githubDb.archiveFile(
      pdfPath,
      buffer,
      `Archive Invoice PDF ${invoice.invoiceNumber} (${sizeKB} KB)`
    );

    const storedInvoices = await githubDb.readCollection('invoices');
    const invoices = Array.isArray(storedInvoices) ? storedInvoices : [];
    const updatedInvoices = [invoice, ...invoices.filter(i => i.id !== invoice.id)];
    const dbSync = await githubDb.writeCollection(
      'invoices',
      updatedInvoices,
      `Invoice ${invoice.invoiceNumber} created for ${invoice.customerName}`
    );

    // Log to drive_files collection
    const storedDriveFiles = await githubDb.readCollection('drive_files');
    const driveFiles = Array.isArray(storedDriveFiles) ? storedDriveFiles : [];
    const driveRecord = {
      id: `df-${Date.now()}`,
      title: `Invoice ${invoice.invoiceNumber} - ${invoice.customerName}`,
      file_name: `Invoice_${cleanNo}.pdf`,
      folder_category: 'Invoices',
      drive_id: 'drive_a',
      drive_provider: pdfArchive.syncedToGitHub ? 'github_drive' : 'local_drive',
      file_size_kb: sizeKB,
      uploaded_by: invoice.createdBy || 'Billing Desk',
      uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
      is_deleted: false,
      entity_type: 'invoice',
      entity_id: invoice.invoiceNumber,
      web_view_link: pdfArchive.webViewLink
    };
    await githubDb.writeCollection('drive_files', [driveRecord, ...driveFiles]);

    res.status(201).json({
      success: true,
      invoice,
      pdfArchive,
      dbSync,
      driveRecord
    });
  } catch (err) {
    next(err);
  }
};

exports.getAnalyticsSummary = async (req, res, next) => {
  try {
    const asArray = (v) => (Array.isArray(v) ? v : []);
    const [rawInvoices, rawCustomers, rawProducts, rawExpenses] = await Promise.all([
      githubDb.readCollection('invoices'),
      githubDb.readCollection('customers'),
      githubDb.readCollection('products'),
      githubDb.readCollection('expenses')
    ]);
    const invoices = asArray(rawInvoices).filter(
      i => i && i.status !== 'Cancelled' && i.status !== 'Draft' && i.billType !== 'Delivery Challan'
    );
    const customers = asArray(rawCustomers);
    const products = asArray(rawProducts);
    const expenses = asArray(rawExpenses);
    const totalSales = invoices.reduce((s, i) => s + Number(i.grandTotal || 0), 0);
    const totalGst = invoices.reduce((s, i) => s + Number(i.totalGst || 0), 0);
    const totalOutstanding = customers.reduce((s, c) => s + Number(c.outstandingBalance || 0), 0);
    const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const filledCylinders = products
      .filter(p => p.category === 'LPG Cylinder')
      .reduce((s, p) => s + Number(p.stockFilled || 0), 0);

    res.json({
      success: true,
      summary: {
        totalSales,
        totalGst,
        totalOutstanding,
        totalExpenses,
        filledCylinders,
        invoiceCount: invoices.length,
        customerCount: customers.length
      }
    });
  } catch (err) {
    next(err);
  }
};
