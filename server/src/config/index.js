const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

try {
  // Load server/.env first (canonical when running from server/), fall back to repo-root .env
  const serverEnvPath = path.join(__dirname, '../../.env');
  const rootEnvPath = path.join(__dirname, '../../../.env');
  require('dotenv').config({ path: fs.existsSync(serverEnvPath) ? serverEnvPath : rootEnvPath });
} catch {
  // dotenv optional if env vars injected directly
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

// Never ship a public/default JWT secret. In production a strong secret is
// mandatory; in local development we fall back to a per-process ephemeral
// secret (tokens simply stop validating after a restart) with a loud warning.
const rawJwtSecret = process.env.JWT_SECRET || '';
if (isProduction && rawJwtSecret.length < 32) {
  throw new Error(
    '[config] JWT_SECRET must be set to a random value of at least 32 characters in production. ' +
    'Generate one with: openssl rand -hex 32'
  );
}
const jwtSecret = rawJwtSecret || crypto.randomBytes(48).toString('hex');
if (!rawJwtSecret) {
  console.warn('[config] WARNING: JWT_SECRET is not set — using an ephemeral per-process secret. Set JWT_SECRET (32+ chars) for stable logins.');
} else if (rawJwtSecret.length < 32) {
  console.warn('[config] WARNING: JWT_SECRET is shorter than 32 characters. Use: openssl rand -hex 32');
}

// CLIENT_URL may hold a comma-separated allowlist of browser origins.
const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
const corsOrigins = clientUrl.split(',').map((s) => s.trim()).filter(Boolean);

module.exports = {
  port: process.env.PORT || 5000,
  nodeEnv,
  isProduction,
  appName: process.env.APP_NAME || 'Maa Ashapura Enterprise LPG CRM',
  clientUrl,
  corsOrigins,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Phase 1: GitHub as Backend Database & File Vault
  backendMode: process.env.BACKEND_MODE || 'github', // 'github' | 'supabase' | 'local'
  githubOwner: process.env.GITHUB_OWNER || 'founder-svg',
  githubRepo: process.env.GITHUB_REPO || 'Maa_ashapura_enterprises.',
  githubBranch: process.env.GITHUB_BRANCH || 'main',
  githubToken: process.env.GITHUB_TOKEN || '',

  // Cloud Storage Providers (100% Free Tiers)
  storageProvider: process.env.STORAGE_PROVIDER || 'github', // 'github' | 'google_drive' | 'cloudinary' | 'supabase' | 'local'
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET
  },
  supabase: {
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: process.env.SUPABASE_STORAGE_BUCKET || 'lpg-crm-documents'
  },
  googleDrive: {
    clientEmail: process.env.GOOGLE_DRIVE_CLIENT_EMAIL,
    privateKey: process.env.GOOGLE_DRIVE_PRIVATE_KEY,
    rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID
  }
};
