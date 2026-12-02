const googleDriveService = require('./googleDriveService');
const githubDb = require('../../server/src/utils/githubDbAdapter');
const microPdf = require('../../server/src/utils/microPdfGenerator');

/**
 * Multi-Provider Drive Manager (GitHub Archive + Google Drive 15GB Cascade)
 */
class DriveManager {
  async saveInvoicePdf(invoice) {
    const { buffer, sizeKB } = microPdf.generateInvoicePdf(invoice);
    const cleanNo = (invoice.invoiceNumber || 'INV').replace(/[^a-zA-Z0-9-_]/g, '_');
    const fileName = `Invoice_${cleanNo}.pdf`;

    // 1. Archive to GitHub Repo Database (`archive/invoices/`)
    const githubResult = await githubDb.archiveFile(
      `archive/invoices/${fileName}`,
      buffer,
      `Auto-Archive Invoice PDF ${invoice.invoiceNumber}`
    );

    // 2. Also upload to Google Drive if configured
    const gDriveResult = await googleDriveService.uploadFile({
      fileName,
      mimeType: 'application/pdf',
      buffer,
      folderCategory: 'Invoices'
    });

    return {
      fileName,
      sizeKB,
      github: githubResult,
      googleDrive: gDriveResult
    };
  }
}

module.exports = new DriveManager();
