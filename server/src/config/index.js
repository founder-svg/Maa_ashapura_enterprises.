try {
  require('dotenv').config();
} catch {
  // dotenv optional if env vars injected directly
}

module.exports = {
  port: process.env.PORT || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  appName: process.env.APP_NAME || 'Maa Ashapura Enterprise LPG CRM',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  jwtSecret: process.env.JWT_SECRET || 'maa_ashapura_gogas_secret_2026',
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
