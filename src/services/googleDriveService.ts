import { todayLocalISO } from '../utils/dateUtils';
/**
 * Google Drive Integration (Phase 1)
 * ----------------------------------
 * Real Google Drive storage for Maa Ashapura Enterprises ERP:
 *  - Connects the signed-in Google account via Google Identity Services
 *    (OAuth 2.0 token flow, scope: drive.file — app-created files only).
 *  - Creates/uses a dedicated folder "Maa Ashapura Enterprises ERP".
 *  - Uploads full-system backup JSON and invoice PDFs to Google Drive.
 *
 * Setup required once (by the agency owner):
 *  1. Google Cloud Console -> create/select a project -> enable Drive API.
 *  2. OAuth consent screen -> create a "Web application" OAuth Client ID.
 *  3. Add authorized JavaScript origin: https://www.maaashapuraentrprises.online
 *  4. Paste the Client ID into Cloud Drives -> Google Drive card -> Connect.
 *
 * The access token is kept only in memory (never in localStorage); the user
 * re-connects each browser session. Without a Client ID the app keeps using
 * the GitHub DB / local drives — nothing breaks.
 */

const GDRIVE_CLIENT_ID_KEY = 'mae_gdrive_client_id';
const GDRIVE_FOLDER_ID_KEY = 'mae_gdrive_folder_id';
export const GDRIVE_FOLDER_NAME = 'Maa Ashapura Enterprises ERP';
const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

export interface GoogleDriveUploadResult {
  ok: boolean;
  fileId?: string;
  webViewLink?: string;
  fileName?: string;
  error?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

let cachedToken: CachedToken | null = null;
let gisScriptPromise: Promise<void> | null = null;

const storageGet = (key: string): string => {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) || '' : '';
  } catch {
    return '';
  }
};

const storageSet = (key: string, value: string): void => {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {}
};

