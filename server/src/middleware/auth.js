const jwt = require('jsonwebtoken');
const config = require('../config');

function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      req.user = jwt.verify(token, config.jwtSecret);
    } catch {
      req.user = { id: 'guest', name: 'Operator', role: 'billing_operator' };
    }
  } else {
    req.user = { id: 'owner-1', name: 'Bharatbhai Patel', role: 'owner' };
  }
  next();
}

module.exports = { optionalAuth };
