'use strict';

const axios = require('axios');
const db = require('../db/database');
const Setting = require('../models/Setting');
const Lead = require('../models/Lead');
const bulkEmailService = require('./bulk-email-service');
const websiteAuditService = require('./website-audit-service');
const osintService = require('./osint-service');
const telemetryService = require('./telemetry-service');
const osintTelemetryService = require('./osint-telemetry-service');

const TICK_MS = 15 * 60 * 1000; // Every 15 minutes

const DEFAULTS = {
  enabled: false,
  autoFollowUps: true,
  autoEnrich: true,
  dailyFollowUpCap: 150,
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
      autoEnrich: parseBool(Setting.get('autopilot_enrich'), DEFAULTS.autoEnrich),
      dailyFollowUpCap: Math.max(1, Math.min(1000, parseInt(Setting.get('autopilot_daily_cap') || DEFAULTS.dailyFollowUpCap, 10) || DEFAULTS.dailyFollowUpCap)),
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
      autoEnrich: 'autopilot_enrich',
      dailyFollowUpCap: 'autopilot_daily_cap',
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
    return this.getConfig();
  }

  getStatus() {
    const lastRunRaw = Setting.get('autopilot_last_run');
    let persistedLast = this.lastRun;
    if (!persistedLast && lastRunRaw) {
      try { persistedLast = JSON.parse(lastRunRaw); } catch {}
    }
    return {
      config: this.getConfig(),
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
        AND l.status NOT IN ('replied', 'negotiating', 'won', 'lost', 'archived', 'do_not_contact', 'bounced')
        AND l.follow_up_at IS NOT NULL
        AND substr(l.follow_up_at, 1, 10) <= ?
        AND COALESCE(l.sequence_step, 1) < 3
      ORDER BY COALESCE(l.preview_opens, 0) DESC, l.follow_up_at ASC
      LIMIT ?
    `).all(todayLocal, Math.max(1, limit * 3));

    return rows.filter(r => isWithinBusinessHours(r.timezone, 9, 17)).slice(0, limit);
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
    const hotOpens = db.prepare("SELECT COUNT(*) as c FROM leads WHERE COALESCE(preview_opens,0) > 0 AND status NOT IN ('won','lost','archived')").get()?.c || 0;
    const dueNow = this.getDueEmailFollowUps(500).length;
    const providerSnap = bulkEmailService.getProviders();
    const urlLine = cfg.mobileUrl ? `\nOpen Quarry: ${cfg.mobileUrl}` : '';

    const text = [
      `Quarry Daily Summary (${todayKey})`,
      `- Sent today: ${sentToday}`,
      `- Replies waiting: ${repliedCount}`,
      `- Hot preview opens: ${hotOpens}`,
      `- Email follow-ups due in business hours: ${dueNow}`,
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

  async runTick({ manual = false } = {}) {
    if (this.running) return { skipped: true, reason: 'already_running' };
    const cfg = this.getConfig();
    if (!manual && !cfg.enabled) return { skipped: true, reason: 'disabled' };

    this.running = true;
    const summary = {
      at: new Date().toISOString(),
      manual,
      followUpsSent: 0,
      followUpsFailed: 0,
      audited: 0,
      enriched: 0,
      digest: null,
      notes: []
    };

    try {
      // 1. Auto Email Follow-Ups (respecting lead local business hours + remaining quota + daily cap)
      if (cfg.autoFollowUps) {
        const providerSnap = bulkEmailService.getProviders();
        const quotaLeft = providerSnap?.combined?.remaining ?? 0;
        const budget = Math.min(quotaLeft, cfg.dailyFollowUpCap, manual ? 20 : 40);
        if (budget > 0) {
          const dueLeads = this.getDueEmailFollowUps(budget);
          if (dueLeads.length > 0) {
            const res = await bulkEmailService.sendBulk(dueLeads, {
              mode: 'followup',
              provider: 'auto',
              delayMs: 2500,
              verifyBeforeSend: true
            });
            summary.followUpsSent = res.sentCount || 0;
            summary.followUpsFailed = res.failedCount || 0;
          } else {
            summary.notes.push('No due email follow-ups currently in local 9am-5pm window');
          }
        } else {
          summary.notes.push('No remaining daily email quota');
        }
      }

      // 2. Idle-only Site Audit + OSINT Enrichment
      if (cfg.autoEnrich) {
        if (this.isIdle()) {
          const unaudited = db.prepare(`
            SELECT * FROM leads
            WHERE website IS NOT NULL AND TRIM(website) != ''
              AND COALESCE(has_no_website, 0) = 0
              AND (audit_status IS NULL OR audit_status = '')
            ORDER BY id DESC
            LIMIT ?
          `).all(cfg.enrichBatchSize);

          for (const lead of unaudited) {
            if (!this.isIdle()) break;
            try {
              await websiteAuditService.auditLead(lead);
              summary.audited++;
            } catch {}
          }

          const unenriched = db.prepare(`
            SELECT * FROM leads
            WHERE (osint_evidence IS NULL OR osint_evidence = '')
            ORDER BY id DESC
            LIMIT ?
          `).all(Math.min(10, cfg.enrichBatchSize));

          for (const lead of unenriched) {
            if (!this.isIdle()) break;
            try {
              await osintService.enrichLead(lead);
              summary.enriched++;
            } catch {}
          }
        } else {
          summary.notes.push('Skipped auto-enrichment while manual scan/OSINT is active');
        }
      }

      // 3. Daily Digest (only once per day at/after digestHour)
      if (!manual && cfg.digestEnabled) {
        summary.digest = await this.sendDigest({ force: false });
      }
    } catch (err) {
      summary.notes.push(`Error: ${err.message}`);
    } finally {
      this.running = false;
      this.lastRun = summary;
      try { Setting.set('autopilot_last_run', JSON.stringify(summary)); } catch {}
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