function loadGisScript(): Promise<void> {
  if (gisScriptPromise) return gisScriptPromise;
  gisScriptPromise = new Promise<void>((resolve, reject) => {
    if (typeof document === 'undefined') {
      gisScriptPromise = null;
      reject(new Error('Google Drive is only available in the browser.'));
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Failed to load Google Identity Services. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

export const googleDriveService = {
  /** OAuth Web Client ID configured by the agency owner (Cloud Drives page). */
  getClientId(): string {
    return storageGet(GDRIVE_CLIENT_ID_KEY);
  },

  setClientId(clientId: string): void {
    const previous = this.getClientId();
    const next = clientId.trim();
    storageSet(GDRIVE_CLIENT_ID_KEY, next);
    cachedToken = null;
    // A different Client ID usually means a different Google account:
    // drop the cached folder id so the new account does not inherit (and
    // fail against) the previous account's folder.
    if (previous && next && previous !== next) {
      storageSet(GDRIVE_FOLDER_ID_KEY, '');
    }
  },

  isConfigured(): boolean {
    return Boolean(this.getClientId());
  },

  /** True when a valid access token is currently held in memory. */
  isConnected(): boolean {
    return Boolean(cachedToken && cachedToken.expiresAt > Date.now() + 60_000);
  },

  getFolderId(): string {
    return storageGet(GDRIVE_FOLDER_ID_KEY);
  },

  getFolderName(): string {
    return GDRIVE_FOLDER_NAME;
  },

  disconnect(): void {
    cachedToken = null;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(GDRIVE_FOLDER_ID_KEY);
        window.dispatchEvent(new CustomEvent('mae:gdrive-status-changed'));
      }
    } catch {}
  },

  /**
   * Request (or reuse) an access token via Google Identity Services.
   * forcePrompt=true shows the account/consent picker (used by Connect button).
   */
  async requestAccessToken(forcePrompt = false): Promise<string> {
    if (!forcePrompt && cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
      return cachedToken.accessToken;
    }
    const clientId = this.getClientId();
    if (!clientId) {
      throw new Error(
        'Google Drive Client ID is not configured. Open Cloud Drives → Google Drive, paste your OAuth Client ID, then Connect.',
      );
    }
    await loadGisScript();
    const google = (window as unknown as { google?: any }).google;
    if (!google?.accounts?.oauth2) {
      throw new Error('Google Identity Services failed to initialize. Please try again.');
    }
    return new Promise<string>((resolve, reject) => {
      try {
        const tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: GDRIVE_SCOPE,
          callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => {
            if (resp?.error || !resp?.access_token) {
              reject(new Error(resp?.error ? `Google sign-in failed: ${resp.error}` : 'Google sign-in was cancelled.'));
              return;
            }
            cachedToken = {
              accessToken: resp.access_token,
              expiresAt: Date.now() + ((resp.expires_in || 3600) * 1000),
            };
            resolve(resp.access_token);
          },
          error_callback: (err: { message?: string }) => {
            reject(new Error(err?.message || 'Google sign-in failed.'));
          },
        });
        tokenClient.requestAccessToken({ prompt: forcePrompt ? 'consent' : '' });
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  },

  async driveFetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    if (res.status === 401) {
      cachedToken = null;
      try {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('mae:gdrive-status-changed'));
        }
      } catch {}
      throw new Error('Google Drive session expired. Please click Connect again.');
    }
    return res;
  },

  /** Find (or create) the ERP folder in the connected Google Drive. */
  async ensureFolder(token: string): Promise<string> {
    const stored = this.getFolderId();
    if (stored) {
      try {
        const checkRes = await this.driveFetch(
          token,
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(stored)}?fields=id,trashed`,
        );
        if (checkRes.ok) {
          const checkData = (await checkRes.json().catch(() => null)) as { id?: string; trashed?: boolean } | null;
          if (checkData?.id && !checkData.trashed) {
            return checkData.id;
          }
        }
      } catch {}
      storageSet(GDRIVE_FOLDER_ID_KEY, '');
    }

    const query = encodeURIComponent(
      `name='${GDRIVE_FOLDER_NAME.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    );
    const listRes = await this.driveFetch(
      token,
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive&pageSize=5`,
    );
    if (listRes.ok) {
      const data = (await listRes.json()) as { files?: Array<{ id: string }> };
      const found = data.files?.[0]?.id;
      if (found) {
        storageSet(GDRIVE_FOLDER_ID_KEY, found);
        return found;
      }
    }

    const createRes = await this.driveFetch(token, 'https://www.googleapis.com/drive/v3/files?fields=id,name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: GDRIVE_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    });
    if (!createRes.ok) {
      throw new Error(`Could not create the Google Drive folder (HTTP ${createRes.status}).`);
    }
    const created = (await createRes.json()) as { id: string };
    storageSet(GDRIVE_FOLDER_ID_KEY, created.id);
    return created.id;
  },

  /** Upload a file (JSON backup, PDF, TXT…) into the ERP Drive folder. */
  async uploadFile(fileName: string, content: Blob, mimeType: string): Promise<GoogleDriveUploadResult> {
    try {
      const token = await this.requestAccessToken();
      const folderId = await this.ensureFolder(token);
      const boundary = 'mae_erp_boundary_2026';
      const metadata = { name: fileName, parents: [folderId], mimeType };
      const body = new Blob(
        [
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
          content,
          `\r\n--${boundary}--\r\n`,
        ],
        { type: `multipart/related; boundary=${boundary}` },
      );
      const res = await this.driveFetch(
        token,
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
        { method: 'POST', body },
      );
      if (!res.ok) {
        return { ok: false, fileName, error: `Google Drive upload failed (HTTP ${res.status}).` };
      }
      const data = (await res.json()) as { id: string; name: string; webViewLink?: string };
      return { ok: true, fileId: data.id, webViewLink: data.webViewLink, fileName: data.name };
    } catch (e) {
      return { ok: false, fileName, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async uploadTextFile(fileName: string, text: string, mimeType = 'application/json'): Promise<GoogleDriveUploadResult> {
    return this.uploadFile(fileName, new Blob([text], { type: mimeType }), mimeType);
  },

  /** Upload a full-system backup (Master Vault JSON) to Google Drive. */
  async uploadBackupJson(payload: unknown): Promise<GoogleDriveUploadResult> {
    const stamp = todayLocalISO();
    return this.uploadTextFile(`MaaAshapura_Backup_${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json');
  },

  async listRecentFiles(limit = 10): Promise<Array<{ id: string; name: string; mimeType?: string; webViewLink?: string; createdTime?: string }>> {
    const token = await this.requestAccessToken();
    const res = await this.driveFetch(
      token,
      `https://www.googleapis.com/drive/v3/files?q=trashed=false&orderBy=createdTime%20desc&pageSize=${limit}&fields=files(id,name,mimeType,createdTime,webViewLink)`,
    );
    if (!res.ok) throw new Error(`Could not list Google Drive files (HTTP ${res.status}).`);
    const data = (await res.json()) as { files?: Array<{ id: string; name: string; mimeType?: string; webViewLink?: string; createdTime?: string }> };
    return data.files || [];
  },
};

