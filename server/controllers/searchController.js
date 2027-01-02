const crawlerService = require('../services/crawler-service');
const Lead = require('../models/Lead');
const notificationService = require('../services/notification-service');
const eventBus = require('../services/event-bus');

async function runMapsSearchAndAssign({ keyword, location, parsedLimit, activeJobId, country = null, campaignId = null, wholeCity = false, resume = false, fastMode = false, extractEmails = true, deferComplete = false }) {
  const mapsScraperService = require('../services/maps-scraper-service');
  const result = await mapsScraperService.searchMapsLeads(
    keyword,
    location,
    parsedLimit,
    activeJobId,
    country,
    { wholeCity: Boolean(wholeCity), resume: Boolean(resume), fastMode: Boolean(fastMode), extractEmails: extractEmails !== false, deferComplete: Boolean(deferComplete), campaignId: campaignId || null }
  );
  if (Array.isArray(result.leads) && result.leads.length > 0) {
    const Campaign = require('../models/Campaign');
    const leadIds = result.leads.map(l => l.id).filter(Boolean);
    let assignedCid = null;
    if (campaignId) {
      const activeCamp = Campaign.findById(Number(campaignId));
      const stem = (s) => {
        const w = String(s || '').trim().toLowerCase();
        return w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
      };
      const cityTok = (s) => String(s || '').split(/,|\s+-\s*|\s*-\s+/)[0].trim().toLowerCase();
      const campCity = activeCamp ? cityTok(activeCamp.location) : '';
      const campNiche = activeCamp ? stem(activeCamp.niche) : '';
      const scanCity = cityTok(location);
      const scanNiche = stem(keyword);
      const matchesActive = Boolean(activeCamp) && (
        (!campCity || campCity === scanCity) &&
        (!campNiche || campNiche === scanNiche || campNiche.includes(scanNiche) || scanNiche.includes(campNiche))
      );

      if (matchesActive) {
        Campaign.assignLeads(Number(campaignId), leadIds);
        assignedCid = Number(campaignId);
      } else {
        // Prevent cross-city/niche pollution: route to matching campaign or auto-create a fresh one
        let targetCamp = Campaign.findMatchingCampaign(keyword, location);
        if (!targetCamp) {
          const shortCity = String(location || '').split(',')[0].trim();
          targetCamp = Campaign.create({
            name: `${shortCity} ${keyword}`.trim(),
            niche: keyword,
            location,
            channel: 'whatsapp'
          });
        }
        if (targetCamp?.id) {
          Campaign.assignLeads(Number(targetCamp.id), leadIds);
          assignedCid = Number(targetCamp.id);
          result.autoSwitchedCampaign = { id: assignedCid, name: targetCamp.name };
        }
      }
    } else {
      // Fallback: if user scanned a city+niche that matches an existing campaign, attach unassigned leads cleanly
      const matched = Campaign.findMatchingCampaign(keyword, location);
      if (matched) {
        Campaign.assignLeads(matched.id, leadIds, { onlyUnassigned: true });
        assignedCid = matched.id;
      }
    }
    if (assignedCid !== null) {
      result.campaignId = assignedCid;
      for (const l of result.leads) {
        if (!l.campaign_id || campaignId) {
          l.campaign_id = assignedCid;
        }
      }
    }
  }
  return result;
}

