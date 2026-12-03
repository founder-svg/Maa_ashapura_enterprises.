/**
 * Server-Side Ultra-Lightweight Vector PDF 1.4 Generator (< 10 KB)
 * Generates Tax Invoices and Stock Movement Vouchers for Maa Ashapura Enterprise
 */
class ServerMicroPdfGenerator {
  escapePdfText(text) {
    if (text === undefined || text === null) return '';
    return String(text)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  }

  buildPdfBuffer(contentStream) {
    const streamBytes = Buffer.from(contentStream, 'utf8');
    const objects = [
      `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
      `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 6 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> >>\nendobj\n`,
      `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
      `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`,
      `6 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`
    ];

    let body = `%PDF-1.4\n%\xE2\xE3\xCF\xD3\n`;
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(body, 'utf8'));
      body += obj;
    }

    const xrefOffset = Buffer.byteLength(body, 'utf8');
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    const buffer = Buffer.from(body + xref + trailer, 'utf8');
    return {
      buffer,
      sizeKB: Number((buffer.length / 1024).toFixed(2))
    };
  }

  generateInvoicePdf(invoice) {
    const commands = [];
    const darkNavy = '0.07 0.13 0.25';
    commands.push(`0 0 0 rg`);
    commands.push(`BT /F2 9 Tf 235 820 Td (|| Shree Ganeshay Namah ||) Tj ET`);
    commands.push(`${darkNavy} rg`);
    commands.push(`40 755 515 55 re f`);
    commands.push(`1 1 1 rg`);
    commands.push(`BT /F2 16 Tf 50 788 Td (MAA ASHAPURA ENTERPRISE) Tj ET`);
    commands.push(`BT /F1 8.5 Tf 50 770 Td (Authorized Go Gas LPG Dealer - Anjar, Kutch | Mo: 7801921514) Tj ET`);
    const isNonGst = invoice.type === 'Cash Memo' && Number(invoice.totalGst || 0) === 0;
    commands.push(`BT /F2 9.5 Tf 420 788 Td (${isNonGst ? 'CASH MEMO (NON-GST)' : 'GST TAX INVOICE'}) Tj ET`);
    commands.push(`BT /F1 8 Tf 420 770 Td (No: ${this.escapePdfText(invoice.invoiceNumber)}) Tj ET`);

    commands.push(`0 0 0 rg`);
    commands.push(`BT /F2 10 Tf 45 730 Td (Customer: ${this.escapePdfText(invoice.customerName)}) Tj ET`);
    commands.push(`BT /F1 8.5 Tf 45 715 Td (Phone: ${this.escapePdfText(invoice.customerPhone)} | Date: ${this.escapePdfText(invoice.date)}) Tj ET`);

    let y = 680;
    (invoice.items || []).forEach((it, idx) => {
      commands.push(`BT /F1 8.5 Tf 45 ${y} Td (${idx + 1}. ${this.escapePdfText(it.productName)} x ${it.quantity} = Rs.${Number(it.lineTotal).toFixed(2)}) Tj ET`);
      y -= 18;
    });

    const totalY = Math.min(y - 15, 580);
    commands.push(`BT /F2 11 Tf 45 ${totalY} Td (Grand Total: Rs.${Number(invoice.grandTotal || 0).toFixed(2)}) Tj ET`);
    commands.push(`BT /F1 9 Tf 45 ${totalY - 16} Td (Amount Paid: Rs.${Number(invoice.amountPaid || 0).toFixed(2)} | Balance Due: Rs.${Number(invoice.amountDue || 0).toFixed(2)}) Tj ET`);
    commands.push(`${darkNavy} rg`);
    commands.push(`0 0 595.28 20 re f`);
    commands.push(`1 1 1 rg`);
    commands.push(`BT /F1 7.5 Tf 110 6 Td (Maa Ashapura Enterprise - Engineered by Wixfox Technologies (www.wixfox.com)) Tj ET`);

    return this.buildPdfBuffer(commands.join('\n'));
  }

  generateStockVoucherPdf(movement) {
    const commands = [];
    commands.push(`0.07 0.13 0.25 rg`);
    commands.push(`40 760 515 50 re f`);
    commands.push(`1 1 1 rg`);
    commands.push(`BT /F2 15 Tf 50 788 Td (MAA ASHAPURA ENTERPRISE - STOCK VOUCHER) Tj ET`);
    commands.push(`0 0 0 rg`);
    commands.push(`BT /F2 11 Tf 50 725 Td (Product: ${this.escapePdfText(movement.productName)}) Tj ET`);
    commands.push(`BT /F1 9.5 Tf 50 705 Td (Type: ${this.escapePdfText(movement.type)} | Qty: ${movement.quantity} | Status: ${this.escapePdfText(movement.statusType)}) Tj ET`);
    commands.push(`BT /F1 9.5 Tf 50 685 Td (From: ${this.escapePdfText(movement.fromLocation)} -> To: ${this.escapePdfText(movement.toLocation)}) Tj ET`);
    return this.buildPdfBuffer(commands.join('\n'));
  }
}

module.exports = new ServerMicroPdfGenerator();
