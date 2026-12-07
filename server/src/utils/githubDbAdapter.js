const fs = require('fs');
const path = require('path');
const config = require('../config');

/**
 * GitHub Repository Database & Archive Storage Adapter
 * Uses GitHub REST Contents API to read/write JSON collections in `database/data/`
 * and store PDF invoices / Tally XMLs in `archive/`.
 * Falls back cleanly to local `database/data/` when GITHUB_TOKEN is omitted locally.
 */
// Collections stored as JSON objects rather than arrays.
const OBJECT_COLLECTIONS = ['agency', 'meta', 'tally_mapping'];

class GitHubDbAdapter {
  constructor() {
    this.owner = config.githubOwner;
    this.repo = config.githubRepo;
    this.branch = config.githubBranch;
    this.token = config.githubToken;
    this.localDataDir = path.join(__dirname, '../../../database/data');
    this.localArchiveDir = path.join(__dirname, '../../../archive');
  }

  getHeaders() {
    const headers = {
      'Accept': 'application/vnd.github.v3+json',
      'User-Agent': 'Maa-Ashapura-LPG-CRM-Server'
    };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return headers;
  }

  /**
   * Read JSON collection (GitHub remote if configured, otherwise local `database/data/{name}.json`)
   */
  // Defense-in-depth: collection names are allowlisted by controllers, but
  // never let a name escape database/data/ (e.g. "../something").
  safeCollectionName(collectionName) {
    const safe = path.basename(String(collectionName || ''));
    if (!/^[a-z0-9_]+$/i.test(safe)) {
      throw new Error(`Invalid collection name: ${collectionName}`);
    }
    return safe;
  }

  // A poisoned/non-array collection file must not crash every reader with
  // ".filter is not a function" — normalize to the expected shape instead.
  normalizeCollection(collectionName, parsed) {
    if (OBJECT_COLLECTIONS.includes(collectionName)) {
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    }
    if (!Array.isArray(parsed)) {
      console.warn(`[GitHub DB] Collection "${collectionName}" is not an array — treating as empty.`);
      return [];
    }
    return parsed;
  }

  async readCollection(collectionName) {
    collectionName = this.safeCollectionName(collectionName);
    const filePath = path.join(this.localDataDir, `${collectionName}.json`);

    if (this.token) {
      try {
        const apiUrl = `https://api.github.com/repos/${this.owner}/${this.repo}/contents/database/data/${collectionName}.json?ref=${this.branch}`;
        const res = await fetch(apiUrl, { headers: this.getHeaders() });
        if (res.ok) {
          const data = await res.json();
          const decoded = Buffer.from(data.content, 'base64').toString('utf8');
          const parsed = this.normalizeCollection(collectionName, JSON.parse(decoded));
          // Mirror to local cache
          fs.mkdirSync(this.localDataDir, { recursive: true });
          fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');
          return parsed;
        }
      } catch (err) {
        console.warn(`[GitHub DB Read fallback for ${collectionName}]:`, err.message);
      }
    }

    if (fs.existsSync(filePath)) {
      return this.normalizeCollection(collectionName, JSON.parse(fs.readFileSync(filePath, 'utf8')));
    }
    return OBJECT_COLLECTIONS.includes(collectionName) ? {} : [];
  }

  /**
   * Write JSON collection locally AND commit to GitHub Repo Database if token is set
   */
  async writeCollection(collectionName, records, commitMessage) {
    collectionName = this.safeCollectionName(collectionName);
    fs.mkdirSync(this.localDataDir, { recursive: true });
    const filePath = path.join(this.localDataDir, `${collectionName}.json`);
    const contentStr = JSON.stringify(records, null, 2);
    fs.writeFileSync(filePath, contentStr, 'utf8');

    if (!this.token) {
      return { syncedToGitHub: false, mode: 'local_repo_mirror', path: `database/data/${collectionName}.json` };
    }

    return await this.commitFileToGitHub(
      `database/data/${collectionName}.json`,
      Buffer.from(contentStr, 'utf8'),
      commitMessage || `Update ${collectionName}.json via Maa Ashapura LPG CRM Backend`
    );
  }

  /**
   * Save binary PDF / XML file locally AND commit directly into GitHub `archive/` folder
   */
  async archiveFile(relativeRepoPath, buffer, commitMessage) {
    // Assert the resolved path stays inside the repo archive/ directory so a
    // crafted path ("../../.env", "../../server/src/index.js") can never
    // overwrite config or source files.
    const repoRoot = path.resolve(__dirname, '../../../');
    const archiveRoot = path.join(repoRoot, 'archive');
    const fullLocalPath = path.resolve(repoRoot, relativeRepoPath);
    if (!fullLocalPath.startsWith(archiveRoot + path.sep)) {
      throw new Error(`Refusing to write outside the archive directory: ${relativeRepoPath}`);
    }
    relativeRepoPath = path.relative(repoRoot, fullLocalPath).split(path.sep).join('/');
    fs.mkdirSync(path.dirname(fullLocalPath), { recursive: true });
    fs.writeFileSync(fullLocalPath, buffer);

    if (!this.token) {
      return {
        syncedToGitHub: false,
        mode: 'local_archive',
        path: relativeRepoPath,
        webViewLink: `https://github.com/${this.owner}/${this.repo}/blob/${this.branch}/${relativeRepoPath}`
      };
    }

    return await this.commitFileToGitHub(
      relativeRepoPath,
      buffer,
      commitMessage || `Archive ${path.basename(relativeRepoPath)}`
    );
  }

  async commitFileToGitHub(repoPath, buffer, message) {
    const apiUrl = `https://api.github.com/repos/${this.owner}/${this.repo}/contents/${repoPath}`;
    const MAX_ATTEMPTS = 3;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      // 1. Check if file already exists to retrieve SHA (refreshed per attempt)
      let sha = undefined;
      const checkRes = await fetch(`${apiUrl}?ref=${this.branch}`, { headers: this.getHeaders() });
      if (checkRes.ok) {
        const existing = await checkRes.json();
        sha = existing.sha;
      }

      // 2. PUT commit payload
      const body = {
        message,
        content: buffer.toString('base64'),
        branch: this.branch
      };
      if (sha) body.sha = sha;

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: {
          ...this.getHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (putRes.ok) {
        const result = await putRes.json();
        return {
          syncedToGitHub: true,
          mode: 'github_repo_db',
          commitSha: result.commit?.sha,
          path: repoPath,
          webViewLink: result.content?.html_url,
          downloadLink: result.content?.download_url
        };
      }

      const errBody = await putRes.text();
      // 409/422 = SHA conflict from a concurrent commit — refetch SHA and retry.
      const isConflict = putRes.status === 409 || putRes.status === 422;
      if (!isConflict || attempt === MAX_ATTEMPTS) {
        throw new Error(`GitHub Commit Error (${putRes.status}): ${errBody}`);
      }
      console.warn(`[GitHub DB] SHA conflict for ${repoPath} (attempt ${attempt}/${MAX_ATTEMPTS}) — retrying with fresh SHA.`);
    }
    throw new Error(`GitHub Commit Error: exhausted retries for ${repoPath}`);
  }
}

module.exports = new GitHubDbAdapter();
