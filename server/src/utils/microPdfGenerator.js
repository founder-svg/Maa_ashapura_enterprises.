/**
 * Server-Side Ultra-Lightweight Vector PDF 1.4 Generator (< 40 KB)
 * Generates Tax Invoices and Stock Movement Vouchers for Maa Ashapura Enterprise.
 *
 * Branding mirrors the client-side generator:
 *  - Dealer header banner with embedded Maa Ashapura emblem.
 *  - Bottom WixFox marketing strip with embedded WixFox logo, services,
 *    conversion pitch and free-audit CTA (WixFox Digital Solutions).
 *
 * Note: the vector PDF only supports Latin (WinAnsi) text, so Hindi/Gujarati
 * pitch copy is intentionally used only in HTML/WhatsApp surfaces.
 */
const { DEALER_LOGO_JPEG_DATA_URL, WIXFOX_LOGO_JPEG_DATA_URL } = require('../assets/brandLogos');

const WIXFOX_BRAND = {
  name: 'WixFox Digital Solutions',
  website: 'www.wixfox.com',
  phone: '+91 85110 83277'
};

// Keep in sync with src/utils/wixfoxPitch.ts (English line used in the PDF).
const WIXFOX_PITCH_EN = {
  brand: 'WIXFOX DIGITAL SOLUTIONS',
  headline:
    'Grow faster with high-converting websites, AI development & digital marketing - built by the team behind this smart billing software.',
  services: 'Websites | AI Agents | Android Apps | Custom ERP | SEO & Google Ads',
  offer: 'Get a FREE growth audit: WhatsApp +91 85110 83277 | www.wixfox.com'
};

