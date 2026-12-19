import { Invoice, AgencyProfile, Customer } from '../types';
import { todayLocalISO } from './dateUtils';
import { COMPANY_LOGO_JPEG_DATA_URL } from '../assets/companyLogo';
import { WIXFOX_LOGO_JPEG_DATA_URL } from '../assets/wixfoxLogo';
import { WIXFOX_BRAND, WIXFOX_PITCH } from './wixfoxPitch';
import { readCrmSettings } from '../data/crmSettings';

/**
 * Client-Side Ultra-Lightweight Vector PDF Generator for Maa Ashapura Enterprise
 * Generates valid standard PDF 1.4 binary documents (< 10 KB) without external dependencies.
 */
class LpgPdfGenerator {
  private escapePdfText(text: string | number | undefined | null): string {
    if (text === undefined || text === null) return '';
    return String(text)
      .replace(/₹/g, 'Rs.')
      .replace(/[–—]/g, '-')
      .replace(/[\r\n]+/g, ' ')
      // Helvetica/WinAnsi in a literal PDF string cannot render Gujarati or
      // other non-Latin text — drop unsupported glyphs instead of emitting
      // garbled UTF-8 bytes.
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  /** Money formatting that never prints "NaN" for legacy/missing fields. */
  private amt(value: unknown): string {
    const n = Number(value);
    return (Number.isFinite(n) ? n : 0).toFixed(2);
  }

  /**
   * Compiles the text stream into a valid PDF 1.4 binary Blob.
   * Optionally embeds JPEG images (dealer emblem, vendor logo) as PDF XObjects.
   */
  private readJpegDimensions(bytes: Uint8Array, fallbackW: number, fallbackH: number): { width: number; height: number } {
    // Scan JPEG SOF0/SOF2 markers cleanly for exact pixel dimensions
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const h = (bytes[i + 5] << 8) | bytes[i + 6];
        const w = (bytes[i + 7] << 8) | bytes[i + 8];
        if (w > 0 && h > 0) return { width: w, height: h };
        break;
      }
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
      } else {
        const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
    return { width: fallbackW, height: fallbackH };
  }

