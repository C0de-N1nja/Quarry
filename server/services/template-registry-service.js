const fs = require('fs');
const path = require('path');
const db = require('../db/database');

const TEMPLATES_ROOT = path.join(__dirname, '../../templates');
const REGISTRY_PATH = path.join(TEMPLATES_ROOT, 'registry.json');

// Ensure SQLite table for multi-channel outreach templates exists
db.exec(`
  CREATE TABLE IF NOT EXISTS channel_templates (
    channel TEXT PRIMARY KEY,
    subject TEXT DEFAULT '',
    body TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

const DEFAULT_CHANNEL_TEMPLATES = {
  whatsapp: {
    channel: 'whatsapp',
    subject: '',
    body: `Hi {{BUSINESS_NAME}}, I came across your business in {{CITY}} and put together a sample website for you to look at: {{PREVIEW_URL}}\n\nLet me know what you think.`
  },
  email: {
    channel: 'email',
    subject: 'Made a sample website for {{BUSINESS_NAME}}',
    body: `Hi {{BUSINESS_NAME}} team,\n\nI came across your business in {{CITY}} and looked at your page. I noticed {{DETECTED_PROBLEM}}.\n\nI put together a cleaner sample website for {{BUSINESS_NAME}} so you can see how it looks on a phone:\n{{PREVIEW_URL}}\n\nIf you like it, I can swap in your real photos and details and put it live for you. Just reply and let me know.\n\nBest,\n{{SENDER_NAME}}`
  },
  instagram: {
    channel: 'instagram',
    subject: '',
    body: `Hey {{BUSINESS_NAME}}, I came across your page in {{CITY}} and put together a quick sample website for you. Mind if I send the link here?`
  },
  facebook: {
    channel: 'facebook',
    subject: '',
    body: `Hi {{BUSINESS_NAME}}, I came across your business in {{CITY}} and put together a quick sample website for you. Okay if I share the link?`
  },
  linkedin: {
    channel: 'linkedin',
    subject: '',
    body: `Hi {{BUSINESS_NAME}} team, I came across your business in {{CITY}} and put together a quick sample website for you. Would you like me to send the link over?`
  }
};

// Seed default channel templates if missing
const insertDefaultStmt = db.prepare(`
  INSERT OR IGNORE INTO channel_templates (channel, subject, body)
  VALUES (@channel, @subject, @body)
`);
for (const tpl of Object.values(DEFAULT_CHANNEL_TEMPLATES)) {
  insertDefaultStmt.run(tpl);
}

// Upgrade any legacy or tech-heavy default channel templates to plain business-owner copy
try {
  db.prepare(`
    UPDATE channel_templates
    SET subject = ?, body = ?, updated_at = CURRENT_TIMESTAMP
    WHERE channel = 'email' AND (
      body LIKE '%Quarry Outreach Team%'
      OR body LIKE '%We put together%'
      OR body LIKE '%{{AUDIT_SCORE_TAG}}%'
      OR body LIKE '%connect it to your domain%'
      OR subject = 'Missing local bookings for {{BUSINESS_NAME}} ({{CITY}})'
    )
  `).run(DEFAULT_CHANNEL_TEMPLATES.email.subject, DEFAULT_CHANNEL_TEMPLATES.email.body);
  db.prepare(`
    UPDATE channel_templates
    SET body = ?, updated_at = CURRENT_TIMESTAMP
    WHERE channel = 'whatsapp' AND (body LIKE '%we drafted%' OR body LIKE '%{{RATING}}★ rating%')
  `).run(DEFAULT_CHANNEL_TEMPLATES.whatsapp.body);
} catch (_) {}

// Upgrade legacy unmodified social DM #1 templates that included {{PREVIEW_URL}} (and em-dashes) to link-free openers
try {
  const upgradeSocial = db.prepare(`
    UPDATE channel_templates
    SET body = ?, updated_at = CURRENT_TIMESTAMP
    WHERE channel = ? AND body IN (?, ?)
  `);
  upgradeSocial.run(
    DEFAULT_CHANNEL_TEMPLATES.instagram.body,
    'instagram',
    'Hey {{BUSINESS_NAME}}! Saw your {{RATING}}★ reviews in {{CITY}}, but customers searching Google are slipping to competitors without a fast booking site. Built a quick preview for you here: {{PREVIEW_URL}} - I can help you launch it if you want.',
    'Hey {{BUSINESS_NAME}}! Love your work in {{CITY}}. We put together a quick custom website preview for your business here: {{PREVIEW_URL}} \u2014 mind if I send over a 60-sec walkthrough?'
  );
  upgradeSocial.run(
    DEFAULT_CHANNEL_TEMPLATES.facebook.body,
    'facebook',
    'Hey {{BUSINESS_NAME}} team! Saw your {{RATING}}★ reviews in {{CITY}}, but local customers searching online are missing a fast way to book with you. I put together a live preview here: {{PREVIEW_URL}} - I can help you fix that if you want.',
    'Hi {{BUSINESS_NAME}} team! Saw your great reviews in {{CITY}} and built a custom website concept for your business so local customers can book directly: {{PREVIEW_URL}} \u2014 let me know what you think!'
  );
  upgradeSocial.run(
    DEFAULT_CHANNEL_TEMPLATES.linkedin.body,
    'linkedin',
    'Hi {{BUSINESS_NAME}} team, noticed your strong {{RATING}}★ reputation in {{CITY}}, but high-intent local searchers are bouncing to competitors without a conversion-ready site. I built a tailored preview here: {{PREVIEW_URL}} - happy to help you launch it if you want.',
    'Hi {{BUSINESS_NAME}} team \u2014 noticed your strong local reputation for {{CATEGORY}} in {{CITY}}. We drafted a tailored website preview for your practice/business: {{PREVIEW_URL}}. Happy to share the details if this is on your radar.'
  );
} catch (_) {}

const PRESERVE_UPPER = new Set([
  'LLC', 'FZCO', 'FZE', 'LTD', 'INC', 'UAE', 'UK', 'USA', 'US', 'JLT', 'DIFC', 'DMCC', 'VIP', 'HQ', '3D', 'MD', 'DDS', 'DMD', 'II', 'III'
]);

function cleanBusinessNameForPitch(rawName) {
  let s = String(rawName || '').trim();
  if (!s) return 'there';

  const splitters = [/\s*\|\s*/, /\s+[-\u2013\u2014]\s+/, /\s+-[A-Z0-9]/, /\s*:\s+/, /\s+@\s+/, /\s*\(/];
  for (const re of splitters) {
    const m = s.match(re);
    if (m && m.index !== undefined && m.index >= 4) {
      s = s.slice(0, m.index).trim();
    }
  }

  s = s.replace(/[\s|,\-\u2013\u2014:\/]+$/, '').trim();
  if (!s) return String(rawName || '').trim() || 'there';

  const letters = s.replace(/[^A-Za-z]/g, '');
  const upperCount = (s.match(/[A-Z]/g) || []).length;
  if (letters.length >= 4 && upperCount / letters.length >= 0.85) {
    s = s
      .split(/\s+/)
      .map((word, idx) => {
        const bare = word.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (PRESERVE_UPPER.has(bare)) return word.toUpperCase();
        const lower = word.toLowerCase();
        if (idx > 0 && ['and', 'of', 'the', 'for', 'in', 'at', 'by', 'to'].includes(lower)) {
          return lower;
        }
        return lower.replace(/^([^A-Za-z]*)([a-z])/, (_, pre, ch) => pre + ch.toUpperCase());
      })
      .join(' ');
  }

  return s;
}

class TemplateRegistryService {
  /**
   * Loads registry.json and merges any discovered folders inside /templates/<niche>.
   */
  listNicheTemplates() {
    let saved = [];
    try {
      if (fs.existsSync(REGISTRY_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
        if (Array.isArray(parsed.templates)) saved = parsed.templates;
      }
    } catch (_) {}

    const byNiche = new Map();
    for (const item of saved) {
      if (item && item.niche) {
        byNiche.set(String(item.niche).toLowerCase(), {
          niche: String(item.niche).toLowerCase(),
          label: item.label || item.niche,
          keywords: Array.isArray(item.keywords) ? item.keywords : [String(item.niche).toLowerCase()],
          localPath: item.localPath || `templates/${item.niche}`,
          liveUrl: item.liveUrl || (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app'),
          authMode: item.authMode || 'auto',
          existsLocally: fs.existsSync(path.join(__dirname, '../..', item.localPath || `templates/${item.niche}`))
        });
      }
    }

    // Auto-discover any new niche folders added inside templates/
    try {
      if (fs.existsSync(TEMPLATES_ROOT)) {
        const entries = fs.readdirSync(TEMPLATES_ROOT, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
          const nicheKey = entry.name.toLowerCase();
          if (!byNiche.has(nicheKey)) {
            byNiche.set(nicheKey, {
              niche: nicheKey,
              label: entry.name.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
              keywords: [nicheKey],
              localPath: `templates/${entry.name}`,
              liveUrl: process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app',
              authMode: 'auto',
              existsLocally: true
            });
          }
        }
      }
    } catch (_) {}

    return Array.from(byNiche.values());
  }

  /**
   * Saves or updates a niche template's live Vercel URL inside templates/registry.json.
   */
  upsertNicheTemplate({ niche, label, liveUrl, keywords, localPath, authMode = 'auto' }) {
    const cleanNiche = String(niche || '').toLowerCase().trim();
    if (!cleanNiche) throw new Error('niche is required');

    const current = this.listNicheTemplates();
    const idx = current.findIndex(t => t.niche === cleanNiche);
    const record = {
      niche: cleanNiche,
      label: label || (idx >= 0 ? current[idx].label : cleanNiche),
      keywords: Array.isArray(keywords) && keywords.length > 0
        ? keywords
        : (idx >= 0 ? current[idx].keywords : [cleanNiche]),
      localPath: localPath || (idx >= 0 ? current[idx].localPath : `templates/${cleanNiche}`),
      liveUrl: String(liveUrl || '').trim().replace(/\/+$/, '') || (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app'),
      authMode
    };

    if (idx >= 0) current[idx] = { ...current[idx], ...record };
    else current.push(record);

    fs.mkdirSync(TEMPLATES_ROOT, { recursive: true });
    fs.writeFileSync(REGISTRY_PATH, JSON.stringify({ templates: current }, null, 2), 'utf8');
    return record;
  }

  /**
   * Matches a lead to the best niche template URL (or uses an explicit nicheOverride).
   */
  matchTemplateForLead(lead = {}, nicheOverride = null) {
    const templates = this.listNicheTemplates();
    if (nicheOverride) {
      const exact = templates.find(t => t.niche === String(nicheOverride).toLowerCase().trim());
      if (exact) return { ...exact, matched: true };
    }

    const haystack = `${lead.category || ''} ${lead.business_name || ''}`.toLowerCase();
    for (const tpl of templates) {
      if ((tpl.keywords || []).some(kw => haystack.includes(String(kw).toLowerCase()))) {
        return { ...tpl, matched: true };
      }
    }

    return {
      niche: 'default',
      label: 'Default Showcase',
      liveUrl: process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app',
      authMode: 'auto',
      matched: false
    };
  }

  /**
   * Lists all 5 channel message templates.
   */
  listChannelTemplates() {
    const rows = db.prepare('SELECT channel, subject, body, updated_at FROM channel_templates ORDER BY channel ASC').all();
    const map = {};
    for (const row of rows) {
      map[row.channel] = row;
    }
    return map;
  }

  /**
   * Updates a channel's outreach message template.
   */
  saveChannelTemplate(channel, { subject = '', body }) {
    const cleanChannel = String(channel || '').toLowerCase().trim();
    if (!['whatsapp', 'email', 'instagram', 'facebook', 'linkedin'].includes(cleanChannel)) {
      throw new Error(`Unsupported channel: ${channel}`);
    }
    if (!body || !String(body).trim()) {
      throw new Error('Template body is required');
    }

    db.prepare(`
      INSERT INTO channel_templates (channel, subject, body, updated_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(channel) DO UPDATE SET
        subject = excluded.subject,
        body = excluded.body,
        updated_at = CURRENT_TIMESTAMP
    `).run(cleanChannel, String(subject || ''), String(body));

    return db.prepare('SELECT channel, subject, body, updated_at FROM channel_templates WHERE channel = ?').get(cleanChannel);
  }

  /**
   * Renders a personalized outreach message and direct launch URL for a single lead.
   */
  renderForLead(channel, lead, customOverride = null) {
    const cleanChannel = String(channel || 'whatsapp').toLowerCase().trim();
    const stored = db.prepare('SELECT subject, body FROM channel_templates WHERE channel = ?').get(cleanChannel)
      || DEFAULT_CHANNEL_TEMPLATES[cleanChannel]
      || DEFAULT_CHANNEL_TEMPLATES.whatsapp;

    const rawSubject = customOverride?.subject !== undefined ? customOverride.subject : (stored.subject || '');
    const rawBody = customOverride?.body !== undefined ? customOverride.body : stored.body;

    const noWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;
    const issues = [];
    if (lead.sig_ad_leaking === 'problem') issues.push('people clicking your ads do not have a quick way to call or book');
    if (lead.sig_no_ssl === 'problem') issues.push('browsers show a "Not Secure" warning when customers open your website');
    if (lead.sig_not_mobile === 'problem') issues.push('the website is hard to read and tap on a phone');
    if (lead.sig_no_booking === 'problem') issues.push('customers cannot request an appointment right from the page');
    if (lead.sig_no_form === 'problem') issues.push('there is no quick inquiry form for new customers');
    if (lead.sig_outdated === 'problem') issues.push('the website looks a bit dated compared to other local businesses');
    if (lead.sig_no_call === 'problem') issues.push('customers on their phone cannot tap once to call you');
    if (lead.sig_diy_builder === 'problem') issues.push('the site looks like a basic template rather than an established business');
    const detectedProblem = noWeb
      ? 'you do not have a website linked on Google yet'
      : (issues.length > 0 ? issues.slice(0, 2).join(' and ') : 'it takes too many steps for someone on their phone to call or book with you');
    const hasScore = lead.audit_overall_score !== null && lead.audit_overall_score !== undefined;

    const envSender = (process.env.SENDER_NAME || '').trim();
    const rawFrom = (process.env.FROM_EMAIL || '').trim().replace(/^["']|["']$/g, '');
    const parsedFromName = rawFrom.match(/^([^<@]+?)\s*</)?.[1]?.trim() || '';
    const senderName = envSender || parsedFromName || 'Your Name';

    const vars = {
      BUSINESS_NAME: cleanBusinessNameForPitch(lead.business_name),
      CITY: lead.city || 'your area',
      CATEGORY: lead.category || 'local services',
      RATING: lead.rating ? `${Number(lead.rating).toFixed(1)}★` : '5.0★',
      REVIEWS: lead.reviews_count !== undefined && lead.reviews_count !== null ? String(lead.reviews_count) : '0',
      PREVIEW_URL: lead.preview_url || (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app'),
      DETECTED_PROBLEM: detectedProblem,
      AUDIT_SCORE: hasScore ? String(lead.audit_overall_score) : '',
      AUDIT_SCORE_TAG: hasScore ? ` (score: ${lead.audit_overall_score}/100)` : '',
      SENDER_NAME: senderName
    };

    const interpolate = (str) => String(str || '').replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] !== undefined ? vars[key] : '');
    const subject = interpolate(rawSubject);
    const body = interpolate(rawBody);

    const digits = String(lead.phone_e164 || lead.phone || '').replace(/\D/g, '');
    let actionUrl = null;
    if (cleanChannel === 'whatsapp') {
      actionUrl = digits
        ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}`
        : `https://wa.me/?text=${encodeURIComponent(body)}`;
    } else if (cleanChannel === 'email') {
      actionUrl = `mailto:${lead.email || ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    } else if (cleanChannel === 'instagram') {
      actionUrl = lead.instagram_url || `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(lead.business_name || '')}`;
    } else if (cleanChannel === 'facebook') {
      actionUrl = lead.facebook_url || `https://www.facebook.com/search/top/?q=${encodeURIComponent(lead.business_name || '')}`;
    } else if (cleanChannel === 'linkedin') {
      actionUrl = lead.linkedin_url || `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(lead.business_name || '')}`;
    }

    return {
      leadId: lead.id,
      businessName: lead.business_name,
      channel: cleanChannel,
      previewUrl: vars.PREVIEW_URL,
      subject,
      body,
      actionUrl,
      hasDirectTarget: Boolean(
        (cleanChannel === 'whatsapp' && digits.length >= 7) ||
        (cleanChannel === 'email' && lead.email) ||
        (cleanChannel === 'instagram' && lead.instagram_url) ||
        (cleanChannel === 'facebook' && lead.facebook_url) ||
        (cleanChannel === 'linkedin' && lead.linkedin_url)
      )
    };
  }

  /**
   * Renders a spam-safe follow-up email (Hot Preview Open, Msg 2 bump, or Msg 3 breakup).
   */
  renderFollowUpEmail(lead, nextStep = 2) {
    const name = cleanBusinessNameForPitch(lead.business_name);
    const link = lead.preview_url || (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app');
    const opens = Number(lead.preview_opens) || 0;
    const envSender = (process.env.SENDER_NAME || '').trim();
    const rawFrom = (process.env.FROM_EMAIL || '').trim().replace(/^["']|["']$/g, '');
    const parsedFromName = rawFrom.match(/^([^<@]+?)\s*</)?.[1]?.trim() || '';
    const senderName = envSender || parsedFromName || 'Your Name';

    if (opens > 0) {
      return {
        subject: `Thoughts on the ${name} sample site?`,
        body: `Hi ${name} team,\n\nI saw someone on your side opened the sample website I put together for ${name} ${opens > 1 ? 'a couple of times' : 'recently'}:\n${link}\n\nDid you want any changes to the services, photos, or contact buttons before we put it live?\n\nBest,\n${senderName}`,
        previewUrl: link
      };
    }

    if (nextStep >= 3) {
      return {
        subject: `Last note about ${name}'s sample site`,
        body: `Hi ${name} team,\n\nI will not keep bothering you after this. The sample website I put together for ${name} is still up here whenever you have a minute:\n${link}\n\nWishing you a great week either way.\n\nBest,\n${senderName}`,
        previewUrl: link
      };
    }

    return {
      subject: `Quick follow-up on ${name}'s sample site`,
      body: `Hi ${name} team,\n\nJust checking in in case my last email got buried. I put together a quick sample website for ${name} here:\n${link}\n\nHappy to change anything or put it live if you like how it looks. Worth a quick look?\n\nBest,\n${senderName}`,
      previewUrl: link
    };
  }
}

module.exports = new TemplateRegistryService();
