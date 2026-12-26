import type { CrmSettings } from '../types';

/**
 * Default whole-CRM settings. The `crm_settings` collection is synced through
 * lpg_crm_sync, so one save reaches every staff account, the web app, the
 * Windows desktop app and the salesman APK.
 */
export const DEFAULT_CRM_SETTINGS: CrmSettings = {
  version: '1.0.6',
  whatsNew: 'Live tracking fix: salesmen without a GPS ping are no longer plotted at a shared fake location; each agent uses their own live GPS.',
  billing: {
    invoiceTitle: 'GST TAX INVOICE',
    showLogo: true,
    showGstin: true,
    showTerms: true,
    showSignature: true,
    bankDetailsByDefault: true,
    defaultGstRate: 5,
    invoicePrefix: 'MAE/2026-27/',
    receiptPrefix: 'REC-',
    roundOff: true,
    fontScale: 1
  },
  print: {
    paper: 'A4',
    fontSize: 10,
    marginMm: 10,
    headerText: '|| Jay Shree Ashapura Maa ||',
    footerText: 'Thank you for your business. — Maa Ashapura Enterprise',
    watermarkText: ''
  },
  updatedAt: '2026-12-19T00:00:00.000Z'
};

/** Public GitHub release assets for reinstalling the desktop/salesman builds. */
export const UPDATE_DOWNLOAD_LINKS = {
  installer: 'https://github.com/founder-svg/Maa_ashapura_enterprises./releases/latest/download/Maa-Ashapura-CRM-Setup.exe',
  apk: 'https://github.com/founder-svg/Maa_ashapura_enterprises./releases/latest/download/Maa-Ashapura-Sales-Tracker.apk'
};

/** Read synced CRM settings outside React (print modal, PDF generator). */
export function readCrmSettings(): CrmSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_CRM_SETTINGS;
    const raw = localStorage.getItem('mae_crm_settings');
    if (!raw) return DEFAULT_CRM_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CrmSettings>;
    return {
      ...DEFAULT_CRM_SETTINGS,
      ...parsed,
      billing: { ...DEFAULT_CRM_SETTINGS.billing, ...(parsed.billing || {}) },
      print: { ...DEFAULT_CRM_SETTINGS.print, ...(parsed.print || {}) }
    };
  } catch {
    return DEFAULT_CRM_SETTINGS;
  }
}
