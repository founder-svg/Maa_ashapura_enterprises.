/**
 * GitHub Repository as Backend Server & Database Service (Phase 1)
 * Reads & writes structured JSON collections (`database/data/*.json`) and
 * commits archived PDF invoices (`archive/invoices/*.pdf`) directly to GitHub!
 */

const GH_CFG_KEY = 'mae_github_db_config';

export interface GitHubDbConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  autoSync: boolean;
}

const DEFAULT_CONFIG: GitHubDbConfig = {
  owner: 'founder-svg',
  repo: 'Maa_ashapura_enterprises.',
  branch: 'main',
  token: '',
  autoSync: true
};

// Cross-device setup via ?gh_owner=...&gh_repo=...&gh_branch=... links.
// SECURITY (bugfix): a GitHub PAT is NEVER accepted from a URL — previously
// ?gh_token=... silently saved whatever token the link contained (an
// attacker link could repoint the victim's CRM at an attacker repo, and
// tokens in URLs leak via history/logs/Referer). Non-secret routing params
// (owner/repo/branch) are still honoured; the token must be pasted by the
// user in the Cloud Backend modal. Any gh_token param is stripped.
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    const owner = params.get('gh_owner');
    const repo = params.get('gh_repo');
    const branch = params.get('gh_branch');
    const hadTokenParam = params.has('gh_token');

    if ((owner && repo) || hadTokenParam) {
      if (owner && repo) {
        const existing = getGitHubDbConfig();
        const updated: GitHubDbConfig = {
          owner: owner.trim(),
          repo: repo.trim(),
          branch: (branch || existing.branch || 'main').trim(),
          token: existing.token,
          autoSync: true
        };
        localStorage.setItem(GH_CFG_KEY, JSON.stringify(updated));
      }
      params.delete('gh_owner');
      params.delete('gh_repo');
      params.delete('gh_branch');
      params.delete('gh_token');
      const cleanUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '') + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch {
    // Ignore URL parse errors
  }
}

export function getGitHubDbConfig(): GitHubDbConfig {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const raw = localStorage.getItem(GH_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        owner: parsed.owner || DEFAULT_CONFIG.owner,
        repo: parsed.repo || DEFAULT_CONFIG.repo,
        branch: parsed.branch || DEFAULT_CONFIG.branch,
        token: parsed.token || '',
        autoSync: parsed.autoSync !== undefined ? Boolean(parsed.autoSync) : true
      };
    }
  } catch {
    // fallback
  }
  return DEFAULT_CONFIG;
}

export function saveGitHubDbConfig(cfg: Partial<GitHubDbConfig>): GitHubDbConfig {
  const merged = { ...getGitHubDbConfig(), ...cfg };
  if (typeof window !== 'undefined') {
    localStorage.setItem(GH_CFG_KEY, JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent('mae-backend-config-updated', { detail: merged }));
  }
  return merged;
}

export function clearGitHubToken(): void {
  const current = getGitHubDbConfig();
  saveGitHubDbConfig({ ...current, token: '' });
}

