const express = require('express');
const router = express.Router();
const leadController = require('../controllers/leadController');

// Leads CRUD & Metrics routes
router.get('/', leadController.getLeads);
router.get('/stats', leadController.getStats);
router.get('/activities/all', leadController.getAllActivities);
router.get('/outreach-history', leadController.getOutreachHistory);
router.get('/lookup', leadController.lookupLeads);
router.post('/purge-all', leadController.purgeAll);
router.post('/auto-resolve-websites', leadController.autoResolveAll);
router.patch('/batch-stage', leadController.updateBatchStage);
router.patch('/batch-interested', leadController.updateBatchInterested);
router.get('/:id', leadController.getLeadById);
router.post('/', leadController.createLead);
router.put('/:id', leadController.updateLead);
router.delete('/:id', leadController.deleteLead);
router.patch('/:id/stage', leadController.updateStage);
router.post('/:id/contacted', leadController.markContacted);
router.post('/:id/schedule-followup', leadController.scheduleFollowUp);
router.post('/:id/clear-followup', leadController.clearFollowUp);
router.get('/:id/activities', leadController.getActivities);
router.post('/:id/activities', leadController.addActivity);
router.post('/:id/sequence-step', leadController.advanceSequenceStep);
router.get('/:id/rank-grid', leadController.getRankGrid);
router.post('/:id/resolve-website', leadController.resolveWebsite);
router.post('/:id/scan-phone', leadController.scanPhone);
router.post('/:id/scan-holehe', leadController.scanHolehe);
router.post('/:id/verify-whatsapp', leadController.verifyWhatsApp);
router.post('/:id/scan-blackbird', leadController.scanBlackbird);
router.post('/:id/scan-harvester', leadController.scanHarvester);
router.post('/:id/verify-email', leadController.verifyEmail);
router.get('/:id/audit', leadController.getWebsiteAudit);
router.get('/:id/audit-report', leadController.getAuditReportHtml);
router.get('/:id/audit-pdf', leadController.downloadAuditReportPdf);
router.post('/:id/audit-website', leadController.auditWebsite);

module.exports = router;
