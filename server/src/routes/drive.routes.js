const express = require('express');
const router = express.Router();
const driveController = require('../controllers/drive.controller');
const { requireAuth } = require('../middleware/auth');

router.get('/files', requireAuth, driveController.listFiles);
router.post('/upload', requireAuth, driveController.archiveDocument);
router.post('/sync-all', requireAuth, driveController.pushFullBackup);

module.exports = router;
