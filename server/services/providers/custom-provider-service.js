const axios = require('axios');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const db = require('../../db/database');
const phoneService = require('../phone-service');
const { BROWSER_HEADERS, classifyFetchResult } = require('../http-reachability');

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB cap
const REQUEST_TIMEOUT_MS = 15000;
const RESERVED_IDS = new Set(['google-maps', 'maps', 'osm-overpass', 'trustpilot-public', 'crawler', 'csv']);
const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'cookie',
  'set-cookie',
  'proxy-authorization'
]);

const FIELD_CANDIDATES = {
  business_name: ['name', 'title', 'business_name', 'businessName', 'displayName', 'companyName', 'company', 'legalName', 'heading'],
  phone: ['phone', 'telephone', 'tel', 'phoneNumber', 'phone_number', 'mobile', 'contactPhone', 'contact_phone'],
  website: ['website', 'websiteUrl', 'website_url', 'url', 'site', 'homepage', 'domain', 'sameAs', 'web'],
  email: ['email', 'mail', 'emailAddress', 'email_address', 'contactEmail', 'contact_email'],
  address: ['address', 'streetAddress', 'street_address', 'formattedAddress', 'formatted_address', 'fullAddress', 'location', 'street', 'vicinity'],
  city: ['city', 'addressLocality', 'locality', 'town', 'municipality', 'suburb'],
  country: ['country', 'addressCountry', 'countryCode', 'country_code'],
  rating: ['rating', 'stars', 'ratingValue', 'rating_value', 'trustScore', 'score'],
  reviews_count: ['reviews_count', 'reviewsCount', 'reviewCount', 'review_count', 'numberOfReviews', 'ratingCount', 'totalReviews']
};

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(rawIp) {
  const ip = String(rawIp || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
    // Hex-encoded IPv4-mapped address (e.g. ::ffff:7f00:1)
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateIpv4(dotted);
    }
    return true;
  }
  const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function isBlockedIp(ip) {
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateIpv4(ip);
  if (ver === 6) return isPrivateIpv6(ip);
  return false;
}

function validatePublicUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a URL.');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Include https:// or http://.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL scheme "${parsed.protocol}". Only http:// and https:// URLs are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) {
    throw new Error('URL is missing a hostname.');
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0'
  ) {
    throw new Error(`Blocked local or private host "${host}". Only public websites are allowed.`);
  }
  if (net.isIP(host) && isBlockedIp(host)) {
    throw new Error(`Blocked private or reserved IP address "${host}". Only public URLs are allowed.`);
  }
  return parsed.toString();
}

async function assertPublicHostDns(rawUrl) {
  const safeUrl = validatePublicUrl(rawUrl);
  const parsed = new URL(safeUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return safeUrl;
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error(`Blocked host "${host}" because it resolves to a private network address.`);
      }
    }
  } catch (err) {
    if (err.message && err.message.startsWith('Blocked ')) throw err;
    throw new Error(`Could not resolve hostname "${host}".`);
  }
  return safeUrl;
}

function sanitizeHeaders(input) {
  let obj = input;
  if (typeof input === 'string') {
    try {
      obj = input.trim() ? JSON.parse(input) : {};
    } catch {
      obj = {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = String(k || '').trim();
    const low = key.toLowerCase();
    if (!key || FORBIDDEN_HEADERS.has(low)) continue;
    if (!/^[a-zA-Z0-9-]+$/.test(key)) continue;
    const val = String(v ?? '').replace(/[\r\n]/g, '').trim();
    if (val) clean[key] = val.slice(0, 500);
  }
  return clean;
}

function getByPath(obj, dotPath) {
  if (obj == null) return undefined;
  const raw = String(dotPath || '').trim();
  if (!raw || raw === '$' || raw === '.') return obj;

  const normalized = raw.replace(/^\$\.?/, '').replace(/\[(\d+)\]/g, '.$1');
  const segments = normalized.split('.').filter(Boolean);
  let cur = obj;
  for (const seg of segments) {
    if (cur == null || typeof cur !== 'object') return undefined;
    if (FORBIDDEN_PATH_KEYS.has(seg)) return undefined;
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(seg)) return undefined;
      cur = cur[Number(seg)];
    } else if (Object.prototype.hasOwnProperty.call(cur, seg)) {
      cur = cur[seg];
    } else {
      return undefined;
    }
  }
  return cur;
}

