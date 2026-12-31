const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { BROWSER_HEADERS } = require('./http-reachability');

const BLOOD_BROWSER_BIN = [
  process.env.BLOOD_BROWSER_BIN,
  path.join(os.homedir(), '.local', 'bin', 'blood-browser'),
  '/usr/local/bin/blood-browser'
].find((p) => p && fs.existsSync(p)) || null;

const LIGHTPANDA_BIN = [
  process.env.LIGHTPANDA_BIN,
  path.join(os.homedir(), '.local', 'bin', 'lightpanda'),
  '/usr/local/bin/lightpanda'
].find((p) => p && fs.existsSync(p)) || null;

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}/g;
const MAILTO_REGEX = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi;
const TEL_REGEX = /tel:([+\d().\-\s]{7,20})/gi;
const WA_REGEX = /https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send)[^"'\s<>)]*/gi;
const CF_EMAIL_RE = /(?:data-cfemail=["']|\/cdn-cgi\/l\/email-protection#)([0-9a-fA-F]{4,})/g;
const SOCIAL_REGEX = {
  instagram: /https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel\/|explore\/|share)[a-zA-Z0-9._-]{2,40}\/?/i,
  facebook: /https?:\/\/(?:www\.)?facebook\.com\/(?!sharer|share|dialog|plugins|groups\/feed)[a-zA-Z0-9._-]{2,60}\/?/i,
  linkedin: /https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/[a-zA-Z0-9._%-]{2,80}\/?/i,
  tiktok: /https?:\/\/(?:www\.)?tiktok\.com\/@[a-zA-Z0-9._-]{2,40}\/?/i,
  twitter: /https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/(?!intent\/|share|home|search)[a-zA-Z0-9_]{2,30}\/?/i,
  youtube: /https?:\/\/(?:www\.)?youtube\.com\/(?:@[a-zA-Z0-9._-]+|channel\/[a-zA-Z0-9_-]+|c\/[a-zA-Z0-9._-]+)\/?/i
};

function decodeCfEmails(html) {
  const decoded = [];
  for (const m of html.matchAll(CF_EMAIL_RE)) {
    const hex = m[1];
    if (!hex || hex.length < 4 || hex.length % 2 !== 0) continue;
    try {
      const key = parseInt(hex.slice(0, 2), 16);
      let out = '';
      for (let i = 2; i < hex.length; i += 2) {
        out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
      }
      if (out.includes('@')) decoded.push(out);
    } catch {}
  }
  return decoded;
}
const JUNK_EMAIL_RE = /\.(png|jpg|jpeg|gif|svg|webp|css|js|woff2?|ttf|ico)$|@(?:example\.com|mysite\.com|sentry\.io|wix\.com|wixpress\.com|squarespace\.com|wordpress\.com|godaddy\.com|webador\.com|weebly\.com|webflow\.com|shopify\.com|jimdo\.com|duda\.co|durable\.co|durablesites\.com|strikingly\.com|zyro\.com|hostinger\.com|bluehost\.com|hostgator\.com|siteground\.com|namecheap\.com|ionos\.com|carrd\.co|framer\.com|canva\.com|hubspot\.com|zendesk\.com|mailchimp\.com|intercom\.io|domain\.com|email\.com|test\.com|yoursite\.com|yourdomain\.com|ingest\.|cloudflare\.com)/i;
const GLUED_TLD_RE = /^([a-z0-9._%+-]+@[a-z0-9.-]+\.(?:com|net|org|edu|gov|biz|info|io|us|ca|uk|au|me|tv|app|dev|ai|pro|llc|co))(?!\b)(?!m\b)[a-z]{2,}$/i;

function normalizeUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function cleanEmail(raw) {
  let em = String(raw || '').trim().toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (!em || em.length < 6 || em.length > 100) return null;
  if (JUNK_EMAIL_RE.test(em)) return null;
  const gluedMatch = em.match(GLUED_TLD_RE);
  if (gluedMatch && !em.endsWith('.com')) em = gluedMatch[1];
  if (JUNK_EMAIL_RE.test(em)) return null;
  if (em.includes('..') || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return null;
  return em;
}

function decodeObfuscatedEntities(html) {
  return html
    .replace(/\\u0040|\\x40|&#64;|&#x40;|&commat;|%40/gi, '@')
    .replace(/\\u002e|\\x2e|&#46;|&#x2e;|%2e/gi, '.')
    .replace(/\\u002b|\\x2b|&#43;|&#x2b;/gi, '+')
    .replace(/\\u002d|\\x2d|&#45;|&#x2d;/gi, '-')
    .replace(/\\u005f|\\x5f|&#95;|&#x5f;/gi, '_');
}

function extractContactsFromHtml(html, sourceUrl) {
  const emails = new Set();
  const emailSources = {};
  const phones = new Set();
  const socials = {};
  let whatsapp = null;

  if (!html || typeof html !== 'string') {
    return { emails: [], emailSources, phones: [], socials, whatsapp };
  }

  const decodedHtml = decodeObfuscatedEntities(html);

  for (const rawCf of decodeCfEmails(html)) {
    const em = cleanEmail(rawCf);
    if (em) {
      emails.add(em);
      if (!emailSources[em]) emailSources[em] = sourceUrl;
    }
  }
  for (const m of decodedHtml.matchAll(MAILTO_REGEX)) {
    const em = cleanEmail(m[1]);
    if (em) {
      emails.add(em);
      if (!emailSources[em]) emailSources[em] = sourceUrl;
    }
  }
  for (const m of decodedHtml.matchAll(EMAIL_REGEX)) {
    const em = cleanEmail(m[0]);
    if (em) {
      emails.add(em);
      if (!emailSources[em]) emailSources[em] = sourceUrl;
    }
  }
  for (const m of html.matchAll(TEL_REGEX)) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15) {
      phones.add(m[1].trim());
    }
  }
  const waMatch = html.match(WA_REGEX);
  if (waMatch && waMatch[0]) whatsapp = waMatch[0];

  for (const [k, re] of Object.entries(SOCIAL_REGEX)) {
    const sm = html.match(re);
    if (sm && sm[0]) socials[k] = sm[0];
  }

  return {
    emails: Array.from(emails),
    emailSources,
    phones: Array.from(phones).slice(0, 5),
    socials,
    whatsapp
  };
}

function extractPreAuditSignals(html, finalUrl, loadMs, status) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const hasMetaDescription = /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{10,}/i.test(html);
  const https = String(finalUrl || '').startsWith('https://');
  const weakSignals = [];
  if (!https) weakSignals.push('no_https');
  if (!hasViewport) weakSignals.push('no_mobile_viewport');
  if (!title) weakSignals.push('missing_title');
  if (!hasMetaDescription) weakSignals.push('missing_meta_description');
  if (loadMs > 3000) weakSignals.push('slow_response');

  return {
    status,
    https,
    hasViewport,
    hasMetaDescription,
    title,
    loadMs,
    weakSignals,
    isLikelyWeak: weakSignals.length >= 2 || !https || !hasViewport
  };
}

function discoverContactLinks(html, baseUrl) {
  const urls = [];
  const seen = new Set();
  const origin = baseUrl.origin;
  const hrefRe = /href=["']([^"'#]+)["']/gi;
  for (const m of html.matchAll(hrefRe)) {
    const raw = m[1].trim();
    if (!/contact|about|reach|quote|estimate|team|privacy/i.test(raw)) continue;
    try {
      const resolved = new URL(raw, origin);
      if (resolved.origin !== origin) continue;
      const key = resolved.href.split('?')[0].replace(/\/$/, '');
      if (seen.has(key) || key === baseUrl.href.split('?')[0].replace(/\/$/, '')) continue;
      seen.add(key);
      urls.push(resolved.href);
      if (urls.length >= 3) break;
    } catch {}
  }
  const defaults = ['/contact', '/contact-us', '/about', '/about-us'];
  for (const p of defaults) {
    if (urls.length >= 4) break;
    const candidate = `${origin}${p}`;
    const key = candidate.replace(/\/$/, '');
    if (!seen.has(key)) {
      seen.add(key);
      urls.push(candidate);
    }
  }
  return urls;
}

async function fetchHtmlFast(url, timeoutMs = 4000) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { ...BROWSER_HEADERS, 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    const loadMs = Date.now() - t0;
    const ct = res.headers.get('content-type') || '';
    const isHtml = !ct || /text\/html|xhtml/i.test(ct);
    const lenHeader = Number(res.headers.get('content-length') || 0);
    if (!isHtml || !res.ok || lenHeader > 2 * 1024 * 1024) {
      return { ok: res.ok, status: res.status, finalUrl: res.url || url, html: '', loadMs, error: null, code: null };
    }
    const rawHtml = await res.text();
    const html = rawHtml.length > 2 * 1024 * 1024 ? rawHtml.slice(0, 2 * 1024 * 1024) : rawHtml;
    return { ok: res.ok, status: res.status, finalUrl: res.url || url, html, loadMs, error: null, code: null };
  } catch (err) {
    const code = err?.cause?.code || err?.code || err?.name || 'FETCH_ERR';
    return { ok: false, status: 0, finalUrl: url, html: '', loadMs: Date.now() - t0, error: err.message, code };
  }
}

/**
 * Direct-HTTP-first fast pass for a single business website:
 * - Dead-domain fast fail (skips /contact, /about, crawlee on DNS/conn errors or 404/410/502/503)
 * - Extracts emails, phones, WhatsApp, socials, and pre-audit signals
 * - Stops immediately as soon as an email is found
 */
async function fastProbeWebsite(rawUrl, options = {}) {
  const parsed = normalizeUrl(rawUrl);
  if (!parsed) {
    return { ok: false, dead: true, blocked: false, reason: 'invalid_url', emails: [], emailSources: {}, phones: [], socials: {}, whatsapp: null, preAudit: null };
  }

  const homeTimeout = Number(options.homeTimeoutMs) || 9000;
  const pageTimeout = Number(options.pageTimeoutMs) || 6000;
  const home = await fetchHtmlFast(parsed.href, homeTimeout);

  // Blocked by WAF/rate-limit: flag honestly without marking dead
  if (home.status === 403 || home.status === 429) {
    return { ok: false, dead: false, blocked: true, status: home.status, reason: `HTTP ${home.status}`, emails: [], emailSources: {}, phones: [], socials: {}, whatsapp: null, preAudit: null };
  }

  // Dead-domain fast fail: DNS failure, refused connection, or hard server/not-found error
  const deadCodes = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED']);
  const deadStatuses = new Set([404, 410, 502, 503, 522, 523]);
  if ((!home.ok && deadCodes.has(home.code)) || deadStatuses.has(home.status)) {
    return {
      ok: false,
      dead: true,
      blocked: false,
      status: home.status,
      reason: home.code || `HTTP ${home.status}`,
      emails: [],
      emailSources: {},
      phones: [],
      socials: {},
      whatsapp: null,
      preAudit: null
    };
  }

  const allEmails = new Set();
  const allEmailSources = {};
  const allPhones = new Set();
  const allSocials = {};
  let whatsapp = null;
  let preAudit = null;

  const mergeContacts = (c) => {
    for (const em of c.emails) {
      allEmails.add(em);
      if (!allEmailSources[em] && c.emailSources[em]) allEmailSources[em] = c.emailSources[em];
    }
    for (const ph of c.phones) allPhones.add(ph);
    for (const [k, v] of Object.entries(c.socials)) {
      if (v && !allSocials[k]) allSocials[k] = v;
    }
    if (c.whatsapp && !whatsapp) whatsapp = c.whatsapp;
  };

  if (home.ok && home.html) {
    preAudit = extractPreAuditSignals(home.html, home.finalUrl, home.loadMs, home.status);
    mergeContacts(extractContactsFromHtml(home.html, home.finalUrl));
  }

  // Early exit if homepage already gave us at least one email; otherwise probe discovered subpages in parallel
  if (allEmails.size === 0 && home.ok && home.html) {
    const followUrls = discoverContactLinks(home.html, parsed).slice(0, 3);
    const settled = await Promise.allSettled(
      followUrls.map(fUrl => fetchHtmlFast(fUrl, pageTimeout))
    );
    for (const s of settled) {
      if (s.status !== 'fulfilled') continue;
      const page = s.value;
      if (!page.ok || !page.html) continue;
      mergeContacts(extractContactsFromHtml(page.html, page.finalUrl));
    }
  }

  return {
    ok: home.ok,
    dead: false,
    blocked: false,
    status: home.status,
    reason: home.error || null,
    emails: Array.from(allEmails),
    emailSources: allEmailSources,
    phones: Array.from(allPhones),
    socials: allSocials,
    whatsapp,
    preAudit
  };
}

/**
 * Fast ~300ms HTTP pre-audit (HTTPS, mobile viewport, title, meta description, loadMs).
 */
async function fastPreAudit(rawUrl, timeoutMs = 4000) {
  const parsed = normalizeUrl(rawUrl);
  if (!parsed) return { ok: false, reason: 'invalid_url' };
  const res = await fetchHtmlFast(parsed.href, timeoutMs);
  if (!res.ok || !res.html) {
    return { ok: false, status: res.status, reason: res.code || `HTTP ${res.status}`, loadMs: res.loadMs };
  }
  return { ok: true, ...extractPreAuditSignals(res.html, res.finalUrl, res.loadMs, res.status) };
}

/**
 * Bounded async worker pool for scanning distinct domains concurrently
 * while each worker keeps 1 request at a time per domain.
 */
async function runDomainPool(items, workerFn, concurrency = 8) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, Math.min(Number(concurrency) || 8, list.length || 1));
  const results = new Array(list.length);
  let nextIdx = 0;

  const runners = Array.from({ length: size }, async () => {
    while (nextIdx < list.length) {
      const idx = nextIdx++;
      results[idx] = await workerFn(list[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Lightweight JS-rendered HTML fetch: prefers Blood Browser (26 MB, MIT, faster domcontentloaded)
 * and falls back automatically to Lightpanda if Blood Browser is not installed.
 */
function renderWithJsEngine(rawUrl, timeoutMs = 6000) {
  const parsed = normalizeUrl(rawUrl);
  const bin = BLOOD_BROWSER_BIN || LIGHTPANDA_BIN;
  const engine = BLOOD_BROWSER_BIN ? 'blood-browser' : (LIGHTPANDA_BIN ? 'lightpanda' : null);
  if (!bin || !parsed) {
    return Promise.resolve({ ok: false, available: false, engine: null, blocked: false, emails: [], emailSources: {}, phones: [], socials: {}, whatsapp: null });
  }
  const args = BLOOD_BROWSER_BIN
    ? ['html', '--wait-until', 'domcontentloaded', parsed.href]
    : ['fetch', '--log-level', 'fatal', '--dump', 'html', '--wait-until', 'domcontentloaded', '--wait-ms', String(Math.max(2500, timeoutMs - 1500)), parsed.href];

  return new Promise((resolve) => {
    execFile(bin, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      const html = typeof stdout === 'string' ? stdout : '';
      if (!html) {
        return resolve({ ok: false, available: true, engine, blocked: false, reason: err?.message || 'empty', emails: [], emailSources: {}, phones: [], socials: {}, whatsapp: null });
      }
      if (/sgcaptcha|cf-challenge|verify you are human/i.test(html)) {
        return resolve({ ok: false, available: true, engine, blocked: true, reason: 'Bot challenge / CAPTCHA', emails: [], emailSources: {}, phones: [], socials: {}, whatsapp: null });
      }
      const contacts = extractContactsFromHtml(html, parsed.href);
      resolve({ ok: true, available: true, engine, blocked: false, ...contacts });
    });
  });
}

module.exports = {
  fastProbeWebsite,
  fastPreAudit,
  renderWithJsEngine,
  renderWithLightpanda: renderWithJsEngine,
  hasJsEngine: Boolean(BLOOD_BROWSER_BIN || LIGHTPANDA_BIN),
  hasLightpanda: Boolean(BLOOD_BROWSER_BIN || LIGHTPANDA_BIN),
  jsEngineName: BLOOD_BROWSER_BIN ? 'blood-browser' : (LIGHTPANDA_BIN ? 'lightpanda' : null),
  runDomainPool,
  extractContactsFromHtml
};
