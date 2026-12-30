const { CheerioCrawler, MemoryStorageBackend, Log, LogLevel } = require('crawlee');
const { extractSocialProfilesFromCheerio } = require('./social-domains');
const { BROWSER_HEADERS, BLOCKED_STATUS_CODES, classifyFetchResult } = require('./http-reachability');

const FALLBACK_PATHS = ['/about', '/team', '/contact'];
const MAX_REQUESTS_PER_CRAWL = 5;
const REQUEST_HANDLER_TIMEOUT_SECS = 10;
const OUTDATED_COPYRIGHT_MAX_YEAR = 2021;
const CONTACT_LINK_RE = /contact|about|team|staff|leadership|impressum|legal|privacy|quote|estimate/i;
const PRIORITY_LINK_RE = /contact|reach|quote|estimate|impressum/i;
const ASSET_EXT_RE = /\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?|pdf|zip|mp4|mp3|xml|json)$/i;

function normalizeHost(hostname) {
  return String(hostname || '').toLowerCase().replace(/^www\./, '');
}

function discoverSubpageLinks($, pageUrl, baseHostname, limit) {
  if (!$ || limit <= 0) return [];
  const normalizedStart = pageUrl.split('#')[0].replace(/\/$/, '');
  const primary = [];
  const secondary = [];
  const seen = new Set([normalizedStart]);

  $('a[href]').each((_, el) => {
    const rawHref = ($(el).attr('href') || '').trim();
    if (!rawHref || rawHref.startsWith('#') || /^(mailto:|tel:|javascript:|data:)/i.test(rawHref)) return;
    let resolved;
    try {
      resolved = new URL(rawHref, pageUrl);
    } catch {
      return;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
    if (normalizeHost(resolved.hostname) !== baseHostname) return;
    if (ASSET_EXT_RE.test(resolved.pathname)) return;

    resolved.hash = '';
    const href = resolved.href;
    const dedupKey = href.replace(/\/$/, '');
    if (seen.has(dedupKey)) return;

    const pathTarget = `${resolved.pathname}${resolved.search}`;
    const linkText = $(el).text().replace(/\s+/g, ' ').trim();
    if (!CONTACT_LINK_RE.test(pathTarget) && !CONTACT_LINK_RE.test(linkText)) return;

    seen.add(dedupKey);
    if (PRIORITY_LINK_RE.test(pathTarget) || PRIORITY_LINK_RE.test(linkText)) {
      primary.push(href);
    } else {
      secondary.push(href);
    }
  });

  return [...primary, ...secondary].slice(0, limit);
}

const BLOCKED_EMAIL_DOMAINS = [
  'sentry.io', 'wixpress.com', 'schema.org', 'w3.org',
  'wordpress.org', 'wordpress.com', 'cloudflare.com', 'example.com',
  'domain.com', 'email.com', 'duckduckgo.com', 'google.com'
];

const BLOCKED_LOCAL_PARTS = [
  'noreply', 'no-reply', 'donotreply', 'do-not-reply',
  'postmaster', 'mailer-daemon', 'abuse', 'bounce', 'devnull'
];

const IGNORED_EMAIL_EXTS = [
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.css', '.js', '.woff', '.woff2', '.pdf'
];

const NAME_STOP_WORDS = new Set([
  'about', 'our', 'the', 'team', 'company', 'business', 'contact', 'home',
  'services', 'privacy', 'policy', 'terms', 'email', 'phone', 'call', 'more',
  'here', 'local', 'best', 'family', 'owned', 'operated', 'read', 'click',
  'all', 'rights', 'reserved', 'copyright', 'inc', 'llc', 'ltd', 'corp'
]);

function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let u = rawUrl.trim();
  if (!u) return null;
  if (!u.startsWith('http://') && !u.startsWith('https://')) {
    u = `https://${u}`;
  }
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const lower = email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(lower)) return false;
  if (IGNORED_EMAIL_EXTS.some((ext) => lower.endsWith(ext))) return false;
  const [local, domain] = lower.split('@');
  if (!local || !domain) return false;
  if (BLOCKED_LOCAL_PARTS.some((b) => local === b || local.startsWith(`${b}+`) || local.startsWith(`${b}-`) || local.startsWith(`${b}.`))) {
    return false;
  }
  if (BLOCKED_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return false;
  }
  if (domain.endsWith('.gov') || domain.endsWith('.mil') || domain.endsWith('.edu')) {
    return false;
  }
  return true;
}

function extractEmailsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const results = new Set();

  // Standard email pattern
  const standardMatches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const m of standardMatches) {
    const clean = m.trim().toLowerCase();
    if (isValidEmail(clean)) results.add(clean);
  }

  // Obfuscated patterns: name [at] domain [dot] com, name(at)domain(dot)com, name {at} domain {dot} com
  const obfuscatedRegex = /([a-zA-Z0-9._%+-]+)\s*[\[\(\{]\s*at\s*[\]\)\}]\s*([a-zA-Z0-9-]+(?:\s*[\[\(\{]\s*dot\s*[\]\)\}]\s*[a-zA-Z0-9-]+)+)/gi;
  let match;
  while ((match = obfuscatedRegex.exec(text)) !== null) {
    const local = match[1].trim();
    const domain = match[2].replace(/\s*[\[\(\{]\s*dot\s*[\]\)\}]\s*/gi, '.').trim();
    const candidate = `${local}@${domain}`.toLowerCase();
    if (isValidEmail(candidate)) results.add(candidate);
  }

  // Space-delimited "name at domain dot com" form
  const spacedRegex = /\b([a-zA-Z0-9._%+-]{2,})\s+at\s+([a-zA-Z0-9-]{2,})\s+dot\s+(com|org|net|co|io|biz|info|us|uk|ca|au|de|fr)\b/gi;
  while ((match = spacedRegex.exec(text)) !== null) {
    const candidate = `${match[1]}@${match[2]}.${match[3]}`.toLowerCase();
    if (isValidEmail(candidate)) results.add(candidate);
  }

  return Array.from(results);
}

function extractPhones($, text) {
  const phones = new Set();

  $('a[href^="tel:"]').each((_, el) => {
    const raw = ($(el).attr('href') || '').replace(/^tel:/i, '').split('?')[0].trim();
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15) {
      phones.add(raw);
    }
  });

  if (text) {
    const phoneRegex = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g;
    const matches = text.match(phoneRegex) || [];
    for (const m of matches) {
      const clean = m.trim();
      const digits = clean.replace(/\D/g, '');
      // Avoid matching dates like 2020-01-01 or year ranges
      if (digits.length >= 10 && digits.length <= 15 && !/^(19|20)\d{2}[-/.]/.test(clean)) {
        phones.add(clean);
      }
    }
  }

  return Array.from(phones).slice(0, 10);
}