  private buildPdfBlob(
    contentStream: string,
    images: Array<{ name: string; base64: string; width: number; height: number }> = []
  ): { blob: Blob; sizeKB: string } {
    const encoder = new TextEncoder();
    const streamBytes = encoder.encode(contentStream);
    const streamLength = streamBytes.length;

    const decoded: Array<{ name: string; width: number; height: number; bytes: Uint8Array }> = [];
    for (const image of images) {
      if (!image?.base64) continue;
      try {
        const bin = atob(image.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        // Validate JPEG SOI marker (0xFF 0xD8) so corrupt/PNG payloads never emit invalid PDF XObjects
        if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) continue;
        const dims = this.readJpegDimensions(bytes, image.width, image.height);
        decoded.push({ name: image.name, width: dims.width, height: dims.height, bytes });
      } catch {
        // Skip invalid JPEG cleanly
      }
    }

    const firstImageObjId = 6;
    const contentObjId = firstImageObjId + decoded.length;
    const xObjectDict = decoded.length
      ? ` /XObject << ${decoded.map((img, i) => `/${img.name} ${firstImageObjId + i} 0 R`).join(' ')} >>`
      : '';

    const chunks: Uint8Array[] = [];
    const offsets: number[] = [0];
    let cursor = 0;
    const pushStr = (s: string) => {
      const b = encoder.encode(s);
      chunks.push(b);
      cursor += b.length;
    };
    const pushBytes = (b: Uint8Array) => {
      chunks.push(b);
      cursor += b.length;
    };

    // Binary PDF header
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    // Objects 1..5
    const textObjs = [
      `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
      `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents ${contentObjId} 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >>${xObjectDict} >> >>\nendobj\n`,
      `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
      `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`
    ];
    for (const o of textObjs) {
      offsets.push(cursor);
      pushStr(o);
    }

    // Embedded JPEG XObjects written as raw binary JPEG bytes (/Filter /DCTDecode)
    decoded.forEach((img, index) => {
      offsets.push(cursor);
      pushStr(
        `${firstImageObjId + index} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
      );
      pushBytes(img.bytes);
      pushStr(`\nendstream\nendobj\n`);
    });

    // Content stream object
    offsets.push(cursor);
    pushStr(`${contentObjId} 0 obj\n<< /Length ${streamLength} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr(`\nendstream\nendobj\n`);

    const totalObjs = offsets.length - 1;
    const xrefOffset = cursor;
    let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= totalObjs; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    pushStr(xref + trailer);

    const blob = new Blob(chunks as BlobPart[], { type: 'application/pdf' });
    const sizeKB = (blob.size / 1024).toFixed(2);
    return { blob, sizeKB };
  }

  /** Normalizes the agency logo into a JPEG payload the PDF builder can embed. */
  private logoImage(agency?: AgencyProfile): { base64: string; width: number; height: number } | null {
    // Use the configured agency logo if present, otherwise fall back to the
    // bundled Maa Ashapura emblem so every printed bill carries the brand.
    const configured = agency?.logoDataUrl?.trim();
    const raw = configured || COMPANY_LOGO_JPEG_DATA_URL;
    if (!raw) return null;
    const match = /^data:image\/jpe?g;base64,(.+)$/i.exec(raw);
    const base64 = (match ? match[1] : raw).replace(/\s+/g, '');
    if (!base64 || !/^[A-Za-z0-9+/=]+$/.test(base64)) return null;
    return {
      base64,
      width: Math.max(20, Math.round(agency?.logoWidth || 34)),
      height: Math.max(12, Math.round(agency?.logoHeight || 34))
    };
  }

  /** WixFox vendor logo used in the bottom marketing strip. */
  private wixfoxLogoImage(): { base64: string; width: number; height: number } | null {
    const match = /^data:image\/jpe?g;base64,(.+)$/i.exec(WIXFOX_LOGO_JPEG_DATA_URL);
    const base64 = (match ? match[1] : WIXFOX_LOGO_JPEG_DATA_URL).replace(/\s+/g, '');
    if (!base64) return null;
    return { base64, width: 30, height: 30 };
  }

  /**
   * Generates a valid PDF Blob for an LPG GST Tax Invoice
   */
  public generateInvoicePdfBlob(invoice: Invoice, agency?: AgencyProfile): { blob: Blob; sizeKB: string; fileName: string } {
    const streamCommands: string[] = [];
    const darkNavy = '0.07 0.13 0.25'; // #122140
    const orangeAcc = '0.92 0.35 0.05'; // #ea580c
    const lightBg = '0.96 0.97 0.99'; // #f8fafc
    const tableHeaderBg = '0.93 0.95 0.98';
    const borderColor = '0.75 0.80 0.88';

    const crmSettings = readCrmSettings();
    const fontScale = Math.min(1.4, Math.max(0.7, crmSettings.print.fontSize / 10));
    const agencyName = agency?.name || 'MAA ASHAPURA ENTERPRISE';
    const agencyTagline = agency?.tagline || 'Authorized Dealer For Go Gas LPG Cylinders';
    const agencyPhone = agency?.phone || '7801921514';
    const agencyGstin = crmSettings.billing.showGstin
      ? ((invoice as any)?.supplierGstin || agency?.gstin || '24BBEPT3651G2ZN')
      : '';
    const agencyAddr = agency?.address || 'Shop No. 33, Karmdhara, Bhuj-Bhachau Highway, Anjar - Kutch';

    // Top Auspicious line
    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 9 Tf 240 820 Td (|| Shree Ganeshay Namah ||) Tj ET`);

    // Company logo (top-right, above the banner) — embedded when configured.
    const logo = this.logoImage(agency);
    const wixfoxLogo = this.wixfoxLogoImage();
    if (logo) {
      const logoX = 555 - logo.width;
      const logoY = 804;
      streamCommands.push(`q ${logo.width} 0 0 ${logo.height} ${logoX} ${logoY} cm /Im0 Do Q`);
    }

    // Top Banner Box
    streamCommands.push(`${darkNavy} rg`);
    streamCommands.push(`40 750 515 58 re f`);
    streamCommands.push(`1 1 1 rg`);
    streamCommands.push(`BT /F2 ${(16 * fontScale).toFixed(1)} Tf 55 788 Td (${this.escapePdfText(agencyName.toUpperCase())}) Tj ET`);
    streamCommands.push(`BT /F2 9.5 Tf 55 773 Td (${this.escapePdfText(agencyTagline.toUpperCase())} - LPG CYLINDER DISTRIBUTION) Tj ET`);
    streamCommands.push(`BT /F1 7.5 Tf 55 758 Td (${this.escapePdfText(agencyAddr.slice(0, 75))}) Tj ET`);

    // Right side of Header Box
    const isNonGstBill = invoice.type === 'Cash Memo' && (Number(invoice.totalGst) || 0) === 0;
    streamCommands.push(`BT /F2 ${(9.5 * fontScale).toFixed(1)} Tf 410 788 Td (${this.escapePdfText(isNonGstBill ? 'CASH MEMO (NON-GST)' : crmSettings.billing.invoiceTitle)}) Tj ET`);
    streamCommands.push(`BT /F1 8 Tf 410 773 Td (Mo: ${this.escapePdfText(agencyPhone)}) Tj ET`);
    streamCommands.push(`BT /F1 8 Tf 410 758 Td (GSTIN: ${this.escapePdfText(agencyGstin)}) Tj ET`);

    // Customer & Invoice Details Cards
    // Left Box: Consignee / Bill To (Width: 260)
    streamCommands.push(`${lightBg} rg`);
    streamCommands.push(`40 670 270 72 re f`);
    streamCommands.push(`${borderColor} RG 0.8 w`);
    streamCommands.push(`40 670 270 72 re S`);

    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 8.5 Tf 48 730 Td (BILLED TO / CUSTOMER DETAILS:) Tj ET`);
    streamCommands.push(`BT /F2 10.5 Tf 48 715 Td (${this.escapePdfText(invoice.customerName)}) Tj ET`);
    streamCommands.push(`BT /F1 8 Tf 48 701 Td (Mobile: ${this.escapePdfText(invoice.customerPhone)} | GSTIN: ${this.escapePdfText(invoice.customerGstin || 'URP / Consumer')}) Tj ET`);
    streamCommands.push(`BT /F1 7.5 Tf 48 688 Td (Address: ${this.escapePdfText((invoice.customerAddress || 'Anjar - Kutch').slice(0, 48))}) Tj ET`);
    streamCommands.push(`BT /F1 7.5 Tf 48 676 Td (State: ${this.escapePdfText(invoice.customerState || 'Gujarat')} - Code: ${this.escapePdfText(invoice.customerStateCode || '24')}) Tj ET`);

    // Right Box: Invoice Meta (Width: 235)
    streamCommands.push(`${lightBg} rg`);
    streamCommands.push(`320 670 235 72 re f`);
    streamCommands.push(`${borderColor} RG 0.8 w`);
    streamCommands.push(`320 670 235 72 re S`);

    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 8.5 Tf 328 730 Td (INVOICE DETAILS:) Tj ET`);
    streamCommands.push(`BT /F2 9.5 Tf 328 715 Td (Invoice No: ${this.escapePdfText(invoice.invoiceNumber)}) Tj ET`);
    streamCommands.push(`BT /F1 8.5 Tf 328 701 Td (Invoice Date: ${this.escapePdfText(invoice.date)}) Tj ET`);
    streamCommands.push(`BT /F1 8.5 Tf 328 688 Td (GST Type: ${invoice.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}) Tj ET`);
    streamCommands.push(`BT /F1 8 Tf 328 676 Td (Place of Supply: ${this.escapePdfText(invoice.placeOfSupply || '24-Gujarat')}) Tj ET`);

    // 8-Column Table Header Box
    // Columns: Sr(25) | Description(175) | HSN(55) | Qty(35) | Rate(55) | Taxable(55) | GST%(45) | Total(70) = 515
    const tableTop = 640;
    streamCommands.push(`${tableHeaderBg} rg`);
    streamCommands.push(`40 ${tableTop} 515 22 re f`);
    streamCommands.push(`${borderColor} RG 1 w`);
    streamCommands.push(`40 ${tableTop} 515 22 re S`);

    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 7.5 Tf 45 ${tableTop + 7} Td (Sr.) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 70 ${tableTop + 7} Td (Description of Goods / Cylinder) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 240 ${tableTop + 7} Td (HSN/SAC) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 295 ${tableTop + 7} Td (Qty) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 330 ${tableTop + 7} Td (Rate (Rs)) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 385 ${tableTop + 7} Td (Taxable) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 440 ${tableTop + 7} Td (GST Rate) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 495 ${tableTop + 7} Td (Total (Rs)) Tj ET`);

    // Table Rows. Legacy/restored invoices may have no items array — render
    // an explicit "no line items" row. (Previously this FABRICATED a 19kg
    // cylinder line at 18% GST that contradicted the totals box.)
    let currentY = tableTop - 20;
    const items = Array.isArray(invoice.items) ? invoice.items : [];

    // Reserve minimum Y=355 before Summary Box so line rows never collide with Totals/Bank boxes
    const maxItemsToRender = Math.min(items.length, 24);
    const visibleItems = items.slice(0, maxItemsToRender);
    const rowHeight = visibleItems.length <= 10 ? 22 : Math.max(9, Math.floor(245 / visibleItems.length));

    if (items.length === 0) {
      streamCommands.push(`0 0 0 rg`);
      streamCommands.push(`BT /F1 8 Tf 70 ${currentY} Td (No line items recorded on this invoice) Tj ET`);
      streamCommands.push(`0.85 0.87 0.90 RG 0.5 w`);
      streamCommands.push(`40 ${currentY - 6} m 555 ${currentY - 6} l S`);
      currentY -= 22;
    }

    visibleItems.forEach((item, index) => {
      streamCommands.push(`0 0 0 rg`);
      streamCommands.push(`BT /F1 7.5 Tf 48 ${currentY} Td (${index + 1}) Tj ET`);
      streamCommands.push(`BT /F2 8 Tf 70 ${currentY} Td (${this.escapePdfText(String(item.productName || 'LPG Product').slice(0, 32))}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 240 ${currentY} Td (${this.escapePdfText(item.hsnCode || '27111900')}) Tj ET`);
      streamCommands.push(`BT /F2 8 Tf 298 ${currentY} Td (${Number(item.quantity) || 0} ${this.escapePdfText((item.unit || 'Nos').slice(0, 3))}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 330 ${currentY} Td (${this.amt(item.rate)}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 385 ${currentY} Td (${this.amt(item.taxableAmount)}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 442 ${currentY} Td (${Number(item.gstRate) || 0}%) Tj ET`);
      streamCommands.push(`BT /F2 8 Tf 495 ${currentY} Td (${this.amt(item.lineTotal)}) Tj ET`);

      // Row separator
      streamCommands.push(`0.85 0.87 0.90 RG 0.5 w`);
      streamCommands.push(`40 ${currentY - 6} m 555 ${currentY - 6} l S`);

      currentY -= rowHeight;
    });
    if (items.length > maxItemsToRender) {
      streamCommands.push(`0.40 0.45 0.55 rg`);
      streamCommands.push(`BT /F1 7 Tf 70 ${currentY} Td (... +${items.length - maxItemsToRender} additional item(s) included in Grand Total) Tj ET`);
      currentY -= 12;
    }

    // Notes & Bank Details Block (Left)
    const summaryBoxY = Math.min(Math.max(currentY - 12, 312), 360);
    
    // Left Box: Bank & Terms Details (never mix custom bank details with agency default UPI)
    const showBank = invoice.showBankDetails !== false;
    const hasCustomBank = Boolean(invoice.bankDetails && invoice.bankDetails.accountNo);
    const bank = {
      accountName: (hasCustomBank ? invoice.bankDetails?.accountName : agencyName) || agencyName,
      bankName: (hasCustomBank ? invoice.bankDetails?.bankName : agency?.bankName) || 'HDFC Bank Ltd., Anjar Branch',
      accountNo: (hasCustomBank ? invoice.bankDetails?.accountNo : agency?.bankAccountNo) || '50200084920145',
      ifsc: (hasCustomBank ? invoice.bankDetails?.ifsc : agency?.bankIfsc) || 'HDFC0001842',
      upiId: hasCustomBank ? (invoice.bankDetails?.upiId || '') : (agency?.upiId || '7801921514@okbizaxis'),
    };

    streamCommands.push(`${lightBg} rg`);
    streamCommands.push(`40 ${summaryBoxY - 168} 270 168 re f`);
    streamCommands.push(`${borderColor} RG 0.8 w`);
    streamCommands.push(`40 ${summaryBoxY - 168} 270 168 re S`);

    streamCommands.push(`0 0 0 rg`);
    if (showBank) {
      streamCommands.push(`BT /F2 8 Tf 48 ${summaryBoxY - 18} Td (BANK & PAYMENT SETTLEMENT DETAILS:) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 48 ${summaryBoxY - 34} Td (Bank: ${this.escapePdfText(bank.bankName)}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 48 ${summaryBoxY - 48} Td (A/C Name: ${this.escapePdfText(bank.accountName)}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 48 ${summaryBoxY - 62} Td (A/C No: ${this.escapePdfText(bank.accountNo)} | IFSC: ${this.escapePdfText(bank.ifsc)}) Tj ET`);
      if (bank.upiId) {
        streamCommands.push(`BT /F1 7.5 Tf 48 ${summaryBoxY - 76} Td (UPI Payment ID: ${this.escapePdfText(bank.upiId)}) Tj ET`);
      }
    } else {
      streamCommands.push(`BT /F2 8 Tf 48 ${summaryBoxY - 18} Td (PAYMENT NOTE:) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 48 ${summaryBoxY - 36} Td (Bank details not shown on this bill as per billing selection.) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 48 ${summaryBoxY - 50} Td (For payment details, please contact the agency directly.) Tj ET`);
    }

    // Terms
    const termsY = showBank ? 102 : 86;
    streamCommands.push(`BT /F2 7.5 Tf 48 ${summaryBoxY - termsY} Td (Terms & Conditions:) Tj ET`);
    streamCommands.push(`BT /F1 6.5 Tf 48 ${summaryBoxY - termsY - 14} Td (1. Check cylinder seal & weight at delivery.) Tj ET`);
    streamCommands.push(`BT /F1 6.5 Tf 48 ${summaryBoxY - termsY - 27} Td (2. Goods once sold will not be taken back without inspection.) Tj ET`);
    streamCommands.push(`BT /F1 6.5 Tf 48 ${summaryBoxY - termsY - 40} Td (3. Subject to Anjar / Gandhidham jurisdiction only.) Tj ET`);
    // Right Box: Tax Computation & Totals
    streamCommands.push(`1 1 1 rg`);
    streamCommands.push(`320 ${summaryBoxY - 168} 235 168 re f`);
    streamCommands.push(`${borderColor} RG 0.8 w`);
    streamCommands.push(`320 ${summaryBoxY - 168} 235 168 re S`);

    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F1 8 Tf 328 ${summaryBoxY - 16} Td (${isNonGstBill ? 'Bill Subtotal (Non-GST):' : 'Taxable Value:'}) Tj ET`);
    streamCommands.push(`BT /F2 8.5 Tf 490 ${summaryBoxY - 16} Td (Rs. ${this.amt(invoice.taxableTotal)}) Tj ET`);

    if (!isNonGstBill) {
      if (!invoice.isInterState) {
        streamCommands.push(`BT /F1 8 Tf 328 ${summaryBoxY - 32} Td (Central GST (CGST):) Tj ET`);
        streamCommands.push(`BT /F1 8 Tf 490 ${summaryBoxY - 32} Td (Rs. ${this.amt(invoice.cgstTotal)}) Tj ET`);

        streamCommands.push(`BT /F1 8 Tf 328 ${summaryBoxY - 48} Td (State GST (SGST):) Tj ET`);
        streamCommands.push(`BT /F1 8 Tf 490 ${summaryBoxY - 48} Td (Rs. ${this.amt(invoice.sgstTotal)}) Tj ET`);
      } else {
        streamCommands.push(`BT /F1 8 Tf 328 ${summaryBoxY - 32} Td (Integrated GST (IGST):) Tj ET`);
        streamCommands.push(`BT /F1 8 Tf 490 ${summaryBoxY - 32} Td (Rs. ${this.amt(invoice.igstTotal)}) Tj ET`);
      }

      streamCommands.push(`BT /F1 8 Tf 328 ${summaryBoxY - 64} Td (Total GST Tax:) Tj ET`);
      streamCommands.push(`BT /F1 8 Tf 490 ${summaryBoxY - 64} Td (Rs. ${this.amt(invoice.totalGst)}) Tj ET`);
    } else {
      streamCommands.push(`BT /F1 7.5 Tf 328 ${summaryBoxY - 34} Td (Non-GST Cash Memo - No GST Charged) Tj ET`);
    }

    const roundOffAmount = Number(invoice.roundOff) || 0;
    if (roundOffAmount !== 0) {
      streamCommands.push(`BT /F1 7.5 Tf 328 ${summaryBoxY - 78} Td (Round Off Adjustment:) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 490 ${summaryBoxY - 78} Td (${roundOffAmount > 0 ? '+' : ''}${this.amt(roundOffAmount)}) Tj ET`);
    }

    // Grand Total Bar
    streamCommands.push(`${darkNavy} rg`);
    streamCommands.push(`320 ${summaryBoxY - 112} 235 22 re f`);
    streamCommands.push(`1 1 1 rg`);
    streamCommands.push(`BT /F2 10 Tf 328 ${summaryBoxY - 98} Td (GRAND TOTAL:) Tj ET`);
    streamCommands.push(`BT /F2 11 Tf 460 ${summaryBoxY - 98} Td (Rs. ${this.amt(invoice.grandTotal)}) Tj ET`);

    // Amount Paid & Balance Due
    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F1 8 Tf 328 ${summaryBoxY - 126} Td (Amount Received / Paid:) Tj ET`);
    streamCommands.push(`BT /F2 8.5 Tf 485 ${summaryBoxY - 126} Td (Rs. ${this.amt(invoice.amountPaid)}) Tj ET`);

    streamCommands.push(`${invoice.amountDue > 0 ? orangeAcc : '0.1 0.6 0.2'} rg`);
    streamCommands.push(`BT /F2 8.5 Tf 328 ${summaryBoxY - 142} Td (Balance Outstanding Due:) Tj ET`);
    streamCommands.push(`BT /F2 9.5 Tf 485 ${summaryBoxY - 142} Td (Rs. ${this.amt(invoice.amountDue)}) Tj ET`);

    // Payment Summary line cleanly inside Right Box
    const payStatus = invoice.paymentStatus || ((Number(invoice.amountDue) || 0) <= 0 ? 'PAID' : (Number(invoice.amountPaid) || 0) > 0 ? 'PARTIAL' : 'UNPAID');
    const payDetail = `${payStatus} via ${invoice.paymentMode === 'Credit' ? 'Credit (Pending)' : (invoice.paymentMode || 'Cash')}${invoice.paymentDate ? ` on ${invoice.paymentDate}` : ''}`;
    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 7.2 Tf 328 ${summaryBoxY - 158} Td (${this.escapePdfText(`Payment: ${payDetail}`.slice(0, 44))}) Tj ET`);

    // Amount in Words band
    const wordsLine = String(invoice.amountInWords || '').slice(0, 95);
    if (wordsLine) {
      streamCommands.push(`0.15 0.20 0.30 rg`);
      streamCommands.push(`BT /F2 7 Tf 45 ${summaryBoxY - 180} Td (In Words: ${this.escapePdfText(wordsLine)}) Tj ET`);
    }

    // Signatures cleanly separated from both summary box and footer banner
    const bottomY = summaryBoxY - 196;
    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F1 7.5 Tf 45 ${bottomY} Td (Customer Signature / Acknowledgement) Tj ET`);
    streamCommands.push(`BT /F2 8 Tf 380 ${bottomY} Td (For, ${this.escapePdfText(agencyName)}) Tj ET`);
    streamCommands.push(`BT /F1 7.5 Tf 410 ${bottomY - 14} Td (Authorised Signatory) Tj ET`);

