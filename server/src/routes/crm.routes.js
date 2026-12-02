const express = require('express');
const router = express.Router();
const crmController = require('../controllers/crm.controller');
const { optionalAuth } = require('../middleware/auth');

router.get('/bootstrap', optionalAuth, crmController.getBootstrapData);
router.get('/analytics/summary', optionalAuth, crmController.getAnalyticsSummary);
router.post('/invoices', optionalAuth, crmController.createInvoiceAndArchivePdf);
router.get('/collections/:collection', optionalAuth, crmController.getCollection);
router.put('/collections/:collection', optionalAuth, crmController.saveCollection);

module.exports = router;
