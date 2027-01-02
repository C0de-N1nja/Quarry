const db = require('../db/database');
const previewLinkService = require('./preview-link-service');
const templateRegistry = require('./template-registry-service');
const eventBus = require('./event-bus');
const notificationService = require('./notification-service');
const Lead = require('../models/Lead');

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const NOTION_TIMEOUT_MS = 20000;
const NOTION_MAX_RETRIES = 4;
const CACHE_TTL_MS = 5 * 60 * 1000;

const DB_PATTERNS = {
  leads: /ongoing\s+leads|client\s+campaigns|leads\s*(&|and)?\s*campaigns|quarry\s+leads/i,
  templates: /website\s+templates|live\s+demos|preview\s+templates/i,
  portfolio: /projects\s*(&|and)?\s*products|master\s+portfolio|portfolio/i,
  regions: /regions|target\s+regions|regional\s+operations/i
};

const BUILTIN_TEMPLATES = [
  {
    id: 'builtin-flooring',
    name: 'Flooring & Tiling Showcase',
    category: 'Flooring & Tiling',
    liveUrl: `${(process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app').replace(/\/+$/, '')}/flooring-and-tiling`,
    auth: process.env.PREVIEW_SIGNING_SECRET ? 'Encrypted Token (?token=)' : 'Business ID (?businessId=)',
    status: 'Live',
    source: 'built-in'
  },
  {
    id: 'builtin-roofing',
    name: 'Roofing & Exterior Showcase',
    category: 'Roofing',
    liveUrl: `${(process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app').replace(/\/+$/, '')}/roofing`,
    auth: process.env.PREVIEW_SIGNING_SECRET ? 'Encrypted Token (?token=)' : 'Business ID (?businessId=)',
    status: 'Live',
    source: 'built-in'
  },
  {
    id: 'builtin-general',
    name: 'Local Trade Universal Demo',
    category: 'General',
    liveUrl: (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app').replace(/\/+$/, ''),
    auth: process.env.PREVIEW_SIGNING_SECRET ? 'Encrypted Token (?token=)' : 'Business ID (?businessId=)',
    status: 'Live',
    source: 'built-in'
  }
];

const BOT_SCANNER_UA_PATTERN = /googleimageproxy|facebookexternalhit|facebot|slackbot|whatsapp|outlook|bytespider|headlesschrome|python-requests|curl|wget|phantomjs|puppeteer|playwright|safelinks|barracuda|mimecast|proofpoint|microsoft office|linkpreview|embedly|bingpreview|skypeuripreview|go-http-client|axios|node-fetch|undici|twitterbot|linkedinbot|discordbot|telegrambot|googlebot|bingbot|applebot|crawler|spider|preview/i;

function isScannerUserAgent(ua) {
  const s = String(ua || '').trim();
  if (!s) return true;
  return BOT_SCANNER_UA_PATTERN.test(s);
}

function detectBurstOpenMinutes(items, threshold = 3) {
  const counts = new Map();
  for (const item of (items || [])) {
    const ts = String(item?.lastOpenedAt || '');
    if (ts.length < 16) continue;
    const minuteKey = ts.slice(0, 16);
    const idKey = String(item?.id || item?.businessId || item?.notionPageId || '');
    if (!counts.has(minuteKey)) counts.set(minuteKey, new Set());
    counts.get(minuteKey).add(idKey || Math.random());
  }
  const burstMinutes = new Set();
  for (const [minuteKey, ids] of counts.entries()) {
    if (ids.size >= threshold) burstMinutes.add(minuteKey);
  }
  return burstMinutes;
}

class NotionService {
  constructor() {
    this._dbIdCache = new Map();
    this._schemaCache = new Map();
  }

  _tokenCacheKey(tokenOverride = null) {
    const t = this.resolveToken(tokenOverride) || 'none';
    return t.slice(-10);
  }

  /**
   * Resolves Notion Bearer token from per-request header first, then server env.
   */
  resolveToken(tokenOverride = null) {
    const raw = (tokenOverride && String(tokenOverride).trim()) || (process.env.NOTION_API_KEY && String(process.env.NOTION_API_KEY).trim()) || '';
    return raw || null;
  }

  /**
   * Direct Notion REST API v1 fetch wrapper with 20s timeout and automatic retry/backoff
   * on HTTP 429 rate limits, 5xx server hiccups, and transient network timeouts.
   */
  async notionRequest(endpoint, { method = 'GET', body = null, token = null } = {}) {
    const authToken = this.resolveToken(token);
    if (!authToken) {
      throw new Error('Notion API key is not configured (set NOTION_API_KEY or pass x-notion-key header)');
    }

    const headers = {
      Authorization: `Bearer ${authToken}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json'
    };

    const payload = body !== null ? JSON.stringify(body) : null;
    let lastError = null;

    for (let attempt = 0; attempt <= NOTION_MAX_RETRIES; attempt++) {
      try {
        const options = {
          method,
          headers,
          signal: AbortSignal.timeout(NOTION_TIMEOUT_MS)
        };
        if (payload !== null) {
          options.body = payload;
        }

        const response = await fetch(`${NOTION_API_BASE}${endpoint}`, options);
        const data = await response.json().catch(() => ({}));

        if (response.ok) {
          return data;
        }

        const isRetryableStatus = response.status === 429 || response.status >= 500;
        if (isRetryableStatus && attempt < NOTION_MAX_RETRIES) {
          const retryAfterSec = parseFloat(response.headers.get('retry-after') || '');
          const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(10000, Math.ceil(retryAfterSec * 1000) + 150)
            : Math.min(8000, 700 * Math.pow(2, attempt) + Math.floor(Math.random() * 250));
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }

        const msg = data.message || `Notion API HTTP ${response.status}`;
        const err = new Error(msg);
        err.status = response.status;
        err.code = data.code || 'notion_api_error';
        throw err;
      } catch (err) {
        lastError = err;
        const isTransientNet = !err.status && (
          err.name === 'TimeoutError' ||
          err.name === 'AbortError' ||
          /fetch failed|network|econnreset|etimedout|socket/i.test(String(err.message || ''))
        );
        if (isTransientNet && attempt < NOTION_MAX_RETRIES) {
          const waitMs = Math.min(6000, 600 * Math.pow(2, attempt));
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        throw err;
      }
    }

    throw lastError || new Error('Notion API request failed after retries');
  }

  /**
   * Returns configuration status without exposing secrets.
   */
  getStatus(tokenOverride = null) {
    const token = this.resolveToken(tokenOverride);
    const signingConfigured = Boolean(process.env.PREVIEW_SIGNING_SECRET && process.env.PREVIEW_SIGNING_SECRET.trim());
    return {
      configured: Boolean(token),
      tokenSource: tokenOverride ? 'header' : (process.env.NOTION_API_KEY ? 'env' : 'none'),
      previewSigningConfigured: signingConfigured,
      previewBaseUrl: process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app',
      previewTtlDays: previewLinkService.DEFAULT_TTL_DAYS,
      databases: {
        leads: Boolean(process.env.NOTION_LEADS_DB_ID),
        templates: Boolean(process.env.NOTION_TEMPLATES_DB_ID),
        portfolio: Boolean(process.env.NOTION_PORTFOLIO_DB_ID),
        regions: Boolean(process.env.NOTION_REGIONS_DB_ID)
      }
    };
  }

  /**
   * Extracts plain text from Notion title or rich_text arrays.
   */
  extractPlainText(arr) {
    if (!Array.isArray(arr)) return '';
    return arr.map(t => t?.plain_text || t?.text?.content || '').join('').trim();
  }

  /**
   * Resolves a Notion database ID from explicit env override or dynamic /v1/search regex discovery.
   */
  async discoverDatabaseId(kind, token = null) {
    const envMap = {
      leads: process.env.NOTION_LEADS_DB_ID,
      templates: process.env.NOTION_TEMPLATES_DB_ID,
      portfolio: process.env.NOTION_PORTFOLIO_DB_ID,
      regions: process.env.NOTION_REGIONS_DB_ID
    };

    if (envMap[kind] && String(envMap[kind]).trim()) {
      return String(envMap[kind]).trim();
    }

    const cacheKey = `${this._tokenCacheKey(token)}:${kind}`;
    const cached = this._dbIdCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.id;
    }

    const pattern = DB_PATTERNS[kind];
    if (!pattern) return null;

    const searchRes = await this.notionRequest('/search', {
      method: 'POST',
      token,
      body: {
        filter: { value: 'database', property: 'object' },
        page_size: 50
      }
    });

    const results = Array.isArray(searchRes.results) ? searchRes.results : [];
    const matched = results.find(item => {
      const title = this.extractPlainText(item.title);
      return pattern.test(title);
    });

    const foundId = matched ? matched.id : null;
    if (foundId) {
      this._dbIdCache.set(cacheKey, { id: foundId, expiresAt: Date.now() + CACHE_TTL_MS });
    }
    return foundId;
  }

  /**
   * Ensures the target Notion database has "Business ID", "Address", "Opening Hours",
   * "Google Maps", and "Reviews Data" columns. Auto-creates any missing ones via PATCH.
   */
  async ensureBusinessIdColumn(databaseId, schema, token = null) {
    const props = schema?.properties || {};
    const existingBid = Object.entries(props).find(([name, def]) => {
      return /business\s*id/i.test(name) && def.type === 'rich_text';
    });
    const hasAddress = Object.entries(props).some(([name, def]) => /address/i.test(name) && def.type === 'rich_text');
    const hasHours = Object.entries(props).some(([name, def]) => /hours/i.test(name) && def.type === 'rich_text');
    const hasMaps = Object.entries(props).some(([name, def]) => /google\s*maps|maps\s*url/i.test(name) && def.type === 'url');
    const hasReviewsData = Object.entries(props).some(([name, def]) => /reviews?\s*(data|json)/i.test(name) && def.type === 'rich_text');

    const toAdd = {};
    if (!existingBid) toAdd['Business ID'] = { rich_text: {} };
    if (!hasAddress) toAdd['Address'] = { rich_text: {} };
    if (!hasHours) toAdd['Opening Hours'] = { rich_text: {} };
    if (!hasMaps) toAdd['Google Maps'] = { url: {} };
    if (!hasReviewsData) toAdd['Reviews Data'] = { rich_text: {} };

    if (Object.keys(toAdd).length === 0) {
      return { columnName: existingBid[0], schema };
    }

    try {
      const updatedSchema = await this.notionRequest(`/databases/${databaseId}`, {
        method: 'PATCH',
        token,
        body: { properties: toAdd }
      });
      return { columnName: existingBid ? existingBid[0] : 'Business ID', schema: updatedSchema };
    } catch (_) {
      return { columnName: existingBid ? existingBid[0] : 'Business ID', schema };
    }
  }

  /**
   * Maps a Quarry lead record dynamically to the live Notion database schema
   * using column-name keywords and Notion property types so column renames do not break writes.
   */
  buildAdaptiveProperties(lead, businessId, previewUrl, schemaProperties = {}) {
    const properties = {};

    const toRichText = (val) => [{ text: { content: String(val || '').slice(0, 1900) } }];
    const hasNoWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;

    const stageMap = {
      new: 'Researching',
      messaged: 'Outreach Sent',
      replied: 'Replied / Discovery',
      proposal: 'Proposal Sent',
      negotiation: 'Negotiation',
      won: 'Won',
      lost: 'Lost'
    };
    const desiredStage = stageMap[String(lead.status || 'new').toLowerCase()] || 'Researching';
    const desiredPriority = (lead.opportunity_score || 0) >= 75 || hasNoWeb ? 'High' : 'Medium';

    for (const [colName, def] of Object.entries(schemaProperties)) {
      const nameLower = colName.toLowerCase();
      const type = def.type;

      // 1. Title column (Lead / Campaign Name)
      if (type === 'title') {
        properties[colName] = { title: toRichText(lead.business_name || 'Untitled Lead') };
        continue;
      }

      // 2. Business ID
      if (/business\s*id/.test(nameLower) && type === 'rich_text') {
        properties[colName] = { rich_text: toRichText(businessId) };
        continue;
      }

      // 3. Preview Link
      if (/preview\s*(link|url)/.test(nameLower) && type === 'url' && previewUrl) {
        properties[colName] = { url: previewUrl };
        continue;
      }

      // 4. Phone
      if (/phone|tel/.test(nameLower) && !/whatsapp/.test(nameLower)) {
        const phoneVal = lead.phone_e164 || lead.phone;
        if (phoneVal) {
          if (type === 'phone_number') properties[colName] = { phone_number: String(phoneVal) };
          else if (type === 'rich_text') properties[colName] = { rich_text: toRichText(phoneVal) };
        }
        continue;
      }

      // 5. Email
      if (/email/.test(nameLower)) {
        if (lead.email) {
          if (type === 'email') properties[colName] = { email: String(lead.email) };
          else if (type === 'rich_text') properties[colName] = { rich_text: toRichText(lead.email) };
        }
        continue;
      }

      // 6. Website / Profile
      if (/website|profile/.test(nameLower) && !/google\s*maps/.test(nameLower)) {
        const urlVal = (!hasNoWeb && lead.website) || lead.maps_link || null;
        if (urlVal && /^https?:\/\//i.test(urlVal) && type === 'url') {
          properties[colName] = { url: urlVal };
        }
        continue;
      }

      // 7. Google Maps URL
      if (/google\s*maps|maps\s*url/.test(nameLower) && type === 'url') {
        const mapsUrl = lead.maps_link || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lead.business_name || ''} ${lead.city || ''}`)}`;
        properties[colName] = { url: mapsUrl };
        continue;
      }

      // 8. Instagram / WhatsApp
      if (/instagram/.test(nameLower) && lead.instagram_url && /^https?:\/\//i.test(lead.instagram_url) && type === 'url') {
        properties[colName] = { url: lead.instagram_url };
        continue;
      }
      if (/whatsapp/.test(nameLower) && type === 'url') {
        const digits = String(lead.phone_e164 || lead.phone || '').replace(/\D/g, '');
        if (digits.length >= 7) properties[colName] = { url: `https://wa.me/${digits}` };
        continue;
      }

      // 9. Rating & Reviews (use word boundary \b so "Preview Opens" never matches "review"!)
      if (/rating/.test(nameLower) && type === 'number' && lead.rating !== undefined && lead.rating !== null) {
        properties[colName] = { number: Number(lead.rating) };
        continue;
      }
      if (/\breviews?\b/.test(nameLower) && !/preview|open/.test(nameLower) && type === 'number' && lead.reviews_count !== undefined && lead.reviews_count !== null) {
        properties[colName] = { number: Number(lead.reviews_count) };
        continue;
      }

      // 10. Region / City & Address & Hours
      if (/region|city/.test(nameLower) && (lead.city || lead.region)) {
        const val = String(lead.city || lead.region);
        if (type === 'select') properties[colName] = { select: { name: val } };
        else if (type === 'rich_text') properties[colName] = { rich_text: toRichText(val) };
        continue;
      }
      if (/address/.test(nameLower) && lead.address && type === 'rich_text') {
        properties[colName] = { rich_text: toRichText(lead.address) };
        continue;
      }
      if (/hours/.test(nameLower) && lead.hours && type === 'rich_text') {
        properties[colName] = { rich_text: toRichText(lead.hours) };
        continue;
      }

      // 11. Industry / Category
      if (/industry|category|niche/.test(nameLower) && lead.category) {
        if (type === 'select') properties[colName] = { select: { name: String(lead.category) } };
        else if (type === 'rich_text') properties[colName] = { rich_text: toRichText(lead.category) };
        continue;
      }

      // 12. Pipeline Stage / Status (only set if option exists in status/select schema or open select)
      if (/stage|status/.test(nameLower)) {
        if (type === 'status') {
          const opts = def.status?.options || [];
          const match = opts.find(o => o.name.toLowerCase() === desiredStage.toLowerCase());
          if (match) properties[colName] = { status: { name: match.name } };
        } else if (type === 'select') {
          properties[colName] = { select: { name: desiredStage } };
        }
        continue;
      }

      // 13. Priority
      if (/priority/.test(nameLower) && type === 'select') {
        properties[colName] = { select: { name: desiredPriority } };
        continue;
      }

      // 14. Lead Source
      if (/source/.test(nameLower) && type === 'select') {
        properties[colName] = { select: { name: 'Quarry' } };
        continue;
      }

      // 15. Pitch Angle / Tagline / Hero Subheadline
      if (/pitch\s*angle/.test(nameLower) && type === 'rich_text') {
        const pitchText = lead.pitch_angle || (hasNoWeb ? 'Missing Official Website & AI Search Displacement' : 'Mobile Conversion & Booking Upgrade');
        properties[colName] = { rich_text: toRichText(`${pitchText} [${businessId}]`) };
        continue;
      }
      if (/tagline/.test(nameLower) && type === 'rich_text') {
        const tagline = lead.tagline || `Trusted ${lead.category || 'Local'} Specialists in ${lead.city || 'Your Area'}`;
        properties[colName] = { rich_text: toRichText(tagline) };
        continue;
      }
      if (/subheadline/.test(nameLower) && type === 'rich_text') {
        const sub = lead.hero_subheadline || `${lead.rating || 4.8} stars across ${lead.reviews_count || 10}+ verified local reviews.`;
        properties[colName] = { rich_text: toRichText(sub) };
        continue;
      }
      if (/reviews\s*data/.test(nameLower) && type === 'rich_text' && lead.reviews_json) {
        const serialized = typeof lead.reviews_json === 'string' ? lead.reviews_json : JSON.stringify(lead.reviews_json);
        properties[colName] = { rich_text: toRichText(serialized) };
        continue;
      }

      // 16. Preview Opens & Last Opened (tracking; never match "Reviews"!)
      if (/^(preview\s*opens?|opens?\s*count|page\s*views?)$/i.test(nameLower) && type === 'number' && typeof lead.preview_opens === 'number') {
        properties[colName] = { number: lead.preview_opens };
        continue;
      }
      if (/^(last\s*opened|last\s*viewed)$/i.test(nameLower) && type === 'date' && lead.last_opened_at) {
        properties[colName] = { date: { start: lead.last_opened_at } };
        continue;
      }
    }

    return properties;
  }

  /**
   * Builds structured Notion page body blocks for newly created lead pages.
   */
  buildLeadPageBlocks(lead, businessId, previewUrl) {
    const hasNoWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;
    const blocks = [
      {
        object: 'block',
        type: 'callout',
        callout: {
          rich_text: [
            {
              type: 'text',
              text: {
                content: `Quarry Lead Dossier | Business ID: ${businessId} | Opportunity Score: ${lead.opportunity_score || 80}/100`
              }
            }
          ]
        }
      },
      {
        object: 'block',
        type: 'heading_2',
        heading_2: {
          rich_text: [{ type: 'text', text: { content: 'Contact & Reputation Snapshot' } }]
        }
      },
      {
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [{ type: 'text', text: { content: `Phone: ${lead.phone_e164 || lead.phone || 'Not listed'}` } }]
        }
      },
      {
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [{ type: 'text', text: { content: `Email: ${lead.email || 'Not listed'}` } }]
        }
      },
      {
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [{ type: 'text', text: { content: `Website: ${hasNoWeb ? 'No Official Website (High Intent)' : lead.website}` } }]
        }
      },
      {
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [{ type: 'text', text: { content: `Google Rating: ${lead.rating || 'N/A'} (${lead.reviews_count || 0} reviews)` } }]
        }
      }
    ];

    if (previewUrl) {
      blocks.push({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [
            { type: 'text', text: { content: 'Personalized Preview URL: ' } },
            { type: 'text', text: { content: previewUrl, link: { url: previewUrl } } }
          ]
        }
      });
    }

    if (lead.pitch_angle || lead.executive_summary) {
      blocks.push({
        object: 'block',
        type: 'heading_2',
        heading_2: {
          rich_text: [{ type: 'text', text: { content: 'Recommended Pitch Angle' } }]
        }
      });
      blocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [{ type: 'text', text: { content: String(lead.pitch_angle || lead.executive_summary).slice(0, 1900) } }]
        }
      });
    }

    return blocks;
  }

  /**
   * Mirrors Business ID, Notion Page URL, and Preview URL back to Quarry SQLite.
   */
  mirrorToSqlite(leadId, { businessId, notionPageId, notionPageUrl, previewUrl }) {
    if (!leadId || typeof leadId === 'string' && !/^\d+$/.test(leadId)) return;
    try {
      db.prepare(`
        UPDATE leads
        SET business_id = COALESCE(?, business_id),
            notion_page_id = COALESCE(?, notion_page_id),
            notion_page_url = COALESCE(?, notion_page_url),
            preview_url = COALESCE(?, preview_url),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        businessId || null,
        notionPageId || null,
        notionPageUrl || null,
        previewUrl || null,
        Number(leadId)
      );
    } catch (_) {}
  }

  /**
   * Idempotent Upsert of a Quarry lead into Notion's "Ongoing Leads & Client Campaigns" DB.
   * Generates deterministic Business ID and signed preview link, syncs to Notion, and mirrors to SQLite.
   */
  async pushLead(lead, options = {}) {
    const token = options.token || null;
    const matchedTemplate = templateRegistry.matchTemplateForLead(lead, options.nicheOverride);
    const defaultShowcase = (process.env.PREVIEW_BASE_URL || 'https://your-preview-site.vercel.app').replace(/\/+$/, '');
    const cleanOptBase = options.previewBaseUrl ? String(options.previewBaseUrl).trim().replace(/\/+$/, '') : '';
    const resolvedBaseUrl = (matchedTemplate.niche !== 'default' && (!cleanOptBase || cleanOptBase === defaultShowcase))
      ? matchedTemplate.liveUrl
      : (cleanOptBase || matchedTemplate.liveUrl);
    const preview = previewLinkService.buildPreviewLink(lead, {
      baseUrl: resolvedBaseUrl,
      authMode: options.authMode,
      ttlDays: options.ttlDays,
      includeBusinessSlug: matchedTemplate.niche !== 'default'
    });
    const businessId = preview.businessId;

    // If Notion is not configured, still persist Business ID & Preview URL locally (graceful degradation)
    if (!this.resolveToken(token)) {
      this.mirrorToSqlite(lead.id, {
        businessId,
        notionPageId: null,
        notionPageUrl: null,
        previewUrl: preview.url
      });
      return {
        synced: false,
        mode: 'local_only',
        reason: 'NOTION_API_KEY not configured; generated local Business ID and preview link',
        businessId,
        previewUrl: preview.url,
        previewMode: preview.mode,
        previewExpiresAt: preview.expiresAt,
        notionPageId: null,
        notionPageUrl: null
      };
    }

    const databaseId = options.databaseId || await this.discoverDatabaseId('leads', token);
    if (!databaseId) {
      throw new Error('Could not discover Notion Leads database. Set NOTION_LEADS_DB_ID or share an "Ongoing Leads & Client Campaigns" database with your integration.');
    }

    const schemaCacheKey = `${this._tokenCacheKey(token)}:${databaseId}`;
    let cachedSchema = this._schemaCache.get(schemaCacheKey);
    let bidColumnName;
    let schema;
    if (cachedSchema && cachedSchema.expiresAt > Date.now()) {
      bidColumnName = cachedSchema.columnName;
      schema = cachedSchema.schema;
    } else {
      const rawSchema = await this.notionRequest(`/databases/${databaseId}`, { method: 'GET', token });
      const ensured = await this.ensureBusinessIdColumn(databaseId, rawSchema, token);
      bidColumnName = ensured.columnName;
      schema = ensured.schema;
      this._schemaCache.set(schemaCacheKey, {
        columnName: bidColumnName,
        schema,
        expiresAt: Date.now() + CACHE_TTL_MS
      });
    }

    const properties = this.buildAdaptiveProperties(lead, businessId, preview.url, schema.properties);

    // Fast path: skip the redundant Notion /query call whenever we already know the page ID
    // or the lead is brand-new (never synced before). Cuts Notion API calls from 2 -> 1 per lead.
    let page = null;
    let action = null;

    if (lead.notion_page_id) {
      try {
        page = await this.notionRequest(`/pages/${lead.notion_page_id}`, {
          method: 'PATCH',
          token,
          body: { properties }
        });
        action = 'updated';
      } catch {
        page = null;
      }
    }

    if (!page && !lead.notion_page_id && !options.forceQueryCheck && !lead.preview_url) {
      action = 'created';
      page = await this.notionRequest('/pages', {
        method: 'POST',
        token,
        body: {
          parent: { database_id: databaseId },
          properties,
          children: this.buildLeadPageBlocks(lead, businessId, preview.url)
        }
      });
    }

    if (!page) {
      // Idempotent query fallback when lead already has a preview_url or PATCH failed
      const existingQuery = await this.notionRequest(`/databases/${databaseId}/query`, {
        method: 'POST',
        token,
        body: {
          filter: {
            property: bidColumnName,
            rich_text: { equals: businessId }
          },
          page_size: 1
        }
      });

      const existingPage = Array.isArray(existingQuery.results) && existingQuery.results[0] ? existingQuery.results[0] : null;
      if (existingPage) {
        action = 'updated';
        page = await this.notionRequest(`/pages/${existingPage.id}`, {
          method: 'PATCH',
          token,
          body: { properties }
        });
      } else {
        action = 'created';
        page = await this.notionRequest('/pages', {
          method: 'POST',
          token,
          body: {
            parent: { database_id: databaseId },
            properties,
            children: this.buildLeadPageBlocks(lead, businessId, preview.url)
          }
        });
      }
    }

    this.mirrorToSqlite(lead.id, {
      businessId,
      notionPageId: page.id,
      notionPageUrl: page.url,
      previewUrl: preview.url
    });

    return {
      synced: true,
      action,
      mode: 'notion',
      businessId,
      previewUrl: preview.url,
      previewMode: preview.mode,
      previewExpiresAt: preview.expiresAt,
      notionPageId: page.id,
      notionPageUrl: page.url
    };
  }

  /**
   * Fetches Website Templates & Master Portfolio proof assets from Notion.
   * Degrades gracefully to built-in templates when Notion is unconfigured.
   */
  async getPitchAssets(tokenOverride = null) {
    if (!this.resolveToken(tokenOverride)) {
      return {
        source: 'built-in',
        templates: BUILTIN_TEMPLATES,
        portfolio: []
      };
    }

    const templates = [];
    const portfolio = [];

    try {
      const templatesDbId = await this.discoverDatabaseId('templates', tokenOverride);
      if (templatesDbId) {
        const res = await this.notionRequest(`/databases/${templatesDbId}/query`, {
          method: 'POST',
          token: tokenOverride,
          body: { page_size: 50 }
        });
        for (const page of (res.results || [])) {
          const props = page.properties || {};
          const getByRegex = (rx) => {
            const found = Object.entries(props).find(([k]) => rx.test(k));
            return found ? found[1] : null;
          };
          const titleProp = Object.values(props).find(p => p.type === 'title');
          const catProp = getByRegex(/category|industry/i);
          const urlProp = getByRegex(/live\s*url|url/i);
          const authProp = getByRegex(/auth/i);
          const statusProp = getByRegex(/status/i);

          templates.push({
            id: page.id,
            name: this.extractPlainText(titleProp?.title) || 'Untitled Template',
            category: catProp?.select?.name || 'General',
            liveUrl: urlProp?.url || '',
            auth: authProp?.select?.name || 'Encrypted Token (?token=)',
            status: statusProp?.status?.name || statusProp?.select?.name || 'Live',
            source: 'notion'
          });
        }
      }
    } catch (_) {}

    try {
      const portfolioDbId = await this.discoverDatabaseId('portfolio', tokenOverride);
      if (portfolioDbId) {
        const res = await this.notionRequest(`/databases/${portfolioDbId}/query`, {
          method: 'POST',
          token: tokenOverride,
          body: { page_size: 50 }
        });
        for (const page of (res.results || [])) {
          const props = page.properties || {};
          const getByRegex = (rx) => {
            const found = Object.entries(props).find(([k]) => rx.test(k));
            return found ? found[1] : null;
          };
          const titleProp = Object.values(props).find(p => p.type === 'title');
          const catProp = getByRegex(/category/i);
          const urlProp = getByRegex(/live\s*url|url/i);
          const outcomeProp = getByRegex(/outcome|deliverables/i);

          portfolio.push({
            id: page.id,
            name: this.extractPlainText(titleProp?.title) || 'Project',
            category: catProp?.select?.name || 'Delivered Client System',
            liveUrl: urlProp?.url || '',
            outcome: this.extractPlainText(outcomeProp?.rich_text) || '',
            source: 'notion'
          });
        }
      }
    } catch (_) {}

    return {
      source: 'notion',
      templates: templates.length > 0 ? templates : BUILTIN_TEMPLATES,
      portfolio
    };
  }

  /**
   * Queries Notion Regions database for the row marked "Active Priority".
   * Falls back gracefully to null if unavailable.
   */
  async getActiveRegion(tokenOverride = null) {
    if (!this.resolveToken(tokenOverride)) {
      return { configured: false, activeRegion: null };
    }

    try {
      const regionsDbId = await this.discoverDatabaseId('regions', tokenOverride);
      if (!regionsDbId) {
        return { configured: true, activeRegion: null, note: 'Regions database not found; falling back to local history' };
      }

      const res = await this.notionRequest(`/databases/${regionsDbId}/query`, {
        method: 'POST',
        token: tokenOverride,
        body: { page_size: 25 }
      });

      for (const page of (res.results || [])) {
        const props = page.properties || {};
        const hasActivePriority = Object.values(props).some(p => {
          const val = p.status?.name || p.select?.name || this.extractPlainText(p.rich_text);
          return /active\s*priority/i.test(String(val || ''));
        });
        if (hasActivePriority) {
          const titleProp = Object.values(props).find(p => p.type === 'title');
          const regionName = this.extractPlainText(titleProp?.title);
          if (regionName) {
            return { configured: true, activeRegion: regionName };
          }
        }
      }

      return { configured: true, activeRegion: null };
    } catch (err) {
      return { configured: true, activeRegion: null, error: err.message };
    }
  }

  /**
   * Ensures "Preview Opens" (number) and "Last Opened" (date) columns exist on the Notion Leads DB.
   * Safe no-op if already present or if Notion token is not configured.
   */
  async ensureTrackingColumns(leadsDbId, schemaProps, tokenOverride = null) {
    const hasOpens = Object.entries(schemaProps || {}).some(
      ([name, def]) => def.type === 'number' && /^(preview\s*opens?|opens?\s*count|page\s*views?)$/i.test(name.trim())
    );
    const hasLastOpened = Object.entries(schemaProps || {}).some(
      ([name, def]) => def.type === 'date' && /^(last\s*opened|last\s*viewed)$/i.test(name.trim())
    );
    if (hasOpens && hasLastOpened) return schemaProps;

    const toAdd = {};
    if (!hasOpens) toAdd['Preview Opens'] = { number: { format: 'number' } };
    if (!hasLastOpened) toAdd['Last Opened'] = { date: {} };

    try {
      const updated = await this.notionRequest(`/databases/${leadsDbId}`, {
        method: 'PATCH',
        token: tokenOverride,
        body: { properties: toAdd }
      });
      return updated?.properties || schemaProps;
    } catch (_) {
      return schemaProps;
    }
  }

  /**
   * Syncs Preview Opens & Last Opened timestamps from Notion Leads DB into local SQLite.
   * Matches leads by notion_page_id or business_id.
   */
  async syncPreviewOpens({ token = null, databaseId = null } = {}) {
    const resolvedToken = this.resolveToken(token);
    if (!resolvedToken) {
      return { configured: false, synced: false, updatedCount: 0, hotCount: 0, updates: [] };
    }

    const leadsDbId = databaseId || await this.discoverDatabaseId('leads', resolvedToken);
    if (!leadsDbId) {
      return { configured: true, synced: false, updatedCount: 0, hotCount: 0, updates: [], error: 'Leads database not found in Notion' };
    }

    const rawSchema = await this.notionRequest(`/databases/${leadsDbId}`, {
      method: 'GET',
      token: resolvedToken
    });
    let schemaProps = await this.ensureTrackingColumns(leadsDbId, rawSchema?.properties || {}, resolvedToken);

    const opensCol = Object.entries(schemaProps || {}).find(
      ([name, def]) => def.type === 'number' && /^(preview\s*opens?|opens?\s*count|page\s*views?)$/i.test(name.trim())
    )?.[0];
    const lastOpenedCol = Object.entries(schemaProps || {}).find(
      ([name, def]) => def.type === 'date' && /^(last\s*opened|last\s*viewed)$/i.test(name.trim())
    )?.[0];
    const bidCol = Object.entries(schemaProps || {}).find(
      ([name, def]) => def.type === 'rich_text' && /business\s*id/i.test(name)
    )?.[0];

    if (!opensCol) {
      return { configured: true, synced: true, updatedCount: 0, hotCount: 0, updates: [] };
    }

    const res = await this.notionRequest(`/databases/${leadsDbId}/query`, {
      method: 'POST',
      token: resolvedToken,
      body: {
        filter: { property: opensCol, number: { greater_than: 0 } },
        page_size: 100
      }
    });

    const updates = [];
    let burstSkippedCount = 0;
    const findLeadStmt = db.prepare('SELECT id, business_name, reviews_count, preview_opens FROM leads WHERE notion_page_id = ? OR business_id = ? LIMIT 1');
    const updateStmt = db.prepare(`
      UPDATE leads
      SET preview_opens = ?, last_opened_at = COALESCE(?, last_opened_at)
      WHERE notion_page_id = ? OR business_id = ?
    `);
    const resetStmt = db.prepare(`
      UPDATE leads
      SET preview_opens = 0, last_opened_at = NULL
      WHERE notion_page_id = ? OR business_id = ?
    `);

    const candidateItems = (res.results || []).map((page) => {
      const props = page.properties || {};
      const opens = Number(props[opensCol]?.number) || 0;
      const lastOpenedAt = lastOpenedCol ? (props[lastOpenedCol]?.date?.start || null) : null;
      const bid = bidCol ? this.extractPlainText(props[bidCol]?.rich_text) : null;
      return { page, opens, lastOpenedAt, bid, notionPageId: page.id, businessId: bid };
    });
    const burstMinutes = detectBurstOpenMinutes(candidateItems, 3);

    for (const item of candidateItems) {
      const { page, opens, lastOpenedAt, bid } = item;

      // Self-heal legacy rows where old tracking mistakenly copied/incremented Reviews into Preview Opens
      const localLead = findLeadStmt.get(page.id, bid || '');
      const rev = Number(localLead?.reviews_count) || 0;
      if (rev >= 10 && (opens === rev || opens === rev + 1)) {
        try {
          const healProps = { [opensCol]: { number: 0 } };
          if (lastOpenedCol) healProps[lastOpenedCol] = { date: null };
          await this.notionRequest(`/pages/${page.id}`, {
            method: 'PATCH',
            token: resolvedToken,
            body: { properties: healProps }
          });
          resetStmt.run(page.id, bid || '');
        } catch {}
        continue;
      }

      // Skip new opens that arrive in a same-minute link-scanner burst (>= 3 unrelated leads/min)
      const minuteKey = lastOpenedAt && lastOpenedAt.length >= 16 ? lastOpenedAt.slice(0, 16) : null;
      const prevOpens = Number(localLead?.preview_opens) || 0;
      if (minuteKey && burstMinutes.has(minuteKey) && opens > prevOpens) {
        burstSkippedCount++;
        continue;
      }

      // Real opens from api/lead.js always record Last Opened alongside Preview Opens.
      // Ignore legacy rows where Preview Opens had a stray number but Last Opened is empty.
      if (opens > 0 && (!lastOpenedCol || lastOpenedAt)) {
        const info = updateStmt.run(opens, lastOpenedAt, page.id, bid || '');
        if (info.changes > 0 && opens > prevOpens && opens >= 2 && localLead?.id) {
          try {
            const fresh = Lead.findById(localLead.id);
            if (fresh) {
              eventBus.broadcast('lead:updated', { lead: fresh, action: 'preview_opened', source: 'notion_sync' });
            }
            notificationService.sendNotification(
              'Hot Lead Opened Preview!',
              `${localLead.business_name} opened their sample site ${opens}x. Call or WhatsApp now!`,
              { urgency: 'critical', expireTime: 10000 }
            );
          } catch (_) {}
        }
        updates.push({
          notionPageId: page.id,
          businessId: bid,
          previewOpens: opens,
          lastOpenedAt,
          matchedLocal: info.changes > 0
        });
      }
    }

    const hotCount = updates.filter(u => u.previewOpens >= 2).length;
    return {
      configured: true,
      synced: true,
      updatedCount: updates.length,
      burstSkippedCount,
      hotCount,
      updates
    };
  }

  startAutoOpenSync(intervalMs = 10 * 60 * 1000) {
    if (this._autoOpenTimer) return;
    let inFlight = false;
    const tick = async () => {
      if (inFlight || !this.resolveToken()) return;
      inFlight = true;
      try {
        const res = await this.syncPreviewOpens();
        if (res?.synced && res.hotCount > 0) {
          console.log(`[Hot Leads] Preview open sync found ${res.updatedCount} updated (${res.hotCount} hot >=2 opens)`);
        }
      } catch (err) {
        console.warn(`[Hot Leads] Auto-open sync error: ${err?.message || err}`);
      } finally {
        inFlight = false;
      }
    };
    const initTimer = setTimeout(() => { void tick(); }, 30000);
    if (initTimer.unref) initTimer.unref();
    this._autoOpenTimer = setInterval(() => { void tick(); }, intervalMs);
    if (this._autoOpenTimer.unref) this._autoOpenTimer.unref();
    console.log(`[Hot Leads] Preview open polling armed (every ${Math.round(intervalMs / 60000)}m)`);
  }
}

const notionService = new NotionService();
notionService.isScannerUserAgent = isScannerUserAgent;
notionService.detectBurstOpenMinutes = detectBurstOpenMinutes;
module.exports = notionService;