class ServerMicroPdfGenerator {
  escapePdfText(text) {
    if (text === undefined || text === null) return '';
    return String(text)
      // Helvetica/WinAnsi cannot render non-Latin glyphs — drop them.
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  /**
   * Builds a PDF buffer with optional embedded JPEG images (DCTDecode).
   * @param {string} contentStream
   * @param {Array<{name: string, dataUrl: string, width: number, height: number}>} images
   */
  buildPdfBuffer(contentStream, images = []) {
    const streamBytes = Buffer.from(contentStream, 'utf8');

    const decoded = [];
    for (const image of images) {
      if (!image || !image.dataUrl) continue;
      const match = /^data:image\/jpe?g;base64,(.+)$/i.exec(image.dataUrl);
      const base64 = (match ? match[1] : image.dataUrl).replace(/\s+/g, '');
      if (!base64) continue;
      decoded.push({ ...image, base64, bytes: Buffer.from(base64, 'base64') });
    }

    const firstImageObjId = 6;
    const contentObjId = firstImageObjId + decoded.length;
    const xObjectDict = decoded.length
      ? ` /XObject << ${decoded.map((img, i) => `/${img.name} ${firstImageObjId + i} 0 R`).join(' ')} >>`
      : '';

    const objectBuffers = [
      Buffer.from(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`, 'utf8'),
      Buffer.from(`2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`, 'utf8'),
      Buffer.from(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents ${contentObjId} 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >>${xObjectDict} >> >>\nendobj\n`, 'utf8'),
      Buffer.from(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`, 'utf8'),
      Buffer.from(`5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`, 'utf8')
    ];

    decoded.forEach((img, index) => {
      const header = Buffer.from(
        `${firstImageObjId + index} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.round(img.width))} /Height ${Math.max(1, Math.round(img.height))} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`,
        'utf8'
      );
      const footer = Buffer.from(`\nendstream\nendobj\n`, 'utf8');
      objectBuffers.push(Buffer.concat([header, img.bytes, footer]));
    });

    objectBuffers.push(
      Buffer.from(`\n${contentObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`, 'utf8')
    );

    const headerBuf = Buffer.from(`%PDF-1.4\n%\xE2\xE3\xCF\xD3\n`, 'binary');
    const parts = [headerBuf];
    let currentOffset = headerBuf.length;
    const offsets = [0];
    for (const objBuf of objectBuffers) {
      offsets.push(currentOffset);
      parts.push(objBuf);
      currentOffset += objBuf.length;
    }

    const xrefOffset = currentOffset;
    let xref = `xref\n0 ${objectBuffers.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objectBuffers.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objectBuffers.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    parts.push(Buffer.from(xref + trailer, 'utf8'));
    const buffer = Buffer.concat(parts);
    return {
      buffer,
      sizeKB: Number((buffer.length / 1024).toFixed(2))
    };
  }

  /** WixFox marketing strip shared by invoice & voucher PDFs. */
  appendWixfoxStrip(commands, stripTop = 150) {
    const stripHeight = 58;
    const stripY = stripTop - stripHeight;
    commands.push(`0.965 0.975 0.995 rg`);
    commands.push(`40 ${stripY} 515 ${stripHeight} re f`);
    commands.push(`0.85 0.55 0.10 RG 0.9 w`);
    commands.push(`40 ${stripY} 515 ${stripHeight} re S`);
    commands.push(`q 34 0 0 34 50 ${stripY + 12} cm /Im1 Do Q`);
    commands.push(`0.07 0.13 0.25 rg`);
    commands.push(`BT /F2 9 Tf 94 ${stripTop - 15} Td (${this.escapePdfText(WIXFOX_PITCH_EN.brand)}) Tj ET`);
    commands.push(`0.85 0.45 0.05 rg`);
    commands.push(`BT /F2 8.5 Tf 446 ${stripTop - 15} Td (${this.escapePdfText(WIXFOX_BRAND.website)}) Tj ET`);
    commands.push(`0.12 0.16 0.28 rg`);
    commands.push(`BT /F1 6.8 Tf 94 ${stripTop - 27} Td (${this.escapePdfText(WIXFOX_PITCH_EN.headline.slice(0, 125))}) Tj ET`);
    commands.push(`0.25 0.28 0.35 rg`);
    commands.push(`BT /F1 6.6 Tf 94 ${stripTop - 38} Td (${this.escapePdfText(WIXFOX_PITCH_EN.services)}) Tj ET`);
    commands.push(`0.07 0.13 0.25 rg`);
    commands.push(`BT /F2 6.8 Tf 94 ${stripTop - 50} Td (${this.escapePdfText(WIXFOX_PITCH_EN.offer)}) Tj ET`);
  }

  /** Base black footer bar with dealer + WixFox software credit. */
  appendFooter(commands, dealerLine) {
    commands.push(`0.07 0.13 0.25 rg`);
    commands.push(`0 0 595.28 20 re f`);
    commands.push(`1 1 1 rg`);
    commands.push(
      `BT /F1 7.2 Tf 40 6 Td (${this.escapePdfText(`${dealerLine} | Software by ${WIXFOX_BRAND.name} - ${WIXFOX_BRAND.website}`)}) Tj ET`
    );
  }

  generateInvoicePdf(invoice) {
    const commands = [];
    const darkNavy = '0.07 0.13 0.25';

    // Header
    commands.push(`0 0 0 rg`);
    commands.push(`BT /F2 9 Tf 235 820 Td (|| Shree Ganeshay Namah ||) Tj ET`);
    commands.push(`q 30 0 0 30 521 806 cm /Im0 Do Q`);
    commands.push(`${darkNavy} rg`);
    commands.push(`40 750 515 58 re f`);
    commands.push(`1 1 1 rg`);
    commands.push(`BT /F2 16 Tf 55 788 Td (MAA ASHAPURA ENTERPRISE) Tj ET`);
    commands.push(`BT /F1 8.5 Tf 55 772 Td (Authorized Go Gas LPG Dealer - Anjar, Kutch | Mo: 7801921514) Tj ET`);
    const isNonGst = invoice.type === 'Cash Memo' && Number(invoice.totalGst || 0) === 0;
    commands.push(`BT /F2 9.5 Tf 410 788 Td (${isNonGst ? 'CASH MEMO (NON-GST)' : 'GST TAX INVOICE'}) Tj ET`);
    commands.push(`BT /F1 8 Tf 410 772 Td (No: ${this.escapePdfText(invoice.invoiceNumber)}) Tj ET`);

    // Customer
    commands.push(`0 0 0 rg`);
    commands.push(`BT /F2 10 Tf 45 730 Td (Customer: ${this.escapePdfText(invoice.customerName)}) Tj ET`);
    commands.push(`BT /F1 8.5 Tf 45 715 Td (Phone: ${this.escapePdfText(invoice.customerPhone)} | Date: ${this.escapePdfText(invoice.date)}) Tj ET`);

    // Line items (capped so the strip and totals always fit on one page)
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const shown = items.slice(0, 18);
    let y = 680;
    shown.forEach((it, idx) => {
      commands.push(`BT /F1 8.5 Tf 45 ${y} Td (${idx + 1}. ${this.escapePdfText(it.productName)} x ${it.quantity} = Rs.${Number(it.lineTotal || 0).toFixed(2)}) Tj ET`);
      y -= 18;
    });
    if (items.length > shown.length) {
      commands.push(`BT /F1 8 Tf 45 ${y} Td (... and ${items.length - shown.length} more items) Tj ET`);
      y -= 18;
    }

    const totalY = Math.min(y - 15, 580);
    commands.push(`BT /F2 11 Tf 45 ${totalY} Td (Grand Total: Rs.${Number(invoice.grandTotal || 0).toFixed(2)}) Tj ET`);
    commands.push(`BT /F1 9 Tf 45 ${totalY - 16} Td (Amount Paid: Rs.${Number(invoice.amountPaid || 0).toFixed(2)} | Balance Due: Rs.${Number(invoice.amountDue || 0).toFixed(2)}) Tj ET`);

    // WixFox branding strip + footer
    this.appendWixfoxStrip(commands, 150);
    this.appendFooter(commands, 'Maa Ashapura Enterprise - Authorized Go Gas Dealer');

    return this.buildPdfBuffer(commands.join('\n'), [
      { name: 'Im0', dataUrl: DEALER_LOGO_JPEG_DATA_URL, width: 30, height: 30 },
      { name: 'Im1', dataUrl: WIXFOX_LOGO_JPEG_DATA_URL, width: 34, height: 34 }
    ]);
  }

  generateStockVoucherPdf(movement) {
    const commands = [];
    commands.push(`0.07 0.13 0.25 rg`);
    commands.push(`40 760 515 50 re f`);
    commands.push(`1 1 1 rg`);
    commands.push(`BT /F2 15 Tf 55 788 Td (MAA ASHAPURA ENTERPRISE - STOCK VOUCHER) Tj ET`);
    commands.push(`0 0 0 rg`);
    commands.push(`BT /F2 11 Tf 50 725 Td (Product: ${this.escapePdfText(movement.productName)}) Tj ET`);
    commands.push(`BT /F1 9.5 Tf 50 705 Td (Type: ${this.escapePdfText(movement.type)} | Qty: ${movement.quantity} | Status: ${this.escapePdfText(movement.statusType)}) Tj ET`);
    commands.push(`BT /F1 9.5 Tf 50 685 Td (From: ${this.escapePdfText(movement.fromLocation)} -> To: ${this.escapePdfText(movement.toLocation)}) Tj ET`);
    this.appendWixfoxStrip(commands, 90);
    this.appendFooter(commands, 'Maa Ashapura Enterprise - Stock Voucher');
    return this.buildPdfBuffer(commands.join('\n'), [
      { name: 'Im1', dataUrl: WIXFOX_LOGO_JPEG_DATA_URL, width: 34, height: 34 }
    ]);
  }
}

module.exports = new ServerMicroPdfGenerator();
