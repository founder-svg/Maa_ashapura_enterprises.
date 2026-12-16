import { todayLocalISO, toLocalISODate } from '../utils/dateUtils';
import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ClipboardCopy,
  Database,
  Download,
  FileSpreadsheet,
  Info,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import { useLPGStore } from '../store/useLPGStore';
import { generateTallyXML, generateTallyCSV, downloadTallyExcel, downloadFile } from '../utils/tallyExporter';
import { formatINR } from '../utils/gstCalculator';
import { Invoice, TallyMapping } from '../types';
import wixfoxLogo from '../assets/wixfox-logo.png';
import { WIXFOX_PITCH, getWixfoxWhatsAppLink } from '../utils/wixfoxPitch';

type Preset = 'all' | 'today' | 'yesterday' | 'month' | 'last_month' | 'custom';

const todayStr = () => todayLocalISO();
const dateKey = (d: string) => (d || '').slice(0, 7);
const parseMonthParts = (key: string): [number, number] => {
  const [rawY, rawM] = String(key || '').split('-').map(Number);
  const y = Number.isFinite(rawY) && rawY > 1900 ? rawY : new Date().getFullYear();
  const m = Number.isFinite(rawM) && rawM >= 1 && rawM <= 12 ? rawM : new Date().getMonth() + 1;
  return [y, m];
};
const shiftMonthKey = (key: string, delta: number) => {
  const [y, m] = parseMonthParts(key);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthLabel = (key: string) => {
  const [y, m] = parseMonthParts(key);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
};

const mappingFields: { key: keyof TallyMapping; label: string }[] = [
  { key: 'salesLedger', label: 'Sales Ledger Name' },
  { key: 'cgstLedger', label: 'CGST Ledger' },
  { key: 'sgstLedger', label: 'SGST Ledger' },
  { key: 'igstLedger', label: 'IGST Ledger' },
  { key: 'cashLedger', label: 'Cash Ledger' },
  { key: 'bankLedger', label: 'Bank Ledger' },
  { key: 'partyLedgerPrefix', label: 'Party Ledger Prefix' },
  { key: 'roundOffLedger', label: 'Round Off Ledger' },
  { key: 'purchaseLedger', label: 'Purchase Ledger' },
];

export const TallyCenterView: React.FC = () => {
  const { agency, invoices, tallyMapping, setTallyMapping } = useLPGStore();

  const [preset, setPreset] = useState<Preset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(dateKey(todayStr()));
  const [expandedVoucher, setExpandedVoucher] = useState('');
  const [showMappingModal, setShowMappingModal] = useState(false);
  // Draft mapping: edits commit to the store (one cloud sync) only on Save,
  // instead of a cloud write per keystroke.
  const [tallyDraft, setTallyDraft] = useState(tallyMapping);
  useEffect(() => {
    if (showMappingModal) setTallyDraft(tallyMapping);
  }, [showMappingModal, tallyMapping]);
  const [exportMsg, setExportMsg] = useState('');
  const [exportError, setExportError] = useState('');

  /* ---------- Exclude Cancelled, Draft, and non-billable Delivery Challans ---------- */
  const exportableInvoices = useMemo(
    () => invoices.filter((i) => i.status !== 'Cancelled' && i.status !== 'Draft' && i.type !== 'Delivery Challan'),
    [invoices],
  );

  /* ---------- Date-wise filtering (current + past data) ---------- */
  const filteredInvoices = useMemo(() => {
    const list = [...exportableInvoices].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const today = todayStr();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = toLocalISODate(yesterday);

    switch (preset) {
      case 'today':
        return list.filter((i) => i.date === today);
      case 'yesterday':
        return list.filter((i) => i.date === yesterdayStr);
      case 'month':
        return list.filter((i) => dateKey(i.date) === dateKey(today));
      case 'last_month':
        return list.filter((i) => dateKey(i.date) === shiftMonthKey(dateKey(today), -1));
      case 'custom':
        return list.filter(
          (i) => (!fromDate || i.date >= fromDate) && (!toDate || i.date <= toDate),
        );
      default:
        return list;
    }
  }, [exportableInvoices, preset, fromDate, toDate]);

  const totals = useMemo(() => {
    return filteredInvoices.reduce(
      (acc, i) => {
        acc.taxable += Number(i.taxableTotal) || 0;
        acc.cgst += Number(i.cgstTotal) || 0;
        acc.sgst += Number(i.sgstTotal) || 0;
        acc.igst += Number(i.igstTotal) || 0;
        acc.grand += Number(i.grandTotal) || 0;
        return acc;
      },
      { taxable: 0, cgst: 0, sgst: 0, igst: 0, grand: 0 },
    );
  }, [filteredInvoices]);

  /* ---------- Calendar data ---------- */
  const [calYear, calMonth] = parseMonthParts(calendarMonth);
  const firstWeekday = new Date(calYear, calMonth - 1, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const calendarCells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, idx) => idx + 1),
  ];

  const byDate = useMemo(() => {
    const map: Record<string, { count: number; total: number }> = {};
    exportableInvoices.forEach((i) => {
      const d = i.date || '';
      if (!map[d]) map[d] = { count: 0, total: 0 };
      map[d].count += 1;
      map[d].total += Number(i.grandTotal) || 0;
    });
    return map;
  }, [exportableInvoices]);

  const dateGroups = useMemo(() => {
    const map = new Map<string, { count: number; taxable: number; cgst: number; sgst: number; igst: number; grand: number }>();
    filteredInvoices.forEach((i) => {
      const d = i.date || '';
      const g = map.get(d) || { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, grand: 0 };
      g.count += 1;
      g.taxable += Number(i.taxableTotal) || 0;
      g.cgst += Number(i.cgstTotal) || 0;
      g.sgst += Number(i.sgstTotal) || 0;
      g.igst += Number(i.igstTotal) || 0;
      g.grand += Number(i.grandTotal) || 0;
      map.set(d, g);
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filteredInvoices]);

  /* ---------- Export actions (with visible feedback + error handling) ---------- */
  const rangeLabel = () => {
    if (preset === 'custom') {
      if (fromDate && toDate && fromDate === toDate) return fromDate.replace(/-/g, '');
      return `${(fromDate || 'start').replace(/-/g, '')}_to_${(toDate || 'end').replace(/-/g, '')}`;
    }
    return preset === 'all' ? 'AllTime' : `${preset}_${todayStr().replace(/-/g, '')}`;
  };

  const handleExport = (kind: 'xml' | 'csv' | 'excel') => {
    setExportError('');
    try {
      if (filteredInvoices.length === 0) {
        setExportMsg('');
        setExportError('No vouchers for the selected date range. Pick another date or choose "All Time".');
        return;
      }
      if (kind === 'xml') {
        const xml = generateTallyXML(filteredInvoices, tallyMapping, agency.name);
        downloadFile(xml, `Maa_Ashapura_Tally_Vouchers_${rangeLabel()}.xml`, 'application/xml;charset=utf-8');
        setExportMsg(`Tally XML downloaded — ${filteredInvoices.length} vouchers (${rangeLabel()}).`);
      } else if (kind === 'excel') {
        downloadTallyExcel(filteredInvoices, tallyMapping, rangeLabel());
        setExportMsg(`Tally Excel (.xlsx) downloaded — ${filteredInvoices.length} vouchers (${rangeLabel()}). Professional bordered layout applied.`);
      } else {
        const csv = '\uFEFF' + generateTallyCSV(filteredInvoices);
        downloadFile(csv, `Maa_Ashapura_Tally_Excel_${rangeLabel()}.csv`, 'text/csv;charset=utf-8');
        setExportMsg(`Excel/CSV downloaded — ${filteredInvoices.length} vouchers (${rangeLabel()}).`);
      }
    } catch (err) {
      setExportMsg('');
      setExportError(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCopySummary = async () => {
    try {
      const lines = [
        `Maa Ashapura Enterprise — Tally Summary (${rangeLabel()})`,
        `Vouchers: ${filteredInvoices.length}`,
        `Taxable: ${formatINR(totals.taxable)}`,
        `CGST: ${formatINR(totals.cgst)} | SGST: ${formatINR(totals.sgst)} | IGST: ${formatINR(totals.igst)}`,
        `Grand Total: ${formatINR(totals.grand)}`,
      ];
      await navigator.clipboard.writeText(lines.join('\n'));
      setExportError('');
      setExportMsg('Tally summary copied to clipboard.');
    } catch {
      setExportError('Clipboard access was blocked by the browser. You can still download the XML/CSV.');
    }
  };

  const selectDay = (day: number) => {
    const date = `${calendarMonth}-${String(day).padStart(2, '0')}`;
    setFromDate(date);
    setToDate(date);
    setPreset('custom');
    setExportMsg('');
    setExportError('');
  };

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      setFromDate('');
      setToDate('');
    }
    setExportMsg('');
    setExportError('');
    if (p === 'month' || p === 'last_month') {
      setCalendarMonth(shiftMonthKey(dateKey(todayStr()), p === 'month' ? 0 : -1));
    }
  };

  const ledgerFor = (inv: Invoice) => {
    if (inv.paymentMode === 'Credit') {
      const party = inv.customerName || 'Sundry Customer';
      const prefix = (tallyMapping.partyLedgerPrefix || '').trim();
      return prefix && !party.startsWith(prefix) ? `${prefix} - ${party}` : party;
    }
    return inv.paymentMode === 'Cash'
      ? tallyMapping.cashLedger
      : tallyMapping.bankLedger;
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-900 text-white p-6 rounded-2xl shadow-xl">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono bg-blue-600 text-white font-extrabold text-[10px] px-2 py-0.5 rounded">
              TALLYPRIME GOLD COMPATIBLE
            </span>
            <span className="text-xs text-slate-300">Date-wise XML &amp; Excel Direct Import</span>
          </div>
          <h2 className="text-xl font-black tracking-tight mt-1 text-white">
            Tally Accounting Integration Center
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-xl">
            Pick any date from the calendar (today or past), review the vouchers, then export GST-balanced
            sales vouchers and ledgers for TallyPrime / Tally ERP 9.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() => setShowMappingModal(true)}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-orange-400" />
            <span>Configure Ledgers</span>
          </button>
          <button
            onClick={handleCopySummary}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
          >
            <ClipboardCopy className="w-3.5 h-3.5 text-sky-400" />
            <span>Copy Summary</span>
          </button>
          <button
            onClick={() => handleExport('csv')}
            className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-700 transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Excel / CSV</span>
          </button>
          <button
            onClick={() => handleExport('excel')}
            className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-lg shadow-emerald-600/30 transition-all active:scale-95"
          >
            <Download className="w-4 h-4" />
            <span>Tally Excel (.xlsx)</span>
          </button>
          <button
            onClick={() => handleExport('xml')}
            className="flex items-center gap-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-lg shadow-blue-600/30 transition-all active:scale-95"
          >
            <Download className="w-4 h-4" />
            <span>Download Tally XML</span>
          </button>
        </div>
      </div>

      {exportMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm font-semibold flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {exportMsg}
          </span>
          <button onClick={() => setExportMsg('')} className="text-emerald-700 hover:text-emerald-900 text-xs font-bold">
            Dismiss
          </button>
        </div>
      )}
      {exportError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-sm font-semibold flex items-center justify-between gap-3">
          <span>{exportError}</span>
          <button onClick={() => setExportError('')} className="text-rose-700 text-xs font-bold">Dismiss</button>
        </div>
      )}

      {/* Date controls + Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-amber-600" /> Date-wise Tally Selection
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Current and past bills — pick a day, month or custom range.</p>
            </div>
            <button
              onClick={() => applyPreset('all')}
              className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg"
            >
              <RotateCcw className="w-3 h-3" /> All Time
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {([
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['month', 'This Month'],
              ['last_month', 'Last Month'],
            ] as [Preset, string][]).map(([p, label]) => (
              <button
                key={p}
                onClick={() => applyPreset(p)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  preset === p
                    ? 'bg-[#1e3a8a] text-white border-[#1e3a8a]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPreset('custom');
                }}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPreset('custom');
                }}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 bg-white"
              />
            </div>
            <div className="bg-blue-50 border border-blue-100 rounded-xl px-3 py-2 flex flex-col justify-center">
              <span className="text-[10px] font-bold uppercase text-blue-700">Selected Range</span>
              <span className="text-xs font-extrabold text-blue-950 mt-0.5">
                {preset === 'custom'
                  ? `${fromDate || '…'} → ${toDate || '…'}`
                  : preset === 'all'
                    ? 'All Time'
                    : preset.replace('_', ' ')}
              </span>
            </div>
          </div>
        </div>

        {/* Month calendar */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <button
              onClick={() => setCalendarMonth(shiftMonthKey(calendarMonth, -1))}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              title="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-extrabold text-slate-900">{monthLabel(calendarMonth)}</span>
            <button
              onClick={() => setCalendarMonth(shiftMonthKey(calendarMonth, 1))}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              title="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
              <span key={idx} className="text-[9px] font-bold text-slate-400 py-1">{d}</span>
            ))}
            {calendarCells.map((day, idx) => {
              if (day === null) return <span key={`e${idx}`} />;
              const date = `${calendarMonth}-${String(day).padStart(2, '0')}`;
              const info = byDate[date];
              const active = preset === 'custom' && fromDate === date && toDate === date;
              return (
                <button
                  key={date}
                  onClick={() => selectDay(day)}
                  title={info ? `${info.count} voucher(s) — ${formatINR(info.total)}` : date}
                  className={`relative h-8 rounded-lg text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-[#1e3a8a] text-white'
                      : info
                        ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                        : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {day}
                  {info && (
                    <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 text-[7px] font-black text-amber-700">
                      {info.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="text-[9px] text-slate-500 mt-3 text-center">
            Amber days have bills · click a day to tally that date
          </p>
        </div>
      </div>

      {/* Summary cards for the selected range */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-500">Ready Vouchers</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{filteredInvoices.length}</p>
          <p className="text-[10px] text-emerald-600 font-semibold mt-1">Tax &amp; math balanced</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-500">Taxable Base</p>
          <p className="text-xl font-black text-slate-900 mt-1">{formatINR(totals.taxable)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-500">Total GST (C+S+I)</p>
          <p className="text-xl font-black text-blue-950 mt-1">
            {formatINR(totals.cgst + totals.sgst + totals.igst)}
          </p>
          <p className="text-[10px] text-slate-500 mt-1">
            CGST {formatINR(totals.cgst)} · SGST {formatINR(totals.sgst)} · IGST {formatINR(totals.igst)}
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-500">Grand Total</p>
          <p className="text-xl font-black text-emerald-950 mt-1">{formatINR(totals.grand)}</p>
        </div>
      </div>

      {/* Date-wise summary table */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <h3 className="font-bold text-sm text-slate-900 mb-3">Date-wise Tally Summary</h3>
        {dateGroups.length === 0 ? (
          <p className="text-xs text-slate-500">No bills for the selected range.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px]">
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Vouchers</th>
                  <th className="py-2 px-3 text-right">Taxable</th>
                  <th className="py-2 px-3 text-right">CGST</th>
                  <th className="py-2 px-3 text-right">SGST</th>
                  <th className="py-2 px-3 text-right">IGST</th>
                  <th className="py-2 px-3 text-right">Grand Total</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dateGroups.map(([date, g]) => (
                  <tr key={date} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-mono font-bold text-slate-900">{date}</td>
                    <td className="py-2 px-3 text-slate-700">{g.count}</td>
                    <td className="py-2 px-3 text-right text-slate-700">{formatINR(g.taxable)}</td>
                    <td className="py-2 px-3 text-right text-slate-700">{formatINR(g.cgst)}</td>
                    <td className="py-2 px-3 text-right text-slate-700">{formatINR(g.sgst)}</td>
                    <td className="py-2 px-3 text-right text-slate-700">{formatINR(g.igst)}</td>
                    <td className="py-2 px-3 text-right font-bold text-slate-900">{formatINR(g.grand)}</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        onClick={() => {
                          setFromDate(date);
                          setToDate(date);
                          setPreset('custom');
                          setCalendarMonth(dateKey(date));
                        }}
                        className="text-[11px] font-bold text-blue-700 hover:text-blue-900 underline"
                      >
                        Tally this day
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Voucher preview with expandable details */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex justify-between items-center border-b pb-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Voucher Import Preview (Tally Format)</h3>
            <p className="text-xs text-slate-500">
              Click a voucher to see ledger-wise details before exporting.
            </p>
          </div>
          <span className="text-xs bg-emerald-50 text-emerald-800 font-mono font-bold px-2.5 py-1 rounded-lg border border-emerald-200">
            F3: Ready for Import
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] tracking-wider">
                <th className="py-2.5 px-3">Voucher No</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Party Name</th>
                <th className="py-2.5 px-3">Payment Ledger</th>
                <th className="py-2.5 px-2 text-center">Items</th>
                <th className="py-2.5 px-3 text-right">Taxable</th>
                <th className="py-2.5 px-3 text-right">CGST</th>
                <th className="py-2.5 px-3 text-right">SGST</th>
                <th className="py-2.5 px-3 text-right">IGST</th>
                <th className="py-2.5 px-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {filteredInvoices.map((inv) => {
                const isOpen = expandedVoucher === inv.id;
                return (
                  <React.Fragment key={inv.id}>
                    <tr
                      onClick={() => setExpandedVoucher(isOpen ? '' : inv.id)}
                      className="hover:bg-slate-50/80 cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-bold text-blue-900">{inv.invoiceNumber}</td>
                      <td className="py-2.5 px-3 text-slate-600 font-sans">{inv.date}</td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-slate-900">{inv.customerName}</td>
                      <td className="py-2.5 px-3 font-sans text-slate-600">{ledgerFor(inv)}</td>
                      <td className="py-2.5 px-2 text-center font-bold text-slate-800">{inv.items?.length || 0}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{Number(inv.taxableTotal ?? 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{Number(inv.cgstTotal ?? 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{Number(inv.sgstTotal ?? 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{Number(inv.igstTotal ?? 0).toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">{Number(inv.grandTotal ?? 0).toFixed(2)}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={10} className="bg-slate-50/70 px-4 py-3">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-sans">
                            <div>
                              <p className="text-[10px] font-bold uppercase text-slate-500 mb-2">Inventory / Item Allocations</p>
                              <table className="w-full text-[11px]">
                                <thead>
                                  <tr className="text-slate-500 font-bold">
                                    <th className="text-left py-1">Item</th>
                                    <th className="text-left py-1">HSN</th>
                                    <th className="text-right py-1">Qty</th>
                                    <th className="text-right py-1">Rate</th>
                                    <th className="text-right py-1">Taxable</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(inv.items || []).map((item) => (
                                    <tr key={item.id} className="border-t border-slate-200">
                                      <td className="py-1 font-semibold text-slate-800">{item.productName}</td>
                                      <td className="py-1 text-slate-600">{item.hsnCode || '27111900'}</td>
                                      <td className="py-1 text-right">{item.quantity}</td>
                                      <td className="py-1 text-right">{item.rate}</td>
                                      <td className="py-1 text-right font-bold">{Number(item.taxableAmount ?? 0).toFixed(2)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <div className="text-[11px] space-y-1.5">
                              <p className="text-[10px] font-bold uppercase text-slate-500 mb-2">Ledger Entries (as exported to Tally)</p>
                              <div className="flex justify-between"><span className="text-slate-600">{ledgerFor(inv)} (Dr)</span><span className="font-bold">{formatINR(inv.grandTotal || 0)}</span></div>
                              <div className="flex justify-between"><span className="text-slate-600">{tallyMapping.salesLedger} (Cr)</span><span className="font-bold">{formatINR(inv.taxableTotal || 0)}</span></div>
                              <div className="flex justify-between"><span className="text-slate-600">{tallyMapping.cgstLedger} (Cr)</span><span className="font-bold">{formatINR(inv.cgstTotal || 0)}</span></div>
                              <div className="flex justify-between"><span className="text-slate-600">{tallyMapping.sgstLedger} (Cr)</span><span className="font-bold">{formatINR(inv.sgstTotal || 0)}</span></div>
                              {!!inv.igstTotal && (
                                <div className="flex justify-between"><span className="text-slate-600">{tallyMapping.igstLedger} (Cr)</span><span className="font-bold">{formatINR(inv.igstTotal)}</span></div>
                              )}
                              {!!inv.roundOff && (
                                <div className="flex justify-between"><span className="text-slate-600">{tallyMapping.roundOffLedger || 'Round Off A/c'}</span><span className="font-bold">{inv.roundOff > 0 ? '+' : ''}{formatINR(inv.roundOff)}</span></div>
                              )}
                              <div className="flex justify-between border-t border-slate-200 pt-1.5"><span className="text-slate-600">Payment mode / status</span><span className="font-bold">{inv.paymentMode} · {inv.status}</span></div>
                              <button
                                onClick={() => {
                                  setExportMsg('');
                                  setExportError('');
                                  try {
                                    const xml = generateTallyXML([inv], tallyMapping, agency.name);
                                    downloadFile(xml, `Maa_Ashapura_Tally_Voucher_${(inv.invoiceNumber || inv.id).replace(/[^a-zA-Z0-9]/g, '_')}.xml`, 'application/xml;charset=utf-8');
                                    setExportMsg(`Single voucher ${inv.invoiceNumber} downloaded.`);
                                  } catch (err) {
                                    setExportError(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
                                  }
                                }}
                                className="mt-2 text-[11px] font-bold text-blue-700 hover:text-blue-900 underline"
                              >
                                Download this voucher XML
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* How to post in Tally */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2 mb-2">
          <Info className="w-4 h-4 text-blue-600" /> How to post these vouchers in TallyPrime
        </h3>
        <ol className="list-decimal list-inside text-xs text-slate-600 space-y-1.5">
          <li>Select the date (or range) above and click <b>Download Tally XML</b>.</li>
          <li>In TallyPrime: <b>Gateway of Tally → Import Data → Vouchers</b> (or press <b>Alt+G</b> → Import).</li>
          <li>Choose the downloaded XML file, select your company, and accept the import.</li>
          <li>Open <b>Day Book</b> and verify the vouchers; ledgers are created as per your configured ledger names.</li>
          <li>For Excel-based import, use the <b>Excel / CSV</b> button instead.</li>
        </ol>
      </div>

      {/* WixFox branding (lead-gen) */}
      <div className="pt-3 border-t-2 border-amber-300">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-gradient-to-r from-[#fff7ea] via-[#fffdf8] to-[#eef4ff] border border-amber-300 rounded-xl px-4 py-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-white border-2 border-amber-200 shadow flex items-center justify-center shrink-0">
              <img src={wixfoxLogo} alt="WixFox Digital Solutions logo" className="w-9 h-9 object-contain" />
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.18em] font-extrabold text-amber-700">WixFox Digital Solutions</p>
              <p className="text-[13px] sm:text-[16px] font-black text-slate-900 leading-tight">
                {WIXFOX_PITCH.en.headline}
              </p>
              <p className="text-[10px] sm:text-[11px] text-slate-700 mt-0.5">
                {WIXFOX_PITCH.en.services}{' '}
                <span className="font-semibold text-[#1e3a8a]">From Idea to Impact — We Make It Happen!</span>
              </p>
            </div>
          </div>
          <a
            href={getWixfoxWhatsAppLink('en')}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1e3a8a] text-white text-[11px] font-extrabold shadow hover:bg-[#172f6f] transition-colors whitespace-nowrap border border-[#2b4ea8]"
          >
            💬 Book FREE Growth Audit <span className="text-amber-300">www.wixfox.com ↗</span>
          </a>
        </div>
      </div>

      {/* Ledger Mapping Modal */}
      {showMappingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">Configure Tally Prime Ledger Mapping</h3>
              <button onClick={() => setShowMappingModal(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Map system transactions to the exact ledger names created in the client's Tally company.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {mappingFields.map((f) => (
                <div key={f.key}>
                  <label className="block font-bold text-slate-700 mb-1">{f.label}</label>
                  <input
                    type="text"
                    value={tallyDraft[f.key]}
                    onChange={(e) => setTallyDraft(prev => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2 font-semibold text-slate-900"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => { setTallyMapping(tallyDraft); setShowMappingModal(false); }}
                className="px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-md"
              >
                Save Mappings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
