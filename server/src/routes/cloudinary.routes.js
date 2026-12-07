const express = require('express');
const router = express.Router();
const cloudinaryController = require('../controllers/cloudinary.controller');
const { requireAuth } = require('../middleware/auth');

router.get('/status', cloudinaryController.getStatus);
router.get('/list', requireAuth, cloudinaryController.listResources);
router.post('/sign', requireAuth, cloudinaryController.signUpload);

module.exports = router;
