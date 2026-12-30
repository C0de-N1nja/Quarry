const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const WebsiteAudit = require('../models/WebsiteAudit');
const Lead = require('../models/Lead');
const { extractSocialProfilesFromCheerio } = require('./social-domains');
const lighthouseAuditService = require('./lighthouse-audit-service');
const { BROWSER_HEADERS, classifyFetchResult, httpAgent, httpsAgent } = require('./http-reachability');

let pa11y = null;
try {
  pa11y = require('pa11y');
} catch (_) {}

/**
 * WebsiteAuditService: Multi-dimensional website performance, accessibility (Pa11y / WCAG),
 * SEO, and security health auditor for cold outreach prospecting.
 */
class WebsiteAuditService {
  constructor() {
    this.chromiumPath = this.resolveChromium();
  }

  resolveChromium() {
    const candidates = [
      process.env.PUPPETEER_EXECUTABLE_PATH,
      '/snap/bin/chromium',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable'
    ].filter(Boolean);

    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  cleanUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    let u = rawUrl.trim();
    if (!u.startsWith('http://') && !u.startsWith('https://')) {
      u = 'https://' + u;
    }
    try {
      const parsed = new URL(u);
      return parsed.href;
    } catch (_) {
      return null;
    }
  }

  /**
   * Run full audit on target website URL
   * @param {string} targetUrl Target website URL
   * @param {number|string|null} leadId Associated lead ID
   * @param {object} options Extra flags
   */
  async auditWebsite(targetUrl, leadId = null, options = {}) {
    const clean = this.cleanUrl(targetUrl);
    if (!clean) {
      throw new Error('Invalid or missing website URL');
    }

    let lead = null;
    if (leadId) {
      lead = Lead.findById(leadId);
    }

    const startTime = Date.now();
    let response = null;
    let html = '';
    let loadTimeMs = 0;
    let ttfbMs = 0;
    let pageSizeBytes = 0;
    let headers = {};
    let isHttps = clean.startsWith('https://');
    let fetchErr = null;

    // 1. Fetch live page with timing metrics
    try {
      const fetchStart = Date.now();
      response = await axios.get(clean, {
        timeout: Number(options.timeoutMs) || 10000,
        headers: { ...BROWSER_HEADERS },
        httpAgent,
        httpsAgent,
        maxRedirects: 5,
        validateStatus: () => true // Allow non-200 responses for audit
      });
      loadTimeMs = Date.now() - fetchStart;
      ttfbMs = Math.round(loadTimeMs * 0.4); // Estimated TTFB
      html = response.data || '';
      headers = response.headers || {};
      pageSizeBytes = Buffer.byteLength(typeof html === 'string' ? html : '', 'utf8');
    } catch (err) {
      fetchErr = err;
      loadTimeMs = Date.now() - startTime;
      html = '';
      headers = {};
    }

    const reachability = classifyFetchResult({
      status: response?.status ?? null,
      headers,
      html,
      error: fetchErr
    });
    const siteStatus = reachability.status;
    const siteStatusReason = reachability.reason;
    const canInspectSite = siteStatus === 'ok';

    // 2. DOM & SEO & Security Analysis via Cheerio
    const $ = cheerio.load(typeof html === 'string' ? html : '');
    const extractedSocials = extractSocialProfilesFromCheerio($, clean);

    const title = $('title').text().trim() || null;
    const metaDescription = $('meta[name="description" i]').attr('content')?.trim() || null;
    const viewport = $('meta[name="viewport" i]').attr('content')?.trim() || null;
    const canonical = $('link[rel="canonical" i]').attr('href')?.trim() || null;
    const h1Elements = $('h1').map((_, el) => $(el).text().trim()).get().filter(Boolean);
    const ogTitle = $('meta[property="og:title" i]').attr('content')?.trim() || null;
    const ogImage = $('meta[property="og:image" i]').attr('content')?.trim() || null;

    // Images and Accessibility checks in DOM
    const allImages = $('img');
    const totalImages = allImages.length;
    let missingAltCount = 0;
    const sampleMissingAlts = [];

    allImages.each((_, el) => {
      const alt = $(el).attr('alt');
      const src = $(el).attr('src') || $(el).attr('data-src') || '';
      if (alt === undefined || alt === null || alt.trim() === '') {
        missingAltCount++;
        if (sampleMissingAlts.length < 3 && src) {
          sampleMissingAlts.push(src.substring(0, 80));
        }
      }
    });

    // Form inputs and buttons accessibility
    const inputs = $('input:not([type="hidden"]), select, textarea');
    let unlabelledInputs = 0;
    inputs.each((_, el) => {
      const id = $(el).attr('id');
      const ariaLabel = $(el).attr('aria-label');
      const ariaLabelledBy = $(el).attr('aria-labelledby');
      const placeholder = $(el).attr('placeholder');
      if (!ariaLabel && !ariaLabelledBy) {
        if (!id || $(`label[for="${id}"]`).length === 0) {
          unlabelledInputs++;
        }
      }
    });

    // 2.5 Inspect 26 Commercial Sales Signals & 9-Point Tech Stack
    let signalsResult = { signals: {}, tech_stack: {}, problems_count: 0, problems_list: [] };
    try {
      signalsResult = await this.inspectSignalsAndTech($, html, clean, loadTimeMs, headers, lead, {
        reachability,
        httpStatus: response?.status ?? null,
        skipSubpageFetches: !canInspectSite,
        fast: Boolean(options.fast)
      });
    } catch (sigErr) {
      console.warn('[WebsiteAuditService] Signals inspection error:', sigErr.message);
    }

    // Security Headers
    const hsts = Boolean(headers['strict-transport-security']);
    const xFrameOptions = headers['x-frame-options'] || null;
    const xContentTypeOptions = headers['x-content-type-options'] || null;
    const csp = Boolean(headers['content-security-policy']);

    // 3. Deep WCAG Accessibility Audit via Pa11y (skip in fast bulk mode or when blocked/down)
    let pa11yIssues = [];
    if (canInspectSite && !options.fast && pa11y && this.chromiumPath) {
      try {
        const pa11yResult = await pa11y(clean, {
          chromeLaunchConfig: {
            executablePath: this.chromiumPath,
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
          },
          timeout: 10000,
          standard: 'WCAG2AA'
        });
        if (Array.isArray(pa11yResult.issues)) {
          pa11yIssues = pa11yResult.issues.map(iss => ({
            code: iss.code,
            type: iss.type, // 'error', 'warning', 'notice'
            message: iss.message,
            selector: iss.selector,
            context: iss.context
          }));
        }
      } catch (pa11yErr) {
        // Graceful fallback to DOM checks
      }
    }

    // Combine DOM accessibility warnings if Pa11y returned few or failed
    if (pa11yIssues.length === 0 && (missingAltCount > 0 || unlabelledInputs > 0)) {
      if (missingAltCount > 0) {
        pa11yIssues.push({
          code: 'WCAG2AA.Principle1.Guideline1_1.1_1_1.H37',
          type: 'error',
          message: `${missingAltCount} image(s) missing alt text description. Screen readers cannot describe these images to visually impaired users.`,
          selector: 'img:not([alt])'
        });
      }
      if (unlabelledInputs > 0) {
        pa11yIssues.push({
          code: 'WCAG2AA.Principle1.Guideline1_3.1_3_1.H44',
          type: 'error',
          message: `${unlabelledInputs} form input(s) missing corresponding <label> tags.`,
          selector: 'input:not([id])'
        });
      }
    }

    // 4. Calculate Scores (0 - 100)
    // Performance Score
    let performanceScore = 100;
    if (loadTimeMs > 6000) performanceScore = 25;
    else if (loadTimeMs > 4500) performanceScore = 40;
    else if (loadTimeMs > 3000) performanceScore = 55;
    else if (loadTimeMs > 2000) performanceScore = 75;
    else if (loadTimeMs > 1000) performanceScore = 88;
    else performanceScore = 96;

    if (pageSizeBytes > 4 * 1024 * 1024) performanceScore = Math.max(15, performanceScore - 20);
    else if (pageSizeBytes > 2 * 1024 * 1024) performanceScore = Math.max(25, performanceScore - 10);

    // Accessibility Score
    const errorCount = pa11yIssues.filter(i => i.type === 'error').length;
    const warningCount = pa11yIssues.filter(i => i.type === 'warning').length;
    let accessibilityScore = Math.max(10, 100 - (errorCount * 6 + warningCount * 2));
    if (pa11yIssues.length === 0 && missingAltCount === 0) accessibilityScore = 95;

    // SEO Score
    let seoScore = 100;
    if (!title) seoScore -= 25;
    else if (title.length < 15 || title.length > 70) seoScore -= 10;

    if (!metaDescription) seoScore -= 25;
    else if (metaDescription.length < 50 || metaDescription.length > 160) seoScore -= 8;

    if (!viewport) seoScore -= 25; // Mobile-friendly penalty
    if (h1Elements.length === 0) seoScore -= 15;
    else if (h1Elements.length > 1) seoScore -= 8; // Multiple H1s penalty
    if (missingAltCount > 0) seoScore -= 10;
    seoScore = Math.max(15, Math.min(100, seoScore));

    // Security Score
    let securityScore = 0;
    if (isHttps) securityScore += 40;
    if (hsts) securityScore += 25;
    if (xContentTypeOptions) securityScore += 15;
    if (xFrameOptions) securityScore += 10;
    if (csp) securityScore += 10;
    securityScore = Math.min(100, securityScore);

    const overallScore = Math.round((performanceScore * 0.35) + (accessibilityScore * 0.3) + (seoScore * 0.25) + (securityScore * 0.1));

    // 5. Generate Top Flaws & Client Pitch Copy (Commercial Pain Points First)
    const flawsSummary = [];
    const loadTimeSec = (loadTimeMs / 1000).toFixed(1);

    // Prioritize high-converting commercial signals
    if (signalsResult?.signals?.no_click_to_call?.status === 'problem') {
      flawsSummary.push('Phone number is not a tap-to-call (tel:) link on mobile');
    }
    if (signalsResult?.signals?.no_online_booking?.status === 'problem') {
      flawsSummary.push('No online booking or scheduling widget found (losing after-hours jobs)');
    }
    if (signalsResult?.signals?.no_contact_form?.status === 'problem') {
      flawsSummary.push('No direct contact form found on homepage or contact page');
    }
    if (signalsResult?.signals?.ad_spend_leaking?.status === 'problem') {
      flawsSummary.push(`Ad spend leaking: running ads but ${signalsResult.signals.ad_spend_leaking.proof}`);
    }
    if (signalsResult?.signals?.outdated_site?.status === 'problem') {
      flawsSummary.push(`Outdated website: ${signalsResult.signals.outdated_site.proof}`);
    }
    if (signalsResult?.signals?.blocks_ai_search?.status === 'problem') {
      flawsSummary.push(`Robots.txt blocks AI search crawlers (${signalsResult.signals.blocks_ai_search.proof})`);
    }
    if (signalsResult?.signals?.has_web_agency?.status === 'problem') {
      flawsSummary.push('No web agency credit in footer (unprotected account)');
    }

    if (loadTimeMs > 3000) {
      flawsSummary.push(`Mobile load speed is ${loadTimeSec}s (exceeds Google 3.0s guideline)`);
    }
    if (errorCount > 0) {
      flawsSummary.push(`${errorCount} accessibility issue(s) detected (contrast, labels, or structure)`);
    }
    if (!metaDescription) {
      flawsSummary.push('Missing meta description tag in Google search engine snippets');
    }
    if (!viewport) {
      flawsSummary.push('Missing mobile viewport configuration tag (causes horizontal zoom glitches on smartphones)');
    }
    if (missingAltCount > 0) {
      flawsSummary.push(`${missingAltCount} image(s) missing alt text (hurts Google Image ranking & screen-readers)`);
    }
    if (h1Elements.length === 0) {
      flawsSummary.push('Missing primary <h1> heading tag for search engine hierarchy');
    }
    if (!isHttps) {
      flawsSummary.push('Site is not served over secure HTTPS (triggers "Not Secure" warning in Chrome)');
    }

    const businessName = lead?.business_name || 'your business';
    const contactName = lead?.contact_name || 'there';
    const Setting = require('../models/Setting');
    const senderName = Setting.get('sender_name') || 'Web Consultant';

    const pitchDraft = {
      subject: `Quick website observation for ${businessName}`,
      body: `Hey ${contactName},

I took a look at ${businessName}'s website (${clean}) and noticed a few conversion bottlenecks:
${flawsSummary.slice(0, 3).map(f => `• ${f}`).join('\n')}

Over 60% of local customers look up service providers on mobile phones. When visitors can't tap-to-call or book directly, most bounce to a competitor.

We put together an ultra-fast, modern interactive prototype for ${businessName} showing how a mobile-first, high-converting design looks and works.

Would you be open to a quick 5-minute walk-through this week?

Best regards,
${senderName}`
    };

    const auditData = {
      lead_id: leadId ? Number(leadId) : null,
      url: clean,
      site_status: siteStatus,
      site_status_reason: siteStatusReason,
      http_status: response?.status ?? null,
      performance_score: performanceScore,
      accessibility_score: accessibilityScore,
      seo_score: seoScore,
      security_score: securityScore,
      overall_score: overallScore,
      load_time_ms: loadTimeMs,
      load_time_sec: loadTimeSec,
      ttfb_ms: ttfbMs,
      page_size_kb: Math.round(pageSizeBytes / 1024),
      violations_count: pa11yIssues.length,
      error_count: errorCount,
      warning_count: warningCount,
      flaws_summary: flawsSummary,
      signals: signalsResult.signals || {},
      tech_stack: signalsResult.tech_stack || {},
      problems_count: signalsResult.problems_count || 0,
      problems_list: signalsResult.problems_list || [],
      accessibility_issues: pa11yIssues.slice(0, 25), // Top 25 issues
      seo: {
        title,
        title_length: title ? title.length : 0,
        meta_description: metaDescription,
        has_meta_description: Boolean(metaDescription),
        viewport,
        has_viewport: Boolean(viewport),
        h1_tags: h1Elements,
        h1_count: h1Elements.length,
        canonical,
        total_images: totalImages,
        missing_alt_count: missingAltCount,
        sample_missing_alts: sampleMissingAlts,
        og_title: ogTitle,
        og_image: ogImage
      },
      security: {
        is_https: isHttps,
        hsts,
        x_frame_options: xFrameOptions,
        csp,
        x_content_type_options: xContentTypeOptions
      },
      pitch_draft: pitchDraft,
      audited_at: new Date().toISOString()
    };

    // Optional on-demand Lighthouse audit (disabled by default for fast bulk scans or blocked/down sites)
    if (canInspectSite && options.useLighthouse === true) {
      auditData.lighthouse = await lighthouseAuditService.runLighthouse(clean, {
        timeoutMs: options.lighthouseTimeoutMs
      });
    }

    // Save to SQLite
    if (leadId) {
      try {
        WebsiteAudit.save({
          lead_id: Number(leadId),
          url: clean,
          performance_score: performanceScore,
          accessibility_score: accessibilityScore,
          seo_score: seoScore,
          security_score: securityScore,
          overall_score: overallScore,
          load_time_ms: loadTimeMs,
          violations_count: pa11yIssues.length,
          flaws_summary: flawsSummary,
          audit_data: auditData
        });

        // Enrich lead's social profiles in SQLite from website HTML
        const existing = Lead.findById(leadId);
        let curSocials = {};
        if (existing?.social_profiles) {
          try {
            curSocials = typeof existing.social_profiles === 'string' ? JSON.parse(existing.social_profiles) : existing.social_profiles;
          } catch {}
        }
        const mergedSocials = { ...curSocials };
        for (const [k, v] of Object.entries(extractedSocials || {})) {
          if (v && !mergedSocials[k]) mergedSocials[k] = v;
        }

        Lead.update(leadId, {
          facebook_url: existing?.facebook_url || extractedSocials?.facebook || null,
          instagram_url: existing?.instagram_url || extractedSocials?.instagram || null,
          social_profiles: mergedSocials
        });
      } catch (saveErr) {
        console.error('[WebsiteAuditService] DB save error:', saveErr.message);
      }
    }

    return auditData;
  }

