'use strict';

const axios = require('axios');
const db = require('../db/database');
const Setting = require('../models/Setting');
const Lead = require('../models/Lead');
const bulkEmailService = require('./bulk-email-service');
const websiteAuditService = require('./website-audit-service');
const osintService = require('./osint-service');
const { fastProbeWebsite } = require('./osint-fast-http');
const templateRegistry = require('./template-registry-service');
const previewLinkService = require('./preview-link-service');
const notionService = require('./notion-service');
const imapReplySync = require('./imap-reply-sync');
const telemetryService = require('./telemetry-service');
const osintTelemetryService = require('./osint-telemetry-service');

const TICK_MS = 15 * 60 * 1000; // Every 15 minutes

const DEFAULTS = {
  enabled: false,
  autoFollowUps: true,
  autoNewOutreach: false,
  autoEnrich: true,
  autoGenerateLinks: true,
  strictVerified: true,
  dailyFollowUpCap: 100,
  dailyNewCap: 50,
  enrichBatchSize: 20,
  digestEnabled: true,
  digestHour: 9,
  digestEmail: '',
  telegramBotToken: '',
  telegramChatId: '',
  mobileUrl: ''
};

function parseBool(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  return String(v) === '1' || String(v).toLowerCase() === 'true';
}

function readJsonSetting(key, fallback) {
  try {
    const raw = Setting.get(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function withTimeout(promise, ms, label = 'operation') {
  let timer = null;
  const p = Promise.resolve(promise);
  p.catch(() => {});
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function getLocalHourForTimezone(tz) {
  try {
    const h = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: tz || 'UTC'
    }).format(new Date());
    const n = parseInt(h, 10);
    return Number.isFinite(n) ? (n === 24 ? 0 : n) : null;
  } catch {
    return null;
  }
}

function isWithinBusinessHours(tz, startHour = 9, endHour = 17) {
  const hour = getLocalHourForTimezone(tz);
  if (hour === null) return true; // If unknown timezone, allow rather than starving
  return hour >= startHour && hour <= endHour;
}

function isSuppressedTagString(rawTags) {
  const tags = String(rawTags || '').toLowerCase().split(',').map(t => t.trim()).filter(Boolean);
  return tags.some(t => t === 'off_niche' || t === 'email_bounced' || t === 'do_not_contact' || t === 'not_interested');
}

function computeRemainingDailyCap(cap, sentToday) {
  return Math.max(0, Math.max(0, Number(cap) || 0) - Math.max(0, Number(sentToday) || 0));
}

class AutopilotService {
  constructor() {
    this.timer = null;
    this.running = false;
    this.lastRun = null;
  }

  getConfig() {
    return {
      enabled: parseBool(Setting.get('autopilot_enabled'), DEFAULTS.enabled),
      autoFollowUps: parseBool(Setting.get('autopilot_followups'), DEFAULTS.autoFollowUps),
      autoNewOutreach: parseBool(Setting.get('autopilot_new_outreach'), DEFAULTS.autoNewOutreach),
      autoEnrich: parseBool(Setting.get('autopilot_enrich'), DEFAULTS.autoEnrich),
      autoGenerateLinks: parseBool(Setting.get('autopilot_auto_links'), DEFAULTS.autoGenerateLinks),
      strictVerified: parseBool(Setting.get('autopilot_strict_verified'), DEFAULTS.strictVerified),
      dailyFollowUpCap: Math.max(0, Math.min(1000, parseInt(Setting.get('autopilot_daily_cap') ?? DEFAULTS.dailyFollowUpCap, 10) || DEFAULTS.dailyFollowUpCap)),
      dailyNewCap: Math.max(0, Math.min(1000, parseInt(Setting.get('autopilot_daily_new_cap') ?? DEFAULTS.dailyNewCap, 10) || DEFAULTS.dailyNewCap)),
      enrichBatchSize: Math.max(1, Math.min(100, parseInt(Setting.get('autopilot_enrich_batch') || DEFAULTS.enrichBatchSize, 10) || DEFAULTS.enrichBatchSize)),
      digestEnabled: parseBool(Setting.get('autopilot_digest_enabled'), DEFAULTS.digestEnabled),
      digestHour: Math.max(0, Math.min(23, parseInt(Setting.get('autopilot_digest_hour') ?? DEFAULTS.digestHour, 10) || DEFAULTS.digestHour)),
      digestEmail: String(Setting.get('autopilot_digest_email') || ''),
      telegramBotToken: String(Setting.get('autopilot_telegram_token') || ''),
      telegramChatId: String(Setting.get('autopilot_telegram_chat_id') || ''),
      mobileUrl: String(Setting.get('autopilot_mobile_url') || '')
    };
  }

  saveConfig(patch = {}) {
    const map = {
      enabled: 'autopilot_enabled',
      autoFollowUps: 'autopilot_followups',
      autoNewOutreach: 'autopilot_new_outreach',
      autoEnrich: 'autopilot_enrich',
      autoGenerateLinks: 'autopilot_auto_links',
      strictVerified: 'autopilot_strict_verified',
      dailyFollowUpCap: 'autopilot_daily_cap',
      dailyNewCap: 'autopilot_daily_new_cap',
      enrichBatchSize: 'autopilot_enrich_batch',
      digestEnabled: 'autopilot_digest_enabled',
      digestHour: 'autopilot_digest_hour',
      digestEmail: 'autopilot_digest_email',
      telegramBotToken: 'autopilot_telegram_token',
      telegramChatId: 'autopilot_telegram_chat_id',
      mobileUrl: 'autopilot_mobile_url'
    };
    for (const [k, dbKey] of Object.entries(map)) {
      if (patch[k] === undefined) continue;
      const val = typeof patch[k] === 'boolean' ? (patch[k] ? '1' : '0') : String(patch[k] ?? '').trim();
      Setting.set(dbKey, val);
    }
    if (Array.isArray(patch.queue)) {
      this.saveQueue(patch.queue);
    }
    return this.getConfig();
  }

  getQueue() {
    const list = readJsonSetting('autopilot_queue', []);
    return Array.isArray(list) ? list : [];
  }

  saveQueue(items = []) {
    const clean = (Array.isArray(items) ? items : [])
      .map((it, idx) => ({
        id: String(it.id || `ap_${Date.now()}_${idx}`),
        country: String(it.country || '').trim(),
        city: String(it.city || '').trim(),
        niche: String(it.niche || '').trim(),
        status: ['queued', 'scraping', 'finding_emails', 'auditing', 'sending', 'done', 'paused', 'error'].includes(it.status) ? it.status : 'queued',
        campaignId: it.campaignId ? Number(it.campaignId) : null,
        scrapedCount: Number(it.scrapedCount) || 0,
        emailsFound: Number(it.emailsFound) || 0,
        auditedCount: Number(it.auditedCount) || 0,
        sentCount: Number(it.sentCount) || 0,
        lastError: it.lastError ? String(it.lastError) : null,
        updatedAt: it.updatedAt || new Date().toISOString()
      }))
      .filter(it => it.city && it.niche);
    Setting.set('autopilot_queue', JSON.stringify(clean));
    return clean;
  }

  getRunHistory() {
    const list = readJsonSetting('autopilot_run_history', []);
    return Array.isArray(list) ? list.slice(0, 10) : [];
  }

  pushRunHistory(summary) {
    const prev = this.getRunHistory();
    const next = [summary, ...prev].slice(0, 10);
    Setting.set('autopilot_run_history', JSON.stringify(next));
    return next;
  }

  getSentTodayCounts() {
    const today = new Date().toISOString().slice(0, 10);
    const followUpsSentToday = db.prepare(`
      SELECT COUNT(*) as c FROM outbox
      WHERE status = 'sent' AND template_angle LIKE 'followup_%' AND date(sent_at) = ?
    `).get(today)?.c || 0;
    const newSentToday = db.prepare(`
      SELECT COUNT(*) as c FROM outbox
      WHERE status = 'sent' AND template_angle LIKE 'initial_%' AND date(sent_at) = ?
    `).get(today)?.c || 0;
    return { followUpsSentToday, newSentToday };
  }

  getStatus() {
    const lastRunRaw = Setting.get('autopilot_last_run');
    let persistedLast = this.lastRun;
    if (!persistedLast && lastRunRaw) {
      try { persistedLast = JSON.parse(lastRunRaw); } catch {}
    }
    return {
      config: this.getConfig(),
      queue: this.getQueue(),
      runHistory: this.getRunHistory(),
      sentToday: this.getSentTodayCounts(),
      running: this.running,
      lastRun: persistedLast
    };
  }

  isIdle() {
    try {
      const mapsJobs = telemetryService.getActiveJobs ? telemetryService.getActiveJobs() : [];
      if (Array.isArray(mapsJobs) && mapsJobs.length > 0) return false;
      const osintActive = osintTelemetryService.getActiveJob ? osintTelemetryService.getActiveJob() : null;
      if (osintActive) return false;
    } catch {}
    return true;
  }

  getDueEmailFollowUps(limit = 50) {
    const now = new Date();
    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const rows = db.prepare(`
      SELECT l.*, c.email AS email
      FROM leads l
      JOIN contacts c ON c.lead_id = l.id
      WHERE c.email IS NOT NULL AND TRIM(c.email) != ''
        AND COALESCE(l.opted_out, 0) = 0
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%off_niche%'
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%email_bounced%'
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%do_not_contact%'
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%not_interested%'
        AND l.status NOT IN ('replied', 'negotiating', 'won', 'lost', 'archived', 'do_not_contact', 'bounced')
        AND l.follow_up_at IS NOT NULL
        AND substr(l.follow_up_at, 1, 10) <= ?
        AND COALESCE(l.sequence_step, 1) < 3
      ORDER BY COALESCE(l.preview_opens, 0) DESC, l.follow_up_at ASC
      LIMIT ?
    `).all(todayLocal, Math.max(1, limit * 3));

    return rows.filter(r => !isSuppressedTagString(r.tags) && isWithinBusinessHours(r.timezone, 9, 17)).slice(0, limit);
  }

  // Picks ALL unsent leads that have a valid email (weak, healthy, OR no-website).
  getNewEmailedLeads(limit = 50, campaignId = null) {
    const params = [];
    let campFilter = '';
    if (campaignId) {
      campFilter = 'AND l.campaign_id = ?';
      params.push(Number(campaignId));
    }
    params.push(Math.max(1, limit * 3));

    const rows = db.prepare(`
      SELECT l.*, c.email AS email
      FROM leads l
      JOIN contacts c ON c.lead_id = l.id
      WHERE c.email IS NOT NULL AND TRIM(c.email) != ''
        AND COALESCE(l.opted_out, 0) = 0
        AND l.contacted_at IS NULL
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%off_niche%'
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%email_bounced%'
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%do_not_contact%'
        AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%not_interested%'
        AND l.status NOT IN ('messaged', 'replied', 'negotiating', 'won', 'lost', 'archived', 'do_not_contact', 'bounced')
        ${campFilter}
      ORDER BY l.id DESC
      LIMIT ?
    `).all(...params);

    return rows.filter(r => !isSuppressedTagString(r.tags) && isWithinBusinessHours(r.timezone, 9, 17)).slice(0, limit);
  }

  async ensurePreviewLinks(leads = [], { dryRun = false } = {}) {
    let generated = 0;
    const ready = [];
    for (const lead of leads) {
      if (lead.preview_url) {
        ready.push(lead);
        continue;
      }
      const matched = templateRegistry.matchTemplateForLead(lead);
      if (!matched.matched) {
        ready.push(lead);
        continue;
      }
      if (dryRun) {
        generated++;
        ready.push(lead);
        continue;
      }
      try {
        const preview = previewLinkService.buildPreviewLink(lead, {
          baseUrl: matched.liveUrl,
          includeBusinessSlug: matched.niche !== 'default'
        });
        notionService.mirrorToSqlite(lead.id, {
          businessId: preview.businessId,
          notionPageId: lead.notion_page_id || null,
          notionPageUrl: lead.notion_page_url || null,
          previewUrl: preview.url
        });
        if (notionService.resolveToken()) {
          notionService.pushLead(lead, { previewBaseUrl: matched.liveUrl }).catch(() => {});
        }
        generated++;
        ready.push({ ...lead, preview_url: preview.url, business_id: preview.businessId });
      } catch {
        ready.push(lead);
      }
    }
    return { generated, leads: ready };
  }

  async sendDigest({ force = false } = {}) {
    const cfg = this.getConfig();
    if (!force && !cfg.digestEnabled) return { skipped: true, reason: 'disabled' };

    const todayKey = new Date().toISOString().slice(0, 10);
    if (!force) {
      const lastDate = Setting.get('autopilot_last_digest_date');
      if (lastDate === todayKey) return { skipped: true, reason: 'already_sent_today' };
      if (new Date().getHours() < cfg.digestHour) return { skipped: true, reason: 'before_digest_hour' };
    }

    const hist = Lead.getOutreachHistory({ days: 1 });
    const sentToday = hist?.summary?.todayTotal ?? 0;
    const repliedCount = db.prepare("SELECT COUNT(*) as c FROM leads WHERE status IN ('replied','negotiating')").get()?.c || 0;
    const hotOpens = db.prepare("SELECT COUNT(*) as c FROM leads WHERE COALESCE(preview_opens,0) >= 2 AND status NOT IN ('won','lost','archived')").get()?.c || 0;
    const dueNow = this.getDueEmailFollowUps(500).length;
    const providerSnap = bulkEmailService.getProviders();
    const urlLine = cfg.mobileUrl ? `\nOpen Quarry: ${cfg.mobileUrl}` : '';

    const text = [
      `Quarry Daily Summary (${todayKey})`,
      `- Sent today: ${sentToday}`,
      `- Replies waiting: ${repliedCount}`,
      `- Hot preview opens (2+): ${hotOpens}`,
      `- Email follow-ups due now: ${dueNow}`,
      `- Remaining daily email quota: ${providerSnap?.combined?.remaining ?? 0} / ${providerSnap?.combined?.limit ?? 0}`,
      urlLine
    ].filter(Boolean).join('\n');

    const sentVia = [];
    if (cfg.telegramBotToken && cfg.telegramChatId) {
      try {
        await axios.post(
          `https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`,
          { chat_id: cfg.telegramChatId, text },
          { timeout: 8000 }
        );
        sentVia.push('telegram');
      } catch (err) {
        console.warn('[Autopilot] Telegram digest failed:', err.message);
      }
    }

    if (cfg.digestEmail && cfg.digestEmail.includes('@')) {
      try {
        const providers = providerSnap?.providers?.filter(p => p.configured && p.remaining > 0) || [];
        if (providers.length > 0) {
          const sender = bulkEmailService.createTransporterForProvider(providers[0].id);
          await sender.transporter.sendMail({
            from: sender.from,
            to: cfg.digestEmail,
            subject: `Quarry Daily Summary: ${repliedCount} replies, ${sentToday} sent`,
            text
          });
          if (sender.transporter.close) sender.transporter.close();
          sentVia.push('email');
        }
      } catch (err) {
        console.warn('[Autopilot] Email digest failed:', err.message);
      }
    }

    if (sentVia.length > 0) {
      Setting.set('autopilot_last_digest_date', todayKey);
    }
    return { sentVia, text };
  }

  // Runs the next queued city/niche through Stages 1 -> 2 -> 3 (audit emailed ONLY) -> mark ready for Stage 4 sending
  async advanceQueue({ cfg, dryRun = false, summary }) {
    const queue = this.getQueue();
    const item = queue.find(q => !['done', 'paused'].includes(q.status));
    if (!item) return null;

    if (dryRun) {
      summary.notes.push(`Next queued target: ${item.niche} in ${item.city}${item.country ? `, ${item.country}` : ''} (stage: ${item.status})`);
      return item;
    }

    const saveItem = (patch) => {
      Object.assign(item, patch, { updatedAt: new Date().toISOString() });
      this.saveQueue(queue);
    };

    try {
      const location = item.country ? `${item.city}, ${item.country}` : item.city;

      // Stage 1: Scrape city on Google Maps
      if (item.status === 'queued' || item.status === 'error') {
        if (!this.isIdle()) {
          summary.notes.push('Skipped queue scrape while manual scan/OSINT is active');
          return item;
        }
        saveItem({ status: 'scraping', lastError: null });
        const mapsScraperService = require('./maps-scraper-service');
        const scrapeRes = await mapsScraperService.scrapeGoogleMaps(item.niche, location, 100000, null, item.country || null, {
          wholeCity: true,
          fastMode: true,
          extractEmails: false,
          campaignId: item.campaignId || null
        });
        saveItem({
          status: 'finding_emails',
          campaignId: scrapeRes?.campaignId || item.campaignId || null,
          scrapedCount: Number(scrapeRes?.found) || item.scrapedCount
        });
      }

      // Stage 2: Fast Find Emails (Phase 1) across ALL scraped leads in this campaign/city
      if (item.status === 'finding_emails') {
        const candidates = db.prepare(`
          SELECT l.*
          FROM leads l
          LEFT JOIN contacts c ON c.lead_id = l.id
          WHERE (c.email IS NULL OR TRIM(c.email) = '')
            AND l.website IS NOT NULL AND TRIM(l.website) != ''
            AND COALESCE(l.has_no_website, 0) = 0
            AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%off_niche%'
            ${item.campaignId ? 'AND l.campaign_id = ?' : 'AND LOWER(COALESCE(l.city, "")) LIKE ?'}
          LIMIT ?
        `).all(item.campaignId ? Number(item.campaignId) : `%${item.city.toLowerCase()}%`, Math.max(1, cfg.enrichBatchSize));

        let foundNow = 0;
        for (const lead of candidates) {
          if (!this.isIdle()) break;
          try {
            const fastRes = await withTimeout(
              fastProbeWebsite(lead.website, { homeTimeoutMs: 9000, pageTimeoutMs: 6000 }),
              15000,
              'fastProbe'
            );
            if (fastRes && Array.isArray(fastRes.emails) && fastRes.emails.length > 0) {
              await withTimeout(osintService.enrichLead(lead, () => {}, { prefetchedFastProbe: fastRes }), 25000, 'enrichLead');
              foundNow++;
              summary.enriched++;
            }
          } catch {}
        }
        saveItem({
          emailsFound: item.emailsFound + foundNow,
          status: candidates.length < cfg.enrichBatchSize ? 'auditing' : 'finding_emails'
        });
      }

      // Stage 3: Audit websites ONLY for leads that have a valid email
      if (item.status === 'auditing') {
        const emailedUnaudited = db.prepare(`
          SELECT l.*
          FROM leads l
          JOIN contacts c ON c.lead_id = l.id
          WHERE c.email IS NOT NULL AND TRIM(c.email) != ''
            AND l.website IS NOT NULL AND TRIM(l.website) != ''
            AND COALESCE(l.has_no_website, 0) = 0
            AND (l.audit_status IS NULL OR l.audit_status = '')
            AND LOWER(COALESCE(l.tags, '')) NOT LIKE '%off_niche%'
            ${item.campaignId ? 'AND l.campaign_id = ?' : 'AND LOWER(COALESCE(l.city, "")) LIKE ?'}
          LIMIT ?
        `).all(item.campaignId ? Number(item.campaignId) : `%${item.city.toLowerCase()}%`, Math.max(1, cfg.enrichBatchSize));

        let auditedNow = 0;
        for (const lead of emailedUnaudited) {
          if (!this.isIdle()) break;
          try {
            await withTimeout(websiteAuditService.auditLeadWebsite(lead), 10000, 'auditLeadWebsite');
            auditedNow++;
            summary.audited++;
          } catch {}
        }
        saveItem({
          auditedCount: item.auditedCount + auditedNow,
          status: emailedUnaudited.length < cfg.enrichBatchSize ? 'sending' : 'auditing'
        });
      }

      // Stage 4: Check if any unsent emailed leads remain in this queue item
      if (item.status === 'sending') {
        const remainingUnsent = this.getNewEmailedLeads(1, item.campaignId || null);
        if (remainingUnsent.length === 0) {
          saveItem({ status: 'done' });
        }
      }
    } catch (err) {
      saveItem({ status: 'error', lastError: err.message });
      summary.notes.push(`Queue error (${item.city}): ${err.message}`);
    }

    return item;
  }

  async runTick({ manual = false, dryRun = false } = {}) {
    if (this.running) return { skipped: true, reason: 'already_running' };
    const cfg = this.getConfig();
    if (!manual && !dryRun && !cfg.enabled) return { skipped: true, reason: 'disabled' };

    this.running = true;
    const summary = {
      at: new Date().toISOString(),
      manual,
      dryRun,
      repliesSynced: 0,
      opensUpdated: 0,
      linksGenerated: 0,
      followUpsSent: 0,
      newSent: 0,
      followUpsFailed: 0,
      plannedFollowUps: 0,
      plannedNew: 0,
      audited: 0,
      enriched: 0,
      digest: null,
      notes: []
    };

    try {
      // 1. Pre-flight sync (replies + bounces + preview opens) with 20s hard guards
      if (!dryRun) {
        try {
          const imapCfg = imapReplySync.getImapConfig({ includeSecret: false });
          if (imapCfg.configured && imapCfg.enabled) {
            const repRes = await withTimeout(imapReplySync.syncInboxReplies({ daysBack: 3, maxMessages: 30 }), 20000, 'IMAP sync');
            if (repRes?.ok) summary.repliesSynced = repRes.matched || 0;
          }
        } catch (err) {
          summary.notes.push(`IMAP sync skipped: ${err.message}`);
        }
        try {
          await withTimeout(bulkEmailService.syncAllBounces(), 20000, 'Bounce sync');
        } catch {}
        try {
          if (notionService.resolveToken()) {
            const opRes = await withTimeout(notionService.syncPreviewOpens(), 20000, 'Open sync');
            if (opRes?.synced) summary.opensUpdated = opRes.updatedCount || 0;
          }
        } catch {}
      }

      // 2. Advance target queue (Stage 1 scrape -> Stage 2 fast emails -> Stage 3 audit emailed ONLY)
      const activeQueueItem = cfg.autoEnrich ? await this.advanceQueue({ cfg, dryRun, summary }) : null;

      // 3. True daily cap subtraction (fixes per-tick cap bug)
      const { followUpsSentToday, newSentToday } = this.getSentTodayCounts();
      const providerSnap = bulkEmailService.getProviders();
      let quotaLeft = providerSnap?.combined?.remaining ?? 0;

      // 4. Auto Email Follow-Ups
      if (cfg.autoFollowUps) {
        const capLeft = computeRemainingDailyCap(cfg.dailyFollowUpCap, followUpsSentToday);
        const budget = Math.min(quotaLeft, capLeft, manual ? 25 : 40);
        if (budget > 0) {
          const dueLeads = this.getDueEmailFollowUps(budget);
          summary.plannedFollowUps = dueLeads.length;
          if (dueLeads.length > 0 && !dryRun) {
            const withLinks = cfg.autoGenerateLinks ? await this.ensurePreviewLinks(dueLeads) : { generated: 0, leads: dueLeads };
            summary.linksGenerated += withLinks.generated;
            const res = await bulkEmailService.sendBulk(withLinks.leads, {
              mode: 'followup',
              provider: 'auto',
              delayMs: 2500,
              verifyBeforeSend: true,
              strictVerified: cfg.strictVerified
            });
            summary.followUpsSent = res.sentCount || 0;
            summary.followUpsFailed += res.failedCount || 0;
            quotaLeft = Math.max(0, quotaLeft - (res.sentCount || 0));
          }
        } else {
          summary.notes.push('Follow-up daily cap or SMTP quota reached');
        }
      }

      // 5. Auto New Outreach (ALL leads with a valid email: weak, healthy, OR no-website)
      if (cfg.autoNewOutreach) {
        const newCapLeft = computeRemainingDailyCap(cfg.dailyNewCap, newSentToday);
        const budget = Math.min(quotaLeft, newCapLeft, manual ? 25 : 40);
        if (budget > 0) {
          const campFilterId = activeQueueItem?.campaignId || null;
          const newLeads = this.getNewEmailedLeads(budget, campFilterId);
          summary.plannedNew = newLeads.length;
          if (newLeads.length > 0 && !dryRun) {
            const withLinks = cfg.autoGenerateLinks ? await this.ensurePreviewLinks(newLeads) : { generated: 0, leads: newLeads };
            summary.linksGenerated += withLinks.generated;
            const res = await bulkEmailService.sendBulk(withLinks.leads, {
              mode: 'initial',
              provider: 'auto',
              delayMs: 2500,
              verifyBeforeSend: true,
              strictVerified: cfg.strictVerified
            });
            summary.newSent = res.sentCount || 0;
            summary.followUpsFailed += res.failedCount || 0;
          }
        } else {
          summary.notes.push('New outreach daily cap or SMTP quota reached');
        }
      }

      // 6. Daily Digest
      if (!manual && !dryRun && cfg.digestEnabled) {
        summary.digest = await this.sendDigest({ force: false });
      }
    } catch (err) {
      summary.notes.push(`Error: ${err.message}`);
    } finally {
      this.running = false;
      if (!dryRun) {
        this.lastRun = summary;
        try { Setting.set('autopilot_last_run', JSON.stringify(summary)); } catch {}
        try { this.pushRunHistory(summary); } catch {}
      }
    }

    return summary;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.runTick({ manual: false }).catch(err => {
        console.warn('[Autopilot] Scheduled tick error:', err.message);
      });
    }, TICK_MS);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = new AutopilotService();
module.exports.isWithinBusinessHours = isWithinBusinessHours;
module.exports.computeRemainingDailyCap = computeRemainingDailyCap;
module.exports.isSuppressedTagString = isSuppressedTagString;
