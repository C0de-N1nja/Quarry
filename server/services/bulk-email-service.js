const nodemailer = require('nodemailer');
const db = require('../db/database');
const templateRegistry = require('./template-registry-service');
const Lead = require('../models/Lead');
const eventBus = require('./event-bus');
const emailVerifier = require('./email-verifier-service');

const BLOCKED_EMAIL_LOCAL_PARTS = new Set([
  'example', 'test', 'testing', 'yourname', 'your-email', 'youremail', 'email', 'yourmail',
  'name', 'user', 'username', 'sample', 'demo', 'placeholder', 'someone',
  'johnsmith', 'john.smith', 'johndoe', 'john.doe', 'janedoe', 'jane.doe',
  'noreply', 'no-reply', 'no_reply', 'donotreply', 'do-not-reply', 'do_not_reply',
  'mailer-daemon', 'postmaster', 'hostmaster', 'bounce', 'bounces', 'abuse', 'spam'
]);

const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'domain.com', 'yourdomain.com',
  'email.com', 'test.com', 'mysite.com', 'company.com', 'website.com',
  'localhost', 'wixpress.com', 'sentry.io', 'sentry-next.wixpress.com',
  'wordpress.org', 'w3.org', 'schema.org', 'gravatar.com', 'cloudflare.com',
  'google.com', 'facebook.com', 'instagram.com', 'twitter.com', 'linkedin.com',
  'latofonts.com', 'fonts.google.com', 'fontawesome.com', 'typekit.net', 'myfonts.com',
  'fonts.com', 'themeforest.net', 'envato.com', 'elementor.com', 'yoast.com',
  'flaticon.com', 'freepik.com', 'shutterstock.com', 'unsplash.com', 'pexels.com'
]);

function sanitizeEmail(rawEmail) {
  let e = String(rawEmail || '').trim();
  e = e.replace(/^mailto:/i, '');
  try {
    if (/%[0-9a-f]{2}/i.test(e)) {
      e = decodeURIComponent(e);
    }
  } catch (_) {
    e = e.replace(/%20/gi, ' ');
  }
  return e.trim().replace(/^[\s"'<]+|[\s"'>.,;]+$/g, '');
}

function getJunkEmailReason(rawEmail) {
  const email = sanitizeEmail(rawEmail).toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return 'No valid email address on lead';
  }
  if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?|ttf|map)$/i.test(email)) {
    return `Skipped asset filename mistaken for email (${email})`;
  }
  const [local, domain] = email.split('@');
  if (!local || !domain) return 'Invalid email format';
  if (BLOCKED_EMAIL_LOCAL_PARTS.has(local)) {
    return `Skipped placeholder/no-reply email (${email}) to protect domain reputation`;
  }
  if (BLOCKED_EMAIL_DOMAINS.has(domain) || domain.endsWith('.wixpress.com') || domain.endsWith('.sentry.io') || domain.endsWith('.example.com')) {
    return `Skipped junk/placeholder domain (${email}) to protect domain reputation`;
  }
  if (/\.(gov|edu|mil)(\.[a-z]{2,3})?$|\.ac\.[a-z]{2,3}$|\.k12\.[a-z]{2,3}\.us$/i.test(domain)) {
    return `Skipped government/education domain (${email})`;
  }
  if (/(^|[.-])(school|schools|hospital|hospitals|university|college|district)([.-]|$)/i.test(domain)) {
    return `Skipped school/hospital/university domain (${email})`;
  }
  return null;
}

