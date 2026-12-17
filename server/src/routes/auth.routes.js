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
// Boss email Approve/Reject decisions + branded approval email via Resend.
// Boss OTP mail dispatch (with legacy email-link approval backup still routed below).
router.post('/staff-approval', staffController.decideStaffRequest);
router.post('/staff-approval-by-boss', staffController.decideStaffRequestByBoss);
router.post('/send-otp', mailController.sendOtpEmail);
router.post('/otp-complete', staffController.completeOtpAuth);
router.post('/send-approval-email', mailController.sendApprovalEmail);

module.exports = router;
