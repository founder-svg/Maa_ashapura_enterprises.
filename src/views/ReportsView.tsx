import React from 'react';
import { 
  BarChart3, 
  FileText, 
  Download, 
  Flame, 
  Calendar,
  Layers,
  CheckCircle2
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { formatINR } from '../utils/gstCalculator';
import { printElementById } from '../utils/printUtils';

export const ReportsView: React.FC = () => {
  const { invoices, products, customers } = useLPGStore();

  const activeInvoices = React.useMemo(
    () => invoices.filter(i => i.status !== 'Cancelled' && i.status !== 'Draft' && i.type !== 'Delivery Challan'),
    [invoices]
  );

  const totalSales = activeInvoices.reduce((a, i) => a + (Number(i.grandTotal) || 0), 0);
  const totalEmptyReceived = activeInvoices.reduce((a, i) => a + (Number(i.emptyReturnedTotal) || 0), 0);

  const lpgCylinderIds = React.useMemo(
    () => new Set(products.filter(p => p.category === 'LPG Cylinder').map(p => p.id)),
    [products]
  );

  // Dynamically aggregate GSTR-1 tax slabs across all GST & Non-GST bills
  const slabTotals = React.useMemo(() => {
    const map = new Map<number, { taxable: number; cgst: number; sgst: number; igst: number; totalGst: number }>();
    [5, 18].forEach(r => map.set(r, { taxable: 0, cgst: 0, sgst: 0, igst: 0, totalGst: 0 }));
    activeInvoices.forEach(inv => {
      (Array.isArray(inv.items) ? inv.items : []).forEach(it => {
        const r = Number(it.gstRate) || 0;
        const cur = map.get(r) || { taxable: 0, cgst: 0, sgst: 0, igst: 0, totalGst: 0 };
        cur.taxable += Number(it.taxableAmount) || 0;
        cur.cgst += Number(it.cgstAmount) || 0;
        cur.sgst += Number(it.sgstAmount) || 0;
        cur.igst += Number(it.igstAmount) || 0;
        cur.totalGst += Number(it.totalTax) || 0;
        map.set(r, cur);
      });
    });
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [activeInvoices]);

  const totalTaxable = slabTotals.reduce((a, [, v]) => a + v.taxable, 0);
  const totalCgst = slabTotals.reduce((a, [, v]) => a + v.cgst, 0);
  const totalSgst = slabTotals.reduce((a, [, v]) => a + v.sgst, 0);
  const totalIgst = slabTotals.reduce((a, [, v]) => a + v.igst, 0);

  return (
    <div id="report-print-root" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            GST & Operational Intelligence Reports
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            GSTR-1 tax return preparation, HSN summary, and daily cylinder reconciliation
          </p>
        </div>

        <button
          onClick={() => printElementById('report-print-root')}
          className="no-print flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Print / Export Report</span>
        </button>
      </div>

      {/* GSTR-1 Tax Summary Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex justify-between items-center border-b pb-3">
          <h3 className="font-bold text-sm text-slate-900">
            GSTR-1 GST Tax Liability Summary (FY 2026-27)
          </h3>
          <span className="text-xs font-mono font-bold bg-blue-50 text-blue-900 px-2.5 py-1 rounded-lg">
            State: Gujarat (24)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                <th className="py-2.5 px-3">Tax Slab</th>
                <th className="py-2.5 px-3">Primary Goods Description</th>
                <th className="py-2.5 px-3">HSN Code</th>
                <th className="py-2.5 px-3 text-right">Taxable Value</th>
                <th className="py-2.5 px-3 text-right">Central Tax (CGST)</th>
                <th className="py-2.5 px-3 text-right">State Tax (SGST)</th>
                <th className="py-2.5 px-3 text-right">Integrated Tax (IGST)</th>
                <th className="py-2.5 px-3 text-right">Total GST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {slabTotals.map(([rate, vals]) => (
                <tr key={rate}>
                  <td className="py-3 px-3 font-bold text-blue-900">
                    {rate === 0 ? '0% (Non-GST / Exempt)' : `${rate}% Slab`}
                  </td>
                  <td className="py-3 px-3">
                    {rate === 0
                      ? 'Non-GST Cash Memos & Exempt LPG Supplies'
                      : rate === 5
                        ? 'Domestic LPG Cylinders (14.2kg & 5kg)'
                        : rate === 18
                          ? 'Commercial 19kg & 47.5kg Cylinders + Regulators'
                          : `Custom Manual GST Rate (${rate}%)`}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-500">
                    {rate === 18 ? '27111900 / 8481' : '27111900'}
                  </td>
                  <td className="py-3 px-3 text-right">{formatINR(vals.taxable)}</td>
                  <td className="py-3 px-3 text-right">{formatINR(vals.cgst)}</td>
                  <td className="py-3 px-3 text-right">{formatINR(vals.sgst)}</td>
                  <td className="py-3 px-3 text-right">{formatINR(vals.igst)}</td>
                  <td className="py-3 px-3 text-right font-bold text-slate-900">{formatINR(vals.totalGst)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-black text-slate-900 text-sm">
                <td colSpan={3} className="py-3 px-3">TOTAL REPORTED TAX LIABILITY ({activeInvoices.length} ACTIVE BILLS{totalSales ? ` · SALES ${formatINR(totalSales)}` : ''})</td>
                <td className="py-3 px-3 text-right">{formatINR(totalTaxable)}</td>
                <td className="py-3 px-3 text-right">{formatINR(totalCgst)}</td>
                <td className="py-3 px-3 text-right">{formatINR(totalSgst)}</td>
                <td className="py-3 px-3 text-right">{formatINR(totalIgst)}</td>
                <td className="py-3 px-3 text-right text-blue-900">{formatINR(totalCgst + totalSgst + totalIgst)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Cylinder Flow Reconciliation Card */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <h3 className="font-bold text-sm text-slate-900 border-b pb-3">
          Daily Cylinder Distribution & Empty Reconciliation
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-center">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-[10px] uppercase font-bold text-slate-400">Filled Cylinders Dispatched</p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              {activeInvoices.reduce(
                (a, i) =>
                  a +
                  (Array.isArray(i.items) ? i.items : [])
                    .filter(it => lpgCylinderIds.has(it.productId) || /cylinder|lpg/i.test(it.productName || ''))
                    .reduce((s, it) => s + (Number(it.quantity) || 0), 0),
                0
              )} Nos
            </p>
            <p className="text-xs text-slate-500 mt-1">Total cylinders sent to consumers</p>
          </div>

          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
            <p className="text-[10px] uppercase font-bold text-emerald-800">Empty Cylinders Collected Back</p>
            <p className="text-2xl font-black text-emerald-900 mt-1">{totalEmptyReceived} Nos</p>
            <p className="text-xs text-emerald-700 mt-1">Reconciled in godown stock</p>
          </div>

          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
            <p className="text-[10px] uppercase font-bold text-blue-800">Cylinders With Customer Parties</p>
            <p className="text-2xl font-black text-blue-900 mt-1">
              {customers.reduce((a, c) => a + (c.cylinderHolding?.commercial19kg || 0) + (c.cylinderHolding?.domestic14kg || 0) + (c.cylinderHolding?.commercial47kg || 0), 0)} Nos
            </p>
            <p className="text-xs text-blue-700 mt-1">Active customer deposits held</p>
          </div>
        </div>
      </div>
    </div>
  );
};
