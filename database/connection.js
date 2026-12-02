const path = require('path');
const fs = require('fs');

/**
 * Multi-Driver Database Connector for Maa Ashapura Enterprise LPG CRM
 * Supports:
 * 1. GitHub Repository JSON Database (Phase 1 - Zero-Cost Live Repo DB)
 * 2. PostgreSQL / Supabase (Phase 2 - Relational Cloud DB)
 * 3. Local JSON File Fallback (Zero-dependency offline fallback)
 */
let pool = null;

function initDatabase() {
  const dbUrl = process.env.DATABASE_URL;
  const dataDir = path.join(__dirname, 'data');

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (dbUrl && !dbUrl.includes('[YOUR-PASSWORD]')) {
    try {
      const { Pool } = require('pg');
      if (!pool) {
        pool = new Pool({
          connectionString: dbUrl,
          ssl: process.env.NODE_ENV === 'production' || dbUrl.includes('supabase.co')
            ? { rejectUnauthorized: false }
            : false,
          max: 10,
          idleTimeoutMillis: 30000
        });
        console.log('✅ PostgreSQL / Supabase connection pool initialized.');
      }
      return {
        mode: 'postgres',
        isMock: false,
        query: (text, params) => pool.query(text, params),
        pool
      };
    } catch (err) {
      console.warn('⚠️ pg module unavailable or connection failed, using GitHub/Local JSON DB:', err.message);
    }
  }

  const githubEnabled = Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_REPO);
  return {
    mode: githubEnabled ? 'github_json' : 'local_json',
    isMock: true,
    dataDir,
    readCollection: (name) => {
      const filePath = path.join(dataDir, `${name}.json`);
      if (!fs.existsSync(filePath)) return [];
      try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch {
        return [];
      }
    },
    writeCollection: (name, records) => {
      const filePath = path.join(dataDir, `${name}.json`);
      fs.writeFileSync(filePath, JSON.stringify(records, null, 2), 'utf8');
      return true;
    }
  };
}

module.exports = { initDatabase };
