const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const db = require('../db/database');
const Contact = require('../models/Contact');

const MX_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SMTP_TIMEOUT_THRESHOLD = 5;
const SMTP_CIRCUIT_COOLDOWN_MS = 15 * 60 * 1000;

/**
 * EmailVerifierService: Bundled standalone Rust engine (reacherhq/check-if-email-exists)
 * Performs syntax validation, disposable domain checks, DNS MX resolution, and SMTP handshake
 * without sending an actual email. Protects inbox sender reputation from bounces.
 */
class EmailVerifierService {
  constructor() {
    this.binaryPath = this.resolveBinary();
    this.consecutiveSmtpTimeouts = 0;
    this.smtpCircuitOpenUntil = 0;
  }

  resolveBinary() {
    const candidates = [
      process.env.EMAIL_VERIFIER_PATH,
      path.resolve(__dirname, '../tools/email-verifier/check_if_email_exists'),
      path.resolve(__dirname, '../bin/check_if_email_exists'),
      '/usr/local/bin/check_if_email_exists',
      '/usr/bin/check_if_email_exists'
    ].filter(Boolean);

    for (const p of candidates) {
      if (fs.existsSync(p)) {
        try {
          fs.chmodSync(p, 0o755);
        } catch (_) {}
        return p;
      }
    }
    return 'check_if_email_exists';
  }

  isAvailable() {
    return fs.existsSync(this.binaryPath);
  }

  getCachedMx(domain) {
    if (!domain) return null;
    try {
      const row = db.prepare('SELECT has_mx, mx_records_json, checked_at FROM mx_cache WHERE domain = ?').get(domain.toLowerCase());
      if (!row || !row.checked_at) return null;
      const checkedMs = Date.parse(String(row.checked_at).replace(' ', 'T') + (String(row.checked_at).includes('Z') ? '' : 'Z'));
      if (!Number.isFinite(checkedMs) || Date.now() - checkedMs > MX_CACHE_TTL_MS) {
        return null;
      }
      let records = [];
      try {
        const parsed = JSON.parse(row.mx_records_json || '[]');
        records = Array.isArray(parsed) ? parsed : [];
      } catch (_) {}
      return { accepts_mail: row.has_mx === 1, records };
    } catch (_) {
      return null;
    }
  }

  setCachedMx(domain, acceptsMail, records = []) {
    if (!domain) return;
    try {
      db.prepare(`
        INSERT INTO mx_cache (domain, has_mx, mx_records_json, checked_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(domain) DO UPDATE SET
          has_mx = excluded.has_mx,
          mx_records_json = excluded.mx_records_json,
          checked_at = CURRENT_TIMESTAMP
      `).run(domain.toLowerCase(), acceptsMail ? 1 : 0, JSON.stringify(Array.isArray(records) ? records : []));
    } catch (_) {}
  }

  isSmtpCircuitOpen() {
    if (this.smtpCircuitOpenUntil > Date.now()) return true;
    if (this.smtpCircuitOpenUntil !== 0) {
      this.smtpCircuitOpenUntil = 0;
      this.consecutiveSmtpTimeouts = 0;
    }
    return false;
  }

  /**
   * Fast Node.js native DNS MX fallback (with 7-day SQLite mx_cache) if SMTP port 25 times out on restricted ISPs
   */
  async checkMxFallback(domain) {
    const cached = this.getCachedMx(domain);
    if (cached) return cached;
    try {
      const records = await dns.resolveMx(domain);
      if (records && records.length > 0) {
        records.sort((a, b) => a.priority - b.priority);
        const exchanges = records.map(r => r.exchange);
        this.setCachedMx(domain, true, exchanges);
        return {
          accepts_mail: true,
          records: exchanges
        };
      }
      this.setCachedMx(domain, false, []);
      return { accepts_mail: false, records: [] };
    } catch (_) {
      return { accepts_mail: false, records: [] };
    }
  }

  /**
   * Verify an email address via bundled check-if-email-exists binary
   * @param {string} email Target email address
   * @param {number|string|null} leadId Associated lead ID for SQLite persistence
   * @param {object} options Optional flags (timeout, proxy, checkGravatar, etc.)
   */
  async verifyEmail(email, leadId = null, options = {}) {
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return {
        ok: false,
        error: 'Invalid email syntax provided',
        deliverability: 'invalid',
        is_deliverable: false
      };
    }

    const cleanEmail = email.trim().toLowerCase();
    const domain = cleanEmail.split('@')[1];
    const bin = this.resolveBinary();
    const binExists = fs.existsSync(bin);

    const checkGravatar = options.checkGravatar === true ? 'true' : 'false';
    const args = ['--check-gravatar', checkGravatar];

