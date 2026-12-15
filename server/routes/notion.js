const express = require('express');
const router = express.Router();
const notionService = require('../services/notion-service');
const previewLinkService = require('../services/preview-link-service');
const templateRegistry = require('../services/template-registry-service');
const db = require('../db/database');

// Helper: read per-request runtime override header
function getRequestNotionKey(req) {
  return req.headers['x-notion-key'] || null;
}

// GET /api/notion/status - Check Notion and Preview signing configuration
router.get('/status', (req, res) => {
  res.json({
    success: true,
    ...notionService.getStatus(getRequestNotionKey(req))
  });
});

// GET /api/notion/active-region - Fetch Active Priority region from Notion (graceful fallback)
router.get('/active-region', async (req, res) => {
  try {
    const result = await notionService.getActiveRegion(getRequestNotionKey(req));
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/notion/pitch-assets - Fetch Templates & Portfolio proof items
router.get('/pitch-assets', async (req, res) => {
  try {
    const assets = await notionService.getPitchAssets(getRequestNotionKey(req));
    res.json({ success: true, ...assets });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/notion/push-lead - Idempotent upsert to Notion + SQLite mirror + signed preview URL
router.post('/push-lead', async (req, res) => {
  try {
    const { lead, leadId, previewBaseUrl, authMode, ttlDays, databaseId } = req.body || {};

    let targetLead = lead || null;
    if (!targetLead && leadId) {
      targetLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    }

    if (!targetLead || !targetLead.business_name) {
      return res.status(400).json({
        success: false,
        error: 'A valid lead object (with business_name) or leadId is required'
      });
    }

    const result = await notionService.pushLead(targetLead, {
      token: getRequestNotionKey(req),
      previewBaseUrl,
      authMode,
      ttlDays,
      databaseId
    });

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({
      success: false,
      error: err.message || 'Failed to push lead to Notion'
    });
  }
});

// POST /api/notion/preview-link - Generate AES-256-GCM signed preview URL (or fallback ?businessId=)
router.post('/preview-link', (req, res) => {
  try {
    const { lead, baseUrl, authMode, ttlDays } = req.body || {};
    if (!lead || (!lead.business_name && !lead.business_id)) {
      return res.status(400).json({
        success: false,
        error: 'lead with business_name or business_id is required'
      });
    }

    const matchedTemplate = templateRegistry.matchTemplateForLead(lead);
    const resolvedBaseUrl = baseUrl || matchedTemplate.liveUrl;
    const preview = previewLinkService.buildPreviewLink(lead, {
      baseUrl: resolvedBaseUrl,
      authMode,
      ttlDays,
      includeBusinessSlug: matchedTemplate.niche !== 'default'
    });

    if (lead.id) {
      notionService.mirrorToSqlite(lead.id, {
        businessId: preview.businessId,
        previewUrl: preview.url
      });
    }

    res.json({ success: true, ...preview });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/notion/verify-token - Decrypt & verify an AES-256-GCM preview token (for demo apps or testing)
router.post('/verify-token', (req, res) => {
  try {
    const { token } = req.body || {};
    const verification = previewLinkService.decryptPreviewToken(token);
    res.json({ success: verification.valid, ...verification });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/notion/sync-opens - Pull Preview Opens & Last Opened from Notion into SQLite
router.post('/sync-opens', async (req, res) => {
  try {
    const { databaseId } = req.body || {};
    const result = await notionService.syncPreviewOpens({
      token: getRequestNotionKey(req),
      databaseId
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to sync preview opens' });
  }
});

router.get('/sync-opens', async (req, res) => {
  try {
    const result = await notionService.syncPreviewOpens({
      token: getRequestNotionKey(req)
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to sync preview opens' });
  }
});

module.exports = router;
