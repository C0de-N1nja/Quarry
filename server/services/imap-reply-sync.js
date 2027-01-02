const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const db = require('../db/database');
const Lead = require('../models/Lead');
const eventBus = require('./event-bus');
const notificationService = require('./notification-service');

let EmailReplyParser = null;
try {
  const mod = require('email-reply-parser');
  EmailReplyParser = mod.default || mod;
} catch (_) {}

function readSetting(key, fallback = '') {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? String(row.value || '') : fallback;
  } catch {
    return fallback;
  }
}

function writeSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value ?? ''));
}

function getImapConfig({ includeSecret = false } = {}) {
  const host = readSetting('imap_host', process.env.IMAP_HOST || 'imap.gmail.com').trim();
  const port = parseInt(readSetting('imap_port', process.env.IMAP_PORT || '993'), 10) || 993;
  const user = readSetting('imap_user', process.env.IMAP_USER || '').trim();
  const pass = readSetting('imap_pass', process.env.IMAP_PASS || '').trim();
  const enabled = readSetting('imap_enabled', '0') === '1';
  const lastSyncRaw = readSetting('imap_last_sync', '');
  let lastSync = null;
  try {
    lastSync = lastSyncRaw ? JSON.parse(lastSyncRaw) : null;
  } catch {
    lastSync = null;
  }
  const base = {
    host,
    port,
    user,
    enabled,
    hasPassword: Boolean(pass),
    configured: Boolean(host && user && pass),
    lastSync
  };
  return includeSecret ? { ...base, pass } : base;
}

function saveImapConfig(input = {}) {
  if (input.host !== undefined) writeSetting('imap_host', String(input.host || '').trim());
  if (input.port !== undefined) writeSetting('imap_port', String(parseInt(input.port, 10) || 993));
  if (input.user !== undefined) writeSetting('imap_user', String(input.user || '').trim());
  if (input.pass !== undefined && String(input.pass).trim()) {
    writeSetting('imap_pass', String(input.pass).trim());
  }
  if (input.enabled !== undefined) writeSetting('imap_enabled', input.enabled ? '1' : '0');
  return getImapConfig({ includeSecret: false });
}

function isAutoReplyOrBounce(parsed) {
  const headers = parsed?.headers;
  if (headers && typeof headers.get === 'function') {
    const autoSub = String(headers.get('auto-submitted') || '').toLowerCase();
    const prec = String(headers.get('precedence') || '').toLowerCase();
    const xAuto = String(headers.get('x-autoreply') || '').toLowerCase();
    const xAutoResp = String(headers.get('x-autorespond') || '').toLowerCase();
    if (autoSub && autoSub !== 'no') return true;
    if (['bulk', 'junk', 'auto_reply', 'list'].includes(prec)) return true;
    if (xAuto || xAutoResp) return true;
  }
  const fromAddr = String(parsed?.from?.value?.[0]?.address || '').toLowerCase();
  if (/^(mailer-daemon|postmaster|noreply|no-reply|donotreply|auto-reply|bounces?)@/.test(fromAddr)) {
    return true;
  }
  const subj = String(parsed?.subject || '');
  if (/^(automatic reply|auto-?reply|out of office|undeliverable|delivery status notification|returned mail|failure notice)/i.test(subj.trim())) {
    return true;
  }
  const bodyHead = String(parsed?.text || '').slice(0, 400);
  if (/(thank you for contacting|we have received your|this is an automated|do not reply to this|auto-generated|non-treatment-related enquiries)/i.test(bodyHead)) {
    return true;
  }
  return false;
}

function stripQuotedReply(rawText) {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';

  if (EmailReplyParser) {
    try {
      const visible = new EmailReplyParser().read(normalized).getVisibleText();
      if (typeof visible === 'string' && visible.trim()) {
        return visible.trim().slice(0, 3000);
      }
    } catch (_) {}
  }

  const lines = normalized.split('\n');
  const out = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^On .+wrote:\s*$/i.test(trimmed)) break;
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(trimmed)) break;
    if (/^From:\s+.+@.+/.test(trimmed) && out.length > 0) break;
    if (trimmed.startsWith('>')) continue;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, 3000);
}

let syncInFlight = false;