export function getShareableGitHubSyncLink(): string {
  if (typeof window === 'undefined') return '';
  const cfg = getGitHubDbConfig();
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams();
  params.set('gh_owner', cfg.owner);
  params.set('gh_repo', cfg.repo);
  params.set('gh_branch', cfg.branch);
  // SECURITY (bugfix): never embed the PAT in a shareable link. The
  // recipient pastes the token once in the Cloud Backend modal.
  return `${base}?${params.toString()}`;
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

// Per-collection write queue: every mutation fires a whole-collection
// commit, and concurrent writes used to fetch the same blob SHA and race —
// the loser failed with a SHA mismatch and its update was silently lost.
// Serializing writes per collection (plus SHA-refetch retry in
// commitBase64File) makes lost updates practically impossible.
const collectionWriteChains = new Map<string, Promise<unknown>>();

function enqueueCollectionWrite<T>(collection: string, task: () => Promise<T>): Promise<T> {
  const previous = collectionWriteChains.get(collection) || Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  collectionWriteChains.set(collection, run.catch(() => undefined));
  return run;
}

export const githubDbService = {
  isWriteEnabled(): boolean {
    const cfg = getGitHubDbConfig();
    return Boolean(cfg.owner && cfg.repo && cfg.token);
  },

  /**
   * Test read/write access against GitHub Repo API
   */
  async testConnection(): Promise<{ ok: boolean; repoName?: string; private?: boolean; canPush?: boolean; message: string }> {
    const cfg = getGitHubDbConfig();
    try {
      const headers: Record<string, string> = { Accept: 'application/vnd.github.v3+json' };
      if (cfg.token) headers['Authorization'] = `Bearer ${cfg.token}`;
      const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, { headers });
      if (!res.ok) {
        return { ok: false, message: `GitHub API returned HTTP ${res.status}. Verify repo name and token.` };
      }
      const data = await res.json();
      const canPush = Boolean(cfg.token && (data.permissions?.push ?? true));
      return {
        ok: true,
        repoName: data.full_name,
        private: data.private,
        canPush,
        message: canPush
          ? `Connected to ${data.full_name} with Live Read + Write (Commit) permission!`
          : `Connected in Read-Only mode to ${data.full_name}. Add a GitHub Token to enable automatic live saves.`
      };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'Network error contacting GitHub API.' };
    }
  },

  /**
   * Pull any JSON collection from GitHub `database/data/{collection}.json`
   * Works even WITHOUT a token on public repos via raw.githubusercontent.com!
   */
  async readCollection<T>(collection: string): Promise<{ data: T | null; source: string; error?: string }> {
    const cfg = getGitHubDbConfig();
    const filePath = `database/data/${collection}.json`;

    try {
      if (cfg.token) {
        const res = await fetch(
          `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${filePath}?ref=${cfg.branch}&t=${Date.now()}`,
          {
            headers: {
              Accept: 'application/vnd.github.v3+json',
              Authorization: `Bearer ${cfg.token}`
            }
          }
        );
        if (res.ok) {
          const json = await res.json();
          const decoded = base64ToUtf8(json.content || '');
          return { data: JSON.parse(decoded) as T, source: 'github_api' };
        }
      }

      // Public raw fallback (Zero auth required)
      const rawUrl = `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${filePath}?t=${Date.now()}`;
      const rawRes = await fetch(rawUrl);
      if (!rawRes.ok) {
        return { data: null, source: 'none', error: `HTTP ${rawRes.status}` };
      }
      const parsed = (await rawRes.json()) as T;
      return { data: parsed, source: 'github_raw' };
    } catch (err: any) {
      return { data: null, source: 'none', error: err?.message || 'Fetch error' };
    }
  },

  /**
   * Commit a JSON collection directly to GitHub Repo `database/data/{collection}.json`
   */
  async writeCollection(collection: string, payload: unknown, commitMessage?: string): Promise<{ ok: boolean; commitSha?: string; webUrl?: string; error?: string }> {
    const cfg = getGitHubDbConfig();
    if (!cfg.token) {
      return { ok: false, error: 'Read-only mode: Add a GitHub Personal Access Token to push commits.' };
    }
    const repoPath = `database/data/${collection}.json`;
    const base64Content = utf8ToBase64(JSON.stringify(payload, null, 2));
    const message = commitMessage || `Update ${collection}.json via Maa Ashapura CRM`;
    return enqueueCollectionWrite(collection, () => this.commitBase64File(repoPath, base64Content, message));
  },

  /**
   * Commit an Invoice PDF or Tally XML directly into GitHub `archive/`
   */
  async archiveBlobToGitHub(repoPath: string, blob: Blob, commitMessage: string): Promise<{ ok: boolean; commitSha?: string; webUrl?: string; downloadUrl?: string; error?: string }> {
    const cfg = getGitHubDbConfig();
    if (!cfg.token) {
      return { ok: false, error: 'GitHub Token not configured.' };
    }
    const base64Content = await blobToBase64(blob);
    return await this.commitBase64File(repoPath, base64Content, commitMessage);
  },

  async commitBase64File(repoPath: string, base64Content: string, message: string): Promise<{ ok: boolean; commitSha?: string; webUrl?: string; downloadUrl?: string; error?: string }> {
    const cfg = getGitHubDbConfig();
    const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${repoPath}`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github.v3+json',
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    };

    const MAX_ATTEMPTS = 3;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        let sha: string | undefined;
        const existingRes = await fetch(`${apiUrl}?ref=${cfg.branch}&t=${Date.now()}`, { headers });
        if (existingRes.ok) {
          const existingJson = await existingRes.json();
          sha = existingJson.sha;
        }

        const body: Record<string, any> = {
          message,
          content: base64Content,
          branch: cfg.branch
        };
        if (sha) body.sha = sha;

        const putRes = await fetch(apiUrl, {
          method: 'PUT',
          headers,
          body: JSON.stringify(body)
        });

        if (putRes.ok) {
          const data = await putRes.json();
          return {
            ok: true,
            commitSha: data.commit?.sha,
            webUrl: data.content?.html_url,
            downloadUrl: data.content?.download_url
          };
        }

        const errText = await putRes.text();
        // 409/422 = SHA conflict (another writer committed first). Refetch
        // the SHA and retry instead of dropping this update.
        const isConflict = putRes.status === 409 || putRes.status === 422;
        if (!isConflict || attempt === MAX_ATTEMPTS) {
          return { ok: false, error: `GitHub PUT ${putRes.status}: ${errText}` };
        }
        await new Promise(resolve => setTimeout(resolve, 300 * attempt));
      } catch (err: any) {
        if (attempt === MAX_ATTEMPTS) {
          return { ok: false, error: err?.message || 'Commit failed' };
        }
        await new Promise(resolve => setTimeout(resolve, 300 * attempt));
      }
    }
    return { ok: false, error: 'GitHub commit failed after retries (SHA conflicts).' };
  }
};