    // Compact WixFox vendor branding strip (bounded below signatures and above footer)
    const stripTop = Math.min(bottomY - 18, 56);
    const stripHeight = 28;
    const stripY = stripTop - stripHeight;
    streamCommands.push(`0.965 0.975 0.995 rg`);
    streamCommands.push(`40 ${stripY} 515 ${stripHeight} re f`);
    streamCommands.push(`0.85 0.55 0.10 RG 0.6 w`);
    streamCommands.push(`40 ${stripY} 515 ${stripHeight} re S`);
    if (wixfoxLogo) {
      streamCommands.push(`q 18 0 0 18 46 ${stripY + 5} cm /Im1 Do Q`);
    }
    streamCommands.push(`0.07 0.13 0.25 rg`);
    streamCommands.push(`BT /F2 7.2 Tf 70 ${stripTop - 11} Td (${this.escapePdfText(WIXFOX_PITCH.en.brand)}) Tj ET`);
    streamCommands.push(`0.85 0.45 0.05 rg`);
    streamCommands.push(`BT /F2 7 Tf 456 ${stripTop - 11} Td (${this.escapePdfText(WIXFOX_BRAND.website)}) Tj ET`);
    streamCommands.push(`0.25 0.28 0.35 rg`);
    streamCommands.push(`BT /F1 6 Tf 70 ${stripTop - 21} Td (${this.escapePdfText(WIXFOX_PITCH.en.headline.slice(0, 110))}) Tj ET`);

