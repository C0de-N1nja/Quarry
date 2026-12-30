const Lead = require('../models/Lead');
const Contact = require('../models/Contact');
const Outbox = require('../models/Outbox');
const crawlerService = require('../services/crawler-service');
const db = require('../db/database');
const AuditReportGenerator = require('../services/auditReportGenerator');
const eventBus = require('../services/event-bus');

/**
 * Lead Controller: Handles HTTP requests for lead CRM operations.
 */
class LeadController {
  async getLeads(req, res) {
    try {
      let {
        status, search, category, country, tier, batchMode, contactChannel, city,
        ratingFilter, reviewsFilter, noteFilter, auditFilter,
        limit, offset = 0
      } = req.query;
      let parsedLimit;
      if (limit === 'all' || limit === '0' || limit === 0 || !limit) {
        parsedLimit = null;
      } else {
        const n = parseInt(limit, 10);
        parsedLimit = Number.isFinite(n) && n > 0 ? n : null;
      }
      const parsedOffset = parseInt(offset, 10) || 0;

      const leads = Lead.findAll({
        status, search, category, country, tier, batchMode, contactChannel, city,
        ratingFilter, reviewsFilter, noteFilter, auditFilter,
        limit: parsedLimit, offset: parsedOffset
      });
      const total = Lead.count({
        status, search, category, country, tier, batchMode, contactChannel, city,
        ratingFilter, reviewsFilter, noteFilter, auditFilter
      });

      res.json({
        success: true,
        total,
        leads
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getStats(req, res) {
    try {
      const stats = Lead.getPipelineStats();
      res.json({ success: true, stats });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getLeadById(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const contact = Contact.findByLeadId(id);
      const outbox = Outbox.findByLeadId(id);
      const WebsiteAudit = require('../models/WebsiteAudit');
      const audit = WebsiteAudit.findByLeadId(id);

      res.json({
        success: true,
        lead,
        contact,
        outbox,
        audit
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async createLead(req, res) {
    try {
      const { business_name, website, maps_link, phone, address, city, category } = req.body;
      if (!business_name) return res.status(400).json({ success: false, error: 'Business name is required' });

      let cleanWebsite = website ? website.trim() : null;
      if (cleanWebsite && !cleanWebsite.startsWith('http')) {
        cleanWebsite = 'https://' + cleanWebsite;
      }

      const lead = Lead.create({
        business_name,
        website: cleanWebsite,
        maps_link: maps_link || null,
        phone,
        address,
        city,
        category,
        source: 'manual',
        status: 'new'
      });

      res.json({ success: true, lead });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async updateLead(req, res) {
    try {
      const id = req.params.id;
      const updated = Lead.update(id, req.body);
      if (updated) eventBus.broadcast('lead:updated', { lead: updated, source: req.headers['x-quarry-source'] || 'app' });
      res.json({ success: true, lead: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async deleteLead(req, res) {
    try {
      const id = req.params.id;
      Lead.delete(id);
      res.json({ success: true, message: 'Lead deleted successfully' });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async markContacted(req, res) {
    try {
      const id = req.params.id;
      const Setting = require('../models/Setting');
      const settingDays = parseInt(Setting.get('default_follow_up_days', Setting.get('followup_days', 3)), 10) || 3;
      const { days, followUpDate, note, channel, touchStep } = req.body || {};
      const updated = Lead.markContacted(id, {
        days: days !== undefined ? days : settingDays,
        followUpDate,
        note,
        channel,
        touchStep
      });
      if (!updated) return res.status(404).json({ success: false, error: 'Lead not found' });
      eventBus.broadcast('lead:outreach_logged', { lead: updated, channel: channel || 'whatsapp', source: req.headers['x-quarry-source'] || 'app' });
      res.json({ success: true, lead: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async scheduleFollowUp(req, res) {
    try {
      const id = req.params.id;
      const { followUpDate, note } = req.body || {};
      if (!followUpDate) return res.status(400).json({ success: false, error: 'followUpDate is required' });
      const updated = Lead.scheduleFollowUp(id, { followUpDate, note });
      if (!updated) return res.status(404).json({ success: false, error: 'Lead not found' });
      eventBus.broadcast('lead:updated', { lead: updated, action: 'followup_scheduled', source: req.headers['x-quarry-source'] || 'app' });
      res.json({ success: true, lead: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async clearFollowUp(req, res) {
    try {
      const id = req.params.id;
      const updated = Lead.clearFollowUp(id);
      if (!updated) return res.status(404).json({ success: false, error: 'Lead not found' });
      eventBus.broadcast('lead:updated', { lead: updated, action: 'followup_cleared', source: req.headers['x-quarry-source'] || 'app' });
      res.json({ success: true, lead: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getActivities(req, res) {
    try {
      const id = req.params.id;
      const activities = Lead.getActivities(id);
      res.json({ success: true, activities });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getAllActivities(req, res) {
    try {
      const { limit = 100, channel, search } = req.query;
      const activities = Lead.getAllActivities({ limit, channel, search });
      res.json({ success: true, activities });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getOutreachHistory(req, res) {
    try {
      const { days = 30, channel = 'all', campaignId = 'all' } = req.query;
      const history = Lead.getOutreachHistory({ days, channel, campaignId });
      res.json({ success: true, ...history });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async addActivity(req, res) {
    try {
      const id = req.params.id;
      const { type = 'note', channel = 'system', title, details = '' } = req.body || {};
      if (!title) return res.status(400).json({ success: false, error: 'Title is required' });
      const activities = Lead.addActivity(id, { type, channel, title, details });
      const updatedLead = Lead.findById(id);
      if (updatedLead) {
        eventBus.broadcast('lead:updated', { lead: updatedLead, action: 'activity_added', title, source: req.headers['x-quarry-source'] || 'app' });
      }
      res.json({ success: true, activities, lead: updatedLead });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async advanceSequenceStep(req, res) {
    try {
      const id = req.params.id;
      const { step = 1, channel = 'whatsapp', followUpDays = 3, note = null } = req.body || {};
      const updated = Lead.advanceSequenceStep(id, { step, channel, followUpDays, note });
      if (!updated) return res.status(404).json({ success: false, error: 'Lead not found' });
      eventBus.broadcast('lead:outreach_logged', { lead: updated, channel, step, source: req.headers['x-quarry-source'] || 'app' });
      res.json({ success: true, lead: updated, activities: Lead.getActivities(id) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getRankGrid(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });
      const { calculateRankGrid } = require('../services/rankGridService');
      const grid = calculateRankGrid(lead);
      res.json({ success: true, grid });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async updateBatchStage(req, res) {
    try {
      const { ids = [], status } = req.body || {};
      if (!Array.isArray(ids) || ids.length === 0 || !status) {
        return res.status(400).json({ success: false, error: 'ids array and status are required' });
      }
      const result = Lead.updateBatchStage(ids, status);
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async updateBatchInterested(req, res) {
    try {
      const { ids = [], is_interested = true } = req.body || {};
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ success: false, error: 'ids array is required' });
      }
      const result = Lead.updateBatchInterested(ids, Boolean(is_interested));
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getAuditReportHtml(req, res) {
    try {
      const id = req.params.id;
      const data = AuditReportGenerator.getReportData(id);
      if (!data) return res.status(404).send('Lead not found');
      const autoPrint = req.query.print === 'true';
      const html = AuditReportGenerator.renderHtml(data, autoPrint);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch (err) {
      res.status(500).send(`Error generating audit report: ${err.message}`);
    }
  }

  async downloadAuditReportPdf(req, res) {
    try {
      const id = req.params.id;
      const { buffer, filename } = AuditReportGenerator.generatePdf(id);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', buffer.length);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async resolveWebsite(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      // Comprehensive resolver for leads with or without a website
      const result = await crawlerService.resolvePresenceForLead(lead);
      return res.json({
        success: true,
        website: result.website,
        socials: result.socials,
        website_status: result.website_status,
        has_no_website: result.has_no_website,
        lead: result.lead,
        message: result.message
      });
    } catch (err) {
      console.error('[leadController] resolveWebsite error:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async autoResolveAll(req, res) {
    try {
      const targetLeads = db.prepare(`
        SELECT id, business_name, phone, address, city, country, website, social_profiles 
        FROM leads 
        WHERE (website IS NULL OR website = '' OR has_no_website = 1)
           OR (facebook_url IS NULL AND instagram_url IS NULL)
        ORDER BY id DESC
        LIMIT 10
      `).all();

      let resolvedCount = 0;
      for (const lead of targetLeads) {
        try {
          const resObj = await crawlerService.resolvePresenceForLead(lead);
          if (resObj && (resObj.website || Object.keys(resObj.socials || {}).length > 0)) {
            resolvedCount++;
          }
        } catch (e) {
          console.warn(`[leadController] autoResolve error for lead ${lead.id}:`, e.message);
        }
      }
      res.json({ success: true, attempted: targetLeads.length, resolved: resolvedCount });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async purgeAll(req, res) {
    try {
      Lead.purgeAll();
      res.json({
        success: true,
        message: 'All leads and pipeline artifacts have been completely purged from the database.'
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async updateStage(req, res) {
    try {
      const id = req.params.id;
      const { status, deal_value } = req.body;
      const updated = Lead.updateStage(id, status, deal_value);
      if (updated) {
        eventBus.broadcast(updated.status === 'replied' ? 'lead:replied' : 'lead:updated', {
          lead: updated,
          action: 'stage_changed',
          status: updated.status,
          source: req.headers['x-quarry-source'] || 'app'
        });
      }
      res.json({ success: true, lead: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async scanPhone(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });
      if (!lead.phone) return res.status(400).json({ success: false, error: 'Lead has no phone number to scan' });

      const phoneService = require('../services/phone-service');
      const intel = await phoneService.scanPhoneNumber(lead.phone, id);
      const updatedLead = Lead.findById(id);

      res.json({
        success: true,
        intel,
        lead: updatedLead
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async scanHolehe(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const Contact = require('../models/Contact');
      const contact = Contact.findByLeadId(id);
      const targetEmail = contact?.email || lead.email;
      if (!targetEmail) return res.status(400).json({ success: false, error: 'No email found for this lead to scan with Holehe' });

      const osintService = require('../services/osint-service');
      const accounts = await osintService.checkHolehe(targetEmail);

      if (contact) {
        Contact.upsert({
          lead_id: Number(id),
          email: contact.email,
          contact_name: contact.contact_name,
          contact_title: contact.contact_title,
          phone: contact.phone,
          holehe_results: accounts
        });
      }

      const updatedLead = Lead.findById(id);
      const updatedContact = Contact.findByLeadId(id);

      res.json({
        success: true,
        email: targetEmail,
        accounts,
        contact: updatedContact,
        lead: updatedLead
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async verifyWhatsApp(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const Contact = require('../models/Contact');
      const contact = Contact.findByLeadId(id);
      const targetPhone = contact?.phone || lead.phone;
      if (!targetPhone) return res.status(400).json({ success: false, error: 'No phone number available to verify on WhatsApp' });

      const whatsappService = require('../services/whatsapp-service');
      const intel = await whatsappService.verifyWhatsApp(targetPhone, id, { country: lead.country || 'US' });
      const updatedLead = Lead.findById(id);
      const updatedContact = Contact.findByLeadId(id);

      res.json({
        success: true,
        whatsapp: intel,
        lead: updatedLead,
        contact: updatedContact
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async scanBlackbird(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const Contact = require('../models/Contact');
      const contact = Contact.findByLeadId(id);

      let candidateHandle = req.body?.handle;
      if (!candidateHandle) {
        if (contact?.email && contact.email.includes('@')) {
          candidateHandle = contact.email.split('@')[0];
        } else if (lead.email && lead.email.includes('@')) {
          candidateHandle = lead.email.split('@')[0];
        } else if (contact?.contact_name) {
          candidateHandle = contact.contact_name.toLowerCase().replace(/[^a-z0-9]/g, '');
        }
      }

      if (!candidateHandle) {
        return res.status(400).json({ success: false, error: 'No username handle or email local-part available to scan with Blackbird' });
      }

      const blackbirdService = require('../services/blackbird-service');
      const intel = await blackbirdService.scanHandle(candidateHandle, id, {
        category: req.query.category || req.body?.category || null,
        timeout: 4
      });

      const updatedLead = Lead.findById(id);
      const updatedContact = Contact.findByLeadId(id);

      res.json({
        success: true,
        blackbird: intel,
        lead: updatedLead,
        contact: updatedContact
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async scanHarvester(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const domainInput = req.body?.domain || lead.website;
      if (!domainInput) {
        return res.status(400).json({ success: false, error: 'Lead has no custom website domain for theHarvester recon' });
      }

      const harvesterService = require('../services/harvester-service');
      const result = await harvesterService.scanDomain(domainInput, id, {
        sources: req.body?.sources || 'crtsh,certspotter,hackertarget',
        limit: 50,
        timeoutMs: 25000
      });

      if (!result.success) {
        return res.status(400).json(result);
      }

      const updatedLead = Lead.findById(id);
      const Contact = require('../models/Contact');
      const updatedContact = Contact.findByLeadId(id);

      res.json({
        success: true,
        harvester: result,
        lead: updatedLead,
        contact: updatedContact
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async verifyEmail(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const Contact = require('../models/Contact');
      const contact = Contact.findByLeadId(id);

      const targetEmail = req.body?.email || contact?.email || lead.email;
      if (!targetEmail) {
        return res.status(400).json({ success: false, error: 'Lead has no email address to verify deliverability' });
      }

      const emailVerifierService = require('../services/email-verifier-service');
      const result = await emailVerifierService.verifyEmail(targetEmail, id, {
        timeoutMs: 8000
      });

      const updatedLead = Lead.findById(id);
      const updatedContact = Contact.findByLeadId(id);

      res.json({
        success: true,
        emailVerification: result,
        lead: updatedLead,
        contact: updatedContact
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async auditWebsite(req, res) {
    try {
      const id = req.params.id;
      const lead = Lead.findById(id);
      if (!lead) return res.status(404).json({ success: false, error: 'Lead not found' });

      const targetUrl = req.body?.url || lead.website;
      if (!targetUrl) {
        return res.status(400).json({ success: false, error: 'Lead does not have an active website to audit' });
      }

      const websiteAuditService = require('../services/website-audit-service');
      const useLighthouse = req.body?.useLighthouse === true;
      const audit = await websiteAuditService.auditWebsite(targetUrl, id, { useLighthouse });
      const updatedLead = Lead.findById(id);

      res.json({
        success: true,
        audit,
        lead: updatedLead
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async auditBulk(req, res) {
    try {
      const rawIds = Array.isArray(req.body?.leadIds) ? req.body.leadIds : [];
      const leadIds = Array.from(new Set(rawIds.map(id => Number(id)).filter(id => Number.isFinite(id) && id > 0)));
      if (leadIds.length === 0) {
        return res.status(400).json({ success: false, error: 'leadIds array is required' });
      }

      const force = Boolean(req.body?.force);
      const hardwareGovernor = require('../services/hardware-governor');
      const concurrency = Math.max(1, Math.min(24, Number(req.body?.concurrency) || hardwareGovernor.getAuditConcurrency()));
      const websiteAuditService = require('../services/website-audit-service');

      let auditedCount = 0;
      let weakCount = 0;
      let healthyCount = 0;
      let skippedNoWebsite = 0;
      let alreadyAudited = 0;
      let failedCount = 0;
      const results = [];

      const isWeakFromLead = (l) => {
        if (l.audit_overall_score !== null && l.audit_overall_score !== undefined && Number(l.audit_overall_score) < 70) return true;
        return [l.sig_no_ssl, l.sig_not_mobile, l.sig_outdated, l.sig_ad_leaking, l.sig_diy_builder, l.sig_no_form]
          .filter(v => v === 'problem').length >= 2;
      };
      const isWeakFromSignals = (score, sigs = {}) => {
        if (Number.isFinite(score) && score < 70) return true;
        return ['no_secure_connection', 'not_mobile_friendly', 'outdated_site', 'ad_spend_leaking', 'built_with_diy_builder', 'no_contact_form']
          .filter(k => sigs[k]?.status === 'problem').length >= 2;
      };

      const queue = [];
      for (const id of leadIds) {
        const lead = Lead.findById(id);
        if (!lead) continue;
        const hasNoWeb = lead.has_no_website === 1 || lead.has_no_website === true || !lead.website || !String(lead.website).trim();
        if (hasNoWeb) {
          skippedNoWebsite++;
          continue;
        }
        if (!force && lead.audit_overall_score !== null && lead.audit_overall_score !== undefined) {
          alreadyAudited++;
          const isWeak = isWeakFromLead(lead);
          if (isWeak) weakCount++;
          else healthyCount++;
          results.push({
            leadId: id,
            businessName: lead.business_name,
            website: lead.website,
            overallScore: Number(lead.audit_overall_score),
            problemsCount: Number(lead.audit_problems_count || 0),
            isWeak,
            cached: true
          });
          continue;
        }
        queue.push(lead);
      }

      let cursor = 0;
      const worker = async () => {
        while (cursor < queue.length) {
          const lead = queue[cursor++];
          try {
            const auditPromise = websiteAuditService.auditWebsite(lead.website, lead.id, {
              fast: true,
              timeoutMs: 5000
            });
            auditPromise.catch(() => {});
            let auditTimer = null;
            const audit = await Promise.race([
              auditPromise,
              new Promise((_, reject) => {
                auditTimer = setTimeout(() => reject(new Error('Audit timed out after 10s')), 10000);
              })
            ]).finally(() => {
              if (auditTimer) clearTimeout(auditTimer);
            });
            auditedCount++;
            const overallScore = Number(audit?.overall_score ?? 0);
            const problemsCount = Number(audit?.audit_data?.problems_count ?? 0);
            const isWeak = isWeakFromSignals(overallScore, audit?.audit_data?.signals);
            if (isWeak) weakCount++;
            else healthyCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              website: lead.website,
              overallScore,
              problemsCount,
              isWeak,
              cached: false
            });
          } catch (err) {
            failedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              website: lead.website,
              error: err.message
            });
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, queue.length)) }, () => worker()));

      res.json({
        success: true,
        total: leadIds.length,
        auditedCount,
        alreadyAudited,
        weakCount,
        healthyCount,
        skippedNoWebsite,
        failedCount,
        results
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getWebsiteAudit(req, res) {
    try {
      const id = req.params.id;
      const WebsiteAudit = require('../models/WebsiteAudit');
      const audit = WebsiteAudit.findByLeadId(id);
      res.json({
        success: true,
        audit
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async searchFast(req, res) {
    try {
      const q = String(req.query.q || '').trim();
      const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 25));
      if (!q) {
        return res.json({ success: true, count: 0, leads: [] });
      }
      const leads = Lead.searchFts(q, limit);
      res.json({ success: true, count: leads.length, leads });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async lookupLeads(req, res) {
    try {
      const q = String(req.query.q || '').trim();
      const limit = Math.max(1, Math.min(25, parseInt(req.query.limit, 10) || 10));
      if (!q) {
        return res.json({ success: true, leads: [] });
      }
      const leads = Lead.lookup(q, limit);
      res.json({ success: true, count: leads.length, leads });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async lookupBatch(req, res) {
    try {
      const rawQueries = Array.isArray(req.body?.queries) ? req.body.queries : [];
      const unique = Array.from(new Set(
        rawQueries.map(q => String(q || '').trim()).filter(q => q.length >= 2)
      )).slice(0, 60);

      const matches = {};
      for (const q of unique) {
        const found = Lead.lookup(q, 1);
        matches[q] = found.length > 0 ? found[0] : null;
      }
      res.json({ success: true, count: unique.length, matches });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async getWhatsAppQueue(req, res) {
    try {
      const queue = Lead.getWhatsAppQueue();
      res.json({ success: true, ...queue });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async syncWhatsAppEvent(req, res) {
    try {
      const id = req.params.id;
      const { direction = 'outgoing', text = '', replyType = 'human', fromMe = false, followUpDays = 3, autoMarkReplied = true, chatAlias = '' } = req.body || {};
      const result = Lead.recordWhatsAppSyncEvent(id, { direction, text, replyType, fromMe, followUpDays, autoMarkReplied, chatAlias });
      if (!result) return res.status(404).json({ success: false, error: 'Lead not found' });

      if (!result.deduplicated && result.lead) {
        const effectiveType = result.replyType || replyType;
        const evt = direction === 'incoming' && effectiveType === 'human'
          ? 'lead:replied'
          : (direction === 'outgoing' ? 'lead:outreach_logged' : 'lead:updated');
        eventBus.broadcast(evt, {
          lead: result.lead,
          direction,
          replyType: effectiveType,
          source: 'whatsapp_extension'
        });
      }

      res.json({ success: true, ...result });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  async bindWhatsAppAlias(req, res) {
    try {
      const id = req.params.id;
      const { alias } = req.body || {};
      if (!alias || !String(alias).trim()) {
        return res.status(400).json({ success: false, error: 'alias is required' });
      }
      const updated = Lead.bindWhatsAppAlias(id, alias);
      if (!updated) return res.status(404).json({ success: false, error: 'Lead not found' });
      eventBus.broadcast('lead:updated', { lead: updated, action: 'alias_bound', source: 'whatsapp_extension' });
      res.json({ success: true, lead: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
}

module.exports = new LeadController();
