const express = require('express');
const router = express.Router();
const driveController = require('../controllers/drive.controller');
const { optionalAuth } = require('../middleware/auth');

router.get('/files', optionalAuth, driveController.listFiles);
router.post('/upload', optionalAuth, driveController.archiveDocument);
router.post('/sync-all', optionalAuth, driveController.pushFullBackup);

module.exports = router;
