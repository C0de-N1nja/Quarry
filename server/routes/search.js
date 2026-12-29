const express = require('express');
const router = express.Router();
const multer = require('multer');
const searchController = require('../controllers/searchController');

const upload = multer({ limits: { fileSize: 5 * 1024 * 1024 } }); // 5MB limit

router.post('/', searchController.searchProspects);
router.post('/csv', upload.single('file'), searchController.uploadCsv);
router.get('/providers', searchController.getProviders);
router.post('/providers/discover', searchController.discoverProvider);
router.get('/providers/custom', searchController.listCustomProviders);
router.post('/providers/custom', searchController.saveCustomProvider);
router.patch('/providers/custom/:id/toggle', searchController.toggleCustomProvider);
router.delete('/providers/custom/:id', searchController.deleteCustomProvider);
router.post('/providers/custom/:id/test', searchController.testCustomProvider);
router.post('/directory', searchController.searchDirectory);
router.post('/maps', searchController.searchMaps);
router.get('/maps/active', searchController.getActiveMapsJobs);
router.get('/maps/coverage', searchController.getCoverage);
router.get('/maps/boundary', searchController.getBoundary);
router.get('/maps/telemetry/:jobId', searchController.getTelemetry);
router.get('/maps/stream/:jobId', searchController.streamTelemetry);
router.post('/maps/cancel/:jobId', searchController.cancelTelemetry);

module.exports = router;