async function runPostScanPipeline({ leads, keyword, location, token = null }) {
  const cleanLeads = (Array.isArray(leads) ? leads : []).filter(l => {
    if (!l?.id) return false;
    const tags = String(l.tags || '').toLowerCase();
    return !tags.includes('off_niche');
  });
  if (cleanLeads.length === 0) return { emailsFound: 0, audited: 0, linksReady: 0 };

  const { fastProbeWebsite } = require('../services/osint-fast-http');
  const osintService = require('../services/osint-service');
  const websiteAuditService = require('../services/website-audit-service');
  const templateRegistry = require('../services/template-registry-service');
  const previewLinkService = require('../services/preview-link-service');
  const notionService = require('../services/notion-service');
  const Lead = require('../models/Lead');

  const withSite = cleanLeads.filter(l => l.website && !l.has_no_website);
  let emailsFound = 0;
  let audited = 0;
  let linksReady = 0;

  const CONCURRENCY = 6;
  const runPool = async (items, worker) => {
    let idx = 0;
    const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (idx < items.length) {
        const item = items[idx++];
        try { await worker(item); } catch (_) {}
      }
    });
    await Promise.all(runners);
  };

  // 1. Fast Find Emails (Phase 1 only, never hangs)
  const needEmail = withSite.filter(l => !l.email);
  await runPool(needEmail, async (lead) => {
    const fastRes = await Promise.race([
      fastProbeWebsite(lead.website, { homeTimeoutMs: 9000, pageTimeoutMs: 6000 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 15000))
    ]);
    if (fastRes && Array.isArray(fastRes.emails) && fastRes.emails.length > 0) {
      await Promise.race([
        osintService.enrichLead(lead, () => {}, { prefetchedFastProbe: fastRes }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 25000))
      ]);
      emailsFound++;
    }
  });

  // 2. Audit websites (10s cap each)
  const needAudit = withSite.filter(l => !l.audit_status);
  await runPool(needAudit, async (lead) => {
    await Promise.race([
      websiteAuditService.auditLeadWebsite(lead),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000))
    ]);
    audited++;
  });

  // 3. Generate deterministic preview links (and never auto-send emails)
  for (const lead of cleanLeads) {
    if (lead.preview_url) continue;
    const fresh = Lead.findById(lead.id) || lead;
    const matchedTpl = templateRegistry.matchTemplateForLead(fresh);
    if (!matchedTpl.matched) continue;
    try {
      const preview = previewLinkService.buildPreviewLink(fresh, {
        baseUrl: matchedTpl.liveUrl,
        includeBusinessSlug: matchedTpl.niche !== 'default'
      });
      notionService.mirrorToSqlite(fresh.id, {
        businessId: preview.businessId,
        notionPageId: fresh.notion_page_id || null,
        notionPageUrl: fresh.notion_page_url || null,
        previewUrl: preview.url
      });
      linksReady++;
      if (notionService.resolveToken(token)) {
        notionService.pushLead(fresh, { token, previewBaseUrl: matchedTpl.liveUrl }).catch(() => {});
      }
    } catch (_) {}
  }

  try {
    notificationService.sendNotification(
      'Auto-Pipeline Complete!',
      `"${keyword}" in ${location}: ${emailsFound} emails, ${audited} audited, ${linksReady} preview links ready.`,
      { urgency: 'normal', expireTime: 9000 }
    );
  } catch (_) {}

  return { emailsFound, audited, linksReady };
}

/**
 * Search Controller: Handles web scraping searches and CSV imports.
 */
