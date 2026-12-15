const path = require('path');
const githubDb = require('../utils/githubDbAdapter');

// Document types the drive archive accepts. Anything else is rejected so an
// authenticated client cannot drop executable/config files (e.g. .env, .js)
// into the repository via a crafted upload name.
const ALLOWED_EXTENSIONS = ['.pdf', '.xml', '.csv', '.xlsx', '.xls', '.doc', '.docx', '.png', '.jpg', '.jpeg', '.webp', '.txt'];

function sanitizeFileName(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  // basename() strips any directory traversal ("../../.env" -> ".env").
  const base = path.basename(rawName).replace(/[^\w.\- ]/g, '_').trim();
  if (!base || base === '.' || base === '..') return null;
  return base;
}

exports.listFiles = async (req, res, next) => {
  try {
    const { driveId, category } = req.query;
    let files = await githubDb.readCollection('drive_files');
    if (!Array.isArray(files)) files = [];

    if (driveId === 'recycle_bin') {
      files = files.filter(f => f.is_deleted || f.drive_id === 'recycle_bin');
    } else if (driveId && driveId !== 'all') {
      files = files.filter(f => !f.is_deleted && (f.drive_id || 'drive_a') === driveId);
    } else {
      files = files.filter(f => !f.is_deleted && f.drive_id !== 'recycle_bin');
    }

    if (category && category !== 'ALL') {
      files = files.filter(f => (f.folder_category || '').toLowerCase() === category.toLowerCase());
    }

    res.json({ success: true, files });
  } catch (err) {
    next(err);
  }
};

exports.archiveDocument = async (req, res, next) => {
  try {
    const { fileName: rawFileName, folderCategory = 'Invoices', contentBase64, driveId = 'drive_a', title } = req.body;
    const fileName = sanitizeFileName(rawFileName);
    if (!fileName) {
      return res.status(400).json({ success: false, message: 'A valid fileName is required.' });
    }
    if (!ALLOWED_EXTENSIONS.includes(path.extname(fileName).toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: `File type not allowed. Allowed extensions: ${ALLOWED_EXTENSIONS.join(', ')}`
      });
    }
    if (contentBase64 !== undefined && typeof contentBase64 !== 'string') {
      return res.status(400).json({ success: false, message: 'contentBase64 must be a base64 string.' });
    }
    const buffer = contentBase64 ? Buffer.from(contentBase64, 'base64') : Buffer.from('PDF Document Snapshot', 'utf8');
    const sizeKB = Number((buffer.length / 1024).toFixed(2));
    const folderSlug = folderCategory.toLowerCase().includes('tally') ? 'tally' : 'invoices';
    const repoPath = `archive/${folderSlug}/${fileName}`;

    const uploadResult = await githubDb.archiveFile(repoPath, buffer, `Drive Archive: ${fileName}`);
    const existingFiles = await githubDb.readCollection('drive_files');
    const files = Array.isArray(existingFiles) ? existingFiles : [];
    const newRecord = {
      id: `df-${Date.now()}`,
      title: title || fileName,
      file_name: fileName,
      folder_category: folderCategory,
      drive_id: driveId,
      drive_provider: uploadResult.syncedToGitHub ? 'github_drive' : 'local_drive',
      file_size_kb: sizeKB,
      uploaded_by: req.user?.name || 'Admin',
      uploaded_at: new Date().toISOString().replace('T', ' ').slice(0, 16),
      is_deleted: false,
      web_view_link: uploadResult.webViewLink
    };

    await githubDb.writeCollection('drive_files', [newRecord, ...files]);
    res.status(201).json({ success: true, file: newRecord, sync: uploadResult });
  } catch (err) {
    next(err);
  }
};

exports.pushFullBackup = async (req, res, next) => {
  try {
    const snapshot = req.body;
    const collections = [
      'agency', 'customers', 'products', 'invoices', 'purchases',
      'bookings', 'deliveries', 'movements', 'receipts',
      'expenses', 'sales_team', 'sales_visits', 'drive_files',
      'tally_mapping', 'saved_bank_accounts', 'audit_logs'
    ];
    const results = {};
    for (const col of collections) {
      if (snapshot[col] !== undefined) {
        results[col] = await githubDb.writeCollection(col, snapshot[col], `Full CRM snapshot sync: ${col}`);
      }
    }
    await githubDb.writeCollection('meta', {
      databaseName: 'Maa Ashapura Enterprise LPG Agency Cloud DB',
      engine: 'github-repo-db-v1',
      lastSyncedAt: new Date().toISOString()
    });
    res.json({ success: true, syncedCollections: results });
  } catch (err) {
    next(err);
  }
};
