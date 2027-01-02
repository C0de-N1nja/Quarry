const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settingsController');
const autopilotService = require('../services/autopilot-service');
const imapReplySync = require('../services/imap-reply-sync');

router.get('/', settingsController.getSettings);
router.post('/', settingsController.updateSettings);
router.get('/tunnel', settingsController.getTunnelStatus);

router.get('/autopilot', (req, res) => {
  try {
    res.json({ success: true, ...autopilotService.getStatus() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/autopilot', (req, res) => {
  try {
    const config = autopilotService.saveConfig(req.body || {});
    res.json({ success: true, config, ...autopilotService.getStatus() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/autopilot/run-now', async (req, res) => {
  try {
    const result = await autopilotService.runTick({ manual: true });
    res.json({ success: true, result, ...autopilotService.getStatus() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/autopilot/preview', async (req, res) => {
  try {
    const result = await autopilotService.runTick({ manual: true, dryRun: true });
    res.json({ success: true, result, ...autopilotService.getStatus() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/autopilot/test-digest', async (req, res) => {
  try {
    const result = await autopilotService.sendDigest({ force: true });
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/imap', (req, res) => {
  try {
    res.json({ success: true, config: imapReplySync.getImapConfig() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/imap', (req, res) => {
  try {
    const config = imapReplySync.saveImapConfig(req.body || {});
    res.json({ success: true, config });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/imap/sync', async (req, res) => {
  try {
    const result = await imapReplySync.syncInboxReplies(req.body || {});
    res.status(result.ok ? 200 : 400).json({ success: result.ok, ...result });
  } catch (err) {
    res.status(500).json({ success: false, ok: false, error: err.message });
  }
});

module.exports = router;
