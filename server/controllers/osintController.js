const os = require('os');
const hardwareGovernor = require('../services/hardware-governor');
const osintService = require('../services/osint-service');
const ownerOsintService = require('../services/owner-osint-service');
const socialResolverService = require('../services/social-resolver-service');
const osintTelemetryService = require('./../services/osint-telemetry-service');
const notificationService = require('../services/notification-service');
const Lead = require('../models/Lead');
const db = require('../db/database');

/**
 * OSINT Controller: Handles single-lead and batch OSINT social website verification,
 * contact enrichment, live SSE streaming, and cancellation.
 */
class OsintController {
  /**
   * Run OSINT on a single lead (no website gate!)
   */
  async enrichLead(req, res) {
    try {
      const leadId = req.params.leadId;
      let lead = Lead.findById(leadId);
      if (!lead && req.body?.businessName) {
        lead = db.prepare('SELECT * FROM leads WHERE business_name = ? LIMIT 1').get(String(req.body.businessName).trim());
      }
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const forceRefresh = req.query.force === 'true' || req.body?.force === true;

      // Run deep social verification & contact enrichment
      const result = await osintService.enrichLead(lead, null, { forceRefresh });

      const updatedLead = Lead.findById(lead.id);
      const Contact = require('../models/Contact');
      const contact = Contact.findByLeadId(lead.id);
      res.json({
        success: true,
        lead: updatedLead,
        contact,
        decision: result.decision,
        contacts: result.contacts,
        evidence: result.evidence
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * Run Owner Deep-OSINT (Person Pivot) on a single lead
   */
  async enrichOwner(req, res) {
    try {
      const leadId = req.params.leadId;
      const lead = Lead.findById(leadId);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const manualOwnerName = req.body?.ownerName || req.query.name || null;
      const dossier = await ownerOsintService.enrichOwner(leadId, { manualOwnerName });

      const updatedLead = Lead.findById(leadId);
      res.json({
        success: true,
        lead: updatedLead,
        dossier
      });
    } catch (err) {
      console.error('[enrichOwner Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * Run Social Account Resolution from an email address
   */
  async resolveSocialAccounts(req, res) {
    try {
      const email = req.body?.email || req.query.email;
      if (!email) {
        return res.status(400).json({ success: false, error: 'Target email is required' });
      }

      const leadId = req.body?.leadId ? Number(req.body.leadId) : null;
      const groundTruth = req.body?.groundTruth || {};

      const report = await socialResolverService.resolveSocialAccounts(email, {
        leadId,
        groundTruth
      });

      res.json({
        success: true,
        report
      });
    } catch (err) {
      console.error('[resolveSocialAccounts Error]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * Start a batch OSINT run with live progress tracking and multi-worker hardware concurrency
   */
  async runBatchOsint(req, res) {
    try {
      const { 
        leadIds = [], 
        businessNames = [],
        filter = 'all', 
        category = 'all', 
        tier = null, 
        focusTier = null, 
        batchMode = null, 
        contactChannel = 'all', 
        search = '', 
        limit = 100, 
        retryFailedOnly = false, 
        forceRefresh = false,
        mode = 'full'
      } = req.body || {};
      const runMode = mode === 'fast' ? 'fast' : (mode === 'deep' ? 'deep' : 'full');

      let targets = [];
      const cleanIds = Array.isArray(leadIds)
        ? leadIds.filter(id => id !== null && id !== undefined && id !== '')
        : [];
      if (cleanIds.length > 0) {
        targets = cleanIds.map(id => Lead.findById(id)).filter(Boolean);
      }
      if (targets.length === 0 && Array.isArray(businessNames) && businessNames.length > 0) {
        const cleanNames = businessNames.map(n => String(n || '').trim()).filter(Boolean);
        if (cleanNames.length > 0) {
          const placeholders = cleanNames.map(() => '?').join(', ');
          targets = db.prepare(`SELECT * FROM leads WHERE business_name IN (${placeholders})`).all(...cleanNames);
        }
      }
      if (targets.length === 0 && cleanIds.length === 0 && (!Array.isArray(businessNames) || businessNames.length === 0)) {
        const parsedLimit = (limit === 'all' || !limit || parseInt(limit, 10) >= 5000) ? 50000 : Math.max(1, parseInt(limit, 10) || 50000);
        const finalTier = tier || (focusTier === 'gold' ? 'gold' : null);
        const finalBatchMode = batchMode || (focusTier === 'today' ? 'today' : null);

        targets = Lead.findAll({
          status: filter,
          category,
          tier: finalTier,
          batchMode: finalBatchMode,
          contactChannel,
          search,
          limit: parsedLimit
        });
      }

      if (targets.length === 0) {
        return res.status(400).json({ success: false, error: 'No matching leads found for OSINT run' });
      }

      // Dynamic hardware governor: scales workers to CPU cores and available memory
      const concurrency = hardwareGovernor.getOsintConcurrency();

      const jobId = 'osint_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      osintTelemetryService.initJob(jobId, targets, concurrency);

      // Two-Phase Pipeline:
      // Phase A sweeps all standalone-website leads in parallel (24 distinct domains, pure HTTP, zero search engines).
      // Phase B runs the deep Yahoo/Scrapling/Crawlee worker pool ONLY on no-website leads and Phase A misses.
      (async () => {
        const { fastProbeWebsite, runDomainPool } = require('../services/osint-fast-http');
        const { isSocialOrAggregator } = require('../services/social-domains');
        let emailsFoundCount = 0;

        const processOneLead = async (lead, prefetchedFastProbe = null, timeoutMs = 60000) => {
          try {
            if (osintTelemetryService.isCancelled(jobId)) return;
            let timerId = null;
            const timeoutPromise = new Promise((_, reject) => {
              timerId = setTimeout(() => reject(new Error(`Lead processing timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
            });

            const resultPromise = osintService.enrichLead(lead, (step, message) => {
              if (osintTelemetryService.isCancelled(jobId)) {
                throw new Error('OSINT_CANCELLED');
              }
              osintTelemetryService.updateLeadStep(jobId, lead.id, step, message);
            }, {
              forceRefresh: forceRefresh || retryFailedOnly,
              prefetchedFastProbe,
              isCancelled: () => osintTelemetryService.isCancelled(jobId)
            });
            resultPromise.catch(() => {});

            const result = await Promise.race([resultPromise, timeoutPromise]);
            if (timerId) clearTimeout(timerId);
            if (osintTelemetryService.isCancelled(jobId)) return;

            if (result?.contacts?.primary_email) {
              emailsFoundCount++;
            }

            osintTelemetryService.completeLead(jobId, lead.id, {
              decision: result.decision,
              verifiedWebsite: result.website,
              contacts: result.contacts,
              socialProfiles: result.socialProfiles
            });
          } catch (err) {
            if (osintTelemetryService.isCancelled(jobId) || err.message === 'OSINT_CANCELLED') {
              return;
            }
            osintTelemetryService.completeLead(jobId, lead.id, {
              decision: null,
              error: err.message
            });
          }
        };

        const phaseATargets = [];
        const phaseBTargets = [];
        for (const t of targets) {
          const lead = Lead.findById(t.id);
          if (!lead) continue;
          const site = lead.website && String(lead.website).trim();
          if (runMode !== 'deep' && site && !isSocialOrAggregator(site)) {
            phaseATargets.push(lead);
          } else {
            phaseBTargets.push({ lead, prefetched: null });
          }
        }

        // Phase A: balanced 10-domain concurrent pure-HTTP website fast sweep (avoids choking bandwidth & false timeouts)
        const phaseAConcurrency = Math.min(10, Math.max(4, concurrency));
        await runDomainPool(phaseATargets, async (lead) => {
          if (osintTelemetryService.isCancelled(jobId)) return;
          osintTelemetryService.updateLeadStep(jobId, lead.id, 'enriching_contacts', 'Fast-scanning website (Phase 1)...');
          let fastRes = null;
          let probeTimer = null;
          try {
            const probePromise = fastProbeWebsite(lead.website, { homeTimeoutMs: 9000, pageTimeoutMs: 6000 });
            probePromise.catch(() => {});
            fastRes = await Promise.race([
              probePromise,
              new Promise((_, reject) => {
                probeTimer = setTimeout(() => reject(new Error('Fast probe timed out after 15s')), 15000);
              })
            ]);
          } catch {} finally {
            if (probeTimer) clearTimeout(probeTimer);
          }
          if (fastRes && Array.isArray(fastRes.emails) && fastRes.emails.length > 0) {
            await processOneLead(lead, fastRes, 25000);
          } else if (runMode === 'fast') {
            // Leave DB untouched so Deep Scan can pick these up later
            osintTelemetryService.completeLead(jobId, lead.id, {
              decision: fastRes?.blocked ? 'uncertain' : null,
              verifiedWebsite: lead.website || null,
              contacts: null,
              socialProfiles: fastRes?.socials || null
            });
          } else {
            phaseBTargets.push({ lead, prefetched: fastRes });
          }
        }, phaseAConcurrency);

        if (runMode === 'fast') {
          for (const item of phaseBTargets) {
            if (osintTelemetryService.isCancelled(jobId)) break;
            if (!item?.lead) continue;
            osintTelemetryService.completeLead(jobId, item.lead.id, {
              decision: null,
              verifiedWebsite: item.lead.website || null,
              contacts: null,
              socialProfiles: null
            });
          }
        } else {
          // Phase B: deep fallback worker pool only for misses & no-website leads
          let currentIndex = 0;
          const worker = async () => {
            while (currentIndex < phaseBTargets.length) {
              if (osintTelemetryService.isCancelled(jobId)) break;
              const item = phaseBTargets[currentIndex++];
              if (!item || !item.lead) break;
              osintTelemetryService.updateLeadStep(jobId, item.lead.id, 'finding_profiles', 'Active worker thread assigned (Phase 2)...');
              await processOneLead(item.lead, item.prefetched);
            }
          };

          const workers = Array.from(
            { length: Math.min(concurrency, Math.max(1, phaseBTargets.length)) },
            () => worker()
          );
          await Promise.all(workers);
        }

        // Native Linux Desktop Notification on batch completion
        const completedJob = osintTelemetryService.getJob(jobId);
        if (completedJob && !completedJob.isCancelled) {
          notificationService.sendOsintComplete({
            total: completedJob.total,
            processed: completedJob.processed,
            noWebsiteCount: completedJob.noWebsiteCount,
            hasWebsiteCount: completedJob.hasWebsiteCount,
            emailsFound: emailsFoundCount,
            elapsedSeconds: completedJob.elapsedSeconds
          });
        }
      })();

      res.json({
        success: true,
        jobId,
        mode: runMode,
        total: targets.length,
        concurrency,
        message: `Started ${runMode} OSINT batch on ${targets.length} leads`
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }

  }

  /**
   * Cancel an ongoing batch OSINT job
   */
  async cancelJob(req, res) {
    try {
      const jobId = req.params.jobId;
      const cancelled = osintTelemetryService.cancelJob(jobId);
      res.json({ success: true, cancelled });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * Stream live SSE progress for a job
   */
  async streamProgress(req, res) {
    const jobId = req.params.jobId;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (res.flushHeaders) res.flushHeaders();

    osintTelemetryService.subscribe(jobId, res);
  }

  /**
   * Polling telemetry endpoint for an OSINT job
   */
  async getTelemetry(req, res) {
    const jobId = req.params.jobId;
    const job = osintTelemetryService.getJob(jobId);
    if (!job) return res.status(404).json({ success: false, error: 'Job not found' });
    res.json({ success: true, ...job });
  }

  /**
   * Get currently active or most recent job (survives page refresh)
   */
  async getActiveJob(req, res) {
    const job = osintTelemetryService.getActiveJob();
    const active = !!(job && job.status === 'running' && !job.isCancelled);
    res.json({ success: true, active, jobId: job?.jobId || null, job });
  }

  /**
   * Reset OSINT data, contacts, and verification status for all leads or a specific category
   */
  async resetOsint(req, res) {
    try {
      const { category = 'all' } = req.body || {};
      const result = Lead.resetOsint({ category });
      res.json({
        success: true,
        count: result.count,
        message: category && category !== 'all'
          ? `OSINT data reset for ${result.count} leads in collection "${category}"`
          : `OSINT data completely reset for all ${result.count} leads in database`
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
}

module.exports = new OsintController();
