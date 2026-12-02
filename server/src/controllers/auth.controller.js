const jwt = require('jsonwebtoken');
const config = require('../config');

const DEMO_USERS = [
  { id: 'usr-owner', name: 'Bharatbhai Patel', email: 'maaashapura.gogas@gmail.com', role: 'Owner', pin: '1514' },
  { id: 'usr-billing', name: 'Rameshbhai Jadeja', email: 'billing@maaashapura.in', role: 'Billing Operator', pin: '2026' },
  { id: 'usr-godown', name: 'Kishorebhai Ahir', email: 'godown@maaashapura.in', role: 'Inventory Manager', pin: '3030' },
  { id: 'usr-driver', name: 'Vikrambhai Ahir', email: 'delivery@maaashapura.in', role: 'Delivery Staff', pin: '4040' }
];

exports.login = (req, res) => {
  const { email, pin } = req.body;
  const user = DEMO_USERS.find(u => u.email.toLowerCase() === (email || '').toLowerCase() || u.pin === String(pin));
  if (!user) {
    return res.status(401).json({ success: false, message: 'Invalid credentials or staff PIN.' });
  }
  const token = jwt.sign({ id: user.id, name: user.name, role: user.role, email: user.email }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn
  });
  res.json({
    success: true,
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role }
  });
};

exports.getUsers = (req, res) => {
  res.json({
    success: true,
    users: DEMO_USERS.map(({ pin, ...rest }) => rest)
  });
};