function substituteTemplate(template, { niche = '', city = '', limit = 50 } = {}) {
  const safeNiche = encodeURIComponent(String(niche || '').trim());
  const safeCity = encodeURIComponent(String(city || '').trim());
  const safeLimit = encodeURIComponent(String(Math.max(1, Math.min(250, parseInt(limit, 10) || 50))));
  return String(template || '')
    .replace(/\{\{\s*NICHE\s*\}\}/gi, safeNiche)
    .replace(/\{\{\s*CITY\s*\}\}/gi, safeCity)
    .replace(/\{\{\s*LIMIT\s*\}\}/gi, safeLimit);
}

function replaceTokenVariants(text, rawToken, placeholder) {
  const token = String(rawToken || '').trim();
  if (token.length < 2) return text;
  const variants = Array.from(new Set([
    encodeURIComponent(token),
    encodeURIComponent(token).replace(/%20/g, '+'),
    encodeURIComponent(token.toLowerCase()),
    encodeURIComponent(token.toLowerCase()).replace(/%20/g, '+'),
    token,
    token.toLowerCase(),
    token.replace(/\s+/g, '+'),
    token.toLowerCase().replace(/\s+/g, '+'),
    token.toLowerCase().replace(/\s+/g, '-')
  ])).sort((a, b) => b.length - a.length);

  let out = text;
  for (const v of variants) {
    if (!v) continue;
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[/?&=,+\\-_])${escaped}(?=$|[/?&=,+\\-_#])`, 'gi');
    out = out.replace(re, `$1${placeholder}`);
  }
  return out;
}

function parameterizeUrl(rawUrl, sampleNiche, sampleCity) {
  let out = String(rawUrl || '').trim();
  if (!out) return out;
  if (sampleNiche) out = replaceTokenVariants(out, sampleNiche, '{{NICHE}}');
  if (sampleCity) out = replaceTokenVariants(out, sampleCity, '{{CITY}}');
  return out;
}

function extractBalancedJsonObjects(text, startIdx) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        return text.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

function parseJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const raw = String(match[1] || '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        blocks.push(...parsed);
      } else if (parsed && typeof parsed === 'object') {
        blocks.push(parsed);
      }
    } catch {
      // Ignore malformed JSON-LD script block
    }
  }
  return blocks;
}

function parseNextData(html) {
  const re = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;
  const match = re.exec(html);
  if (!match) return null;
  try {
    return JSON.parse(String(match[1] || '').trim());
  } catch {
    return null;
  }
}