class SearchController {
  async searchProspects(req, res) {
    try {
      const { keyword, location, limit = 15, country = 'US' } = req.body;
      if (!keyword || !location) {
        return res.status(400).json({ success: false, error: 'Both keyword and location are required' });
      }

      const discovered = await crawlerService.searchProspects(keyword, location, parseInt(limit, 10), country);
      const result = Lead.insertBatch(discovered);

      try {
        notificationService.sendScrapeComplete({
          engine: 'Web Crawler Engine',
          keyword,
          location,
          found: discovered.length,
          inserted: result.count,
          upgraded: result.upgraded || 0
        });
      } catch (notifErr) {}

      res.json({
        success: true,
        found: discovered.length,
        inserted: result.count,
        leads: result.leads
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async uploadCsv(req, res) {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No CSV file uploaded' });
      }

      const parsed = crawlerService.parseCsv(req.file.buffer);
      const result = Lead.insertBatch(parsed);

      try {
        notificationService.sendNotification(
          'CSV Ingestion Complete',
          `Imported ${result.count} leads into database (${parsed.length} rows processed).`
        );
      } catch (notifErr) {}

      res.json({
        success: true,
        found: parsed.length,
        inserted: result.count,
        leads: result.leads
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async searchMaps(req, res) {
    try {
      const { keyword, location, limit = 20, jobId, country = null, campaignId, wholeCity = false, resume = false, fastMode = false, extractEmails = true, autoPipeline = false } = req.body;
      const isAsync = req.body?.async === true;
      if (!keyword || !location) {
        return res.status(400).json({ success: false, error: 'Both keyword (niche) and location (city) are required' });
      }

      const parsedLimit = wholeCity ? 100000 : Math.max(1, Math.min(10000, parseInt(limit, 10) || 100));
      const activeJobId = jobId || `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      if (isAsync) {
        const telemetryService = require('../services/telemetry-service');
        telemetryService.initJob(activeJobId, {
          keyword,
          city: location,
          limit: parsedLimit,
          wholeCity: Boolean(wholeCity),
          resume: Boolean(resume),
          campaignId: campaignId || null
        });

        // Fire-and-forget background scan so HTTP timeouts / reloads never hide the progress UI
        (async () => {
          try {
            const result = await runMapsSearchAndAssign({
              keyword,
              location,
              parsedLimit,
              activeJobId,
              country,
              campaignId,
              wholeCity,
              resume,
              fastMode,
              extractEmails,
              deferComplete: true
            });
            telemetryService.updateStatus(activeJobId, 'completed', {
              percent: 100,
              found: result.found,
              inserted: result.inserted,
              upgraded: result.upgraded || 0,
              result
            });
            eventBus.broadcast('scan:completed', {
              jobId: activeJobId,
              keyword,
              location,
              found: result.found,
              inserted: result.inserted,
              campaignId: result.campaignId || null
            });
            try {
              notificationService.sendScrapeComplete({
                engine: 'Google Maps Radar',
                keyword,
                location,
                found: result.found,
                inserted: result.inserted,
                upgraded: result.upgraded || 0
              });
            } catch (_) {}
            if (autoPipeline && Array.isArray(result.leads) && result.leads.length > 0) {
              runPostScanPipeline({
                leads: result.leads,
                keyword,
                location,
                token: req.headers['x-notion-key'] || null
              }).catch(err => console.warn('[AutoPipeline] Error:', err?.message || err));
            }
          } catch (bgErr) {
            console.error(`[SearchController] Async Maps scan failed (${activeJobId}):`, bgErr.message);
            telemetryService.updateStatus(activeJobId, 'error', { error: bgErr.message });
          }
        })();

        return res.status(202).json({
          success: true,
          async: true,
          jobId: activeJobId,
          status: 'initializing'
        });
      }

      const result = await runMapsSearchAndAssign({
        keyword,
        location,
        parsedLimit,
        activeJobId,
        country,
        campaignId,
        wholeCity,
        resume,
        fastMode,
        extractEmails,
        deferComplete: false
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  getActiveMapsJobs(req, res) {
    try {
      const telemetryService = require('../services/telemetry-service');
      res.json({ success: true, jobs: telemetryService.getActiveJobs() });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getCoverage(req, res) {
    try {
      const keyword = String(req.query.keyword || '').trim();
      const location = String(req.query.location || '').trim();
      const country = req.query.country ? String(req.query.country).trim() : null;
      if (!keyword || !location) {
        return res.status(400).json({ success: false, error: 'Both keyword and location query parameters are required' });
      }
      const mapsScraperService = require('../services/maps-scraper-service');
      const coverage = await mapsScraperService.getCityCoverage(keyword, location, country);
      res.json(coverage);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getBoundary(req, res) {
    try {
      const location = String(req.query.location || '').trim();
      if (!location) {
        return res.status(400).json({ success: false, error: 'location query parameter is required' });
      }
      const mapsScraperService = require('../services/maps-scraper-service');
      const geo = await mapsScraperService.resolveCityBoundary(location);
      if (!geo) {
        return res.json({ success: false, boundary: null });
      }
      res.json({ success: true, boundary: geo });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  getTelemetry(req, res) {
    try {
      const { jobId } = req.params;
      const telemetryService = require('../services/telemetry-service');
      const job = telemetryService.getJob(jobId);
      if (!job) {
        return res.status(404).json({ success: false, error: 'Telemetry job not found' });
      }
      res.json({ success: true, ...job });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  streamTelemetry(req, res) {
    try {
      const { jobId } = req.params;
      const telemetryService = require('../services/telemetry-service');
      telemetryService.subscribeSSE(jobId, res);
    } catch (err) {
      res.status(500).end();
    }
  }

  getProviders(req, res) {
    try {
      const { listProviders } = require('../services/providers');
      res.json({ success: true, providers: listProviders() });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async discoverProvider(req, res) {
    try {
      const { url, sampleNiche = '', sampleCity = '', headers = {} } = req.body || {};
      if (!url || !String(url).trim()) {
        return res.status(400).json({ ok: false, success: false, blockedReason: 'Please paste a public URL to analyze.' });
      }
      const customProviderService = require('../services/providers/custom-provider-service');
      const result = await customProviderService.discoverFromUrl({
        url: String(url).trim(),
        sampleNiche: String(sampleNiche || '').trim(),
        sampleCity: String(sampleCity || '').trim(),
        headers
      });
      if (!result.ok) {
        return res.status(400).json({ success: false, ...result });
      }
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ ok: false, success: false, blockedReason: err.message });
    }
  }

  listCustomProviders(req, res) {
    try {
      const customProviderService = require('../services/providers/custom-provider-service');
      res.json({ success: true, providers: customProviderService.listCustomProviders() });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  saveCustomProvider(req, res) {
    try {
      const customProviderService = require('../services/providers/custom-provider-service');
      const { refreshProviders } = require('../services/providers');
      const saved = customProviderService.saveCustomProvider(req.body || {});
      refreshProviders();
      res.json({ success: true, provider: saved });
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }

  toggleCustomProvider(req, res) {
    try {
      const customProviderService = require('../services/providers/custom-provider-service');
      const { refreshProviders } = require('../services/providers');
      const updated = customProviderService.setCustomProviderActive(req.params.id, Boolean(req.body?.isActive));
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Custom source not found.' });
      }
      refreshProviders();
      res.json({ success: true, provider: updated });
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  }

  deleteCustomProvider(req, res) {
    try {
      const customProviderService = require('../services/providers/custom-provider-service');
      const { refreshProviders } = require('../services/providers');
      const deleted = customProviderService.deleteCustomProvider(req.params.id);
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Custom source not found.' });
      }
      refreshProviders();
      res.json({ success: true, deleted: true });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async testCustomProvider(req, res) {
    try {
      const customProviderService = require('../services/providers/custom-provider-service');
      const { niche = 'plumber', city = 'Austin', limit = 5 } = req.body || {};
      const result = await customProviderService.testCustomProvider(req.params.id, {
        niche: String(niche || 'plumber').trim(),
        city: String(city || 'Austin').trim(),
        limit
      });
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ success: false, ok: false, error: err.message });
    }
  }

  async searchDirectory(req, res) {
    try {
      const { providerId, city, niche, limit = 100, campaignId = null } = req.body || {};
      if (!providerId || !city || !niche) {
        return res.status(400).json({ success: false, error: 'providerId, city, and niche are required' });
      }
      const { getProvider, loadProviders } = require('../services/providers');
      const safeCity = String(city).trim();
      const safeNiche = String(niche).trim();
      const safeLimit = Math.max(1, Math.min(400, Number(limit) || 100));

      let rawLeads = [];
      let providerBreakdown = [];
      let responseProviderId = String(providerId).trim();

      if (responseProviderId === 'all') {
        const enabled = loadProviders().filter(p => p.supportsSearch);
        if (enabled.length === 0) {
          return res.status(400).json({ success: false, error: 'No enabled search providers available.' });
        }
        const perSourceLimit = Math.max(10, Math.min(200, Math.ceil(safeLimit / Math.max(1, enabled.length)) + 15));
        const settled = await Promise.allSettled(
          enabled.map(async p => {
            const rows = await Promise.race([
              p.search({ city: safeCity, niche: safeNiche, limit: perSourceLimit }),
              new Promise((_, reject) => setTimeout(() => reject(new Error('Source timed out')), 25000))
            ]);
            return { provider: p, rows: Array.isArray(rows) ? rows : [] };
          })
        );
        const deduped = new Map();
        const mergeLead = (existing, next) => {
          const out = { ...existing };
          for (const [k, v] of Object.entries(next)) {
            if ((out[k] === null || out[k] === undefined || out[k] === '' || out[k] === 0) && v !== null && v !== undefined && v !== '' && v !== 0) {
              out[k] = v;
            }
          }
          if (out.website) {
            out.has_no_website = 0;
            out.website_status = 'active';
          }
          return out;
        };
        for (let i = 0; i < settled.length; i++) {
          const p = enabled[i];
          const resItem = settled[i];
          if (resItem.status === 'rejected') {
            providerBreakdown.push({ id: p.id, name: p.name, found: 0, error: resItem.reason?.message || 'Failed' });
            continue;
          }
          const rows = resItem.value.rows;
          providerBreakdown.push({ id: p.id, name: p.name, found: rows.length });
          for (const r of rows) {
            if (!r?.business_name) continue;
            const normName = String(r.business_name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const phoneKey = String(r.phone_e164 || r.phone || '').replace(/\D+/g, '').slice(-8);
            const cityKey = String(r.city || '').toLowerCase().trim();
            const key = `${normName}|${phoneKey || cityKey}`;
            if (deduped.has(key)) {
              deduped.set(key, mergeLead(deduped.get(key), r));
            } else {
              deduped.set(key, r);
            }
          }
        }
        rawLeads = Array.from(deduped.values()).slice(0, safeLimit);
      } else {
        const provider = getProvider(providerId);
        if (!provider || !provider.supportsSearch) {
          return res.status(404).json({ success: false, error: `Search provider "${providerId}" not found` });
        }
        responseProviderId = provider.id;
        rawLeads = await provider.search({
          city: safeCity,
          niche: safeNiche,
          limit: safeLimit
        });
        providerBreakdown.push({ id: provider.id, name: provider.name, found: rawLeads.length });
      }

      const Lead = require('../models/Lead');
      const Contact = require('../models/Contact');
      const Campaign = require('../models/Campaign');
      const batch = Lead.insertBatch(rawLeads.map(r => ({
        ...r,
        campaign_id: campaignId ? Number(campaignId) : undefined
      })));

      const savedLeads = Array.isArray(batch?.leads) ? batch.leads : [];
      // Persist any directly-tagged emails into contacts table via Contact.upsert
      for (const item of rawLeads) {
        if (!item.email) continue;
        const match = savedLeads.find(
          l => (item.place_id && l.place_id === item.place_id) || l.business_name === item.business_name
        );
        if (match?.id) {
          try {
            Contact.upsert({
              lead_id: match.id,
              email: item.email,
              phone: item.phone || null
            });
            match.email = item.email;
          } catch (e) {
            console.warn(`[SearchDirectory] Contact.upsert failed for lead ${match.id}:`, e.message);
          }
        }
      }

      if (campaignId && savedLeads.length > 0 && typeof Campaign.assignLeads === 'function') {
        try { Campaign.assignLeads(Number(campaignId), savedLeads.map(l => l.id)); } catch {}
      }

      res.json({
        success: true,
        provider: responseProviderId,
        providerBreakdown,
        total: savedLeads.length,
        newCount: batch?.insertedCount ?? batch?.newCount ?? savedLeads.length,
        leads: savedLeads
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  cancelTelemetry(req, res) {
    try {
      const { jobId } = req.params;
      const telemetryService = require('../services/telemetry-service');
      const success = telemetryService.cancelJob(jobId);
      res.json({ success });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
}

module.exports = new SearchController();
