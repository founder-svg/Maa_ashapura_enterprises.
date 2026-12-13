const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const staffController = require('../controllers/staff.controller');
const mailController = require('../controllers/mail.controller');
const { requireAuth } = require('../middleware/auth');

router.post('/login', authController.login);
router.get('/staff', requireAuth, authController.getUsers);
// Boss-only confirmed Supabase Auth user creation/reset (self-guarded inside).
router.post('/staff-upsert', staffController.upsertStaffAuthUser);
// OTP email via Resend to the fixed proprietor inbox (rate-limited; 503 until RESEND_API_KEY is set).
router.post('/send-otp', mailController.sendOtpEmail);
// Boss email Approve/Reject decisions + branded approval email via Resend.
router.post('/staff-approval', staffController.decideStaffRequest);
router.post('/send-approval-email', mailController.sendApprovalEmail);

module.exports = router;
