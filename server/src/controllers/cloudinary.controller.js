const config = require('../config');

let cloudinary = null;
try {
  cloudinary = require('cloudinary').v2;
} catch {
  cloudinary = null;
}

function isConfigured() {
  return Boolean(cloudinary && config.cloudinary.cloudName && config.cloudinary.apiKey && config.cloudinary.apiSecret);
}

function applyConfig() {
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
    secure: true
  });
}

function requireConfigured(res) {
  if (!isConfigured()) {
    res.status(503).json({
      success: false,
      message: 'Cloudinary is not configured on the server (set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).'
    });
    return false;
  }
  applyConfig();
  return true;
}

// GET /api/cloudinary/status — public-safe configuration probe (no secrets)
exports.getStatus = (req, res) => {
  res.json({ success: true, configured: isConfigured(), cloudName: config.cloudinary.cloudName || null });
};

// GET /api/cloudinary/list?prefix=maa_ashapura/invoices&type=raw&max_results=100
exports.listResources = async (req, res, next) => {
  if (!requireConfigured(res)) return;
  try {
    const prefix = String(req.query.prefix || 'maa_ashapura').slice(0, 120);
    const type = req.query.type === 'image' ? 'image' : 'raw';
    const maxResults = Math.min(500, Math.max(1, Number(req.query.max_results) || 100));
    const result = await cloudinary.api.resources({ type, prefix, max_results: maxResults });
    res.json({
      success: true,
      resources: (result.resources || []).map((r) => ({
        public_id: r.public_id,
        secure_url: r.secure_url,
        bytes: r.bytes,
        format: r.format,
        created_at: r.created_at
      }))
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/cloudinary/sign { folder } — signed-upload params (secret server-side)
exports.signUpload = (req, res) => {
  if (!requireConfigured(res)) return;
  const folder = String((req.body && req.body.folder) || 'maa_ashapura/media').slice(0, 120);
  const timestamp = Math.round(Date.now() / 1000);
  const paramsToSign = { timestamp, folder };
  const signature = cloudinary.utils.api_sign_request(paramsToSign, config.cloudinary.apiSecret);
  res.json({
    success: true,
    timestamp,
    folder,
    signature,
    apiKey: config.cloudinary.apiKey,
    cloudName: config.cloudinary.cloudName
  });
};