function cleanPersonName(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/^[^A-Za-z]+|[^A-Za-z.'-]+$/g, '')
    .trim();
  if (!cleaned || cleaned.length < 3 || cleaned.length > 60) return null;
  if (/\d/.test(cleaned)) return null;

  const words = cleaned.split(/\s+/);
  if (words.length < 2 || words.length > 4) return null;
  if (words.some((w) => NAME_STOP_WORDS.has(w.toLowerCase().replace(/[^a-z]/g, '')))) return null;
  if (!words.every((w) => /^[A-Z][a-zA-Z.'-]*$/.test(w))) return null;

  return words.join(' ');
}

function hasSchemaType(node, targetType) {
  if (!node || typeof node !== 'object') return false;
  const t = node['@type'];
  if (Array.isArray(t)) return t.some((x) => String(x).toLowerCase() === targetType.toLowerCase());
  return typeof t === 'string' && t.toLowerCase() === targetType.toLowerCase();
}

function extractOwnerFromJsonLdObj(node) {
  if (!node || typeof node !== 'object') return null;

  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = extractOwnerFromJsonLdObj(item);
      if (hit) return hit;
    }
    return null;
  }

  if (Array.isArray(node['@graph'])) {
    const graphHit = extractOwnerFromJsonLdObj(node['@graph']);
    if (graphHit) return graphHit;
  }

  // Check founder on LocalBusiness / Organization / any node
  if (node.founder) {
    const founders = Array.isArray(node.founder) ? node.founder : [node.founder];
    for (const f of founders) {
      const rawName = typeof f === 'string' ? f : f?.name;
      const name = cleanPersonName(rawName);
      if (name) return { name, source: 'json_ld_founder' };
    }
  }

  // Check author
  if (node.author) {
    const authors = Array.isArray(node.author) ? node.author : [node.author];
    for (const a of authors) {
      const rawName = typeof a === 'string' ? a : (a?.name && (!a['@type'] || hasSchemaType(a, 'Person')) ? a.name : null);
      const name = cleanPersonName(rawName);
      if (name) return { name, source: 'json_ld_author' };
    }
  }

  // Check LocalBusiness specific owner/employee/contactPoint
  if (hasSchemaType(node, 'LocalBusiness') || hasSchemaType(node, 'Organization')) {
    for (const field of ['owner', 'employee']) {
      if (!node[field]) continue;
      const items = Array.isArray(node[field]) ? node[field] : [node[field]];
      for (const item of items) {
        const rawName = typeof item === 'string' ? item : item?.name;
        const name = cleanPersonName(rawName);
        if (name) return { name, source: `json_ld_${field}` };
      }
    }
  }

  // Direct Person node
  if (hasSchemaType(node, 'Person') && node.name) {
    const name = cleanPersonName(node.name);
    if (name) return { name, source: 'json_ld_person' };
  }

  return null;
}

function extractOwner($, text) {
  let result = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (result) return;
    const raw = $(el).contents().text() || '';
    if (!raw.trim()) return;
    try {
      const parsed = JSON.parse(raw);
      result = extractOwnerFromJsonLdObj(parsed);
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  });
  if (result) return result;

  if (text) {
    const patterns = [
      /(?:Owner|Founder|President|Proprietor)\s*[:\-]\s*([A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,2})/,
      /Founded by\s+([A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,2})/,
      /Owned by\s+([A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,2})/
    ];
    for (const re of patterns) {
      const m = text.match(re);
      if (m && m[1]) {
        const name = cleanPersonName(m[1]);
        if (name) return { name, source: 'page_text_pattern' };
      }
    }
  }

  return null;
}

function extractCopyrightYear($, rawText) {
  const currentYear = new Date().getFullYear();
  const candidates = [];

  const footerText = $('footer').text() || '';
  const sources = [footerText, rawText || ''];

  const re = /(?:©|&copy;|copyright(?:\s*©)?)\s*(?:((?:19|20)\d{2})\s*[-–]\s*)?((?:19|20)\d{2})/gi;
  for (const src of sources) {
    if (!src) continue;
    let m;
    while ((m = re.exec(src)) !== null) {
      const year = parseInt(m[2], 10);
      if (year >= 1995 && year <= currentYear) {
        candidates.push(year);
      }
    }
    if (candidates.length > 0) break;
  }

  if (candidates.length === 0) return null;
  return Math.max(...candidates);
}

/**
 * CrawleeContactService: Lightweight CheerioCrawler (no headless browser)
 * using MemoryStorageBackend so zero temp storage/ folders are written to disk.
 */
class CrawleeContactService {
  async crawlContacts(targetUrl, options = {}) {
    const startUrl = normalizeUrl(targetUrl);
    if (!startUrl) {
      return {
        ok: false,
        siteStatus: 'unreachable',
        siteStatusReason: 'Invalid or missing target URL',
        reason: 'Invalid or missing target URL',
        pagesCrawled: 0,
        emails: [],
        emailSources: {},
        phones: [],
        ownerName: null,
        ownerSource: null,
        socials: { instagram: null, facebook: null, linkedin: null },
        copyrightYear: null,
        isOutdatedCopyright: false
      };
    }

    let origin;
    let baseHostname;
    try {
      const parsedStart = new URL(startUrl);
      origin = parsedStart.origin;
      baseHostname = normalizeHost(parsedStart.hostname);
    } catch {
      return {
        ok: false,
        siteStatus: 'unreachable',
        siteStatusReason: 'Failed to parse target URL origin',
        reason: 'Failed to parse target URL origin',
        pagesCrawled: 0,
        emails: [],
        emailSources: {},
        phones: [],
        ownerName: null,
        ownerSource: null,
        socials: { instagram: null, facebook: null, linkedin: null },
        copyrightYear: null,
        isOutdatedCopyright: false
      };
    }

    const maxPages = Math.max(1, Math.min(10, Number(options.maxRequestsPerCrawl) || MAX_REQUESTS_PER_CRAWL));
    const hasCustomPaths = Array.isArray(options.paths) && options.paths.length > 0;
    const seedUrls = hasCustomPaths
      ? Array.from(new Set([startUrl, ...options.paths.map((p) => new URL(p, origin).href)])).slice(0, maxPages)
      : [startUrl];

    const emails = new Set();
    const emailSources = {};
    const phones = new Set();
    const socials = { instagram: null, facebook: null, linkedin: null };
    let ownerName = null;
    let ownerSource = null;
    let copyrightYear = null;
    let pagesCrawled = 0;
    let requestCount = 0;
    let blockedByFirewall = false;
    let earlyExit = false;
    let subpagesQueued = hasCustomPaths;
    let siteStatus = 'ok';
    let siteStatusReason = null;
    let lastFetchError = null;

    const quietLogger = new Log({ level: LogLevel.OFF });
    const memoryStorage = new MemoryStorageBackend({ logger: quietLogger });

    const crawler = new CheerioCrawler({
      storageBackend: memoryStorage,
      logger: quietLogger,
      maxRequestsPerCrawl: maxPages,
      maxRequestRetries: 0,
      maxConcurrency: 1,
      requestHandlerTimeoutSecs: Number(options.requestHandlerTimeoutSecs) || REQUEST_HANDLER_TIMEOUT_SECS,
      navigationTimeoutSecs: Number(options.navigationTimeoutSecs) || REQUEST_HANDLER_TIMEOUT_SECS,
      preNavigationHooks: [
        async (ctx) => {
          if (blockedByFirewall || earlyExit) {
            if (typeof ctx.skipRequest === 'function') ctx.skipRequest();
            return;
          }
          if (requestCount > 0) {
            const delayMs = 250 + Math.floor(Math.random() * 250);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
          requestCount += 1;
          ctx.request.headers = {
            ...ctx.request.headers,
            ...BROWSER_HEADERS
          };
        }
      ],
      async failedRequestHandler(ctx, error) {
        const statusCode = ctx?.response?.statusCode || null;
        const errMsg = String(error?.message || '');
        const blockedMatch = errMsg.match(/\b(403|429|503)\b/);
        const resolvedStatus = statusCode || (blockedMatch ? Number(blockedMatch[1]) : null);

        if (resolvedStatus && BLOCKED_STATUS_CODES.has(resolvedStatus)) {
          const cls = classifyFetchResult({
            status: resolvedStatus,
            headers: ctx?.response?.headers || {}
          });
          blockedByFirewall = true;
          siteStatus = cls.status;
          siteStatusReason = cls.reason;
          if (typeof crawler.stop === 'function') await crawler.stop();
          return;
        }

        if (pagesCrawled === 0 && !lastFetchError) {
          lastFetchError = error || new Error('Request failed');
        }
      },
      async requestHandler({ request, $, response, enqueueLinks }) {
        const statusCode = response?.statusCode || null;
        if (pagesCrawled === 0 && statusCode && BLOCKED_STATUS_CODES.has(statusCode)) {
          const cls = classifyFetchResult({
            status: statusCode,
            headers: response?.headers || {},
            html: $ && typeof $.html === 'function' ? $.html() : ''
          });
          blockedByFirewall = true;
          siteStatus = cls.status;
          siteStatusReason = cls.reason;
          if (typeof crawler.stop === 'function') await crawler.stop();
          return;
        }
        if (!$) return;
        pagesCrawled += 1;
        const pageUrl = request.loadedUrl || request.url;

        // 1. mailto: links
        $('a[href^="mailto:"]').each((_, el) => {
          const raw = ($(el).attr('href') || '').replace(/^mailto:/i, '').split('?')[0].trim();
          const decoded = (() => {
            try { return decodeURIComponent(raw); } catch { return raw; }
          })();
          for (const em of extractEmailsFromText(decoded)) {
            if (!emails.has(em)) {
              emails.add(em);
              emailSources[em] = {
                source: 'crawlee_mailto',
                confidence: 'high',
                source_url: pageUrl,
                found_at: new Date().toISOString()
              };
            }
          }
        });

        // 2. Visible text (strip scripts/styles for cleaner email/phone/owner matching)
        const clone = $('body').clone();
        clone.find('script, style, noscript').remove();
        const visibleText = clone.text().replace(/\s+/g, ' ').trim();

        for (const em of extractEmailsFromText(visibleText)) {
          if (!emails.has(em)) {
            emails.add(em);
            emailSources[em] = {
              source: 'crawlee_page_text',
              confidence: 'medium',
              source_url: pageUrl,
              found_at: new Date().toISOString()
            };
          }
        }

        // 3. Phone numbers
        for (const ph of extractPhones($, visibleText)) {
          phones.add(ph);
        }

        // 4. Owner / founder name
        if (!ownerName) {
          const ownerHit = extractOwner($, visibleText);
          if (ownerHit) {
            ownerName = ownerHit.name;
            ownerSource = ownerHit.source;
          }
        }

        // 5. Social links (reuse Quarry's existing extractor)
        const pageSocials = extractSocialProfilesFromCheerio($, pageUrl);
        if (pageSocials.instagram && !socials.instagram) socials.instagram = pageSocials.instagram;
        if (pageSocials.facebook && !socials.facebook) socials.facebook = pageSocials.facebook;
        if (pageSocials.linkedin && !socials.linkedin) socials.linkedin = pageSocials.linkedin;

        // 6. Copyright year signal (keep the latest valid year found across pages)
        const yearHit = extractCopyrightYear($, visibleText);
        if (yearHit !== null && (copyrightYear === null || yearHit > copyrightYear)) {
          copyrightYear = yearHit;
        }

        // 7. Early exit once we have both a valid email and an owner/founder name
        if (emails.size > 0 && ownerName) {
          earlyExit = true;
          if (typeof crawler.stop === 'function') await crawler.stop();
          return;
        }

        // 8. Smart DOM link discovery from homepage, falling back to /about, /team, /contact
        if (!subpagesQueued && maxPages > 1) {
          subpagesQueued = true;
          const remaining = maxPages - pagesCrawled;
          if (remaining > 0) {
            const discovered = discoverSubpageLinks($, pageUrl, baseHostname, remaining);
            const nextUrls = discovered.length > 0
              ? discovered
              : FALLBACK_PATHS.map((p) => new URL(p, origin).href).slice(0, remaining);
            if (typeof crawler.addRequests === 'function') {
              await crawler.addRequests(nextUrls);
            } else if (typeof enqueueLinks === 'function') {
              await enqueueLinks({ urls: nextUrls });
            }
          }
        }
      }
    });

    try {
      await crawler.run(seedUrls);
    } catch (err) {
      if (!blockedByFirewall && pagesCrawled === 0) {
        const cls = classifyFetchResult({ error: lastFetchError || err });
        siteStatus = cls.status;
        siteStatusReason = cls.reason;
      }
      return {
        ok: !blockedByFirewall && pagesCrawled > 0,
        url: startUrl,
        siteStatus,
        siteStatusReason,
        reason: pagesCrawled > 0 ? null : (siteStatusReason || err.message || 'Crawl failed'),
        pagesCrawled,
        emails: Array.from(emails),
        emailSources,
        phones: Array.from(phones),
        ownerName,
        ownerSource,
        socials,
        copyrightYear,
        isOutdatedCopyright: copyrightYear !== null && copyrightYear <= OUTDATED_COPYRIGHT_MAX_YEAR
      };
    }

    if (!blockedByFirewall && pagesCrawled === 0 && lastFetchError) {
      const cls = classifyFetchResult({ error: lastFetchError });
      siteStatus = cls.status;
      siteStatusReason = cls.reason;
    }

    return {
      ok: !blockedByFirewall && pagesCrawled > 0,
      url: startUrl,
      siteStatus,
      siteStatusReason,
      reason: siteStatusReason,
      pagesCrawled,
      emails: Array.from(emails),
      emailSources,
      phones: Array.from(phones),
      ownerName,
      ownerSource,
      socials,
      copyrightYear,
      isOutdatedCopyright: copyrightYear !== null && copyrightYear <= OUTDATED_COPYRIGHT_MAX_YEAR
    };
  }
}

module.exports = new CrawleeContactService();