function parseEmbeddedJsonObjects(html) {
  const found = {};
  const patterns = [
    { key: 'initial_state', re: /window\.__INITIAL_STATE__\s*=\s*([{[])/i },
    { key: 'initial_data', re: /window\.__INITIAL_DATA__\s*=\s*([{[])/i },
    { key: 'nuxt_data', re: /window\.__NUXT__\s*=\s*([{[])/i },
    { key: 'preloaded_state', re: /window\.__PRELOADED_STATE__\s*=\s*([{[])/i }
  ];
  for (const { key, re } of patterns) {
    const match = re.exec(html);
    if (!match) continue;
    const jsonStart = match.index + match[0].length - 1;
    const slice = extractBalancedJsonObjects(html, jsonStart);
    if (!slice || slice.length > MAX_RESPONSE_BYTES) continue;
    try {
      found[key] = JSON.parse(slice);
    } catch {
      // Skip non-JSON JS literal
    }
  }
  return Object.keys(found).length > 0 ? found : null;
}

function findMatchingKeyPath(sampleObjects, targetKeys, prefixes = ['', 'item.', 'contact.', 'contactInfo.', 'properties.', 'aggregateRating.', 'address.']) {
  for (const prefix of prefixes) {
    for (const candidate of targetKeys) {
      const candidatePath = `${prefix}${candidate}`;
      let hits = 0;
      for (const obj of sampleObjects) {
        const val = getByPath(obj, candidatePath);
        if (val != null && val !== '' && typeof val !== 'function') {
          if (typeof val === 'object' && !Array.isArray(val)) {
            // Allow PostalAddress or AggregateRating objects for address/rating
            if (candidate === 'address' || candidate === 'aggregateRating' || candidate === 'rating') {
              hits++;
            }
          } else {
            hits++;
          }
        }
      }
      if (hits > 0) return candidatePath;
    }
  }
  // Case-insensitive direct key fallback on first object keys
  const wantedLower = new Set(targetKeys.map(k => k.toLowerCase()));
  for (const obj of sampleObjects) {
    if (!obj || typeof obj !== 'object') continue;
    for (const k of Object.keys(obj)) {
      if (wantedLower.has(k.toLowerCase())) {
        const v = obj[k];
        if (v != null && v !== '') return k;
      }
    }
  }
  return '';
}

function inferFieldMap(arr) {
  const sample = arr.filter(x => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 8);
  const fieldMap = {};
  for (const [targetField, keys] of Object.entries(FIELD_CANDIDATES)) {
    const found = findMatchingKeyPath(sample, keys);
    if (found) fieldMap[targetField] = found;
  }
  // Special handling for Schema.org AggregateRating nested under aggregateRating or item.aggregateRating
  if (!fieldMap.rating) {
    const r = findMatchingKeyPath(sample, ['aggregateRating.ratingValue', 'item.aggregateRating.ratingValue', 'reviews.rating'], ['']);
    if (r) fieldMap.rating = r;
  }
  if (!fieldMap.reviews_count) {
    const rc = findMatchingKeyPath(sample, ['aggregateRating.reviewCount', 'aggregateRating.ratingCount', 'item.aggregateRating.reviewCount', 'item.aggregateRating.ratingCount', 'reviews.count'], ['']);
    if (rc) fieldMap.reviews_count = rc;
  }
  if (!fieldMap.city) {
    const c = findMatchingKeyPath(sample, ['address.addressLocality', 'item.address.addressLocality'], ['']);
    if (c) fieldMap.city = c;
  }
  if (!fieldMap.country) {
    const co = findMatchingKeyPath(sample, ['address.addressCountry', 'item.address.addressCountry'], ['']);
    if (co) fieldMap.country = co;
  }
  return fieldMap;
}

function collectAvailableKeys(arr) {
  const keySet = new Set();
  const sample = arr.filter(x => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 5);
  for (const obj of sample) {
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_PATH_KEYS.has(k)) continue;
      keySet.add(k);
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [nk, nv] of Object.entries(v)) {
          if (FORBIDDEN_PATH_KEYS.has(nk)) continue;
          if (nv == null || typeof nv !== 'object') {
            keySet.add(`${k}.${nk}`);
          }
        }
      }
    }
  }
  return Array.from(keySet).slice(0, 60);
}

function scoreCandidateArray(arr, pathStr) {
  if (!Array.isArray(arr) || arr.length === 0) return -1;
  const objects = arr.filter(x => x && typeof x === 'object' && !Array.isArray(x));
  if (objects.length === 0 || objects.length < arr.length * 0.6) return -1;

  const fieldMap = inferFieldMap(objects);
  let score = 0;
  if (fieldMap.business_name) score += 25;
  if (fieldMap.phone) score += 18;
  if (fieldMap.website) score += 16;
  if (fieldMap.address) score += 15;
  if (fieldMap.email) score += 14;
  if (fieldMap.rating) score += 10;
  if (fieldMap.reviews_count) score += 6;
  if (fieldMap.city) score += 5;

  // Prefer business-bearing arrays over nav/menu/breadcrumb lists
  const lowPath = String(pathStr || '').toLowerCase();
  if (/breadcrumb|menu|nav|header|footer|link|locale|language|filter|facet|tab/.test(lowPath)) {
    score -= 20;
  }
  if (/business|result|listing|itemlist|place|company|provider|directory|record|entries|data|hits/.test(lowPath)) {
    score += 8;
  }
  if (objects.some(o => /localbusiness|organization|store|restaurant|dentist|plumber|medicalbusiness/i.test(String(o['@type'] || o.item?.['@type'] || '')))) {
    score += 20;
  }
  score += Math.min(12, objects.length * 1.5);

  if (!fieldMap.business_name) score -= 20;
  const signalCount = ['phone', 'website', 'address', 'email', 'rating'].filter(k => Boolean(fieldMap[k])).length;
  if (signalCount === 0) score -= 12;

  return score;
}

function collectCandidateArrays(node, currentPath = '$', depth = 0, out = [], mode = 'json') {
  if (depth > 8 || node == null) return out;
  if (Array.isArray(node)) {
    const score = scoreCandidateArray(node, currentPath);
    if (score >= 15) {
      out.push({
        path: currentPath,
        count: node.length,
        score,
        mode,
        fieldMap: inferFieldMap(node),
        availableKeys: collectAvailableKeys(node)
      });
    }
    // Check nested arrays inside first few items (e.g. json_ld[0].itemListElement)
    for (let i = 0; i < Math.min(node.length, 6); i++) {
      const item = node[i];
      if (item && typeof item === 'object') {
        const nextPath = currentPath === '$' ? String(i) : `${currentPath}.${i}`;
        collectCandidateArrays(item, nextPath, depth + 1, out, mode);
      }
    }
    return out;
  }
  if (typeof node === 'object') {
    const keys = Object.keys(node).slice(0, 60);
    for (const k of keys) {
      if (FORBIDDEN_PATH_KEYS.has(k)) continue;
      const nextPath = currentPath === '$' ? k : `${currentPath}.${k}`;
      collectCandidateArrays(node[k], nextPath, depth + 1, out, mode);
    }
  }
  return out;
}

function extractCandidatesFromBody({ body, contentType = '' }) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body || '');
  const trimmed = raw.trim();
  const ct = String(contentType || '').toLowerCase();

  // 1. Direct JSON payload
  if (ct.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const candidates = collectCandidateArrays(parsed, '$', 0, [], 'json');
      if (candidates.length > 0) {
        candidates.sort((a, b) => b.score - a.score);
        return { mode: 'json', root: parsed, candidatePaths: candidates.slice(0, 10), best: candidates[0] };
      }
    } catch {
      // Not valid JSON; continue trying HTML extractors
    }
  }

  // 2. HTML extractors (JSON-LD, __NEXT_DATA__, embedded JSON state)
  const container = {};
  const candidates = [];

  const jsonLdBlocks = parseJsonLdBlocks(raw);
  if (jsonLdBlocks.length > 0) {
    container.json_ld = jsonLdBlocks;
    collectCandidateArrays(jsonLdBlocks, 'json_ld', 0, candidates, 'json_ld');
  }

  const nextData = parseNextData(raw);
  if (nextData) {
    container.next_data = nextData;
    collectCandidateArrays(nextData, 'next_data', 0, candidates, 'next_data');
  }

  const embedded = parseEmbeddedJsonObjects(raw);
  if (embedded) {
    Object.assign(container, embedded);
    for (const [k, val] of Object.entries(embedded)) {
      collectCandidateArrays(val, k, 0, candidates, 'json');
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0] || null;
  return {
    mode: best ? best.mode : (jsonLdBlocks.length > 0 ? 'json_ld' : nextData ? 'next_data' : 'json'),
    root: container,
    candidatePaths: candidates.slice(0, 10),
    best
  };
}

function formatAddressValue(val) {
  if (!val) return null;
  if (typeof val === 'string') return val.trim() || null;
  if (typeof val === 'object' && !Array.isArray(val)) {
    const parts = [
      val.streetAddress || val.street || val.line1,
      val.addressLocality || val.city,
      val.addressRegion || val.state,
      val.postalCode || val.zip,
      typeof val.addressCountry === 'string' ? val.addressCountry : val.addressCountry?.name
    ].filter(Boolean);
    return parts.join(', ') || null;
  }
  return null;
}

function normalizeWebsiteUrl(val) {
  const s = Array.isArray(val) ? String(val[0] || '').trim() : String(val || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(javascript|data|file|vbscript):/i.test(s)) return null;
  if (s.includes('.') && !s.includes(' ')) return `https://${s}`;
  return null;
}

function normalizeLead(item, fieldMap = {}, context = {}) {
  if (!item || typeof item !== 'object') return null;
  const fm = fieldMap && typeof fieldMap === 'object' ? fieldMap : {};

  const readField = (key) => (fm[key] ? getByPath(item, fm[key]) : undefined);

  const rawName = readField('business_name');
  const name = typeof rawName === 'string' ? rawName.trim() : (rawName != null ? String(rawName).trim() : '');
  if (!name) return null;

  const rawPhone = readField('phone');
  const phone = rawPhone != null ? String(Array.isArray(rawPhone) ? rawPhone[0] : rawPhone).trim() || null : null;

  const rawWebsite = readField('website');
  const website = normalizeWebsiteUrl(rawWebsite);

  const rawEmail = readField('email');
  const emailCandidate = rawEmail != null ? String(Array.isArray(rawEmail) ? rawEmail[0] : rawEmail).trim().toLowerCase() : '';
  const email = emailCandidate && emailCandidate.includes('@') && !emailCandidate.includes(' ') ? emailCandidate : null;

  const address = formatAddressValue(readField('address'));
  const rawCity = readField('city');
  const city = (rawCity != null ? String(rawCity).trim() : '') || String(context.fallbackCity || '').trim() || null;

  const rawCountry = readField('country');
  const country = (typeof rawCountry === 'string' ? rawCountry.trim().toUpperCase().slice(0, 2) : '') ||
    (rawCountry?.name ? String(rawCountry.name).trim().toUpperCase().slice(0, 2) : '') ||
    String(context.fallbackCountry || '').trim().toUpperCase().slice(0, 2) ||
    null;

  let ratingVal = readField('rating');
  let reviewsVal = readField('reviews_count');
  if (ratingVal && typeof ratingVal === 'object') {
    if (reviewsVal == null) reviewsVal = ratingVal.reviewCount ?? ratingVal.ratingCount;
    ratingVal = ratingVal.ratingValue ?? ratingVal.value;
  }
  const ratingNum = Number(ratingVal);
  const rating = Number.isFinite(ratingNum) && ratingNum > 0 ? Math.min(5, Math.round(ratingNum * 10) / 10) : 0;
  const reviewsNum = parseInt(String(reviewsVal ?? ''), 10);
  const reviews_count = Number.isFinite(reviewsNum) && reviewsNum > 0 ? reviewsNum : 0;

  let phoneE164 = null;
  if (phone) {
    try {
      phoneE164 = phoneService.normalizeNumber(phone, country || undefined) || null;
    } catch {
      phoneE164 = null;
    }
  }

  const sourceId = String(context.sourceId || 'custom').trim();
  const digest = crypto.createHash('sha1').update(`${sourceId}|${name.toLowerCase()}|${city || ''}|${phone || website || ''}`).digest('hex').slice(0, 14);

  return {
    business_name: name,
    website,
    phone,
    phone_e164: phoneE164,
    phone_type: 'unknown',
    email,
    address,
    city,
    country,
    category: String(context.fallbackNiche || '').trim() || 'Business',
    search_keyword: String(context.fallbackNiche || '').trim() || '',
    rating,
    reviews_count,
    has_no_website: website ? 0 : 1,
    website_status: website ? 'active' : 'no_website',
    business_status: 'OPERATIONAL',
    source: sourceId,
    status: 'new',
    sequence_step: 1,
    place_id: `custom_${sourceId}_${digest}`
  };
}

function detectBlockedContent({ status, headers, body, finalUrl }) {
  const classified = classifyFetchResult({ status, headers, html: body });
  if (classified.status === 'blocked_firewall') {
    return classified.reason || `Target site blocked direct access (HTTP ${status}).`;
  }
  if (status === 401) {
    return 'This URL requires authentication (HTTP 401). Only public directory pages are supported.';
  }
  if (status >= 400) {
    return `Target URL returned HTTP ${status}. Check that the URL is public and works without signing in.`;
  }
  if (finalUrl && /\/(login|signin|sign-in|auth|account\/login)(\/|\?|$)/i.test(finalUrl)) {
    return 'This URL redirected to a login page. Only public directories are supported.';
  }
  const low = String(body || '').toLowerCase().slice(0, 12000);
  if (/verify you are human|cf-turnstile|g-recaptcha|hcaptcha|enable javascript and cookies to continue/i.test(low)) {
    return 'This site shows a bot or CAPTCHA challenge. Quarry does not bypass anti-bot protections.';
  }
  return null;
}

async function fetchPublicBody(url, { headers = {} } = {}) {
  const safeUrl = await assertPublicHostDns(url);
  const safeHeaders = sanitizeHeaders(headers);

  let res;
  try {
    res = await axios.get(safeUrl, {
      headers: {
        ...BROWSER_HEADERS,
        Accept: 'application/json, text/html, application/xhtml+xml, application/xml;q=0.9, */*;q=0.8',
        ...safeHeaders
      },
      timeout: REQUEST_TIMEOUT_MS,
      maxContentLength: MAX_RESPONSE_BYTES,
      maxBodyLength: MAX_RESPONSE_BYTES,
      maxRedirects: 3,
      beforeRedirect: (options) => {
        const nextUrl = options.href || `${options.protocol || 'https:'}//${options.hostname}${options.path || '/'}`;
        validatePublicUrl(nextUrl);
      },
      responseType: 'text',
      transformResponse: [(data) => data],
      validateStatus: () => true
    });
  } catch (err) {
    const classified = classifyFetchResult({ error: err });
    if (err.code === 'ERR_FR_MAX_BODY_LENGTH_EXCEEDED' || /maxContentLength/i.test(String(err.message))) {
      throw new Error('Response exceeded the 2 MB safety limit.');
    }
    if (err.message && err.message.startsWith('Blocked ')) throw err;
    throw new Error(classified.reason || err.message || 'Failed to fetch URL.');
  }

  const body = typeof res.data === 'string' ? res.data : String(res.data ?? '');
  if (Buffer.byteLength(body, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new Error('Response exceeded the 2 MB safety limit.');
  }
  const finalUrl = res.request?.res?.responseUrl || safeUrl;
  return {
    status: res.status,
    headers: res.headers || {},
    body,
    contentType: String(res.headers?.['content-type'] || ''),
    finalUrl
  };
}

async function discoverFromUrl({ url, sampleNiche = '', sampleCity = '', headers = {} } = {}) {
  let safeUrl;
  try {
    safeUrl = validatePublicUrl(url);
  } catch (err) {
    return { ok: false, blockedReason: err.message };
  }

  let fetched;
  try {
    fetched = await fetchPublicBody(safeUrl, { headers });
  } catch (err) {
    return { ok: false, blockedReason: err.message };
  }

  const blocked = detectBlockedContent(fetched);
  if (blocked) {
    return { ok: false, blockedReason: blocked };
  }

  const extracted = extractCandidatesFromBody({ body: fetched.body, contentType: fetched.contentType });
  if (!extracted.best) {
    return {
      ok: false,
      blockedReason: 'No structured business listings (JSON, JSON-LD, or __NEXT_DATA__) were found at this URL. Try pasting the site\'s JSON search API endpoint or a directory page with embedded listing data.'
    };
  }

  const rawList = getByPath(extracted.root, extracted.best.path);
  const items = Array.isArray(rawList) ? rawList : [];
  const sampleLeads = items
    .map(item => normalizeLead(item, extracted.best.fieldMap, {
      sourceId: 'preview',
      fallbackCity: sampleCity,
      fallbackNiche: sampleNiche
    }))
    .filter(Boolean)
    .slice(0, 5);

  if (sampleLeads.length === 0) {
    return {
      ok: false,
      blockedReason: 'Found structured data, but could not map business names from it.'
    };
  }

  const endpointTemplate = parameterizeUrl(safeUrl, sampleNiche, sampleCity);
  return {
    ok: true,
    mode: extracted.mode,
    endpointTemplate,
    sourceSampleUrl: safeUrl,
    listPath: extracted.best.path,
    fieldMap: extracted.best.fieldMap,
    availableKeys: extracted.best.availableKeys,
    candidatePaths: extracted.candidatePaths.map(c => ({
      path: c.path,
      count: c.count,
      mode: c.mode,
      fieldMap: c.fieldMap,
      availableKeys: c.availableKeys,
      preview: (Array.isArray(getByPath(extracted.root, c.path)) ? getByPath(extracted.root, c.path) : [])
        .map(item => normalizeLead(item, c.fieldMap, {
          sourceId: 'preview',
          fallbackCity: sampleCity,
          fallbackNiche: sampleNiche
        }))
        .filter(Boolean)
        .slice(0, 5)
    })),
    sampleLeads
  };
}

function slugifyId(name, preferredId = '') {
  const base = String(preferredId || name || 'custom-source')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const slug = base || `custom-${Date.now().toString(36)}`;
  if (RESERVED_IDS.has(slug)) {
    return `custom-${slug}`.slice(0, 56);
  }
  return slug;
}

function parseJsonArray(raw, fallback = ['*']) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function parseJsonObject(raw, fallback = {}) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw || '{}'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function rowToRecipe(row) {
  if (!row) return null;
  const countries = parseJsonArray(row.countries_json, ['*']).map(c => String(c).trim().toUpperCase()).filter(Boolean);
  const niches = parseJsonArray(row.niches_json, ['*']).map(n => String(n).trim().toLowerCase()).filter(Boolean);
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    endpoint_template: row.endpoint_template,
    method: row.method || 'GET',
    headers: parseJsonObject(row.headers_json, {}),
    list_path: row.list_path,
    field_map: parseJsonObject(row.field_map_json, {}),
    countries: countries.length > 0 ? countries : ['*'],
    niches: niches.length > 0 ? niches : ['*'],
    source_sample_url: row.source_sample_url || '',
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function listCustomProviders({ activeOnly = false } = {}) {
  const sql = activeOnly
    ? 'SELECT * FROM custom_providers WHERE is_active = 1 ORDER BY created_at DESC'
    : 'SELECT * FROM custom_providers ORDER BY created_at DESC';
  return db.prepare(sql).all().map(rowToRecipe);
}

function getCustomProvider(id) {
  const key = String(id || '').trim();
  if (!key) return null;
  const row = db.prepare('SELECT * FROM custom_providers WHERE id = ?').get(key);
  return rowToRecipe(row);
}

function saveCustomProvider(input = {}) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Source name is required.');

  const endpointTemplate = String(input.endpoint_template || input.endpointTemplate || '').trim();
  if (!endpointTemplate) throw new Error('Endpoint template URL is required.');
  // Validate template syntax + SSRF guard using harmless sample values
  validatePublicUrl(substituteTemplate(endpointTemplate, { niche: 'plumber', city: 'Austin' }));

  const listPath = String(input.list_path || input.listPath || '$').trim() || '$';
  const rawFieldMap = input.field_map || input.fieldMap || input.field_map_json;
  const fieldMapObj = parseJsonObject(rawFieldMap, {});
  const fieldMap = {};
  for (const [k, v] of Object.entries(fieldMapObj)) {
    const cleanKey = String(k || '').trim();
    const cleanPath = String(v || '').trim();
    if (!cleanKey || !cleanPath || FORBIDDEN_PATH_KEYS.has(cleanKey)) continue;
    fieldMap[cleanKey] = cleanPath;
  }
  if (!fieldMap.business_name) {
    throw new Error('Field mapping must include "business_name".');
  }

  const id = slugifyId(name, input.id);
  const description = String(input.description || '').trim().slice(0, 300);
  const headers = sanitizeHeaders(input.headers || input.headers_json || {});
  const countries = parseJsonArray(input.countries || input.countries_json || ['*'], ['*'])
    .map(c => String(c).trim().toUpperCase())
    .filter(Boolean);
  const niches = parseJsonArray(input.niches || input.niches_json || ['*'], ['*'])
    .map(n => String(n).trim().toLowerCase())
    .filter(Boolean);
  const sourceSampleUrl = String(input.source_sample_url || input.sourceSampleUrl || '').trim();
  if (sourceSampleUrl) validatePublicUrl(sourceSampleUrl);
  const isActive = input.is_active === false || input.is_active === 0 ? 0 : 1;

  db.prepare(`
    INSERT INTO custom_providers (
      id, name, description, endpoint_template, method, headers_json,
      list_path, field_map_json, countries_json, niches_json, source_sample_url, is_active, updated_at
    ) VALUES (?, ?, ?, ?, 'GET', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      endpoint_template = excluded.endpoint_template,
      method = excluded.method,
      headers_json = excluded.headers_json,
      list_path = excluded.list_path,
      field_map_json = excluded.field_map_json,
      countries_json = excluded.countries_json,
      niches_json = excluded.niches_json,
      source_sample_url = excluded.source_sample_url,
      is_active = excluded.is_active,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    id,
    name,
    description,
    endpointTemplate,
    JSON.stringify(headers),
    listPath,
    JSON.stringify(fieldMap),
    JSON.stringify(countries.length > 0 ? countries : ['*']),
    JSON.stringify(niches.length > 0 ? niches : ['*']),
    sourceSampleUrl,
    isActive
  );

  return getCustomProvider(id);
}

function setCustomProviderActive(id, isActive) {
  const key = String(id || '').trim();
  if (!key) return null;
  const flag = isActive ? 1 : 0;
  const res = db.prepare('UPDATE custom_providers SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(flag, key);
  if (res.changes === 0) return null;
  return getCustomProvider(key);
}

function deleteCustomProvider(id) {
  const key = String(id || '').trim();
  if (!key) return false;
  const res = db.prepare('DELETE FROM custom_providers WHERE id = ?').run(key);
  return res.changes > 0;
}

async function runCustomProvider(recipe, { city = '', niche = '', limit = 50 } = {}) {
  if (!recipe || !recipe.endpoint_template) {
    throw new Error('Custom provider recipe is missing endpoint_template.');
  }
  const targetUrl = substituteTemplate(recipe.endpoint_template, { city, niche, limit });
  validatePublicUrl(targetUrl);

  const fetched = await fetchPublicBody(targetUrl, { headers: recipe.headers || {} });
  const blocked = detectBlockedContent(fetched);
  if (blocked) {
    throw new Error(blocked);
  }

  const parsed = extractCandidatesFromBody({ body: fetched.body, contentType: fetched.contentType });
  let list = getByPath(parsed.root, recipe.list_path);
  if (!Array.isArray(list) && parsed.best && parsed.root) {
    list = getByPath(parsed.root, parsed.best.path);
  }
  if (!Array.isArray(list)) {
    // Fallback for direct JSON when recipe.list_path uses $.foo or raw JSON
    try {
      const direct = JSON.parse(fetched.body);
      list = getByPath(direct, recipe.list_path);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) {
    return [];
  }

  const fallbackCountry = Array.isArray(recipe.countries) && recipe.countries[0] && recipe.countries[0] !== '*'
    ? recipe.countries[0]
    : '';
  const fieldMap = recipe.field_map || recipe.fieldMap || {};
  const cap = Math.max(1, Math.min(400, Number(limit) || 50));
  const out = [];
  const seen = new Set();

  for (const item of list) {
    const lead = normalizeLead(item, fieldMap, {
      sourceId: recipe.id || 'custom',
      fallbackCity: city,
      fallbackNiche: niche,
      fallbackCountry
    });
    if (!lead) continue;
    const dedupeKey = `${lead.business_name.toLowerCase()}|${lead.phone || lead.website || lead.address || ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push(lead);
    if (out.length >= cap) break;
  }

  return out;
}

async function testCustomProvider(idOrRecipe, { niche = 'plumber', city = 'Austin', limit = 5 } = {}) {
  const recipe = typeof idOrRecipe === 'string' ? getCustomProvider(idOrRecipe) : idOrRecipe;
  if (!recipe) {
    throw new Error('Custom source not found.');
  }
  const t0 = Date.now();
  const leads = await runCustomProvider(recipe, { niche, city, limit: Math.max(1, Math.min(10, Number(limit) || 5)) });
  return {
    ok: true,
    id: recipe.id,
    name: recipe.name,
    urlTested: substituteTemplate(recipe.endpoint_template, { niche, city, limit }),
    elapsedMs: Date.now() - t0,
    count: leads.length,
    sampleLeads: leads
  };
}

module.exports = {
  validatePublicUrl,
  getByPath,
  substituteTemplate,
  parameterizeUrl,
  extractCandidatesFromBody,
  normalizeLead,
  discoverFromUrl,
  runCustomProvider,
  listCustomProviders,
  getCustomProvider,
  saveCustomProvider,
  setCustomProviderActive,
  deleteCustomProvider,
  testCustomProvider
};
