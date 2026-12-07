const jwt = require('jsonwebtoken');
const config = require('../config');

/**
 * Strict authentication: a valid Bearer JWT issued by POST /api/auth/login
 * is required. Missing/invalid credentials are rejected with 401 — there is
 * no guest/owner fallback.
 */
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Send a Bearer token obtained from POST /api/auth/login.'
    });
  }
  try {
    req.user = jwt.verify(authHeader.split(' ')[1], config.jwtSecret);
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired token. Please log in again.' });
  }
}

/**
 * Best-effort identity for public endpoints (health checks only).
 * Never grants privileges: req.user stays null without a valid token.
 */
function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  req.user = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(authHeader.split(' ')[1], config.jwtSecret);
    } catch {
      req.user = null;
    }
  }
  next();
}

module.exports = { requireAuth, optionalAuth };
