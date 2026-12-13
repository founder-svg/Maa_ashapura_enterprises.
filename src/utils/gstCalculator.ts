// Indian GST & Currency Calculation Engine

export interface GSTCalculationResult {
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  totalAmount: number;
}

const round2 = (n: number): number => Number(n.toFixed(2));

export function calculateLineGST(
  quantity: number,
  rate: number,
  discount: number = 0,
  gstRate: number = 5,
  isInterState: boolean = false
): GSTCalculationResult {
  // Guard against NaN/non-finite inputs (e.g. cleared form fields): a single
  // NaN would otherwise poison every downstream total and get persisted.
  const qty = Number.isFinite(Number(quantity)) ? Number(quantity) : 0;
  const lineRate = Number.isFinite(Number(rate)) ? Number(rate) : 0;
  const disc = Number.isFinite(Number(discount)) ? Number(discount) : 0;
  const slab = Number.isFinite(Number(gstRate)) ? Number(gstRate) : 0;

  const gross = qty * lineRate;
  // Round the taxable value FIRST so taxable + tax always reconciles exactly.
  const taxableAmount = round2(Math.max(0, gross - disc));

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (isInterState) {
    igstAmount = round2((taxableAmount * slab) / 100);
  } else {
    // Derive SGST as the remainder so CGST + SGST always equals the total
    // tax (rounding each half independently could differ by a paise, and
    // toggling inter-state would change the grand total).
    const totalTax = round2((taxableAmount * slab) / 100);
    cgstAmount = round2((taxableAmount * (slab / 2)) / 100);
    sgstAmount = round2(totalTax - cgstAmount);
  }

  const totalTax = round2(cgstAmount + sgstAmount + igstAmount);
  const totalAmount = round2(taxableAmount + totalTax);

  return {
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    totalAmount
  };
}

// Convert amount in Indian Number format (e.g. 1,45,200.50)
export function formatINR(val: number): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return '₹0.00';
  return '₹' + num.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2
  });
}

// Convert numbers into Indian Rupees in words
export function numberToWordsINR(amount: number): string {
  const a = [
    '', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ',
    'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ',
    'Seventeen ', 'Eighteen ', 'Nineteen '
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  if (!Number.isFinite(amount)) amount = 0;
  // Work in total paise so rounding carries correctly (e.g. 9.999 -> 10 rupees,
  // not "Nine Rupees and One Hundred Paise").
  const totalPaise = Math.round(Math.abs(amount) * 100);
  const num = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;

  if (num === 0 && paise === 0) return 'Zero Rupees Only';

  function inWords(n: number): string {
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + a[n % 10] : ' ');
    if (n < 1000) return inWords(Math.floor(n / 100)) + 'Hundred ' + (n % 100 !== 0 ? 'and ' + inWords(n % 100) : '');
    if (n < 100000) return inWords(Math.floor(n / 1000)) + 'Thousand ' + (n % 1000 !== 0 ? inWords(n % 1000) : '');
    if (n < 10000000) return inWords(Math.floor(n / 100000)) + 'Lakh ' + (n % 100000 !== 0 ? inWords(n % 100000) : '');
    return inWords(Math.floor(n / 10000000)) + 'Crore ' + (n % 10000000 !== 0 ? inWords(n % 10000000) : '');
  }

  let words = inWords(num).trim() + ' Rupees';
  if (paise > 0) {
    words += ' and ' + inWords(paise).trim() + ' Paise';
  }
  return words + ' Only';
}
