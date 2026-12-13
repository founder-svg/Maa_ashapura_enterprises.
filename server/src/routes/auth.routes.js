const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const staffController = require('../controllers/staff.controller');
const { requireAuth } = require('../middleware/auth');

router.post('/login', authController.login);
router.get('/staff', requireAuth, authController.getUsers);
// Boss-only confirmed Supabase Auth user creation/reset (self-guarded inside).
router.post('/staff-upsert', staffController.upsertStaffAuthUser);

module.exports = router;
