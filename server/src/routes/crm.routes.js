const express = require('express');
const router = express.Router();
const crmController = require('../controllers/crm.controller');
const { requireAuth } = require('../middleware/auth');

router.get('/bootstrap', requireAuth, crmController.getBootstrapData);
router.get('/analytics/summary', requireAuth, crmController.getAnalyticsSummary);
router.post('/invoices', requireAuth, crmController.createInvoiceAndArchivePdf);
router.get('/collections/:collection', requireAuth, crmController.getCollection);
router.put('/collections/:collection', requireAuth, crmController.saveCollection);

module.exports = router;
