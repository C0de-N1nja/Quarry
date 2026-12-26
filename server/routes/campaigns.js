const express = require('express');
const router = express.Router();
const Campaign = require('../models/Campaign');

router.get('/', (req, res) => {
  try {
    res.json({ success: true, campaigns: Campaign.list() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', (req, res) => {
  try {
    const campaign = Campaign.create(req.body || {});
    res.json({ success: true, campaign });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/:id', (req, res) => {
  try {
    const campaign = Campaign.findById(req.params.id);
    if (!campaign) return res.status(404).json({ success: false, error: 'Campaign not found' });
    res.json({ success: true, campaign, leads: Campaign.getLeads(req.params.id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/:id', (req, res) => {
  try {
    const updated = Campaign.update(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ success: false, error: 'Campaign not found' });
    res.json({ success: true, campaign: updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const deleteLeads = req.query.deleteLeads === 'true' || req.body?.deleteLeads === true;
    const result = Campaign.delete(req.params.id, { deleteLeads });
    res.json({ success: result.deleted, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:id/assign', (req, res) => {
  try {
    const { leadIds, autoMatch, niche, location, limit } = req.body || {};
    const result = autoMatch
      ? Campaign.autoAssignMatching(req.params.id, { niche, location, limit })
      : Campaign.assignLeads(req.params.id, leadIds);
    const campaign = Campaign.findById(req.params.id);
    res.json({ success: true, ...result, campaign });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/:id/leads', (req, res) => {
  try {
    const leads = Campaign.getLeads(req.params.id);
    res.json({ success: true, leads });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:id/tracking', (req, res) => {
  try {
    const data = Campaign.getTracking(req.params.id);
    if (!data) return res.status(404).json({ success: false, error: 'Campaign not found' });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
