const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const config = require('../config');

// Staff PINs come ONLY from per-deployment bcrypt hashes in env vars
// (AUTH_<ROLE>_PIN_HASH) — there are NO embedded/default PINs in source.
// Generate a hash for a PIN you choose with:
//   node -e "console.log(require('bcryptjs').hashSync('YOUR_PIN', 10))"
// Accounts without a configured hash cannot log in (fail closed).
const STAFF_USERS = [
  {
    id: 'usr-owner', name: 'Bharatbhai Patel', email: 'info@maaashapuraentrprises.online', role: 'Owner',
    pinHash: process.env.AUTH_OWNER_PIN_HASH || ''
  },
  {
    id: 'usr-billing', name: 'Rameshbhai Jadeja', email: 'billing@maaashapura.in', role: 'Billing Operator',
    pinHash: process.env.AUTH_BILLING_PIN_HASH || ''
  },
  {
    id: 'usr-godown', name: 'Kishorebhai Ahir', email: 'godown@maaashapura.in', role: 'Inventory Manager',
    pinHash: process.env.AUTH_GODOWN_PIN_HASH || ''
  },
  {
    id: 'usr-driver', name: 'Vikrambhai Ahir', email: 'delivery@maaashapura.in', role: 'Delivery Staff',
    pinHash: process.env.AUTH_DRIVER_PIN_HASH || ''
  }
].filter((u) => u.pinHash);

if (STAFF_USERS.length === 0) {
  console.warn('[auth] No AUTH_*_PIN_HASH env vars configured — Express staff PIN login is disabled (fail closed). Set AUTH_OWNER_PIN_HASH etc. (bcrypt) to enable it.');
}

// Compared against unknown emails so response timing does not reveal
// whether an email exists.
const DUMMY_PIN_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

// Simple in-memory login throttle: max 10 failed attempts per IP+email
// per 15 minutes (no extra dependency needed; resets on server restart).
const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const failedAttempts = new Map();

function throttleKey(req, email) {
  return `${req.ip || 'unknown'}|${(email || '').toLowerCase()}`;
}

function isThrottled(key) {
  const rec = failedAttempts.get(key);
  if (!rec) return false;
  if (Date.now() - rec.since > LOCKOUT_WINDOW_MS) {
    failedAttempts.delete(key);
    return false;
  }
  return rec.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailure(key) {
  const rec = failedAttempts.get(key);
  if (rec && Date.now() - rec.since <= LOCKOUT_WINDOW_MS) {
    rec.count += 1;
  } else {
    failedAttempts.set(key, { count: 1, since: Date.now() });
  }
}

exports.login = (req, res) => {
  const { email, pin } = req.body || {};
  if (!email || pin === undefined || pin === null || String(pin) === '') {
    return res.status(400).json({ success: false, message: 'Email and staff PIN are required.' });
  }

  const key = throttleKey(req, email);
  if (isThrottled(key)) {
    return res.status(429).json({
      success: false,
      message: 'Too many failed login attempts. Please wait 15 minutes and try again.'
    });
  }

  // BOTH the email AND the PIN must match the same user. (Previously this
  // used OR — any known email with any PIN, or any email with a known PIN,
  // authenticated as that user.)
  const user = STAFF_USERS.find(
    (u) => u.email.toLowerCase() === String(email).trim().toLowerCase()
  );
  const pinOk = bcrypt.compareSync(String(pin), user ? user.pinHash : DUMMY_PIN_HASH);

  if (!user || !pinOk) {
    recordFailure(key);
    return res.status(401).json({ success: false, message: 'Invalid credentials or staff PIN.' });
  }

  failedAttempts.delete(key);
  const token = jwt.sign(
    { id: user.id, name: user.name, role: user.role, email: user.email },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
  res.json({
    success: true,
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role }
  });
};

exports.getUsers = (req, res) => {
  res.json({
    success: true,
    users: STAFF_USERS.map(({ pinHash, ...rest }) => rest)
  });
};