  /**
   * Inspect 26 Commercial Sales Signals & 9-Point Tech Stack
   * Modeled after WarmReach intelligence pipeline, checking Homepage HTML,
   * /contact page, robots.txt, and sitemap.xml.
   */
  async inspectSignalsAndTech($, html, cleanUrl, loadTimeMs, headers = {}, lead = null, options = {}) {
    const rawHtml = typeof html === 'string' ? html : '';
    const origin = (() => {
      try {
        const u = new URL(cleanUrl);
        return `${u.protocol}//${u.host}`;
      } catch {
        return cleanUrl;
      }
    })();

    // 1. Parallel lightweight checks for robots.txt, sitemap.xml, and contact page
    let robotsTxt = '';
    let sitemapXml = '';
    let contactPageHtml = '';

    if (!options.skipSubpageFetches) {
      try {
        const defaultSubTimeout = options.fast ? 1500 : 2500;
        const fetchWithTimeout = (url, timeout = defaultSubTimeout) =>
          axios.get(url, {
            timeout,
            maxRedirects: 3,
            httpAgent,
            httpsAgent,
            validateStatus: () => true,
            headers: { ...BROWSER_HEADERS }
          }).catch(() => null);

        // Check contact link on homepage
        let contactHref = null;
        $('a[href]').each((_, el) => {
          const href = $(el).attr('href') || '';
          if (/contact/i.test(href) && !contactHref) {
            try {
              contactHref = new URL(href, cleanUrl).href;
            } catch (_) {}
          }
        });

        const promises = [
          fetchWithTimeout(`${origin}/robots.txt`),
          fetchWithTimeout(`${origin}/sitemap.xml`)
        ];
        if (contactHref && contactHref !== cleanUrl) {
          promises.push(fetchWithTimeout(contactHref));
        }

        const results = await Promise.allSettled(promises);
        if (results[0].status === 'fulfilled' && results[0].value?.data) {
          robotsTxt = typeof results[0].value.data === 'string' ? results[0].value.data : '';
        }
        if (results[1].status === 'fulfilled' && results[1].value?.data) {
          sitemapXml = typeof results[1].value.data === 'string' ? results[1].value.data : '';
        }
        if (results[2]?.status === 'fulfilled' && results[2].value?.data) {
          contactPageHtml = typeof results[2].value.data === 'string' ? results[2].value.data : '';
        }
      } catch (_) {}
    }

    const fullHtml = rawHtml + '\n' + contactPageHtml;

    // --- CONVERSION SIGNALS ---
    // 1. Contact Form
    const hasFormTag = $('form').length > 0 || /<form[\s>]/i.test(contactPageHtml);
    const hasFormInputs = (fullHtml.includes('type="email"') || fullHtml.includes('name="email"')) &&
      (fullHtml.includes('type="submit"') || /<button[^>]*>.*(?:submit|send|request|quote|contact).*/i.test(fullHtml));
    const hasThirdPartyForm = /typeform\.com|jotform\.com|formspree\.io|wpforms|wpcf7|gravityforms|ninja-forms|hbspt\.forms/i.test(fullHtml);
    const hasContactForm = Boolean(hasFormTag || hasFormInputs || hasThirdPartyForm);

    // 2. Click to Call (tel: link)
    const telLinks = [];
    $('a[href^="tel:"], a[href^="callto:"]').each((_, el) => {
      const h = $(el).attr('href');
      if (h) telLinks.push(h.replace(/^(?:tel|callto):/i, '').trim());
    });
    const hasClickToCall = telLinks.length > 0;
    const phoneRegex = /(?:\+?1[-.\s]?)?\(?[2-9]\d{2}\)?[-.\s]?\d{3}[-.\s]?\d{4}/;
    const bodyText = $('body').text() || '';
    const hasPhoneInText = phoneRegex.test(bodyText) || Boolean(lead?.phone);
    const telProof = hasClickToCall
      ? `Phone has tel: link (${telLinks[0]})`
      : (hasPhoneInText ? 'Phone number is not a tel: link' : 'No phone number or tel: link found');

    // 3. Online Booking
    let bookingTool = null;
    const bookingPatterns = [
      { name: 'Calendly', regex: /calendly\.com/i },
      { name: 'Acuity Scheduling', regex: /acuityscheduling\.com/i },
      { name: 'Housecall Pro', regex: /housecallpro\.com/i },
      { name: 'Jobber', regex: /getjobber\.com/i },
      { name: 'ServiceTitan', regex: /servicetitan\.com/i },
      { name: 'Square Appointments', regex: /squareup\.com\/appointments/i },
      { name: 'Setmore', regex: /setmore\.com/i },
      { name: 'Booksy', regex: /booksy\.com/i },
      { name: 'Vagaro', regex: /vagaro\.com/i },
      { name: 'Thryv', regex: /thryv\.com/i },
      { name: 'Mindbody', regex: /mindbodyonline\.com/i },
      { name: 'ChiliPiper', regex: /chilipiper\.com/i },
      { name: 'SavvyCal', regex: /savvycal\.com/i },
      { name: 'SimplyBook', regex: /simplybook\.it/i }
    ];
    for (const b of bookingPatterns) {
      if (b.regex.test(fullHtml)) {
        bookingTool = b.name;
        break;
      }
    }
    const hasBooking = Boolean(bookingTool);

    // 4. Live Chat
    let chatWidget = null;
    const chatPatterns = [
      { name: 'Tidio', regex: /tidio\.co/i },
      { name: 'Intercom', regex: /intercom\.io|widget\.intercom/i },
      { name: 'Crisp', regex: /crisp\.chat/i },
      { name: 'Drift', regex: /drift\.com/i },
      { name: 'Zendesk', regex: /zopim\.com|zendesk\.com/i },
      { name: 'LiveChat', regex: /livechatinc\.com/i },
      { name: 'Tawk.to', regex: /tawk\.to/i },
      { name: 'HubSpot Chat', regex: /js\.hs-scripts\.com|hubspot-messages/i },
      { name: 'WhatsApp Widget', regex: /api\.whatsapp\.com|wa\.me/i },
      { name: 'Chatra', regex: /chatra\.io/i },
      { name: 'PureChat', regex: /purechat\.com/i }
    ];
    for (const c of chatPatterns) {
      if (c.regex.test(fullHtml)) {
        chatWidget = c.name;
        break;
      }
    }
    const hasLiveChat = Boolean(chatWidget);

    // --- PAID ADS SIGNALS ---
    const hasGoogleAds = /googletagmanager\.com\/gtag\/js\?id=AW-|googleads\.g\.doubleclick\.net|google_conversion_id|gtag\(['"]config['"],\s*['"]AW-/i.test(rawHtml);
    const hasMetaAds = /connect\.facebook\.net\/(?:en_US|en_GB)\/fbevents\.js|fbq\(['"]init['"]/i.test(rawHtml);
    const hasMicrosoftAds = /bat\.bing\.com\/bat\.js|uetq/i.test(rawHtml);

    let callTrackingTool = null;
    const callTrackingPatterns = [
      { name: 'CallRail', regex: /cdn\.callrail\.com|callrail/i },
      { name: 'Invoca', regex: /invoca/i },
      { name: 'WhatConverts', regex: /whatconverts/i },
      { name: 'CallTrackingMetrics', regex: /calltrackingmetrics/i },
      { name: 'DialogTech', regex: /dialogtech/i }
    ];
    for (const ct of callTrackingPatterns) {
      if (ct.regex.test(rawHtml)) {
        callTrackingTool = ct.name;
        break;
      }
    }
    const hasCallTracking = Boolean(callTrackingTool);

    const activeAdNetworks = [];
    if (hasGoogleAds) activeAdNetworks.push('Google Ads');
    if (hasMetaAds) activeAdNetworks.push('Meta Ads');
    if (hasMicrosoftAds) activeAdNetworks.push('Microsoft Ads');

    const hasAnyAds = activeAdNetworks.length > 0;
    const leakReasons = [];
    if (loadTimeMs > 3000) leakReasons.push(`slow mobile load (${(loadTimeMs / 1000).toFixed(1)}s)`);
    if (!hasBooking) leakReasons.push('no online booking');
    if (!hasClickToCall) leakReasons.push('no tap-to-call link');
    const isAdSpendLeaking = hasAnyAds && leakReasons.length > 0;

    // --- SEO AND AI SEARCH SIGNALS ---
    const hasSchema = $('script[type="application/ld+json"]').length > 0 || $('[itemscope]').length > 0;
    const titleText = $('title').text().trim();
    const metaDescText = $('meta[name="description" i]').attr('content')?.trim() || '';
    const isMetaMissing = !titleText || !metaDescText || titleText.length < 15 || metaDescText.length < 40;
    const h1Count = $('h1').length;
    const firstH1 = $('h1').first().text().trim() || '';

    // Sitemap check
    const hasSitemap = /<urlset|<sitemapindex/i.test(sitemapXml);
    let sitemapCount = null;
    if (hasSitemap) {
      const locMatches = sitemapXml.match(/<loc>/gi);
      sitemapCount = locMatches ? locMatches.length : null;
    }

    // Blog abandoned check
    let isBlogAbandoned = false;
    let blogDateFound = null;
    if (hasSitemap && /blog|news|post/i.test(sitemapXml)) {
      const dateMatches = sitemapXml.match(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/gi);
      if (dateMatches && dateMatches.length > 0) {
        const latestDateStr = dateMatches[0].replace(/<\/?lastmod>/gi, '');
        const latestDate = new Date(latestDateStr);
        if (!isNaN(latestDate.getTime())) {
          blogDateFound = latestDateStr;
          const diffMonths = (Date.now() - latestDate.getTime()) / (1000 * 60 * 60 * 24 * 30);
          if (diffMonths > 12) {
            isBlogAbandoned = true;
          }
        }
      }
    }

    // AI Search Robots.txt check
    const blockedAiBots = [];
    if (robotsTxt) {
      const lines = robotsTxt.split('\n').map(l => l.trim());
      let currentAgent = '';
      for (const line of lines) {
        if (/^User-agent:\s*(.*)/i.test(line)) {
          currentAgent = line.replace(/^User-agent:\s*/i, '').trim().toLowerCase();
        } else if (/^Disallow:\s*\/\s*$/i.test(line)) {
          if (['gptbot', 'chatgpt-user', 'perplexitybot', 'claudebot', 'claude-web', 'ccbot', 'google-extended'].includes(currentAgent) || currentAgent === '*') {
            if (!blockedAiBots.includes(currentAgent)) blockedAiBots.push(currentAgent);
          }
        }
      }
    }
    const isAiBlocked = blockedAiBots.length > 0;

    // Analytics check
    let analyticsTool = null;
    if (/googletagmanager\.com|google-analytics\.com/i.test(rawHtml)) {
      analyticsTool = 'Google Analytics / Tag Manager';
    } else if (/plausible\.io/i.test(rawHtml)) {
      analyticsTool = 'Plausible Analytics';
    } else if (/fathom/i.test(rawHtml)) {
      analyticsTool = 'Fathom Analytics';
    } else if (/posthog/i.test(rawHtml)) {
      analyticsTool = 'PostHog';
    }
    const hasAnalytics = Boolean(analyticsTool);

    // --- WEBSITE HEALTH & PROFILE SIGNALS ---
    const isHttps = cleanUrl.startsWith('https://');
    const hasViewport = Boolean($('meta[name="viewport" i]').attr('content')?.trim());

    // Outdated Copyright Year
    const footerHtml = $('footer').text() || $('div[class*="footer" i]').text() || rawHtml.slice(-4000);
    const copyMatch = footerHtml.match(/(?:©|&copy;|copyright|\(c\))\s*(?:20\d{2}\s*[-–—]\s*)?(20\d{2})/i);
    const copyrightYear = copyMatch ? parseInt(copyMatch[1], 10) : null;
    const currentYear = new Date().getFullYear();
    const isOutdated = copyrightYear !== null && copyrightYear < (currentYear - 1);

    // Extended local Wappalyzer-style Tech Stack Detection (HTML + Meta + Scripts + HTTP Headers)
    const hdr = {};
    if (headers && typeof headers === 'object') {
      for (const [k, v] of Object.entries(headers)) {
        hdr[String(k).toLowerCase()] = Array.isArray(v) ? v.join('; ') : String(v || '');
      }
    }
    const metaGenerator = ($('meta[name="generator" i]').attr('content') || '').trim();
    const serverHdr = hdr['server'] || '';
    const poweredByHdr = hdr['x-powered-by'] || '';
    const cookieHdr = hdr['set-cookie'] || '';
    const scriptSrcs = [];
    $('script[src], link[href]').each((_, el) => {
      const s = $(el).attr('src') || $(el).attr('href') || '';
      if (s) scriptSrcs.push(s);
    });
    const assetStr = scriptSrcs.join('\n');

    // Primary CMS / Builder detection
    let builderName = null;
    let isDiy = false;
    if (/wp-content|wp-includes/i.test(rawHtml) || /wordpress/i.test(metaGenerator)) {
      builderName = 'WordPress';
    } else if (/cdn\.shopify\.com|myshopify\.com|shopify\.theme/i.test(rawHtml) || /shopify/i.test(serverHdr) || Boolean(hdr['x-shopid'])) {
      builderName = 'Shopify';
    } else if (/squarespace\.com|static1\.squarespace\.com/i.test(rawHtml) || /squarespace/i.test(metaGenerator)) {
      builderName = 'Squarespace';
      isDiy = true;
    } else if (/wix\.com|wixsite\.com|parastorage\.com|_wix/i.test(rawHtml) || /wix\.com/i.test(metaGenerator)) {
      builderName = 'Wix';
      isDiy = true;
    } else if (/webflow\.com|website-files\.com|wf-page/i.test(rawHtml) || /webflow/i.test(metaGenerator)) {
      builderName = 'Webflow';
      isDiy = true;
    } else if (/framerusercontent\.com|framer\.com\/m\//i.test(rawHtml) || /framer/i.test(metaGenerator)) {
      builderName = 'Framer';
      isDiy = true;
    } else if (/irp-cdn\.multiscreensite\.com|duda\.co|dudaone/i.test(rawHtml)) {
      builderName = 'Duda';
      isDiy = true;
    } else if (/carrd\.co/i.test(rawHtml)) {
      builderName = 'Carrd';
      isDiy = true;
    } else if (/weebly\.com|editmysite\.com/i.test(rawHtml)) {
      builderName = 'Weebly';
      isDiy = true;
    } else if (/godaddy\.com|secureserver\.net|wsimg\.com/i.test(rawHtml)) {
      builderName = 'GoDaddy Website Builder';
      isDiy = true;
    } else if (/ghost\.org/i.test(metaGenerator) || /ghost-sdk|\/ghost\/api\//i.test(rawHtml)) {
      builderName = 'Ghost';
    } else if (/drupal/i.test(metaGenerator) || /\/sites\/default\/files\/|drupal-settings-json/i.test(rawHtml)) {
      builderName = 'Drupal';
    } else if (/joomla/i.test(metaGenerator) || /\/media\/system\/js\//i.test(rawHtml)) {
      builderName = 'Joomla';
    } else if (/magento|mage\/cookies/i.test(rawHtml)) {
      builderName = 'Magento';
    } else if (/bigcommerce\.com|cdn11\.bigcommerce/i.test(rawHtml)) {
      builderName = 'BigCommerce';
    } else if (/hs-sites\.com|hubspot/i.test(metaGenerator) || /js\.hs-scripts\.com|hsforms\.net/i.test(assetStr)) {
      builderName = 'HubSpot CMS';
    } else if (/kajabi-storefronts-production|kajabi\.com/i.test(rawHtml)) {
      builderName = 'Kajabi';
      isDiy = true;
    } else if (/clickfunnels\.com/i.test(rawHtml)) {
      builderName = 'ClickFunnels';
      isDiy = true;
    } else if (/tilda\.cc|tildacdn/i.test(rawHtml)) {
      builderName = 'Tilda';
      isDiy = true;
    } else if (/bubble\.io|bubbleapps\.io/i.test(rawHtml)) {
      builderName = 'Bubble';
      isDiy = true;
    }

    const detectedList = [];
    const seenTech = new Set();
    const addTech = (name, category) => {
      if (!name) return;
      const key = String(name).toLowerCase();
      if (seenTech.has(key)) return;
      seenTech.add(key);
      detectedList.push({ name, category });
    };

    if (builderName) addTech(builderName, 'CMS / Builder');
    if (/woocommerce|wc-blocks|wc-cart-fragments/i.test(rawHtml)) addTech('WooCommerce', 'Ecommerce');

    // WordPress / visual page builders
    const pageBuilders = [];
    if (/elementor|elementor-frontend/i.test(rawHtml)) pageBuilders.push('Elementor');
    if (/et_pb_|divi-theme|\/themes\/Divi\//i.test(rawHtml)) pageBuilders.push('Divi');
    if (/wpbakery|js_composer|vc_row/i.test(rawHtml)) pageBuilders.push('WPBakery');
    if (/fl-builder|beaver-builder/i.test(rawHtml)) pageBuilders.push('Beaver Builder');
    if (/bricks-builder|\/themes\/bricks\//i.test(rawHtml)) pageBuilders.push('Bricks');
    if (/oxygenbuilder|ct-section/i.test(rawHtml)) pageBuilders.push('Oxygen');
    pageBuilders.forEach(pb => addTech(pb, 'Page Builder'));

    // Frontend frameworks & JS libraries
    const frameworks = [];
    if (/__NEXT_DATA__|\/_next\/static\//i.test(rawHtml) || /next\.js/i.test(poweredByHdr)) frameworks.push('Next.js');
    if (/__NUXT__|\/_nuxt\//i.test(rawHtml)) frameworks.push('Nuxt');
    if (/data-reactroot|react-dom|react\.production/i.test(rawHtml) || /__NEXT_DATA__/i.test(rawHtml)) frameworks.push('React');
    if (/data-v-[a-f0-9]{6,}|vue\.runtime|vue\.global|__VUE__/i.test(rawHtml) || /__NUXT__/i.test(rawHtml)) frameworks.push('Vue.js');
    if (/ng-version=|angular\.min\.js/i.test(rawHtml)) frameworks.push('Angular');
    if (/astro-island|\/_astro\//i.test(rawHtml) || /astro/i.test(metaGenerator)) frameworks.push('Astro');
    if (/svelte-|__sveltekit/i.test(rawHtml)) frameworks.push('Svelte');
    if (/___gatsby|gatsby-focus-wrapper/i.test(rawHtml) || /gatsby/i.test(metaGenerator)) frameworks.push('Gatsby');
    if (/jquery(?:\.min)?\.js/i.test(assetStr)) frameworks.push('jQuery');
    frameworks.forEach(fw => addTech(fw, 'Framework'));

    // CSS frameworks
    const cssLibs = [];
    if (/tailwindcss|tailwind\.min\.css|tw-[a-z0-9]/i.test(assetStr) || (/\bflex\b/.test(rawHtml) && /\bmd:flex\b|\blg:grid-cols-|\bpx-4\b.*\bpy-2\b/.test(rawHtml))) {
      cssLibs.push('Tailwind CSS');
    }
    if (/bootstrap(?:\.min)?\.css|cdn\.jsdelivr\.net\/npm\/bootstrap/i.test(assetStr) || /class="[^"]*\bcol-(?:sm|md|lg)-\d+\b/i.test(rawHtml)) {
      cssLibs.push('Bootstrap');
    }
    if (/bulma(?:\.min)?\.css/i.test(assetStr)) cssLibs.push('Bulma');
    cssLibs.forEach(lib => addTech(lib, 'CSS'));

    // Hosting / CDN / Server from HTTP headers
    const hosting = [];
    if (/cloudflare/i.test(serverHdr) || Boolean(hdr['cf-ray'])) hosting.push('Cloudflare');
    if (Boolean(hdr['x-vercel-id']) || /vercel/i.test(serverHdr)) hosting.push('Vercel');
    if (Boolean(hdr['x-nf-request-id']) || /netlify/i.test(serverHdr)) hosting.push('Netlify');
    if (/cloudfront/i.test(hdr['via'] || '') || Boolean(hdr['x-amz-cf-id'])) hosting.push('AWS CloudFront');
    if (/github\.com|github pages/i.test(serverHdr) || Boolean(hdr['x-github-request-id'])) hosting.push('GitHub Pages');
    if (Boolean(hdr['wpe-backend']) || /wpengine/i.test(poweredByHdr) || /wpengine/i.test(hdr['x-cache-group'] || '')) hosting.push('WP Engine');
    if (Boolean(hdr['ki-edge']) || /kinsta/i.test(hdr['x-kinsta-cache'] || '')) hosting.push('Kinsta');
    if (/flywheel/i.test(serverHdr) || Boolean(hdr['x-fw-serve'])) hosting.push('Flywheel');
    if (/litespeed/i.test(serverHdr) || Boolean(hdr['x-litespeed-cache'])) hosting.push('LiteSpeed');
    if (/nginx/i.test(serverHdr)) hosting.push('Nginx');
    if (/apache/i.test(serverHdr)) hosting.push('Apache');
    if (/gws|google frontend/i.test(serverHdr)) hosting.push('Google Cloud');
    if (/akamai/i.test(serverHdr) || Boolean(hdr['x-akamai-transformed'])) hosting.push('Akamai');
    hosting.forEach(h => addTech(h, 'Hosting / CDN'));

    // Backend hints strictly from exposed headers / cookies
    const backend = [];
    if (/php/i.test(poweredByHdr) || /phpsessid/i.test(cookieHdr)) backend.push('PHP');
    if (/asp\.net/i.test(poweredByHdr) || /asp\.net_sessionid/i.test(cookieHdr) || Boolean(hdr['x-aspnet-version'])) backend.push('ASP.NET');
    if (/express/i.test(poweredByHdr)) backend.push('Express (Node.js)');
    if (/laravel_session/i.test(cookieHdr)) backend.push('Laravel');
    if (/csrftoken/i.test(cookieHdr) && /django/i.test(poweredByHdr)) backend.push('Django');
    if (/phusion passenger/i.test(poweredByHdr) || /_rails/i.test(cookieHdr)) backend.push('Ruby on Rails');
    backend.forEach(b => addTech(b, 'Backend'));

    const primaryTech = builderName || frameworks[0] || hosting[0] || null;

    // Agency Credit Detection
    let agencyName = null;
    const agencyMatch = footerHtml.match(/(?:designed|built|developed|created|powered|made|maintained|managed|marketing)\s+by\s+([A-Za-z0-9\s&.-]{2,30})/i);
    if (agencyMatch && !/wordpress|wix|squarespace|shopify|webflow/i.test(agencyMatch[1])) {
      agencyName = agencyMatch[1].trim();
    }
    const hasAgency = Boolean(agencyName);

    // Social Links
    const socialPlatforms = [];
    if (/facebook\.com/i.test(rawHtml)) socialPlatforms.push('Facebook');
    if (/instagram\.com/i.test(rawHtml)) socialPlatforms.push('Instagram');
    if (/linkedin\.com/i.test(rawHtml)) socialPlatforms.push('LinkedIn');
    if (/twitter\.com|x\.com/i.test(rawHtml)) socialPlatforms.push('X');
    if (/tiktok\.com/i.test(rawHtml)) socialPlatforms.push('TikTok');
    if (/youtube\.com/i.test(rawHtml)) socialPlatforms.push('YouTube');
    const hasSocialLinks = socialPlatforms.length > 0;

    // Internal links count
    let internalLinksCount = 0;
    $('a[href]').each((_, el) => {
      const h = $(el).attr('href') || '';
      if (h.startsWith('/') || h.includes(origin)) internalLinksCount++;
    });

    const loadTimeSec = (loadTimeMs / 1000).toFixed(1);
    const cleanDomain = (() => {
      try { return new URL(cleanUrl).hostname.replace(/^www\./, ''); } catch { return cleanUrl; }
    })();

    const reachability = options.reachability || { status: 'ok', reason: null };
    const httpStatusLabel = options.httpStatus || 200;
    const websiteDownSignal = reachability.status === 'blocked_firewall'
      ? { id: 'website_down', name: 'Blocked by firewall', status: 'neutral', proof: reachability.reason || 'Site may still be live for local customers, but blocked direct access.', category: 'Website health' }
      : (reachability.status === 'dns_error' || reachability.status === 'unreachable')
        ? { id: 'website_down', name: 'Site down', status: 'problem', proof: reachability.reason || 'Listed website did not load.', category: 'Website health' }
        : { id: 'website_down', name: 'Website down', status: 'fine', proof: `Loaded ${cleanUrl} (${httpStatusLabel})`, category: 'Website health' };

    // 26 Structured Signals
    const signals = {
      // Website health
      no_website: { id: 'no_website', name: 'No website', status: 'fine', proof: `Website listed: ${cleanDomain}`, category: 'Website health' },
      website_down: websiteDownSignal,
      no_secure_connection: { id: 'no_secure_connection', name: 'No secure connection', status: !isHttps ? 'problem' : 'fine', proof: isHttps ? 'Loads over HTTPS' : 'Insecure HTTP connection', category: 'Website health' },
      not_mobile_friendly: { id: 'not_mobile_friendly', name: 'Not mobile friendly', status: !hasViewport ? 'problem' : 'fine', proof: hasViewport ? 'Has a mobile viewport tag' : 'Missing mobile viewport tag', category: 'Website health' },
      outdated_site: { id: 'outdated_site', name: 'Outdated site', status: isOutdated ? 'problem' : 'fine', proof: copyrightYear ? `Footer says © ${copyrightYear}` : 'No copyright year found', category: 'Website health' },
      slow_to_load: { id: 'slow_to_load', name: 'Slow to load', status: loadTimeMs > 3000 ? 'problem' : 'fine', proof: `Homepage arrived in ${loadTimeSec} s`, category: 'Website health' },

      // Conversion
      no_contact_form: { id: 'no_contact_form', name: 'No contact form', status: !hasContactForm ? 'problem' : 'fine', proof: hasContactForm ? 'Contact form found' : `No form on the homepage or contact page`, category: 'Conversion' },
      no_click_to_call: { id: 'no_click_to_call', name: 'No click-to-call', status: !hasClickToCall ? 'problem' : 'fine', proof: telProof, category: 'Conversion' },
      no_online_booking: { id: 'no_online_booking', name: 'No online booking', status: !hasBooking ? 'problem' : 'fine', proof: hasBooking ? `Booking tool detected (${bookingTool})` : 'No booking or scheduling tool found', category: 'Conversion' },
      no_live_chat: { id: 'no_live_chat', name: 'No live chat', status: !hasLiveChat ? 'problem' : 'fine', proof: hasLiveChat ? `Chat widget detected (${chatWidget})` : 'No chat widget found', category: 'Conversion' },

      // Paid ads
      running_google_ads: { id: 'running_google_ads', name: 'Running Google Ads', status: hasGoogleAds ? 'fine' : 'neutral', proof: hasGoogleAds ? 'Google Ads tag found' : 'No Google Ads tag', category: 'Paid ads' },
      running_meta_ads: { id: 'running_meta_ads', name: 'Running Meta ads', status: hasMetaAds ? 'fine' : 'neutral', proof: hasMetaAds ? 'Meta Pixel found' : 'No Meta Pixel', category: 'Paid ads' },
      running_microsoft_ads: { id: 'running_microsoft_ads', name: 'Running Microsoft Ads', status: hasMicrosoftAds ? 'fine' : 'neutral', proof: hasMicrosoftAds ? 'Microsoft Ads tag found' : 'No Microsoft Ads tag', category: 'Paid ads' },
      uses_call_tracking: { id: 'uses_call_tracking', name: 'Uses call tracking', status: hasCallTracking ? 'fine' : 'neutral', proof: hasCallTracking ? `Call tracking active (${callTrackingTool})` : 'No call tracking script', category: 'Paid ads' },
      ad_spend_leaking: { id: 'ad_spend_leaking', name: 'Ad spend leaking', status: isAdSpendLeaking ? 'problem' : 'fine', proof: isAdSpendLeaking ? `Running ads (${activeAdNetworks.join(', ')}) but ${leakReasons.join(' and ')}` : (hasAnyAds ? 'Ads and conversion tools configured' : 'No ad spend detected'), category: 'Paid ads' },

      // SEO and AI search
      no_schema_markup: { id: 'no_schema_markup', name: 'No schema markup', status: !hasSchema ? 'problem' : 'fine', proof: hasSchema ? 'Structured data present' : 'No structured data (JSON-LD / Schema.org)', category: 'SEO and AI search' },
      missing_title_or_description: { id: 'missing_title_or_description', name: 'Missing title or description', status: isMetaMissing ? 'problem' : 'fine', proof: `Title ${titleText.length} chars, description ${metaDescText.length} chars`, category: 'SEO and AI search' },
      no_main_heading: { id: 'no_main_heading', name: 'No main heading', status: h1Count === 0 ? 'problem' : 'fine', proof: h1Count > 0 ? `H1: ${firstH1.substring(0, 50)}` : 'No <h1> heading tag found', category: 'SEO and AI search' },
      no_sitemap: { id: 'no_sitemap', name: 'No sitemap', status: !hasSitemap ? 'problem' : 'fine', proof: hasSitemap ? 'sitemap.xml found' : 'No sitemap.xml found', category: 'SEO and AI search' },
      blog_abandoned: { id: 'blog_abandoned', name: 'Blog abandoned', status: isBlogAbandoned ? 'problem' : (blogDateFound ? 'fine' : 'neutral'), proof: isBlogAbandoned ? `Latest post dates back to ${blogDateFound}` : (blogDateFound ? 'Blog updated recently' : 'No dated blog or news pages'), category: 'SEO and AI search' },
      blocks_ai_search: { id: 'blocks_ai_search', name: 'Blocks AI search', status: isAiBlocked ? 'problem' : 'fine', proof: isAiBlocked ? `robots.txt blocks AI crawlers (${blockedAiBots.join(', ')})` : 'robots.txt allows AI crawlers', category: 'SEO and AI search' },
      no_analytics: { id: 'no_analytics', name: 'No analytics', status: !hasAnalytics ? 'problem' : 'fine', proof: hasAnalytics ? `Analytics detected (${analyticsTool})` : 'No Google Analytics or Tag Manager found', category: 'SEO and AI search' },

      // Profile
      site_size: { id: 'site_size', name: 'Site size', status: 'neutral', proof: sitemapCount ? `${sitemapCount} URLs in the sitemap` : `${internalLinksCount} internal pages detected`, category: 'Profile' },
      built_with_diy_builder: { id: 'built_with_diy_builder', name: 'Built with a DIY builder', status: isDiy ? 'problem' : 'fine', proof: isDiy ? `Built with ${builderName}` : (builderName ? `Built with ${builderName}` : 'No DIY builder detected'), category: 'Profile' },
      has_web_agency: { id: 'has_web_agency', name: 'Has a web agency', status: hasAgency ? 'fine' : 'problem', proof: hasAgency ? `Agency credit in footer (${agencyName})` : 'No agency credit in the footer', category: 'Profile' },
      links_to_social_profiles: { id: 'links_to_social_profiles', name: 'Links to social profiles', status: hasSocialLinks ? 'fine' : 'problem', proof: hasSocialLinks ? `${socialPlatforms.join(', ')} linked` : 'No social links on website', category: 'Profile' }
    };

    // Add detected marketing/conversion tools into flat detected_list for unified UI pills
    if (hasBooking && bookingTool) addTech(bookingTool, 'Booking');
    if (hasLiveChat && chatWidget) addTech(chatWidget, 'Live Chat');
    if (hasAnalytics && analyticsTool) addTech(analyticsTool, 'Analytics');
    if (hasCallTracking && callTrackingTool) addTech(callTrackingTool, 'Call Tracking');
    activeAdNetworks.forEach(net => addTech(net, 'Ads / Pixel'));

    // The Commercial + Technical Stack points
    const tech_stack = {
      primary_tech: primaryTech,
      builder: builderName || 'No DIY builder detected',
      frameworks,
      page_builders: pageBuilders,
      css: cssLibs,
      hosting,
      backend,
      detected_list: detectedList,
      agency_credit: hasAgency ? agencyName : 'None in the footer',
      ads_pixels: activeAdNetworks.length > 0 ? activeAdNetworks.join(', ') : 'None found',
      call_tracking: hasCallTracking ? callTrackingTool : 'None found',
      analytics: hasAnalytics ? analyticsTool : 'None found',
      booking: hasBooking ? bookingTool : 'None found',
      live_chat: hasLiveChat ? chatWidget : 'None found',
      socials: hasSocialLinks ? socialPlatforms.join(', ') : 'None linked',
      sitemap_pages: sitemapCount ? String(sitemapCount) : (hasSitemap ? 'Present' : 'Not found')
    };

    const problemsList = Object.values(signals).filter(s => s.status === 'problem');

    return {
      signals,
      tech_stack,
      problems_count: problemsList.length,
      problems_list: problemsList
    };
  }
}

module.exports = new WebsiteAuditService();
