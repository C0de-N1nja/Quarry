const crawlerService = require('../services/crawler-service');
const Lead = require('../models/Lead');
const notificationService = require('../services/notification-service');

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
      const { keyword, location, limit = 20, jobId, country = null, campaignId, wholeCity = false, resume = false } = req.body;
      if (!keyword || !location) {
        return res.status(400).json({ success: false, error: 'Both keyword (niche) and location (city) are required' });
      }

      const parsedLimit = Math.max(1, Math.min(2000, parseInt(limit, 10) || 20));
      const mapsScraperService = require('../services/maps-scraper-service');
      const result = await mapsScraperService.searchMapsLeads(
        keyword,
        location,
        parsedLimit,
        jobId,
        country,
        { wholeCity: Boolean(wholeCity), resume: Boolean(resume) }
      );
      if (Array.isArray(result.leads) && result.leads.length > 0) {
        const Campaign = require('../models/Campaign');
        const leadIds = result.leads.map(l => l.id).filter(Boolean);
        let assignedCid = null;
        if (campaignId) {
          Campaign.assignLeads(Number(campaignId), leadIds);
          assignedCid = Number(campaignId);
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
      res.json(result);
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
