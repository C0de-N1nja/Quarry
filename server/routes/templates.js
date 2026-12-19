const express = require('express');
const router = express.Router();
const templateRegistry = require('../services/template-registry-service');
const notionService = require('../services/notion-service');
const bulkEmailService = require('../services/bulk-email-service');

function getRequestNotionKey(req) {
  return req.headers['x-notion-key'] || null;
}

// GET /api/templates - List local niche templates & multi-channel outreach templates
router.get('/', (req, res) => {
  try {
    res.json({
      success: true,
      nicheTemplates: templateRegistry.listNicheTemplates(),
      channelTemplates: templateRegistry.listChannelTemplates()
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/templates/niche - Update a niche template's Vercel liveUrl
router.put('/niche', (req, res) => {
  try {
    const updated = templateRegistry.upsertNicheTemplate(req.body || {});
    res.json({ success: true, template: updated, nicheTemplates: templateRegistry.listNicheTemplates() });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// PUT /api/templates/message/:channel - Save custom message template for a channel
router.put('/message/:channel', (req, res) => {
  try {
    const saved = templateRegistry.saveChannelTemplate(req.params.channel, req.body || {});
    res.json({ success: true, template: saved });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// POST /api/templates/bulk-sync-preview - Bulk push selected leads to Notion & generate unique niche preview links
router.post('/bulk-sync-preview', async (req, res) => {
  try {
    const { leads, nicheOverride, previewBaseUrl } = req.body || {};
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, error: 'leads array is required' });
    }

    const token = getRequestNotionKey(req);
    const results = [];
    const CONCURRENCY = 2;

    for (let i = 0; i < leads.length; i += CONCURRENCY) {
      const chunk = leads.slice(i, i + CONCURRENCY);
      const chunkResults = await Promise.all(
        chunk.map(async (lead) => {
          try {
            const matchedTpl = templateRegistry.matchTemplateForLead(lead, nicheOverride);
            const baseUrl = previewBaseUrl || matchedTpl.liveUrl;
            const pushRes = await notionService.pushLead(lead, {
              token,
              previewBaseUrl: baseUrl
            });
            return {
              id: lead.id,
              business_name: lead.business_name,
              matchedNiche: matchedTpl.niche,
              success: true,
              ...pushRes
            };
          } catch (err) {
            return {
              id: lead.id,
              business_name: lead.business_name,
              success: false,
              error: err.message
            };
          }
        })
      );
      results.push(...chunkResults);
      // Gentle pacing between chunks to stay comfortably inside Notion's 3 req/sec limit
      if (i + CONCURRENCY < leads.length) {
        await new Promise(r => setTimeout(r, 350));
      }
    }

    const failedResults = results.filter(r => !r.success);
    res.json({
      success: true,
      total: leads.length,
      syncedCount: results.filter(r => r.synced).length,
      generatedCount: results.filter(r => r.previewUrl).length,
      failedCount: failedResults.length,
      failedLeads: failedResults.map(r => ({ id: r.id, business_name: r.business_name, error: r.error })),
      results
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/templates/render-bulk - Render personalized messages + links for each selected lead
router.post('/render-bulk', (req, res) => {
  try {
    const { leads, channel = 'whatsapp', subject, body } = req.body || {};
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, error: 'leads array is required' });
    }

    const override = (subject !== undefined || body !== undefined) ? { subject, body } : null;
    const queue = leads.map(lead => templateRegistry.renderForLead(channel, lead, override));
    res.json({ success: true, channel, count: queue.length, queue });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// GET /api/templates/email-status - Check Nodemailer SMTP configuration status
router.get('/email-status', (req, res) => {
  res.json({ success: true, ...bulkEmailService.getStatus() });
});

// POST /api/templates/send-bulk-email - Automatically send personalized emails via Nodemailer SMTP
router.post('/send-bulk-email', async (req, res) => {
  try {
    const { leads, subject, body, delayMs, dryRun } = req.body || {};
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, error: 'leads array is required' });
    }
    const result = await bulkEmailService.sendBulk(leads, { subject, body, delayMs, dryRun });
    res.json({ success: !result.error, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