    // Proxy support (useful when running on residential networks with blocked port 25)
    const proxyHost = options.proxyHost || process.env.REACHER_PROXY_HOST;
    const proxyPort = options.proxyPort || process.env.REACHER_PROXY_PORT;
    if (proxyHost) {
      args.push('--proxy-host', proxyHost);
      if (proxyPort) args.push('--proxy-port', String(proxyPort));
      if (process.env.REACHER_PROXY_USER) args.push('--proxy-username', process.env.REACHER_PROXY_USER);
      if (process.env.REACHER_PROXY_PASS) args.push('--proxy-password', process.env.REACHER_PROXY_PASS);
    }

    args.push(cleanEmail);

    let rawOutput = null;
    let execTimedOut = false;
    const circuitOpen = !proxyHost && this.isSmtpCircuitOpen();

    if (binExists && !circuitOpen) {
      try {
        rawOutput = await new Promise((resolve, reject) => {
          const timeoutMs = options.timeoutMs || 7000; // 7s timeout
          execFile(bin, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
            if (err) {
              if (err.killed || err.signal === 'SIGTERM') {
                execTimedOut = true;
              }
              // Even if it exited with code or timed out, check if stdout contains JSON
              if (stdout && stdout.trim().startsWith('{')) {
                return resolve(stdout.trim());
              }
              return reject(err);
            }
            resolve(stdout ? stdout.trim() : null);
          });
        });
      } catch (err) {
        // Continue to fallback
      }
      if (execTimedOut) {
        this.consecutiveSmtpTimeouts++;
        if (this.consecutiveSmtpTimeouts >= SMTP_TIMEOUT_THRESHOLD) {
          this.smtpCircuitOpenUntil = Date.now() + SMTP_CIRCUIT_COOLDOWN_MS;
        }
      } else if (rawOutput) {
        this.consecutiveSmtpTimeouts = 0;
      }
    }

    let parsed = null;
    if (rawOutput) {
      try {
        parsed = JSON.parse(rawOutput);
      } catch (_) {}
    }

    // Determine deliverability metrics
    let reachability = 'unknown';
    let isDeliverable = false;
    let isCatchAll = false;
    let isDisposable = false;
    let isRoleAccount = false;
    let mxAcceptsMail = false;
    let mxRecords = [];
    let gravatarUrl = null;

    if (parsed) {
      reachability = parsed.is_reachable || 'unknown';
      isDeliverable = parsed.smtp?.is_deliverable === true;
      isCatchAll = parsed.smtp?.is_catch_all === true;
      isDisposable = parsed.misc?.is_disposable === true;
      isRoleAccount = parsed.misc?.is_role_account === true;
      mxAcceptsMail = parsed.mx?.accepts_mail === true;
      mxRecords = Array.isArray(parsed.mx?.records) ? parsed.mx.records : [];
      gravatarUrl = parsed.misc?.gravatar_url || null;
      this.setCachedMx(domain, mxAcceptsMail, mxRecords);

      // Refine unknown if MX is valid and syntax is clean
      if (reachability === 'unknown' && mxAcceptsMail && !isDisposable) {
        reachability = 'risky'; // Mail server exists, but port 25 was blocked/filtered
      }
    } else {
      // Fallback: cached Node native DNS MX check + basic syntax check
      const syntaxValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail);
      const mx = syntaxValid ? await this.checkMxFallback(domain) : { accepts_mail: false, records: [] };
      mxAcceptsMail = mx.accepts_mail;
      mxRecords = mx.records;
      reachability = mxAcceptsMail ? 'risky' : 'invalid';
      isDeliverable = mxAcceptsMail;
    }

    const result = {
      ok: true,
      email: cleanEmail,
      reachability, // 'safe' | 'risky' | 'invalid' | 'unknown'
      is_deliverable: isDeliverable,
      is_catch_all: isCatchAll,
      is_disposable: isDisposable,
      is_role_account: isRoleAccount,
      mx_accepts_mail: mxAcceptsMail,
      mx_records: mxRecords,
      gravatar_url: gravatarUrl,
      verified_via: parsed ? 'reacher-cli-rust' : (circuitOpen ? 'mx-circuit-breaker' : 'dns-fallback'),
      checked_at: new Date().toISOString()
    };

    // Persist to database if leadId provided
    if (leadId) {
      try {
        Contact.upsert({
          lead_id: Number(leadId),
          email: cleanEmail,
          is_mx_valid: mxAcceptsMail ? 1 : 0,
          email_deliverability: reachability,
          email_intel: JSON.stringify(result),
          avatar_url: gravatarUrl
        });
      } catch (dbErr) {
        console.error(`[EmailVerifierService] DB persistence error for lead ${leadId}:`, dbErr.message);
      }
    }

    return result;
  }
}

module.exports = new EmailVerifierService();
