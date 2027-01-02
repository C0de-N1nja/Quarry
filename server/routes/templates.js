const express = require('express');
const router = express.Router();
const templateRegistry = require('../services/template-registry-service');
const notionService = require('../services/notion-service');
const bulkEmailService = require('../services/bulk-email-service');
const eventBus = require('../services/event-bus');
const Lead = require('../models/Lead');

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
    const { leads, nicheOverride, previewBaseUrl, allowFallbackTemplate = false, background = false } = req.body || {};
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, error: 'leads array is required' });
    }

    const token = getRequestNotionKey(req);
    const previewLinkService = require('../services/preview-link-service');
    const sourceHeader = req.headers['x-quarry-source'] || 'app';

    // Instant path: persist deterministic preview links to SQLite immediately and sync Notion in background
    if (background) {
      const instantResults = [];
      const toSync = [];
      for (const lead of leads) {
        const matchedTpl = templateRegistry.matchTemplateForLead(lead, nicheOverride);
        if (!matchedTpl.matched && !previewBaseUrl && !allowFallbackTemplate) {
          instantResults.push({
            id: lead.id,
            business_name: lead.business_name,
            success: false,
            error: `No preview template configured for "${lead.category || 'this niche'}". Add one in Preview pages first.`
          });
          continue;
        }
        const baseUrl = previewBaseUrl || matchedTpl.liveUrl;
        const preview = previewLinkService.buildPreviewLink(lead, {
          baseUrl,
          includeBusinessSlug: matchedTpl.niche !== 'default'
        });
        notionService.mirrorToSqlite(lead.id, {
          businessId: preview.businessId,
          notionPageId: lead.notion_page_id || null,
          notionPageUrl: lead.notion_page_url || null,
          previewUrl: preview.url
        });
        instantResults.push({
          id: lead.id,
          business_name: lead.business_name,
          matchedNiche: matchedTpl.niche,
          success: true,
          synced: false,
          queued: true,
          businessId: preview.businessId,
          previewUrl: preview.url,
          notionPageId: lead.notion_page_id || null,
          notionPageUrl: lead.notion_page_url || null
        });
        toSync.push({ lead, baseUrl });
      }

      // Sync to Notion quietly at 3 req/sec in background
      if (toSync.length > 0 && notionService.resolveToken(token)) {
        (async () => {
          const CONCURRENCY = 3;
          for (let i = 0; i < toSync.length; i += CONCURRENCY) {
            const chunk = toSync.slice(i, i + CONCURRENCY);
            await Promise.allSettled(chunk.map(async ({ lead, baseUrl }) => {
              try {
                const pushRes = await notionService.pushLead(lead, { token, previewBaseUrl: baseUrl });
                if (pushRes?.previewUrl && lead.id && /^\d+$/.test(String(lead.id))) {
                  const fresh = Lead.findById(lead.id);
                  if (fresh) {
                    eventBus.broadcast('lead:updated', {
                      lead: fresh,
                      action: 'preview_generated',
                      source: sourceHeader
                    });
                  }
                }
              } catch (bgErr) {
                console.warn(`[Templates] Background Notion sync failed for "${lead.business_name}": ${bgErr.message}`);
              }
            }));
            if (i + CONCURRENCY < toSync.length) {
              await new Promise(r => setTimeout(r, 120));
            }
          }
        })();
      }

      const failedResults = instantResults.filter(r => !r.success);
      const generatedCount = instantResults.filter(r => r.success).length;
      const hasNotionToken = Boolean(notionService.resolveToken(token));
      return res.json({
        success: true,
        queued: hasNotionToken && toSync.length > 0,
        notionConfigured: hasNotionToken,
        total: leads.length,
        syncedCount: 0,
        generatedCount,
        failedCount: failedResults.length,
        ...(generatedCount === 0 && failedResults.length > 0 ? { error: failedResults[0].error } : {}),
        results: instantResults
      });
    }

    const results = [];
    const CONCURRENCY = 3; // Matches Notion's 3 req/sec API limit

    for (let i = 0; i < leads.length; i += CONCURRENCY) {
      const chunk = leads.slice(i, i + CONCURRENCY);
      const chunkResults = await Promise.all(
        chunk.map(async (lead) => {
          try {
            const matchedTpl = templateRegistry.matchTemplateForLead(lead, nicheOverride);
            if (!matchedTpl.matched && !previewBaseUrl && !allowFallbackTemplate) {
              return {
                id: lead.id,
                business_name: lead.business_name,
                success: false,
                error: `No preview template configured for "${lead.category || 'this niche'}". Add one in Preview pages first.`
              };
            }
            const baseUrl = previewBaseUrl || matchedTpl.liveUrl;
            const pushRes = await notionService.pushLead(lead, {
              token,
              previewBaseUrl: baseUrl
            });
            if (pushRes?.previewUrl && lead.id && /^\d+$/.test(String(lead.id))) {
              const fresh = Lead.findById(lead.id);
              if (fresh) {
                eventBus.broadcast('lead:updated', {
                  lead: fresh,
                  action: 'preview_generated',
                  source: req.headers['x-quarry-source'] || 'app'
                });
              }
            }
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
      // Minimal pacing between chunks to stay right at Notion's 3 req/sec limit
      if (i + CONCURRENCY < leads.length) {
        await new Promise(r => setTimeout(r, 120));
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

// GET /api/templates/email-status - Check Nodemailer SMTP configuration status + setup readiness
router.get('/email-status', (req, res) => {
  const status = bulkEmailService.getStatus();
  const notionReady = Boolean(
    getRequestNotionKey(req) ||
    (process.env.NOTION_API_KEY || process.env.NOTION_TOKEN || '').trim()
  );
  const hasLiveTemplate = templateRegistry.listNicheTemplates().some(
    t => /^https?:\/\//i.test(String(t.liveUrl || '')) && !/your-preview-site\.vercel\.app/i.test(String(t.liveUrl || ''))
  );
  res.json({
    success: true,
    ...status,
    readiness: {
      smtp: Boolean(status.configured),
      senderName: Boolean(status.senderName && status.senderName !== 'Your Name'),
      notion: notionReady,
      templates: hasLiveTemplate
    }
  });
});

// GET /api/templates/email-providers - List Resend + Mailjet + custom SMTP accounts with live UTC daily quotas
router.get('/email-providers', (req, res) => {
  res.json({ success: true, ...bulkEmailService.getProviders() });
});

// GET /api/templates/smtp-accounts - List custom SMTP accounts (passwords masked)
router.get('/smtp-accounts', (req, res) => {
  try {
    res.json({ success: true, accounts: bulkEmailService.listCustomAccounts() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/templates/smtp-accounts - Add a custom SMTP account (Gmail, Brevo, Zoho, Outlook, SendGrid, Custom)
router.post('/smtp-accounts', (req, res) => {
  try {
    const account = bulkEmailService.createCustomAccount(req.body || {});
    res.json({ success: true, account, accounts: bulkEmailService.listCustomAccounts() });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// PUT /api/templates/smtp-accounts/:id - Update a custom SMTP account
router.put('/smtp-accounts/:id', (req, res) => {
  try {
    const account = bulkEmailService.updateCustomAccount(req.params.id, req.body || {});
    if (!account) return res.status(404).json({ success: false, error: 'SMTP account not found' });
    res.json({ success: true, account, accounts: bulkEmailService.listCustomAccounts() });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// DELETE /api/templates/smtp-accounts/:id - Remove a custom SMTP account
router.delete('/smtp-accounts/:id', (req, res) => {
  try {
    const result = bulkEmailService.deleteCustomAccount(req.params.id);
    res.json({ success: result.deleted, ...result, accounts: bulkEmailService.listCustomAccounts() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/templates/smtp-accounts/test - Verify SMTP credentials before saving/sending
router.post('/smtp-accounts/test', async (req, res) => {
  try {
    const result = await bulkEmailService.testCustomAccount(req.body || {});
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message || 'SMTP connection failed' });
  }
});

// GET /api/templates/resend-stats - Live Resend delivery stats + local quota tracking
router.get('/resend-stats', async (req, res) => {
  try {
    const stats = await bulkEmailService.getResendStats();
    res.json({ success: true, ...stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/templates/sync-bounces - Scan Resend + Mailjet emails and auto-label bounced leads in Quarry
router.post('/sync-bounces', async (req, res) => {
  try {
    const result = await bulkEmailService.syncAllBounces();
    res.json({ success: Boolean(result.synced), ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/templates/ab-stats - Template & angle open/reply performance from outbox
router.get('/ab-stats', (req, res) => {
  try {
    res.json({ success: true, ...bulkEmailService.getAbWinnerStats() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/templates/send-bulk-email - Automatically send personalized emails via Nodemailer SMTP
router.post('/send-bulk-email', async (req, res) => {
  try {
    const { leads, subject, body, delayMs, dryRun, skipAlreadyEmailed, verifyBeforeSend, strictVerified, templateAngle, allowMissingPreview, provider, followUpDays, mode, overrideCooldown, allowRepliedReply } = req.body || {};
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, error: 'leads array is required' });
    }
    const result = await bulkEmailService.sendBulk(leads, {
      subject,
      body,
      delayMs,
      dryRun,
      skipAlreadyEmailed,
      verifyBeforeSend,
      strictVerified,
      templateAngle,
      allowMissingPreview,
      provider,
      followUpDays,
      mode,
      overrideCooldown,
      allowRepliedReply
    });
    res.json({ success: !result.error, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