function isValidPreviewUrl(raw) {
  const url = String(raw || '').trim();
  if (!/^https?:\/\//i.test(url) || /\s/.test(url)) return false;
  if (/your-preview-site\.vercel\.app/i.test(url)) return false;
  if (/https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) return false;
  if (/\/(undefined|null)(\/|\?|$)/i.test(url)) return false;
  return true;
}

function getBrokenContentReason(subject, body, allowMissingPreview = false) {
  const s = String(subject || '').trim();
  const b = String(body || '').trim();
  if (!s) return 'Empty email subject';
  if (!b) return 'Empty email body';
  if (/\{\{[^}]+\}\}/.test(`${s} ${b}`)) return 'Unreplaced template placeholder ({{...}}) detected';
  if (/\[Click Generate Unique Link/i.test(b)) return 'Placeholder link text detected (generate unique preview link first)';
  if (/https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(b)) return 'Localhost URL detected inside email body';
  if (/\bYour Name\b/.test(b)) return 'Default "Your Name" signature detected (set SENDER_NAME in .env)';
  if (!allowMissingPreview && /your-preview-site\.vercel\.app/i.test(b)) return 'Default placeholder preview URL detected';
  return null;
}

class BulkEmailService {
  /**
   * Lists custom SMTP accounts stored in SQLite (NEVER returns raw passwords).
   */
  listCustomAccounts() {
    const rows = db.prepare('SELECT * FROM smtp_accounts ORDER BY id ASC').all();
    return rows.map(r => {
      const providerId = `smtp_${r.id}`;
      const usedToday = db.prepare(`
        SELECT COUNT(*) as c FROM lead_activities
        WHERE channel = 'email'
          AND type IN ('outreach', 'email')
          AND date(created_at) = date('now')
          AND details LIKE ?
      `).get(`%[via ${providerId}]%`).c;
      const limit = Math.max(1, Number(r.daily_limit) || 50);
      return {
        id: r.id,
        providerId,
        name: r.name,
        provider_preset: r.provider_preset || 'custom',
        host: r.host,
        port: Number(r.port) || 587,
        secure: Boolean(r.secure),
        user: r.user,
        from_email: r.from_email || '',
        daily_limit: limit,
        used_today: usedToday,
        remaining: Math.max(0, limit - usedToday),
        is_active: Boolean(r.is_active),
        has_password: Boolean(r.pass && String(r.pass).trim()),
        last_sent_at: r.last_sent_at || null,
        created_at: r.created_at || null
      };
    });
  }

  createCustomAccount({ name, provider_preset = 'custom', host, port = 587, secure, user, pass, from_email = '', daily_limit = 50, is_active = true }) {
    const cleanName = String(name || '').trim();
    const cleanHost = String(host || '').trim();
    const cleanUser = String(user || '').trim();
    const cleanPass = String(pass || '').trim();
    const cleanPort = Math.max(1, Math.min(65535, Number(port) || 587));
    const isSecure = secure !== undefined ? (secure ? 1 : 0) : (cleanPort === 465 ? 1 : 0);
    const cleanLimit = Math.max(1, Math.min(5000, parseInt(daily_limit, 10) || 50));
    if (!cleanName) throw new Error('Account label is required');
    if (!cleanHost) throw new Error('SMTP host is required');
    if (!cleanUser) throw new Error('SMTP username / email is required');
    if (!cleanPass) throw new Error('SMTP password / API key is required');

    const info = db.prepare(`
      INSERT INTO smtp_accounts (name, provider_preset, host, port, secure, user, pass, from_email, daily_limit, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      cleanName,
      String(provider_preset || 'custom').trim().toLowerCase(),
      cleanHost,
      cleanPort,
      isSecure,
      cleanUser,
      cleanPass,
      String(from_email || '').trim(),
      cleanLimit,
      is_active === false ? 0 : 1
    );
    return this.listCustomAccounts().find(a => a.id === Number(info.lastInsertRowid)) || null;
  }

  updateCustomAccount(id, fields = {}) {
    const numId = Number(id);
    const existing = db.prepare('SELECT * FROM smtp_accounts WHERE id = ?').get(numId);
    if (!existing) return null;

    const nextPort = fields.port !== undefined ? Math.max(1, Math.min(65535, Number(fields.port) || 587)) : Number(existing.port);
    const nextSecure = fields.secure !== undefined ? (fields.secure ? 1 : 0) : (existing.secure ? 1 : 0);
    const nextPass = (fields.pass !== undefined && String(fields.pass).trim() !== '') ? String(fields.pass).trim() : existing.pass;
    const nextLimit = fields.daily_limit !== undefined ? Math.max(1, Math.min(5000, parseInt(fields.daily_limit, 10) || 50)) : Number(existing.daily_limit);

    db.prepare(`
      UPDATE smtp_accounts
      SET name = ?,
          provider_preset = ?,
          host = ?,
          port = ?,
          secure = ?,
          user = ?,
          pass = ?,
          from_email = ?,
          daily_limit = ?,
          is_active = ?
      WHERE id = ?
    `).run(
      fields.name !== undefined ? String(fields.name).trim() || existing.name : existing.name,
      fields.provider_preset !== undefined ? String(fields.provider_preset).trim().toLowerCase() : (existing.provider_preset || 'custom'),
      fields.host !== undefined ? String(fields.host).trim() || existing.host : existing.host,
      nextPort,
      nextSecure,
      fields.user !== undefined ? String(fields.user).trim() || existing.user : existing.user,
      nextPass,
      fields.from_email !== undefined ? String(fields.from_email).trim() : (existing.from_email || ''),
      nextLimit,
      fields.is_active !== undefined ? (fields.is_active ? 1 : 0) : existing.is_active,
      numId
    );
    return this.listCustomAccounts().find(a => a.id === numId) || null;
  }

  deleteCustomAccount(id) {
    const info = db.prepare('DELETE FROM smtp_accounts WHERE id = ?').run(Number(id));
    return { deleted: info.changes > 0 };
  }

  async testCustomAccount({ id, host, port, secure, user, pass }) {
    let cfg = null;
    if (id !== undefined && id !== null && String(id).trim() !== '') {
      const row = db.prepare('SELECT * FROM smtp_accounts WHERE id = ?').get(Number(id));
      if (!row) throw new Error('SMTP account not found');
      cfg = {
        host: host || row.host,
        port: Number(port || row.port) || 587,
        secure: secure !== undefined ? Boolean(secure) : Boolean(row.secure),
        user: user || row.user,
        pass: (pass && String(pass).trim()) ? String(pass).trim() : row.pass
      };
    } else {
      const cleanPort = Number(port) || 587;
      cfg = {
        host: String(host || '').trim(),
        port: cleanPort,
        secure: secure !== undefined ? Boolean(secure) : cleanPort === 465,
        user: String(user || '').trim(),
        pass: String(pass || '').trim()
      };
    }
    if (!cfg.host || !cfg.user || !cfg.pass) {
      throw new Error('Host, username, and password are required to test the connection');
    }

    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
      auth: { user: cfg.user, pass: cfg.pass }
    });
    await transporter.verify();
    return { ok: true, host: cfg.host, port: cfg.port, user: cfg.user };
  }

  /**
   * Returns all configured SMTP providers (Resend + Mailjet + custom smtp_accounts) with live UTC daily quotas.
   */
  getProviders() {
    const now = new Date();
    const nextReset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
    const minutesUntilReset = Math.max(1, Math.round((nextReset.getTime() - now.getTime()) / 60000));

    const totalUtcToday = db.prepare(`
      SELECT COUNT(*) as c FROM lead_activities
      WHERE channel = 'email'
        AND type IN ('outreach', 'email')
        AND date(created_at) = date('now')
    `).get().c;

    const mailjetUtcToday = db.prepare(`
      SELECT COUNT(*) as c FROM lead_activities
      WHERE channel = 'email'
        AND type IN ('outreach', 'email')
        AND date(created_at) = date('now')
        AND details LIKE '%[via mailjet]%'
    `).get().c;

    const customUtcToday = db.prepare(`
      SELECT COUNT(*) as c FROM lead_activities
      WHERE channel = 'email'
        AND type IN ('outreach', 'email')
        AND date(created_at) = date('now')
        AND details LIKE '%[via smtp_%'
    `).get().c;

    const resendUtcToday = Math.max(0, totalUtcToday - mailjetUtcToday - customUtcToday);

    const resendHost = (process.env.SMTP_HOST || '').trim();
    const resendPort = Number(process.env.SMTP_PORT) || 587;
    const resendUser = (process.env.SMTP_USER || '').trim();
    const resendPass = (process.env.SMTP_PASS || '').trim();
    const resendFrom = (process.env.FROM_EMAIL || resendUser || '').trim();
    const resendConfigured = Boolean(resendHost && resendUser && resendPass && !resendPass.includes('your_smtp_password'));
    const resendLimit = Number(process.env.RESEND_DAILY_QUOTA) || 100;

    const mailjetHost = (process.env.MAILJET_SMTP_HOST || 'in-v3.mailjet.com').trim();
    const mailjetPort = Number(process.env.MAILJET_SMTP_PORT) || 587;
    const mailjetUser = (process.env.MAILJET_SMTP_USER || '').trim();
    const mailjetPass = (process.env.MAILJET_SMTP_PASS || '').trim();
    const mailjetFrom = (process.env.MAILJET_FROM_EMAIL || process.env.FROM_EMAIL || '').trim();
    const mailjetConfigured = Boolean(
      mailjetHost &&
      mailjetUser &&
      mailjetPass &&
      !mailjetUser.includes('your_mailjet') &&
      !mailjetPass.includes('your_mailjet')
    );
    const mailjetLimit = Number(process.env.MAILJET_DAILY_QUOTA) || 200;

    const customAccounts = this.listCustomAccounts().filter(a => a.is_active && a.has_password);

    const providers = [
      {
        id: 'resend',
        label: 'Resend',
        isCustom: false,
        preset: 'resend',
        configured: resendConfigured,
        host: resendHost || null,
        port: resendPort,
        from: resendFrom || null,
        used: resendUtcToday,
        limit: resendLimit,
        remaining: Math.max(0, resendLimit - resendUtcToday)
      },
      {
        id: 'mailjet',
        label: 'Mailjet',
        isCustom: false,
        preset: 'mailjet',
        configured: mailjetConfigured,
        host: mailjetHost || null,
        port: mailjetPort,
        from: mailjetFrom || null,
        used: mailjetUtcToday,
        limit: mailjetLimit,
        remaining: Math.max(0, mailjetLimit - mailjetUtcToday)
      },
      ...customAccounts.map(a => ({
        id: a.providerId,
        label: a.name,
        isCustom: true,
        customAccountId: a.id,
        preset: a.provider_preset,
        configured: true,
        host: a.host,
        port: a.port,
        from: a.from_email || a.user,
        used: a.used_today,
        limit: a.daily_limit,
        remaining: a.remaining
      }))
    ];

    const configuredProviders = providers.filter(p => p.configured);
    const combinedLimit = configuredProviders.reduce((s, p) => s + p.limit, 0);
    const combinedUsed = configuredProviders.reduce((s, p) => s + p.used, 0);

    const combinedRemaining = configuredProviders.reduce((s, p) => s + Math.max(0, Number(p.remaining) || 0), 0);

    return {
      providers,
      combined: {
        used: combinedUsed,
        limit: combinedLimit,
        remaining: combinedRemaining,
        resetAtUtc: nextReset.toISOString(),
        minutesUntilReset
      }
    };
  }

  /**
   * Returns SMTP configuration status without exposing credentials.
   */
  getStatus() {
    const { providers, combined } = this.getProviders();
    const anyConfigured = providers.some(p => p.configured);
    const primary = providers.find(p => p.configured) || providers[0];
    const from = (primary?.from || process.env.FROM_EMAIL || '').trim();
    const envSender = (process.env.SENDER_NAME || '').trim();
    const parsedFromName = from.replace(/^["']|["']$/g, '').match(/^([^<@]+?)\s*</)?.[1]?.trim() || '';
    const senderName = envSender || parsedFromName || 'Your Name';

    return {
      configured: anyConfigured,
      host: primary?.host || null,
      port: primary?.port || 587,
      from: from || null,
      senderName,
      providers,
      combined
    };
  }

  /**
   * Creates a Nodemailer SMTP transporter for a specific provider ('resend' | 'mailjet' | 'smtp_<id>').
   */
  createTransporterForProvider(providerId = 'resend') {
    if (String(providerId).startsWith('smtp_')) {
      const accountId = Number(String(providerId).slice('smtp_'.length));
      const row = db.prepare('SELECT * FROM smtp_accounts WHERE id = ?').get(accountId);
      if (!row || !row.is_active) {
        throw new Error(`Custom SMTP account "${providerId}" was not found or is paused`);
      }
      const from = (row.from_email || process.env.FROM_EMAIL || row.user || '').trim();
      // Brevo HTTPS REST API transport (works over port 443 even on VPS hosts that block SMTP port 587)
      if (String(row.pass || '').trim().startsWith('xkeysib-')) {
        const axios = require('axios');
        const parseAddr = (raw) => {
          const m = String(raw || '').match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
          if (m) return { name: m[1]?.trim() || undefined, email: m[2].trim() };
          return { email: String(raw || '').trim() };
        };
        return {
          providerId: `smtp_${row.id}`,
          customAccountId: row.id,
          from,
          transporter: {
            async sendMail({ from: f, to, subject, text, html }) {
              const sender = parseAddr(f || from);
              const payload = {
                sender,
                to: [{ email: String(to || '').trim() }],
                subject: String(subject || ''),
                textContent: text || undefined,
                htmlContent: html || undefined
              };
              const res = await axios.post('https://api.brevo.com/v3/smtp/email', payload, {
                headers: { 'api-key': String(row.pass).trim(), 'content-type': 'application/json' },
                timeout: 15000
              });
              return { messageId: res.data?.messageId || `brevo_${Date.now()}`, response: '250 OK (Brevo HTTPS API)' };
            },
            close() {}
          }
        };
      }
      return {
        providerId: `smtp_${row.id}`,
        customAccountId: row.id,
        from,
        transporter: nodemailer.createTransport({
          pool: true,
          maxConnections: 3,
          maxMessages: 100,
          host: row.host,
          port: Number(row.port) || 587,
          secure: Boolean(row.secure),
          auth: { user: row.user, pass: row.pass }
        })
      };
    }

    if (providerId === 'mailjet') {
      const host = (process.env.MAILJET_SMTP_HOST || 'in-v3.mailjet.com').trim();
      const port = Number(process.env.MAILJET_SMTP_PORT) || 587;
      const user = (process.env.MAILJET_SMTP_USER || '').trim();
      const pass = (process.env.MAILJET_SMTP_PASS || '').trim();
      const from = (process.env.MAILJET_FROM_EMAIL || process.env.FROM_EMAIL || '').trim();
      if (!user || !pass || user.includes('your_mailjet') || pass.includes('your_mailjet')) {
        throw new Error('Mailjet SMTP is not configured. Add MAILJET_SMTP_USER and MAILJET_SMTP_PASS in .env');
      }
      return {
        providerId: 'mailjet',
        from,
        transporter: nodemailer.createTransport({
          pool: true,
          maxConnections: 3,
          maxMessages: 100,
          host,
          port,
          secure: port === 465,
          auth: { user, pass }
        })
      };
    }

    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT) || 587;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();
    const from = (process.env.FROM_EMAIL || user || '').trim();
    if (!host || !user || !pass || pass.includes('your_smtp_password')) {
      throw new Error('Resend SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and FROM_EMAIL in .env');
    }
    return {
      providerId: 'resend',
      from,
      transporter: nodemailer.createTransport({
        pool: true,
        maxConnections: 3,
        maxMessages: 100,
        host,
        port,
        secure: port === 465,
        auth: { user, pass }
      })
    };
  }

  /**
   * Backward-compatible default transporter factory.
   */
  createTransporter() {
    return this.createTransporterForProvider('resend').transporter;
  }

  /**
   * Sends personalized outreach emails sequentially with safe rate-limit spacing.
   * Each lead gets its own rendered subject/body with its unique {{PREVIEW_URL}}.
   *
   * @param {Array<Object>} leads
   * @param {Object} [options]
   * @param {string} [options.subject]
   * @param {string} [options.body]
   * @param {number} [options.delayMs=1500]
   * @param {boolean} [options.dryRun=false]
   */
  async sendBulk(leads = [], options = {}) {
    if (!Array.isArray(leads) || leads.length === 0) {
      throw new Error('leads array is required');
    }

    const dryRun = Boolean(options.dryRun);
    const rawReqProvider = String(options.provider || 'auto').toLowerCase().trim();
    const requestedProvider = (
      rawReqProvider === 'auto' ||
      rawReqProvider === 'resend' ||
      rawReqProvider === 'mailjet' ||
      /^smtp_\d+$/.test(rawReqProvider)
    ) ? rawReqProvider : 'auto';
    const providerState = this.getProviders();
    const status = this.getStatus();
    if (!dryRun && !status.configured) {
      return {
        configured: false,
        sentCount: 0,
        skippedCount: leads.length,
        failedCount: 0,
        error: 'No SMTP provider is configured. Add Resend/Mailjet in .env or a custom account in Settings.',
        results: []
      };
    }

    // Build reusable transporter pool across Resend, Mailjet, and all active custom smtp_accounts
    const pool = {};
    const runtimeRemaining = {};
    const rotationOrder = [];
    const trippedProviders = new Set();
    const providerFailStreak = {};
    for (const p of providerState.providers) {
      runtimeRemaining[p.id] = p.remaining;
      if (!dryRun && p.configured && (requestedProvider === 'auto' || requestedProvider === p.id)) {
        try {
          pool[p.id] = this.createTransporterForProvider(p.id);
          rotationOrder.push(p.id);
        } catch (_) {}
      }
    }

    const pickProvider = () => {
      if (dryRun) {
        return { providerId: requestedProvider === 'auto' ? 'resend' : requestedProvider, from: status.from || 'outreach@quarry.local', transporter: null };
      }
      if (requestedProvider !== 'auto') {
        if (trippedProviders.has(requestedProvider)) return null;
        return pool[requestedProvider] || null;
      }
      for (const pid of rotationOrder) {
        if (!trippedProviders.has(pid) && pool[pid] && runtimeRemaining[pid] > 0) return pool[pid];
      }
      return null;
    };

    if (!dryRun && Object.keys(pool).length === 0) {
      return {
        configured: false,
        sentCount: 0,
        skippedCount: leads.length,
        failedCount: 0,
        error: `Selected email provider "${requestedProvider}" is not configured in .env yet`,
        results: []
      };
    }

    const delayMs = Math.max(0, Math.min(60000, Number(options.delayMs ?? 1200)));
    const sendMode = options.mode === 'followup' ? 'followup' : 'initial';
    const skipAlreadyEmailed = options.skipAlreadyEmailed !== false;
    const verifyBeforeSend = options.verifyBeforeSend !== false;
    const strictVerified = Boolean(options.strictVerified);
    const templateAngle = options.templateAngle ? String(options.templateAngle).trim().toLowerCase().slice(0, 40) : '';
    const allowMissingPreview = Boolean(options.allowMissingPreview);
    const overrideCooldown = Boolean(options.overrideCooldown);
    const allowRepliedReply = Boolean(options.allowRepliedReply);
    const followUpDays = Math.max(1, Math.min(30, parseInt(options.followUpDays, 10) || 3));
    const override = (options.subject !== undefined || options.body !== undefined)
      ? { subject: options.subject, body: options.body }
      : null;
    const seenEmails = new Set();
    const COOLDOWN_MS = 20 * 60 * 60 * 1000;

    const nowLocal = new Date();
    const todayLocal = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;

    const results = [];
    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < leads.length; i++) {
      const lead = leads[i];
      const numericId = lead.id && /^\d+$/.test(String(lead.id)) ? Number(lead.id) : null;
      const dbLead = numericId ? Lead.findById(numericId) : null;

      // Never accidentally double-email leads that were already contacted via email, bounced, or closed
      if (dbLead) {
        const existingTags = String(dbLead.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
        const leadStatus = String(dbLead.status || '').toLowerCase();
        if (dbLead.opted_out || existingTags.includes('email_bounced') || existingTags.includes('do_not_contact') || existingTags.includes('not_interested') || existingTags.includes('off_niche')) {
          skippedCount++;
          results.push({
            leadId: lead.id,
            businessName: lead.business_name,
            email: sanitizeEmail(lead.email) || null,
            status: 'skipped',
            reason: existingTags.includes('email_bounced')
              ? 'Email previously bounced'
              : (existingTags.includes('off_niche') ? 'Lead tagged off-niche' : 'Lead opted out / DNC')
          });
          continue;
        }
        // Global cross-campaign suppression: never re-email an address marked DNC/not_interested/bounced in any campaign
        const checkEmailGlobal = sanitizeEmail(lead.email);
        if (checkEmailGlobal) {
          const suppressedRow = db.prepare(`
            SELECT l.id, l.tags, l.opted_out
            FROM contacts c
            JOIN leads l ON l.id = c.lead_id
            WHERE LOWER(TRIM(c.email)) = LOWER(?)
              AND (
                l.opted_out = 1
                OR LOWER(COALESCE(l.tags, '')) LIKE '%do_not_contact%'
                OR LOWER(COALESCE(l.tags, '')) LIKE '%not_interested%'
                OR LOWER(COALESCE(l.tags, '')) LIKE '%email_bounced%'
              )
            LIMIT 1
          `).get(checkEmailGlobal);
          if (suppressedRow) {
            const isBounce = String(suppressedRow.tags || '').toLowerCase().includes('email_bounced');
            skippedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email: checkEmailGlobal,
              status: 'skipped',
              reason: isBounce ? 'Email bounced in another campaign (global skip)' : 'Email marked Not Interested / DNC in another campaign (global skip)'
            });
            continue;
          }
        }
        const blockedStatuses = allowRepliedReply
          ? ['won', 'closed', 'lost', 'archived']
          : ['replied', 'negotiating', 'won', 'closed', 'lost', 'archived'];
        if (blockedStatuses.includes(leadStatus)) {
          skippedCount++;
          results.push({
            leadId: lead.id,
            businessName: lead.business_name,
            email: sanitizeEmail(lead.email) || null,
            status: 'skipped',
            reason: 'Lead already replied or closed'
          });
          continue;
        }
        if (!overrideCooldown && dbLead.last_sequence_sent_at) {
          const rawSent = String(dbLead.last_sequence_sent_at).trim();
          const isoSent = rawSent.includes('T') ? rawSent : rawSent.replace(' ', 'T');
          const sentTs = Date.parse(isoSent.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(isoSent) ? isoSent : `${isoSent}Z`);
          if (Number.isFinite(sentTs) && (Date.now() - sentTs) < COOLDOWN_MS) {
            skippedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email: sanitizeEmail(lead.email) || null,
              status: 'skipped',
              reason: 'Sent less than 20h ago (double-send cooldown)'
            });
            continue;
          }
        }
        if (sendMode === 'followup') {
          if (Number(dbLead.sequence_step || 0) >= 4) {
            skippedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email: sanitizeEmail(lead.email) || null,
              status: 'skipped',
              reason: 'Follow-up sequence already complete (Msg 4)'
            });
            continue;
          }
          const dueDatePart = String(dbLead.follow_up_at || '').slice(0, 10);
          if (!dueDatePart || dueDatePart > todayLocal) {
            skippedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email: sanitizeEmail(lead.email) || null,
              status: 'skipped',
              reason: 'Follow-up is not due yet'
            });
            continue;
          }
        } else if (skipAlreadyEmailed) {
          const alreadyEmailed = Boolean(dbLead.contacted_at) && dbLead.last_contact_channel === 'email';
          if (alreadyEmailed) {
            skippedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email: sanitizeEmail(lead.email) || null,
              status: 'skipped',
              reason: 'Already emailed or closed'
            });
            continue;
          }
        }
      }

      const email = sanitizeEmail(lead.email);
      const followupNextStep = Math.min(4, Math.max(2, Number(dbLead?.sequence_step || lead.sequence_step || 1) + 1));
      const rendered = (sendMode === 'followup' && !override)
        ? templateRegistry.renderFollowUpEmail(dbLead || lead, followupNextStep)
        : templateRegistry.renderForLead('email', lead, override);

      const junkReason = getJunkEmailReason(email);
      if (junkReason) {
        skippedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email: email || null,
          status: 'skipped',
          reason: junkReason
        });
        continue;
      }

      const normEmail = email.toLowerCase();
      if (seenEmails.has(normEmail)) {
        skippedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          status: 'skipped',
          reason: 'Duplicate email address in this batch'
        });
        continue;
      }

      // Hard guard: never silently burn leads by sending emails without a unique preview link
      const effectivePreview = String(dbLead?.preview_url || lead?.preview_url || '').trim();
      const hasValidPreview = isValidPreviewUrl(effectivePreview);
      if (!allowMissingPreview && !hasValidPreview) {
        skippedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          status: 'skipped',
          reason: 'Missing unique website preview link (generate preview links first)'
        });
        continue;
      }

      const brokenContentReason = getBrokenContentReason(rendered.subject, rendered.body, allowMissingPreview);
      if (brokenContentReason) {
        skippedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          status: 'skipped',
          reason: brokenContentReason
        });
        continue;
      }

      seenEmails.add(normEmail);

      if (dryRun) {
        const stepKind = sendMode === 'followup'
          ? ((Number(dbLead?.preview_opens ?? lead.preview_opens) || 0) > 0 ? 'opened' : (followupNextStep >= 3 ? 'followup_3' : 'followup_2'))
          : 'initial';
        sentCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          subject: rendered.subject,
          previewUrl: rendered.previewUrl,
          stepKind,
          status: 'dry_run_ok'
        });
        continue;
      }

      // Pre-send deliverability guard using bundled check_if_email_exists (stops bounces BEFORE sending)
      if (verifyBeforeSend) {
        try {
          const check = await emailVerifier.verifyEmail(email, numericId, { timeoutMs: 1800 });
          const isBad =
            check &&
            check.ok &&
            (check.reachability === 'invalid' || check.mx_accepts_mail === false || check.is_disposable === true);

          if (isBad) {
            skippedCount++;
            const reason = check.is_disposable
              ? `Blocked disposable email (${email})`
              : `Blocked invalid/dead email before sending (${email}) - no mail server`;

            if (numericId && dbLead) {
              const tags = String(dbLead.tags || '').split(',').map(t => t.trim()).filter(Boolean);
              if (!tags.includes('email_bounced')) {
                db.prepare(`
                  UPDATE leads
                  SET tags = ?,
                      follow_up_at = CASE WHEN last_contact_channel = 'email' OR last_contact_channel IS NULL THEN NULL ELSE follow_up_at END,
                      updated_at = CURRENT_TIMESTAMP
                  WHERE id = ?
                `).run([...tags, 'email_bounced'].join(','), numericId);
              }
              Lead.addActivity(numericId, {
                type: 'system',
                channel: 'email',
                title: 'Email blocked before send (invalid)',
                details: reason
              });
              const updatedLead = Lead.findById(numericId);
              if (updatedLead) {
                eventBus.broadcast('lead:updated', {
                  lead: updatedLead,
                  action: 'email_bounced',
                  email,
                  source: 'pre_send_verify'
                });
              }
            }

            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email,
              status: 'skipped',
              reason
            });
            continue;
          }

          if (
            strictVerified &&
            check &&
            check.ok &&
            (check.reachability === 'risky' || check.reachability === 'unknown' || check.is_catch_all === true)
          ) {
            skippedCount++;
            results.push({
              leadId: lead.id,
              businessName: lead.business_name,
              email,
              status: 'skipped',
              reason: 'Skipped risky/unverified email (Verified Only mode)'
            });
            continue;
          }
        } catch (_) {
          // If verifier crashes unexpectedly, continue safely instead of blocking valid sends
        }
      }

      const subject = rendered.subject || `Quick website preview for ${lead.business_name}`;
      const body = rendered.body || '';
      let activeSender = null;
      let info = null;
      let sendErr = null;
      let sendErrMsg = '';
      let exhaustedProviders = false;

      // In Auto mode, immediately fail over to the next provider with remaining quota when a provider trips
      for (let attempt = 0; attempt < Math.max(1, rotationOrder.length); attempt++) {
        activeSender = pickProvider();
        if (!activeSender) {
          exhaustedProviders = true;
          break;
        }
        try {
          info = await activeSender.transporter.sendMail({
            from: activeSender.from,
            to: email,
            subject,
            text: body
          });
          sendErr = null;
          break;
        } catch (err) {
          sendErr = err;
          sendErrMsg = String(err.response || err.message || 'SMTP send failed');
          const pid = activeSender.providerId;
          providerFailStreak[pid] = (providerFailStreak[pid] || 0) + 1;
          const isHardAccountErr = err.responseCode === 502 || err.responseCode === 535 || /not yet activated|not allowed to send|activate your|suspended|blocked|quota|limit exceeded|daily sending limit|retry in|authentication failed|sandbox|unique recipients limit|#ms42225/i.test(sendErrMsg);
          if (isHardAccountErr || providerFailStreak[pid] >= 3) {
            trippedProviders.add(pid);
            runtimeRemaining[pid] = 0;
            console.warn(`[BulkEmail] Circuit breaker tripped for ${pid}: ${sendErrMsg}`);
            if (requestedProvider === 'auto' && pickProvider()) {
              console.warn(`[BulkEmail] Auto-failing over "${email}" to next provider with remaining quota...`);
              continue;
            }
          }
          break;
        }
      }

      if (exhaustedProviders || !activeSender) {
        failedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          status: 'failed',
          reason: trippedProviders.size > 0
            ? 'All active SMTP providers paused by circuit breaker (account/quota error)'
            : 'All active SMTP providers have reached their daily sending quota'
        });
        if (trippedProviders.size > 0 || requestedProvider === 'auto') break;
        continue;
      }

      if (sendErr || !info) {
        failedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          status: 'failed',
          reason: sendErrMsg || 'SMTP send failed'
        });
        continue;
      }

      try {

        sentCount++;
        providerFailStreak[activeSender.providerId] = 0;
        if (runtimeRemaining[activeSender.providerId] !== undefined) {
          runtimeRemaining[activeSender.providerId] = Math.max(0, runtimeRemaining[activeSender.providerId] - 1);
        }
        if (activeSender.customAccountId) {
          try {
            db.prepare('UPDATE smtp_accounts SET last_sent_at = CURRENT_TIMESTAMP WHERE id = ?').run(activeSender.customAccountId);
          } catch (logErr) {
            console.error(`[BulkEmail] Failed to persist sent email log for lead #${numericId}:`, logErr.message);
          }
        }
        let updatedLead = null;

        // Mark lead as messaged, schedule follow-up, log to Daily History, and broadcast SSE live
        if (numericId) {
          try {
            const hasContact = Boolean(dbLead?.contacted_at || dbLead?.last_sequence_sent_at);
            const nextStep = sendMode === 'followup'
              ? Math.min(4, Math.max(2, Number(dbLead?.sequence_step || 1) + 1))
              : (hasContact ? Math.min(4, Number(dbLead?.sequence_step || 1) + 1) : 1);
            // Msg 2 -> +4d -> Msg 3 -> +25d -> Msg 4 (long-tail check-in) -> stop
            const nextFollowUpDays = sendMode === 'followup'
              ? (nextStep >= 4 ? 0 : (nextStep === 3 ? 25 : 4))
              : followUpDays;

            if (nextFollowUpDays === 0) {
              db.prepare(`
                UPDATE leads
                SET status = CASE WHEN status IN ('replied', 'won') THEN status ELSE 'messaged' END,
                    sequence_step = ?,
                    contacted_at = COALESCE(contacted_at, CURRENT_TIMESTAMP),
                    last_sequence_sent_at = CURRENT_TIMESTAMP,
                    last_contact_channel = 'email',
                    follow_up_at = CASE WHEN status IN ('won', 'lost', 'archived') THEN follow_up_at ELSE NULL END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
              `).run(nextStep, numericId);
            } else {
              db.prepare(`
                UPDATE leads
                SET status = CASE WHEN status IN ('replied', 'won') THEN status ELSE 'messaged' END,
                    sequence_step = ?,
                    contacted_at = COALESCE(contacted_at, CURRENT_TIMESTAMP),
                    last_sequence_sent_at = CURRENT_TIMESTAMP,
                    last_contact_channel = 'email',
                    follow_up_at = CASE WHEN status IN ('won', 'lost', 'archived') THEN follow_up_at ELSE date('now', 'localtime', '+' || ? || ' days') END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
              `).run(nextStep, nextFollowUpDays, numericId);
            }

            // Persist full sent email body in outbox and activity timeline
            try {
              db.prepare(`
                INSERT INTO outbox (lead_id, recipient_email, recipient_name, subject, body, template_angle, status, sent_at)
                VALUES (?, ?, ?, ?, ?, ?, 'sent', CURRENT_TIMESTAMP)
              `).run(
                numericId,
                email,
                String(lead.business_name || ''),
                subject,
                body,
                (() => {
                  const base = sendMode === 'followup' ? `followup_msg_${nextStep}` : `initial_msg_${nextStep}`;
                  return templateAngle ? `${base}:${templateAngle}` : base;
                })()
              );
            } catch (logErr) {
            console.error(`[BulkEmail] Failed to persist sent email log for lead #${numericId}:`, logErr.message);
          }

            const clippedBody = String(body || '').trim().slice(0, 3000);
            Lead.addActivity(numericId, {
              type: 'outreach',
              channel: 'email',
              title: `Msg ${nextStep}${sendMode === 'followup' ? ' follow-up' : ''} sent via email`,
              details: `Sent to ${email} [via ${activeSender.providerId}] | Subject: ${subject}${clippedBody ? `\n\n${clippedBody}` : ''}`
            });

            updatedLead = Lead.findById(numericId);
            if (updatedLead) {
              eventBus.broadcast('lead:outreach_logged', {
                lead: updatedLead,
                channel: 'email',
                provider: activeSender.providerId,
                source: 'bulk_smtp'
              });
            }
          } catch (logErr) {
            console.error(`[BulkEmail] Failed to persist sent email log for lead #${numericId}:`, logErr.message);
          }
        }

        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          provider: activeSender.providerId,
          messageId: info.messageId,
          status: 'sent',
          lead: updatedLead
        });

        if (delayMs > 0 && i < leads.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      } catch (err) {
        console.error(`[BulkEmail] Post-send logging failed for ${email}:`, err.message);
      }
    }

    for (const sender of Object.values(pool)) {
      try { if (sender?.transporter?.close) sender.transporter.close(); } catch {}
    }

    return {
      configured: status.configured,
      dryRun,
      total: leads.length,
      sentCount,
      skippedCount,
      failedCount,
      results
    };
  }

  /**
   * Returns Resend email delivery stats (from Resend API when a Full Access key is set)
   * combined with local SQLite quota tracking.
   */
  async getResendStats() {
    const dailyQuota = Number(process.env.RESEND_DAILY_QUOTA) || 100;
    const from = (process.env.FROM_EMAIL || process.env.SMTP_USER || '').trim() || null;

    const { providers, combined } = this.getProviders();
    const resendProvider = providers.find(p => p.id === 'resend');
    const localToday = resendProvider ? resendProvider.used : 0;
    const localLast24h = db.prepare(`
      SELECT COUNT(*) as c FROM leads
      WHERE last_contact_channel = 'email' AND contacted_at >= datetime('now', '-24 hours')
    `).get().c;
    const localAllTime = db.prepare(`
      SELECT COUNT(*) as c FROM lead_activities
      WHERE channel = 'email'
        AND type IN ('outreach', 'email')
    `).get().c;

    // Next Resend daily quota reset = next 00:00:00 UTC (Resend-only quota, excluding Mailjet sends)
    const quota = {
      used: localToday,
      limit: dailyQuota,
      remaining: Math.max(0, dailyQuota - localToday),
      resetAtUtc: combined.resetAtUtc,
      minutesUntilReset: combined.minutesUntilReset
    };

    const apiKey = (process.env.RESEND_API_KEY || process.env.SMTP_PASS || '').trim();
    const isResendKey = apiKey.startsWith('re_');

    if (!isResendKey) {
      return {
        configured: false,
        restricted: false,
        from,
        dailyQuota,
        quota,
        providers,
        combined,
        local: { today: localToday, last24h: localLast24h, allTime: localAllTime },
        resend: null,
        error: 'No Resend API key found in .env (set RESEND_API_KEY or SMTP_PASS).'
      };
    }

    try {
      const res = await fetch('https://api.resend.com/emails?limit=100', {
        headers: { Authorization: `Bearer ${apiKey}` }
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        const restricted = body?.name === 'restricted_api_key' || res.status === 401;
        return {
          configured: true,
          restricted,
          from,
          dailyQuota,
          quota,
          providers,
          combined,
          local: { today: localToday, last24h: localLast24h, allTime: localAllTime },
          resend: null,
          error: restricted
            ? 'Current Resend key is Sending-only. Add a Full Access key as RESEND_API_KEY in .env to view live delivery and bounce stats.'
            : (body?.message || `Resend API error (${res.status})`)
        };
      }

      const items = Array.isArray(body?.data) ? body.data : [];
      const counts = {
        total: items.length,
        delivered: 0,
        bounced: 0,
        sent: 0,
        opened: 0,
        clicked: 0,
        complained: 0,
        failed: 0
      };
      const bouncedEntries = [];

      for (const item of items) {
        const ev = String(item?.last_event || 'sent').toLowerCase();
        if (ev === 'delivered') counts.delivered++;
        else if (ev === 'bounced' || ev === 'suppressed') {
          counts.bounced++;
          const recipients = Array.isArray(item.to) ? item.to : [item.to];
          for (const r of recipients) {
            const clean = sanitizeEmail(r).toLowerCase();
            if (clean) bouncedEntries.push({ email: clean, event: ev, subject: item.subject || '' });
          }
        }
        else if (ev === 'opened') { counts.opened++; counts.delivered++; }
        else if (ev === 'clicked') { counts.clicked++; counts.opened++; counts.delivered++; }
        else if (ev === 'complained') {
          counts.complained++;
          const recipients = Array.isArray(item.to) ? item.to : [item.to];
          for (const r of recipients) {
            const clean = sanitizeEmail(r).toLowerCase();
            if (clean) bouncedEntries.push({ email: clean, event: ev, subject: item.subject || '' });
          }
        }
        else if (ev === 'failed' || ev === 'delivery_delayed') counts.failed++;
        else counts.sent++;
      }

      const bounceSync = this.applyBouncedEmails(bouncedEntries, 'Resend');
      const mailjetStats = await this.getMailjetStats().catch(() => null);
      const mjNewly = mailjetStats?.bouncesSynced || 0;

      const recent = items.slice(0, 12).map(item => ({
        id: item.id,
        to: Array.isArray(item.to) ? item.to.join(', ') : String(item.to || ''),
        subject: item.subject || '',
        status: String(item.last_event || 'sent').toLowerCase(),
        createdAt: item.created_at || ''
      }));

      return {
        configured: true,
        restricted: false,
        from,
        dailyQuota,
        quota,
        providers,
        combined,
        local: { today: localToday, last24h: localLast24h, allTime: localAllTime },
        resend: { counts, recent },
        mailjet: mailjetStats,
        bouncesSynced: bounceSync.newlyLabeled + mjNewly,
        error: null
      };
    } catch (err) {
      return {
        configured: true,
        restricted: false,
        from,
        dailyQuota,
        quota,
        providers,
        combined,
        local: { today: localToday, last24h: localLast24h, allTime: localAllTime },
        resend: null,
        error: err?.message || 'Failed to reach Resend API'
      };
    }
  }

  /**
   * Labels matching Quarry leads with the 'email_bounced' tag, clears stale email follow-ups,
   * logs an activity entry, and broadcasts live SSE updates.
   */
  applyBouncedEmails(bouncedEntries = [], providerLabel = 'Resend') {
    if (!Array.isArray(bouncedEntries) || bouncedEntries.length === 0) {
      return { checkedEmails: 0, newlyLabeled: 0, alreadyLabeled: 0, labeledLeads: [] };
    }

    const byEmail = new Map();
    for (const entry of bouncedEntries) {
      const em = sanitizeEmail(entry?.email || entry).toLowerCase();
      if (em && !byEmail.has(em)) {
        byEmail.set(em, { email: em, event: entry?.event || 'bounced', subject: entry?.subject || '' });
      }
    }

    const findLeadsStmt = db.prepare(`
      SELECT DISTINCT l.id, l.business_name, l.tags, l.status, l.last_contact_channel
      FROM leads l
      JOIN contacts c ON c.lead_id = l.id
      WHERE LOWER(TRIM(COALESCE(c.email, ''))) = ?
    `);

    let newlyLabeled = 0;
    let alreadyLabeled = 0;
    const labeledLeads = [];

    for (const [email, meta] of byEmail.entries()) {
      const matched = findLeadsStmt.all(email);
      for (const row of matched) {
        const tagList = String(row.tags || '')
          .split(',')
          .map(t => t.trim())
          .filter(Boolean);
        if (tagList.includes('email_bounced')) {
          alreadyLabeled++;
          continue;
        }

        const nextTags = [...tagList, 'email_bounced'].join(',');
        db.prepare(`
          UPDATE leads
          SET tags = ?,
              follow_up_at = CASE WHEN last_contact_channel = 'email' AND status NOT IN ('replied', 'won') THEN NULL ELSE follow_up_at END,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(nextTags, row.id);

        Lead.addActivity(row.id, {
          type: 'system',
          channel: 'email',
          title: `Email bounced (auto-synced from ${providerLabel})`,
          details: `Recipient ${email} marked ${meta.event} by ${providerLabel}`
        });

        const updatedLead = Lead.findById(row.id);
        if (updatedLead) {
          eventBus.broadcast('lead:updated', {
            lead: updatedLead,
            action: 'email_bounced',
            email,
            event: meta.event,
            provider: providerLabel.toLowerCase(),
            source: 'resend_sync'
          });
        }

        newlyLabeled++;
        labeledLeads.push({ id: row.id, business_name: row.business_name, email, event: meta.event, provider: providerLabel.toLowerCase() });
      }
    }

    return {
      checkedEmails: byEmail.size,
      newlyLabeled,
      alreadyLabeled,
      labeledLeads
    };
  }

  /**
   * Fetches recent Mailjet message delivery stats and auto-labels permanent bounces/blocks.
   * Soft bounces are counted separately and NOT permanently tagged email_bounced.
   */
  async getMailjetStats(limit = 100) {
    const user = (process.env.MAILJET_SMTP_USER || '').trim();
    const pass = (process.env.MAILJET_SMTP_PASS || '').trim();
    if (!user || !pass || user.includes('your_mailjet') || pass.includes('your_mailjet')) {
      return null;
    }

    const auth = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    const url = `https://api.mailjet.com/v3/REST/message?Limit=${Math.min(1000, limit)}&Sort=ArrivedAt+DESC&ShowContactAlt=true&ShowSubject=true`;
    const res = await fetch(url, { headers: { Authorization: auth } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return null;

    const items = Array.isArray(body?.Data) ? body.Data : [];
    const counts = {
      total: items.length,
      delivered: 0,
      hardBounced: 0,
      softBounced: 0,
      blocked: 0,
      spam: 0,
      bounced: 0
    };
    const permanentBad = [];

    for (const m of items) {
      const s = String(m?.Status || '').toLowerCase();
      if (s === 'sent' || s === 'opened' || s === 'clicked') counts.delivered++;
      else if (s === 'hardbounced') {
        counts.hardBounced++;
        counts.bounced++;
        const clean = sanitizeEmail(m?.ContactAlt).toLowerCase();
        if (clean) permanentBad.push({ email: clean, event: 'hardbounced', subject: m?.Subject || '' });
      } else if (s === 'blocked') {
        counts.blocked++;
        counts.bounced++;
        const clean = sanitizeEmail(m?.ContactAlt).toLowerCase();
        if (clean) permanentBad.push({ email: clean, event: 'blocked', subject: m?.Subject || '' });
      } else if (s === 'spam') {
        counts.spam++;
        counts.bounced++;
        const clean = sanitizeEmail(m?.ContactAlt).toLowerCase();
        if (clean) permanentBad.push({ email: clean, event: 'spam', subject: m?.Subject || '' });
      } else if (s === 'softbounced') {
        counts.softBounced++;
      }
    }

    const bounceSync = this.applyBouncedEmails(permanentBad, 'Mailjet');
    const recent = items
      .filter(m => String(m?.Status || '').toLowerCase() !== 'sent')
      .concat(items.filter(m => String(m?.Status || '').toLowerCase() === 'sent'))
      .slice(0, 12)
      .map(m => ({
        id: String(m.ID || m.UUID),
        to: String(m.ContactAlt || ''),
        subject: String(m.Subject || ''),
        status: String(m.Status || 'sent').toLowerCase(),
        createdAt: String(m.ArrivedAt || '')
      }));

    return {
      counts,
      recent,
      bouncesSynced: bounceSync.newlyLabeled,
      alreadyLabeled: bounceSync.alreadyLabeled,
      labeledLeads: bounceSync.labeledLeads
    };
  }

  async syncAllBounces() {
    const resend = await this.syncResendBounces(3).catch(() => ({ synced: false, newlyLabeled: 0, alreadyLabeled: 0, labeledLeads: [], scannedCount: 0 }));
    const mailjet = await this.getMailjetStats(200).catch(() => null);
    const labeledLeads = [...(resend.labeledLeads || []), ...(mailjet?.labeledLeads || [])];
    return {
      synced: Boolean(resend.synced || mailjet),
      scannedCount: (resend.scannedCount || 0) + (mailjet?.counts?.total || 0),
      newlyLabeled: (resend.newlyLabeled || 0) + (mailjet?.bouncesSynced || 0),
      alreadyLabeled: (resend.alreadyLabeled || 0) + (mailjet?.alreadyLabeled || 0),
      labeledLeads,
      providers: {
        resend: { synced: Boolean(resend.synced), newlyLabeled: resend.newlyLabeled || 0 },
        mailjet: { synced: Boolean(mailjet), newlyLabeled: mailjet?.bouncesSynced || 0, counts: mailjet?.counts || null }
      }
    };
  }

  /**
   * Scans recent Resend emails (up to 3 pages / 300 emails) and auto-labels bounced leads in SQLite.
   */
  async syncResendBounces(maxPages = 3) {
    const apiKey = (process.env.RESEND_API_KEY || process.env.SMTP_PASS || '').trim();
    if (!apiKey.startsWith('re_')) {
      return { synced: false, error: 'RESEND_API_KEY not configured', newlyLabeled: 0, alreadyLabeled: 0, labeledLeads: [] };
    }

    const bouncedEntries = [];
    let after = null;
    let scannedCount = 0;

    for (let page = 0; page < maxPages; page++) {
      const url = after
        ? `https://api.resend.com/emails?limit=100&after=${encodeURIComponent(after)}`
        : 'https://api.resend.com/emails?limit=100';
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}` }
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          synced: false,
          error: body?.message || `Resend API error (${res.status})`,
          newlyLabeled: 0,
          alreadyLabeled: 0,
          labeledLeads: []
        };
      }

      const items = Array.isArray(body?.data) ? body.data : [];
      scannedCount += items.length;
      for (const item of items) {
        const ev = String(item?.last_event || '').toLowerCase();
        if (ev === 'bounced' || ev === 'suppressed' || ev === 'complained') {
          const recipients = Array.isArray(item.to) ? item.to : [item.to];
          for (const r of recipients) {
            const clean = sanitizeEmail(r).toLowerCase();
            if (clean) bouncedEntries.push({ email: clean, event: ev, subject: item.subject || '' });
          }
        }
      }

      if (!body?.has_more || items.length === 0) break;
      after = items[items.length - 1]?.id || null;
      if (!after) break;
    }

    const result = this.applyBouncedEmails(bouncedEntries);
    return {
      synced: true,
      scannedCount,
      ...result
    };
  }

  /**
   * Background poller: automatically syncs Resend + Mailjet bounces into Quarry every 10 minutes.
   */
  startAutoBounceSync(intervalMs = 10 * 60 * 1000) {
    if (this._bounceSyncTimer) return;
    const hasResend = (process.env.RESEND_API_KEY || '').trim().startsWith('re_');
    const hasMailjet = Boolean((process.env.MAILJET_SMTP_USER || '').trim() && (process.env.MAILJET_SMTP_PASS || '').trim());
    if (!hasResend && !hasMailjet) return;

    const run = async () => {
      try {
        const res = await this.syncAllBounces();
        if (res.synced && res.newlyLabeled > 0) {
          console.log(`[Email Auto-Bounce] Auto-labeled ${res.newlyLabeled} bounced/blocked lead(s) in Quarry`);
        }
      } catch (_) {}
    };

    // Initial check 15s after server boot, then every 10 minutes
    setTimeout(run, 15000).unref?.();
    this._bounceSyncTimer = setInterval(run, intervalMs);
    this._bounceSyncTimer.unref?.();
  }

  /**
   * Aggregates sent outbox rows by template_angle with preview-open and reply rates.
   */
  getAbWinnerStats() {
    const rows = db.prepare(`
      SELECT
        COALESCE(NULLIF(TRIM(o.template_angle), ''), 'untagged') AS angle,
        COUNT(*) AS sent,
        COUNT(DISTINCT o.lead_id) AS unique_leads,
        COUNT(DISTINCT CASE WHEN COALESCE(l.preview_opens, 0) > 0 THEN o.lead_id END) AS opened_leads,
        COUNT(DISTINCT CASE WHEN l.status IN ('replied', 'negotiating', 'won', 'closed') THEN o.lead_id END) AS replied_leads
      FROM outbox o
      LEFT JOIN leads l ON l.id = o.lead_id
      WHERE o.status = 'sent'
      GROUP BY angle
      ORDER BY sent DESC
    `).all();

    const items = rows.map(r => {
      const denom = Math.max(1, Number(r.unique_leads) || Number(r.sent) || 1);
      const openRate = Math.round(((Number(r.opened_leads) || 0) / denom) * 1000) / 10;
      const replyRate = Math.round(((Number(r.replied_leads) || 0) / denom) * 1000) / 10;
      return {
        angle: r.angle,
        sent: Number(r.sent) || 0,
        uniqueLeads: Number(r.unique_leads) || 0,
        openedLeads: Number(r.opened_leads) || 0,
        repliedLeads: Number(r.replied_leads) || 0,
        openRate,
        replyRate,
        isWinner: false
      };
    });

    const eligible = items.filter(x => x.sent >= 5);
    if (eligible.length > 0) {
      eligible.sort((a, b) => (b.replyRate - a.replyRate) || (b.openRate - a.openRate) || (b.sent - a.sent));
      eligible[0].isWinner = true;
    }

    return { items, totalSent: items.reduce((s, x) => s + x.sent, 0) };
  }
}

module.exports = new BulkEmailService();