    // Bottom Footer Strip
    streamCommands.push(`${darkNavy} rg`);
    streamCommands.push(`0 0 595.28 22 re f`);
    streamCommands.push(`1 1 1 rg`);
    const docFooterTitle = isNonGstBill ? 'Computer Generated Bill (Cash Memo)' : 'Computer Generated GST Tax Invoice';
    streamCommands.push(`BT /F1 7.2 Tf 40 7 Td (${docFooterTitle} - ${this.escapePdfText(agencyName)} | ${this.escapePdfText(agencyTagline || 'Authorized Dealer For Go Gas')} | Helpline: ${this.escapePdfText(agencyPhone)} | Software by ${this.escapePdfText(WIXFOX_BRAND.name)} - ${this.escapePdfText(WIXFOX_BRAND.website)}) Tj ET`);
    if (crmSettings.print.footerText) {
      streamCommands.push(`0.35 0.38 0.45 rg`);
      streamCommands.push(`BT /F1 7 Tf 40 30 Td (${this.escapePdfText(crmSettings.print.footerText.slice(0, 110))}) Tj ET`);
    }
    if (crmSettings.print.watermarkText) {
      streamCommands.push(`0.90 0.91 0.94 rg`);
      streamCommands.push(`BT /F2 40 Tf 120 420 Td (${this.escapePdfText(crmSettings.print.watermarkText.slice(0, 40))}) Tj ET`);
    }
    const contentStream = streamCommands.join('\n');
    const pdfImages: Array<{ name: string; base64: string; width: number; height: number }> = [];
    if (logo) pdfImages.push({ name: 'Im0', ...logo });
    if (wixfoxLogo) pdfImages.push({ name: 'Im1', ...wixfoxLogo });
    const { blob, sizeKB } = this.buildPdfBlob(contentStream, pdfImages);
    const cleanInvNo = (invoice.invoiceNumber || 'INV').replace(/[^a-zA-Z0-9-_]/g, '_');
    const cleanCust = (invoice.customerName || 'Customer').replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_+|_+$/g, '') || 'Customer';
    const fileName = `Invoice_${cleanInvNo}_${cleanCust}.pdf`;

    return { blob, sizeKB, fileName };
  }

  /**
   * Generates a valid PDF Blob for Customer Outstanding Statement / Ledger
   */
  public generateCustomerStatementPdfBlob(customer: Customer, invoices: Invoice[], agency?: AgencyProfile): { blob: Blob; sizeKB: string; fileName: string } {
    const streamCommands: string[] = [];
    const darkNavy = '0.07 0.13 0.25';
    const lightBg = '0.96 0.97 0.99';
    const borderColor = '0.75 0.80 0.88';
    const today = todayLocalISO();

    const agencyName = agency?.name || 'MAA ASHAPURA ENTERPRISE';
    const agencyPhone = agency?.phone || '7801921514';

    // Top Header
    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 9 Tf 240 820 Td (|| Shree Ganeshay Namah ||) Tj ET`);

    // Company logo (top-right, above the banner) — embedded when configured.
    const logo = this.logoImage(agency);
    const wixfoxLogo = this.wixfoxLogoImage();
    if (logo) {
      const logoX = 555 - logo.width;
      const logoY = 804;
      streamCommands.push(`q ${logo.width} 0 0 ${logo.height} ${logoX} ${logoY} cm /Im0 Do Q`);
    }

    streamCommands.push(`${darkNavy} rg`);
    streamCommands.push(`40 750 515 58 re f`);
    streamCommands.push(`1 1 1 rg`);
    streamCommands.push(`BT /F2 15 Tf 55 788 Td (${this.escapePdfText(agencyName)}) Tj ET`);
    streamCommands.push(`BT /F2 9 Tf 55 773 Td (CUSTOMER ACCOUNT STATEMENT & OUTSTANDING REPORT) Tj ET`);
    streamCommands.push(`BT /F1 7.5 Tf 55 758 Td (Shop No. 33, Karmdhara, Bhuj-Bhachau Highway, Anjar - Kutch | Mo: ${this.escapePdfText(agencyPhone)}) Tj ET`);
    streamCommands.push(`BT /F2 9 Tf 440 788 Td (STATEMENT DATE) Tj ET`);
    streamCommands.push(`BT /F1 8 Tf 440 773 Td (${today}) Tj ET`);

    // Customer Info Card
    streamCommands.push(`${lightBg} rg`);
    streamCommands.push(`40 680 515 55 re f`);
    streamCommands.push(`${borderColor} RG 0.8 w`);
    streamCommands.push(`40 680 515 55 re S`);

    const totalCylindersHeld = (customer.cylinderHolding?.commercial19kg || 0) + 
      (customer.cylinderHolding?.domestic14kg || 0) + 
      (customer.cylinderHolding?.commercial47kg || 0);

    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 11 Tf 55 718 Td (Customer: ${this.escapePdfText(customer.name)}) Tj ET`);
    streamCommands.push(`BT /F1 8.5 Tf 55 702 Td (Mobile: ${this.escapePdfText(customer.phone)} | Category: ${this.escapePdfText(customer.category)} | GSTIN: ${this.escapePdfText(customer.gstin || 'N/A')}) Tj ET`);
    streamCommands.push(`BT /F2 11 Tf 350 718 Td (Current Balance Due: Rs. ${this.amt(customer.outstandingBalance)}) Tj ET`);
    streamCommands.push(`BT /F1 8.5 Tf 350 702 Td (Empty Cylinders Held: ${totalCylindersHeld} Nos) Tj ET`);

    // Invoices Table
    const tableTop = 650;
    streamCommands.push(`0.93 0.95 0.98 rg`);
    streamCommands.push(`40 ${tableTop} 515 20 re f`);
    streamCommands.push(`${borderColor} RG 1 w`);
    streamCommands.push(`40 ${tableTop} 515 20 re S`);

    streamCommands.push(`0 0 0 rg`);
    streamCommands.push(`BT /F2 7.5 Tf 45 ${tableTop + 6} Td (Date) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 110 ${tableTop + 6} Td (Invoice / Ref No) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 220 ${tableTop + 6} Td (Description) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 350 ${tableTop + 6} Td (Total Amount) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 430 ${tableTop + 6} Td (Paid) Tj ET`);
    streamCommands.push(`BT /F2 7.5 Tf 495 ${tableTop + 6} Td (Due Balance) Tj ET`);

    let currentY = tableTop - 18;
    const custInvoices = invoices.filter(i => i.customerId === customer.id && i.status !== 'Cancelled');
    const maxStatementRows = 26;
    const shownInvoices = custInvoices.slice(0, maxStatementRows);
    const stmtRowStep = shownInvoices.length <= 18 ? 20 : Math.max(12, Math.floor(470 / shownInvoices.length));

    shownInvoices.forEach((inv) => {
      streamCommands.push(`0 0 0 rg`);
      streamCommands.push(`BT /F1 7.5 Tf 45 ${currentY} Td (${inv.date}) Tj ET`);
      streamCommands.push(`BT /F2 7.5 Tf 110 ${currentY} Td (${this.escapePdfText(inv.invoiceNumber)}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 220 ${currentY} Td (${this.escapePdfText((Array.isArray(inv.items) ? inv.items.map(it => it.productName || '') : []).join(', ').slice(0, 24))}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 350 ${currentY} Td (Rs. ${this.amt(inv.grandTotal)}) Tj ET`);
      streamCommands.push(`BT /F1 7.5 Tf 430 ${currentY} Td (Rs. ${this.amt(inv.amountPaid)}) Tj ET`);
      streamCommands.push(`BT /F2 7.5 Tf 495 ${currentY} Td (Rs. ${this.amt(inv.amountDue)}) Tj ET`);

      streamCommands.push(`0.85 0.87 0.90 RG 0.5 w`);
      streamCommands.push(`40 ${currentY - 5} m 555 ${currentY - 5} l S`);

      currentY -= stmtRowStep;
    });
    if (custInvoices.length > maxStatementRows) {
      streamCommands.push(`0.40 0.45 0.55 rg`);
      streamCommands.push(`BT /F1 7.5 Tf 45 ${currentY} Td (Showing latest ${maxStatementRows} of ${custInvoices.length} invoices; totals above reflect full ledger.) Tj ET`);
      currentY -= 14;
    }

    // Compact WixFox vendor branding strip (kept cleanly above bottom footer)
    const stripTop = Math.min(Math.max(currentY - 8, 60), 140);
    const stripHeight = 28;
    const stripY = stripTop - stripHeight;
    streamCommands.push(`0.965 0.975 0.995 rg`);
    streamCommands.push(`40 ${stripY} 515 ${stripHeight} re f`);
    streamCommands.push(`0.85 0.55 0.10 RG 0.6 w`);
    streamCommands.push(`40 ${stripY} 515 ${stripHeight} re S`);
    if (wixfoxLogo) {
      streamCommands.push(`q 18 0 0 18 46 ${stripY + 5} cm /Im1 Do Q`);
    }
    streamCommands.push(`0.07 0.13 0.25 rg`);
    streamCommands.push(`BT /F2 7.2 Tf 70 ${stripTop - 11} Td (${this.escapePdfText(WIXFOX_PITCH.en.brand)}) Tj ET`);
    streamCommands.push(`0.85 0.45 0.05 rg`);
    streamCommands.push(`BT /F2 7 Tf 456 ${stripTop - 11} Td (${this.escapePdfText(WIXFOX_BRAND.website)}) Tj ET`);
    streamCommands.push(`0.25 0.28 0.35 rg`);
    streamCommands.push(`BT /F1 6 Tf 70 ${stripTop - 21} Td (${this.escapePdfText(WIXFOX_PITCH.en.headline.slice(0, 110))}) Tj ET`);

    // Bottom Strip
    streamCommands.push(`${darkNavy} rg`);
    streamCommands.push(`0 0 595.28 20 re f`);
    streamCommands.push(`1 1 1 rg`);
    streamCommands.push(`BT /F1 7.2 Tf 40 6 Td (${this.escapePdfText(agencyName)} - Authorized Dealer For Go Gas | Helpline: ${this.escapePdfText(agencyPhone)} | Software by ${this.escapePdfText(WIXFOX_BRAND.name)} - ${this.escapePdfText(WIXFOX_BRAND.website)}) Tj ET`);

    const contentStream = streamCommands.join('\n');
    const pdfImages: Array<{ name: string; base64: string; width: number; height: number }> = [];
    if (logo) pdfImages.push({ name: 'Im0', ...logo });
    if (wixfoxLogo) pdfImages.push({ name: 'Im1', ...wixfoxLogo });
    const { blob, sizeKB } = this.buildPdfBlob(contentStream, pdfImages);
    const fileName = `Statement_${customer.name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

    return { blob, sizeKB, fileName };
  }

  /**
   * Helper to trigger native browser file download
   */
  public downloadInvoicePdf(invoice: Invoice, agency?: AgencyProfile): { fileName: string; sizeKB: string; blob: Blob } {
    const { blob, sizeKB, fileName } = this.generateInvoicePdfBlob(invoice, agency);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { fileName, sizeKB, blob };
  }

  public downloadCustomerStatementPdf(customer: Customer, invoices: Invoice[], agency?: AgencyProfile): { fileName: string; sizeKB: string; blob: Blob } {
    const { blob, sizeKB, fileName } = this.generateCustomerStatementPdfBlob(customer, invoices, agency);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { fileName, sizeKB, blob };
  }
}

export const lpgPdfGenerator = new LpgPdfGenerator();