async function syncInboxReplies({ daysBack = 14, maxMessages = 60 } = {}) {
  if (syncInFlight) return { ok: false, error: 'Email reply sync is already running.' };
  const cfg = getImapConfig({ includeSecret: true });
  if (!cfg.configured) {
    return { ok: false, error: 'IMAP is not configured yet. Add your email host, address, and app password in Settings -> Sending Email.' };
  }

  syncInFlight = true;
  const client = new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 993,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
    connectionTimeout: 12000
  });

  const stats = { ok: true, checked: 0, matched: 0, skippedAuto: 0, skippedDup: 0, at: new Date().toISOString() };
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const since = new Date(Date.now() - Math.max(1, Number(daysBack) || 14) * 86400 * 1000);
      const uids = await client.search({ since });
      const recentUids = Array.isArray(uids) ? uids.slice(-Math.max(1, Math.min(150, Number(maxMessages) || 60))) : [];

      for await (const msg of client.fetch(recentUids, { source: true, uid: true })) {
        stats.checked++;
        if (!msg.source) continue;
        const parsed = await simpleParser(msg.source);
        if (isAutoReplyOrBounce(parsed)) {
          stats.skippedAuto++;
          continue;
        }
        const fromAddr = String(parsed.from?.value?.[0]?.address || '').trim().toLowerCase();
        if (!fromAddr || fromAddr === cfg.user.toLowerCase()) continue;

        const leadRow = db.prepare(`
          SELECT l.id, l.business_name, l.status
          FROM contacts c
          JOIN leads l ON l.id = c.lead_id
          WHERE LOWER(TRIM(c.email)) = ?
          ORDER BY l.last_sequence_sent_at DESC, l.id DESC
          LIMIT 1
        `).get(fromAddr);
        if (!leadRow) continue;

        const msgId = String(parsed.messageId || `imap-uid-${msg.uid}`).trim();
        const dup = db.prepare(`
          SELECT id FROM lead_activities
          WHERE lead_id = ? AND channel = 'email' AND details LIKE ?
          LIMIT 1
        `).get(leadRow.id, `%[${msgId}]%`);
        if (dup) {
          stats.skippedDup++;
          continue;
        }

        const subject = String(parsed.subject || '(no subject)').trim();
        const bodyText = stripQuotedReply(parsed.text || '') || '(empty reply body)';
        const details = `From: ${fromAddr} | Subject: ${subject} [${msgId}]\n\n${bodyText}`;

        Lead.addActivity(leadRow.id, {
          type: 'reply',
          channel: 'email',
          title: 'Incoming email reply',
          details
        });
        db.prepare(`
          UPDATE leads
          SET status = CASE WHEN status IN ('won', 'closed') THEN status ELSE 'replied' END,
              follow_up_at = NULL,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(leadRow.id);

        const updated = Lead.findById(leadRow.id);
        if (updated) {
          eventBus.broadcast('lead:updated', { lead: updated });
          eventBus.broadcast('lead:replied', { lead: updated, channel: 'email', source: 'imap_sync' });
        }
        try {
          const preview = bodyText.replace(/\s+/g, ' ').slice(0, 120);
          notificationService.sendNotification(
            'New Email Reply!',
            `${leadRow.business_name} replied: ${preview}`,
            { urgency: 'critical', expireTime: 10000 }
          );
        } catch (_) {}
        stats.matched++;
      }
    } finally {
      lock.release();
    }
    writeSetting('imap_last_sync', JSON.stringify(stats));
    return stats;
  } catch (err) {
    return { ok: false, error: err?.message || 'IMAP sync failed.' };
  } finally {
    syncInFlight = false;
    try { await client.logout(); } catch {}
  }
}

let autoReplyTimer = null;

function startAutoReplySync(intervalMs = 5 * 60 * 1000) {
  if (autoReplyTimer) return;
  const tick = async () => {
    const cfg = getImapConfig({ includeSecret: false });
    if (!cfg.configured || !cfg.enabled) return;
    try {
      const res = await syncInboxReplies({ daysBack: 7, maxMessages: 40 });
      if (res?.ok && res.matched > 0) {
        console.log(`[IMAP Sync] Matched ${res.matched} new human repl${res.matched === 1 ? 'y' : 'ies'} (skipped ${res.skippedAuto} auto, ${res.skippedDup} dup)`);
      }
    } catch (err) {
      console.warn(`[IMAP Sync] Auto-poll error: ${err?.message || err}`);
    }
  };
  const initTimer = setTimeout(() => { void tick(); }, 15000);
  if (initTimer.unref) initTimer.unref();
  autoReplyTimer = setInterval(() => { void tick(); }, intervalMs);
  if (autoReplyTimer.unref) autoReplyTimer.unref();
  console.log(`[IMAP Sync] Auto-reply polling armed (every ${Math.round(intervalMs / 60000)}m)`);
}

module.exports = {
  getImapConfig,
  saveImapConfig,
  syncInboxReplies,
  startAutoReplySync,
  isAutoReplyOrBounce,
  stripQuotedReply
};
