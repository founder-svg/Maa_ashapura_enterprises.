/**
 * Cloudinary cloud storage service (Phase 1: centralized storage + sync).
 *
 * Role split (deliberate):
 *  - Browser uploads use an UNSIGNED upload preset (cloud name + preset are
 *    publishable values from VITE_CLOUDINARY_* env / local config below).
 *    The API SECRET never ships to the browser.
 *  - Folder listing uses the Express server Admin API proxy
 *    (`GET /api/cloudinary/list`, authenticated) — see
 *    server/src/controllers/cloudinary.controller.js.
 *  - Structured records are stored as lightweight MINIFIED micro-JSON files
 *    at deterministic public IDs, e.g.
 *    `maa_ashapura/invoices/<invoiceId>.json`, so any device that knows the
 *    record id can fetch it without a listing call:
 *    `https://res.cloudinary.com/<cloud>/raw/upload/maa_ashapura/invoices/<id>.json`
 *
 * All methods are fail-soft: when Cloudinary is not configured (or a request
 * fails) they resolve/no-op instead of throwing, so the app keeps working on
 * its Supabase/GitHub/local paths.
 */
import { getExpressApiUrl, getExpressApiToken } from './apiClient';

const CLOUDINARY_CFG_KEY = 'mae_cloudinary_config_v1';

export interface CloudinaryConfig {
  cloudName: string;
  uploadPreset: string;
}

export const CLOUDINARY_FOLDERS = {
  invoices: 'maa_ashapura/invoices',
  orders: 'maa_ashapura/orders',
  salesmanActivities: 'maa_ashapura/salesman_activities',
  media: 'maa_ashapura/media',
  data: 'maa_ashapura/data'
} as const;

export type CloudinaryFolderKey = keyof typeof CLOUDINARY_FOLDERS;

function viteEnvValue(name: 'VITE_CLOUDINARY_CLOUD_NAME' | 'VITE_CLOUDINARY_UPLOAD_PRESET'): string {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return (env?.[name] || '').trim();
  } catch {
    return '';
  }
}

export function getCloudinaryConfig(): CloudinaryConfig {
  let stored: Partial<CloudinaryConfig> = {};
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CLOUDINARY_CFG_KEY) : null;
    if (raw) stored = JSON.parse(raw) as Partial<CloudinaryConfig>;
  } catch {
    stored = {};
  }
  return {
    cloudName: (stored.cloudName || viteEnvValue('VITE_CLOUDINARY_CLOUD_NAME')).trim(),
    uploadPreset: (stored.uploadPreset || viteEnvValue('VITE_CLOUDINARY_UPLOAD_PRESET')).trim()
  };
}

export function saveCloudinaryConfig(cfg: Partial<CloudinaryConfig>): CloudinaryConfig {
  const merged = { ...getCloudinaryConfig(), ...cfg };
  try {
    localStorage.setItem(CLOUDINARY_CFG_KEY, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent('mae-backend-config-updated'));
  } catch {
    // storage unavailable — config simply won't persist
  }
  return merged;
}

export function isCloudinaryConfigured(): boolean {
  const cfg = getCloudinaryConfig();
  return Boolean(cfg.cloudName && cfg.uploadPreset);
}

const sanitizeId = (raw: string): string =>
  String(raw || 'record').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'record';

export interface CloudinaryUploadResult {
  ok: boolean;
  url?: string;
  publicId?: string;
  error?: string;
}

async function unsignedUpload(
  endpoint: 'raw' | 'image',
  file: Blob,
  publicId: string,
  extraFields?: Record<string, string>
): Promise<CloudinaryUploadResult> {
  const cfg = getCloudinaryConfig();
  if (!cfg.cloudName || !cfg.uploadPreset) {
    return { ok: false, error: 'Cloudinary not configured (VITE_CLOUDINARY_CLOUD_NAME / VITE_CLOUDINARY_UPLOAD_PRESET)' };
  }
  try {
    const form = new FormData();
    form.append('file', file);
    form.append('upload_preset', cfg.uploadPreset);
    form.append('public_id', publicId);
    form.append('overwrite', 'true');
    if (extraFields) {
      Object.entries(extraFields).forEach(([k, v]) => form.append(k, v));
    }
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/${endpoint}/upload`, {
      method: 'POST',
      body: form
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      return { ok: false, error: data?.error?.message || `Cloudinary HTTP ${res.status}` };
    }
    return { ok: true, url: data.secure_url as string, publicId: data.public_id as string };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Cloudinary upload failed' };
  }
}

/**
 * Store a structured record as a minified micro-JSON file.
 * Deterministic public ID => re-uploads overwrite the same file (last write
 * wins) and any device can fetch it by record id.
 */
export async function uploadMicroJson(
  folderKey: CloudinaryFolderKey,
  recordId: string,
  payload: unknown
): Promise<CloudinaryUploadResult> {
  const publicId = `${CLOUDINARY_FOLDERS[folderKey]}/${sanitizeId(recordId)}.json`;
  // Minified on purpose — no pretty-printing, minimal storage/cost.
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  return unsignedUpload('raw', blob, publicId);
}

/** Upload an invoice PDF blob as a raw file (avoids image-PDF delivery restrictions). */
export async function uploadInvoicePdf(
  blob: Blob,
  invoiceId: string,
  invoiceNumber: string
): Promise<CloudinaryUploadResult> {
  const safeNo = sanitizeId(invoiceNumber || invoiceId);
  const publicId = `${CLOUDINARY_FOLDERS.invoices}/Invoice_${safeNo}`;
  return unsignedUpload('raw', blob, publicId);
}

/** Upload a media file (receipt photo etc.) with auto quality/format transforms. */
export async function uploadMediaFile(
  file: File | Blob,
  recordId: string
): Promise<CloudinaryUploadResult> {
  const originalName = (file as File).name || 'media';
  const baseName = sanitizeId(originalName.replace(/\.[^.]+$/, ''));
  const publicId = `${CLOUDINARY_FOLDERS.media}/${sanitizeId(recordId)}-${baseName}`;
  return unsignedUpload('image', file, publicId, { eager: 'q_auto,f_auto' });
}

/** Fetch a micro-JSON record by folder + record id. Returns null when missing/unconfigured. */
export async function fetchMicroJson<T = unknown>(
  folderKey: CloudinaryFolderKey,
  recordId: string
): Promise<T | null> {
  const cfg = getCloudinaryConfig();
  if (!cfg.cloudName) return null;
  const publicId = `${CLOUDINARY_FOLDERS[folderKey]}/${sanitizeId(recordId)}`;
  try {
    const res = await fetch(`https://res.cloudinary.com/${cfg.cloudName}/raw/upload/${publicId}.json`, {
      cache: 'no-store'
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface CloudinaryListItem {
  public_id: string;
  secure_url: string;
  bytes?: number;
  format?: string;
  created_at?: string;
}

/**
 * List a folder via the Express Admin-API proxy (secret stays server-side).
 * Returns [] when the server/Cloudinary is unavailable — callers must treat
 * this as best-effort discovery, never as the only sync path.
 */
export async function listCloudinaryFolder(folderKey: CloudinaryFolderKey): Promise<CloudinaryListItem[]> {
  try {
    const base = getExpressApiUrl().replace(/\/$/, '');
    const token = getExpressApiToken();
    const res = await fetch(`${base}/api/cloudinary/list?prefix=${encodeURIComponent(CLOUDINARY_FOLDERS[folderKey])}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.resources) ? data.resources : [];
  } catch {
    return [];
  }
}
