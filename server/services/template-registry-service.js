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
    body: `Hi {{BUSINESS_NAME}}, quick question regarding {{CATEGORY}} in {{CITY}}.\n\nI noticed your strong {{RATING}} rating on Google Maps ({{REVIEWS}} reviews), so we drafted a working website preview specifically for {{BUSINESS_NAME}}:\n{{PREVIEW_URL}}\n\nWould you be open to taking a quick 2-minute look?`
  },
  email: {
    channel: 'email',
    subject: 'Quick website preview for {{BUSINESS_NAME}} ({{CITY}})',
    body: `Hi {{BUSINESS_NAME}} Team,\n\nI came across your Google Maps profile for {{CATEGORY}} in {{CITY}} ({{RATING}} rating across {{REVIEWS}} reviews).\n\nWe put together an interactive website preview tailored specifically to {{BUSINESS_NAME}} so you can capture more direct quote and appointment requests:\n{{PREVIEW_URL}}\n\nWould you be open to a quick 2-minute look this week?\n\nBest regards,\nQuarry Outreach Team`
  },
  instagram: {
    channel: 'instagram',
    subject: '',
    body: `Hey {{BUSINESS_NAME}}! Love your work in {{CITY}}. We put together a quick custom website preview for your business here: {{PREVIEW_URL}} — mind if I send over a 60-sec walkthrough?`
  },
  facebook: {
    channel: 'facebook',
    subject: '',
    body: `Hi {{BUSINESS_NAME}} team! Saw your great reviews in {{CITY}} and built a custom website concept for your business so local customers can book directly: {{PREVIEW_URL}} — let me know what you think!`
  },
  linkedin: {
    channel: 'linkedin',
    subject: '',
    body: `Hi {{BUSINESS_NAME}} team — noticed your strong local reputation for {{CATEGORY}} in {{CITY}}. We drafted a tailored website preview for your practice/business: {{PREVIEW_URL}}. Happy to share the details if this is on your radar.`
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
      if (exact) return exact;
    }

    const haystack = `${lead.category || ''} ${lead.business_name || ''}`.toLowerCase();
    for (const tpl of templates) {
      if ((tpl.keywords || []).some(kw => haystack.includes(String(kw).toLowerCase()))) {
        return tpl;
      }
    }

    return {
      niche: 'default',
      label: 'Default Showcase',
      liveUrl: process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app',
      authMode: 'auto'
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

    const vars = {
      BUSINESS_NAME: lead.business_name || 'there',
      CITY: lead.city || 'your area',
      CATEGORY: lead.category || 'local services',
      RATING: lead.rating ? `${Number(lead.rating).toFixed(1)}★` : '5.0★',
      REVIEWS: lead.reviews_count !== undefined && lead.reviews_count !== null ? String(lead.reviews_count) : '0',
      PREVIEW_URL: lead.preview_url || (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app')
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
}

module.exports = new TemplateRegistryService();
