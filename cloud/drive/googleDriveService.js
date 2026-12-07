const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

let driveClient = null;

function bufferToStream(buffer) {
  const stream = new Readable();
  stream.push(buffer);
  stream.push(null);
  return stream;
}

/**
 * 100% Free Google Drive API Service (15 GB per Google account)
 * Falls back cleanly to Local/GitHub Archive Mirror when Service Account keys aren't set.
 */
class GoogleDriveService {
  constructor() {
    this.folderCache = {};
    this.isConfigured = false;
    this.init();
  }

  init() {
    try {
      const { google } = require('googleapis');
      const clientEmail = process.env.GOOGLE_DRIVE_CLIENT_EMAIL;
      const privateKey = (process.env.GOOGLE_DRIVE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

      if (clientEmail && privateKey) {
        const auth = new google.auth.JWT(
          clientEmail,
          null,
          privateKey,
          ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive']
        );
        driveClient = google.drive({ version: 'v3', auth });
        this.isConfigured = true;
      }
    } catch {
      this.isConfigured = false;
    }
  }

  async uploadFile({ fileName, mimeType, buffer, folderCategory = 'Invoices' }) {
    if (!this.isConfigured || !driveClient) {
      return this.uploadLocalFallback({ fileName, mimeType, buffer, folderCategory });
    }

    try {
      const parentFolderId = await this.getOrCreateFolder(folderCategory);
      const file = await driveClient.files.create({
        resource: {
          name: fileName,
          parents: parentFolderId ? [parentFolderId] : []
        },
        media: {
          mimeType: mimeType || 'application/pdf',
          body: bufferToStream(buffer)
        },
        fields: 'id, name, webViewLink, webContentLink, size'
      });

      return {
        success: true,
        provider: 'google_drive',
        fileId: file.data.id,
        fileName: file.data.name,
        webViewLink: file.data.webViewLink,
        downloadLink: file.data.webContentLink,
        size: buffer.length
      };
    } catch (err) {
      console.warn('[Google Drive fallback]:', err.message);
      return this.uploadLocalFallback({ fileName, mimeType, buffer, folderCategory });
    }
  }

  async getOrCreateFolder(folderName) {
    if (this.folderCache[folderName]) return this.folderCache[folderName];
    const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
    const query = `name='${folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const list = await driveClient.files.list({ q: query, fields: 'files(id, name)' });
    if (list.data.files && list.data.files.length > 0) {
      this.folderCache[folderName] = list.data.files[0].id;
      return this.folderCache[folderName];
    }
    const created = await driveClient.files.create({
      resource: {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: rootFolderId ? [rootFolderId] : []
      },
      fields: 'id'
    });
    this.folderCache[folderName] = created.data.id;
    return created.data.id;
  }

  uploadLocalFallback({ fileName, buffer, folderCategory }) {
    // basename() prevents path traversal via a crafted fileName ("../../x").
    const safeFileName = path.basename(String(fileName || 'document')).replace(/[^\w.\- ]/g, '_');
    const dir = path.join(__dirname, '../../archive', folderCategory.toLowerCase().replace(/\s+/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    const fullPath = path.join(dir, safeFileName);
    fs.writeFileSync(fullPath, buffer);
    return {
      success: true,
      provider: 'github_local_archive',
      fileId: `local-${Date.now()}`,
      fileName,
      webViewLink: `/archive/${folderCategory.toLowerCase().replace(/\s+/g, '-')}/${fileName}`,
      downloadLink: `/archive/${folderCategory.toLowerCase().replace(/\s+/g, '-')}/${fileName}`,
      size: buffer.length
    };
  }
}

module.exports = new GoogleDriveService();
