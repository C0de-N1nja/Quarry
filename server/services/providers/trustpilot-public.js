const axios = require('axios');

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function extractNextData(html) {
  const m = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function normalizeDomain(url) {
  const s = String(url || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

module.exports = {
  id: 'trustpilot-public',
  name: 'Trustpilot Public (OSINT)',
  description: 'Reads public Trustpilot structured metadata to enrich verified website, email, phone, and review signals',
  countries: ['*'],
  niches: ['*'],

  async lookupByBusiness({ name, city, website }) {
    const domain = normalizeDomain(website);
    const query = domain || [name, city].filter(Boolean).join(' ').trim();
    if (!query || query.length < 3) return null;

    try {
      // Direct review page lookup if we already have a domain (fastest, 1 request)
      if (domain) {
        const res = await axios.get(`https://www.trustpilot.com/review/${encodeURIComponent(domain)}`, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
          timeout: 3200,
          validateStatus: s => s >= 200 && s < 400
        });
        const data = extractNextData(res.data);
        const bu = data?.props?.pageProps?.businessUnit;
        if (bu) {
          const email = bu.contactInfo?.email ? String(bu.contactInfo.email).trim().toLowerCase() : null;
          const phone = bu.contactInfo?.phone ? String(bu.contactInfo.phone).trim() : null;
          return {
            website: bu.websiteUrl || `https://${domain}`,
            email: email && email.includes('@') ? email : null,
            phone: phone || null,
            rating: typeof bu.trustScore === 'number' ? bu.trustScore : null,
            reviewsCount: typeof bu.numberOfReviews === 'number' ? bu.numberOfReviews : null,
            source: 'trustpilot-public'
          };
        }
      }

      // Fallback: public search page lookup by business name + city
      const res = await axios.get('https://www.trustpilot.com/search', {
        params: { query },
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
        timeout: 3200,
        validateStatus: s => s >= 200 && s < 400
      });
      const data = extractNextData(res.data);
      const units = data?.props?.pageProps?.businessUnits || [];
      if (!Array.isArray(units) || units.length === 0) return null;

      const targetLow = String(name || '').toLowerCase().trim();
      const hit = units.find(u => {
        const dn = String(u.displayName || '').toLowerCase();
        return dn && (dn.includes(targetLow) || targetLow.includes(dn));
      }) || units[0];

      if (!hit || !hit.identifyingName) return null;
      const email = hit.contact?.email ? String(hit.contact.email).trim().toLowerCase() : null;
      return {
        website: hit.websiteUrl || `https://${hit.identifyingName}`,
        email: email && email.includes('@') ? email : null,
        phone: hit.contact?.phone || null,
        rating: typeof hit.trustScore === 'number' ? hit.trustScore : null,
        reviewsCount: typeof hit.numberOfReviews === 'number' ? hit.numberOfReviews : null,
        source: 'trustpilot-public'
      };
    } catch {
      return null;
    }
  }
};
