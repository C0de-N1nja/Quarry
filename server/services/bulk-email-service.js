const nodemailer = require('nodemailer');
const db = require('../db/database');
const templateRegistry = require('./template-registry-service');

const BLOCKED_EMAIL_LOCAL_PARTS = new Set([
  'example', 'test', 'testing', 'yourname', 'your-email', 'youremail', 'email',
  'name', 'user', 'username', 'sample', 'demo', 'placeholder', 'someone',
  'noreply', 'no-reply', 'no_reply', 'donotreply', 'do-not-reply', 'do_not_reply',
  'mailer-daemon', 'postmaster', 'hostmaster', 'bounce', 'bounces', 'abuse', 'spam'
]);

const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'domain.com', 'yourdomain.com',
  'email.com', 'test.com', 'mysite.com', 'company.com', 'website.com',
  'localhost', 'wixpress.com', 'sentry.io', 'sentry-next.wixpress.com',
  'wordpress.org', 'w3.org', 'schema.org', 'gravatar.com', 'cloudflare.com',
  'google.com', 'facebook.com', 'instagram.com', 'twitter.com', 'linkedin.com'
]);

function getJunkEmailReason(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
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
  return null;
}

class BulkEmailService {
  /**
   * Returns SMTP configuration status without exposing credentials.
   */
  getStatus() {
    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT) || 587;
    const user = (process.env.SMTP_USER || '').trim();
    const pass = (process.env.SMTP_PASS || '').trim();
    const from = (process.env.FROM_EMAIL || user || '').trim();
    const configured = Boolean(host && user && pass && !pass.includes('your_smtp_password'));

    return {
      configured,
      host: host || null,
      port,
      from: from || null
    };
  }

  /**
   * Creates a Nodemailer SMTP transporter from .env credentials.
   */
  createTransporter() {
    const status = this.getStatus();
    if (!status.configured) {
      throw new Error('SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and FROM_EMAIL in .env');
    }

    return nodemailer.createTransport({
      host: process.env.SMTP_HOST.trim(),
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.SMTP_USER.trim(),
        pass: process.env.SMTP_PASS.trim()
      }
    });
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
    const status = this.getStatus();
    if (!dryRun && !status.configured) {
      return {
        configured: false,
        sentCount: 0,
        skippedCount: leads.length,
        failedCount: 0,
        error: 'SMTP is not configured in .env (SMTP_HOST, SMTP_USER, SMTP_PASS)',
        results: []
      };
    }

    const transporter = dryRun ? null : this.createTransporter();
    const fromAddress = (process.env.FROM_EMAIL || process.env.SMTP_USER || 'outreach@quarry.local').trim();
    const delayMs = Math.max(0, Math.min(60000, Number(options.delayMs ?? 1500)));
    const override = (options.subject !== undefined || options.body !== undefined)
      ? { subject: options.subject, body: options.body }
      : null;

    const results = [];
    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < leads.length; i++) {
      const lead = leads[i];
      const email = String(lead.email || '').trim();
      const rendered = templateRegistry.renderForLead('email', lead, override);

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

      if (dryRun) {
        sentCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          subject: rendered.subject,
          previewUrl: rendered.previewUrl,
          status: 'dry_run_ok'
        });
        continue;
      }

      try {
        const info = await transporter.sendMail({
          from: fromAddress,
          to: email,
          subject: rendered.subject || `Quick website preview for ${lead.business_name}`,
          text: rendered.body
        });

        sentCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          messageId: info.messageId,
          status: 'sent'
        });

        // Mark lead as messaged in SQLite (never move backwards from replied/won)
        if (lead.id && /^\d+$/.test(String(lead.id))) {
          try {
            db.prepare(`
              UPDATE leads
              SET status = CASE WHEN status IN ('replied', 'won') THEN status ELSE 'messaged' END,
                  contacted_at = CURRENT_TIMESTAMP,
                  last_contact_channel = 'email',
                  updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `).run(Number(lead.id));
          } catch (_) {}
        }

        if (delayMs > 0 && i < leads.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      } catch (err) {
        failedCount++;
        results.push({
          leadId: lead.id,
          businessName: lead.business_name,
          email,
          status: 'failed',
          reason: err.message || 'SMTP send failed'
        });
      }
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
}

module.exports = new BulkEmailService();
