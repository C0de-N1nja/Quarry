const axios = require('axios');
const phoneService = require('../phone-service');
const { resolveIso2Country } = require('../../utils/iso-country');

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const PHOTON_URL = 'https://photon.komoot.io/api/';
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];
const USER_AGENT = 'QuarryOS/2.0 (Open-Source Local Business Discovery; https://github.com/C0de-N1nja/Quarry)';

// Common multi-niche OSM tag presets; any unknown niche falls back to name/shop/amenity/craft regex
const NICHE_TAG_MAP = [
  { re: /dentist|dental|orthodont/i, clauses: ['["amenity"="dentist"]', '["healthcare"="dentist"]', '["name"~"dental|dentist|orthodont",i]'] },
  { re: /plumb/i, clauses: ['["craft"="plumber"]', '["name"~"plumb",i]'] },
  { re: /roof/i, clauses: ['["craft"="roofer"]', '["name"~"roof",i]'] },
  { re: /hvac|air\s*cond|heating|cooling/i, clauses: ['["craft"="hvac"]', '["name"~"hvac|air\\s*cond|heating|cooling",i]'] },
  { re: /electric/i, clauses: ['["craft"="electrician"]', '["name"~"electric",i]'] },
  { re: /law|attorney|solicitor|legal/i, clauses: ['["office"="lawyer"]', '["name"~"law\\s|attorney|solicitor|legal",i]'] },
  { re: /accountant|cpa|tax/i, clauses: ['["office"="accountant"]', '["office"="tax_advisor"]', '["name"~"account|cpa|tax",i]'] },
  { re: /real\s*estate|realtor|property/i, clauses: ['["office"="estate_agent"]', '["name"~"realty|real\\s*estate|property",i]'] },
  { re: /gym|fitness|pilates|yoga/i, clauses: ['["leisure"="fitness_centre"]', '["name"~"gym|fitness|pilates|yoga",i]'] },
  { re: /salon|barber|hair|spa|medspa|beauty|aesthetic/i, clauses: ['["shop"="hairdresser"]', '["shop"="beauty"]', '["amenity"="spa"]', '["name"~"salon|barber|spa|aesthetic|beauty",i]'] },
  { re: /restaurant|cafe|coffee|bakery|pizza|bistro/i, clauses: ['["amenity"="restaurant"]', '["amenity"="cafe"]', '["shop"="bakery"]'] },
  { re: /clinic|doctor|medical|physio|chiro|vet/i, clauses: ['["amenity"="clinic"]', '["amenity"="doctors"]', '["amenity"="veterinary"]', '["healthcare"~"clinic|doctor|physiotherapist|chiropractor",i]'] },
  { re: /auto|mechanic|car\s*repair|garage|tire|tyre/i, clauses: ['["shop"="car_repair"]', '["shop"="tyres"]', '["name"~"auto|mechanic|motor|garage",i]'] },
  { re: /clean|janitor|maid/i, clauses: ['["craft"="cleaning"]', '["name"~"clean|maid|janitor",i]'] },
  { re: /landscap|lawn|tree|garden/i, clauses: ['["craft"="gardener"]', '["name"~"landscap|lawn|tree\\s*service",i]'] },
  { re: /hotel|motel|resort/i, clauses: ['["tourism"="hotel"]', '["tourism"="motel"]'] }
];

const bboxCache = new Map();

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveCityBbox(city) {
  const key = String(city || '').trim().toLowerCase();
  if (!key) return null;
  const cached = bboxCache.get(key);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) return cached.data;

  const res = await axios.get(NOMINATIM_URL, {
    params: { q: city, format: 'json', limit: 1, addressdetails: 1 },
    headers: { 'User-Agent': USER_AGENT },
    timeout: 6000
  });
  const hit = Array.isArray(res.data) ? res.data[0] : null;
  if (!hit || !Array.isArray(hit.boundingbox)) return null;

  let [south, north, west, east] = hit.boundingbox.map(Number);
  // Clamp huge metropolitan bboxes to ~0.35 deg (~35km) around center so Overpass stays fast
  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  if (north - south > 0.45) { south = lat - 0.2; north = lat + 0.2; }
  if (east - west > 0.45) { west = lng - 0.2; east = lng + 0.2; }

  const data = {
    south,
    west,
    north,
    east,
    lat,
    lng,
    city: hit.address?.city || hit.address?.town || hit.address?.suburb || String(city).split(',')[0].trim(),
    country: resolveIso2Country(hit.address?.country_code || hit.address?.country || city) || 'US'
  };
  bboxCache.set(key, { ts: Date.now(), data });
  return data;
}

function buildOverpassQuery(niche, bbox, limit) {
  const cleanNiche = String(niche || '').trim();
  const matched = NICHE_TAG_MAP.find(m => m.re.test(cleanNiche));
  const safeWord = escapeRegex(cleanNiche.split(/\s+/)[0] || cleanNiche);
  const clauses = matched
    ? matched.clauses
    : [
        `["name"~"${safeWord}",i]`,
        `["shop"~"${safeWord}",i]`,
        `["amenity"~"${safeWord}",i]`,
        `["craft"~"${safeWord}",i]`,
        `["office"~"${safeWord}",i]`
      ];

  const bboxStr = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  const body = clauses.map(c => `  nwr${c}["name"](${bboxStr});`).join('\n');
  const cap = Math.max(10, Math.min(400, Number(limit) || 100));
  return `[out:json][timeout:14];\n(\n${body}\n);\nout center ${cap};`;
}

async function queryOverpass(query) {
  let lastErr = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await axios.post(endpoint, `data=${encodeURIComponent(query)}`, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT
        },
        timeout: 16000
      });
      if (res.data && Array.isArray(res.data.elements)) {
        return res.data.elements;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Overpass API unavailable');
}

function formatOsmAddress(tags, fallbackCity) {
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
  const city = tags['addr:city'] || tags['addr:suburb'] || fallbackCity || '';
  const state = tags['addr:state'] || '';
  const zip = tags['addr:postcode'] || '';
  return [street, city, state, zip].filter(Boolean).join(', ') || null;
}

function normalizeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.includes('.')) return `https://${s}`;
  return null;
}

module.exports = {
  id: 'osm-overpass',
  name: 'OpenStreetMap (Fast)',
  description: 'Free official global OpenStreetMap API for any niche and city (2-5s, includes emails when tagged)',
  countries: ['*'],
  niches: ['*'],

  async search({ city, niche, limit = 100 }) {
    const bbox = await resolveCityBbox(city);
    if (!bbox) return [];

    let elements = [];
    try {
      const query = buildOverpassQuery(niche, bbox, limit);
      elements = await queryOverpass(query);
    } catch {
      elements = [];
    }
    const seen = new Set();
    const results = [];

    for (const el of elements) {
      const tags = el.tags || {};
      const name = String(tags.name || '').trim();
      if (!name) continue;

      const lat = el.lat ?? el.center?.lat ?? null;
      const lng = el.lon ?? el.center?.lon ?? null;
      const rawPhone = String(tags.phone || tags['contact:phone'] || tags['contact:mobile'] || '').split(';')[0].trim();
      const e164 = rawPhone ? phoneService.normalizeNumber(rawPhone, bbox.country) : null;
      const rawWeb = normalizeUrl(tags.website || tags['contact:website'] || tags.url);
      const rawEmail = String(tags.email || tags['contact:email'] || '').split(';')[0].trim().toLowerCase() || null;
      const fb = normalizeUrl(tags['contact:facebook'] || tags.facebook);
      const ig = normalizeUrl(tags['contact:instagram'] || tags.instagram);

      const dedupeKey = `${name.toLowerCase()}|${e164 || lat || ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      results.push({
        business_name: name,
        website: rawWeb,
        email: rawEmail && rawEmail.includes('@') ? rawEmail : null,
        phone: rawPhone || null,
        phone_e164: e164,
        phone_type: 'unknown',
        address: formatOsmAddress(tags, bbox.city),
        city: tags['addr:city'] || bbox.city,
        country: bbox.country,
        category: String(niche || '').trim() || tags.amenity || tags.shop || tags.craft || 'Business',
        google_category: tags.healthcare || tags.amenity || tags.shop || tags.craft || tags.office || null,
        search_keyword: String(niche || '').trim(),
        latitude: lat,
        longitude: lng,
        lat,
        lng,
        hours: tags.opening_hours || null,
        maps_link: lat && lng ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}` : null,
        place_id: `osm_${el.type}_${el.id}`,
        facebook_url: fb,
        instagram_url: ig,
        has_no_website: rawWeb ? 0 : 1,
        website_status: rawWeb ? 'active' : 'no_website',
        business_status: 'OPERATIONAL',
        source: 'osm-overpass',
        status: 'new',
        sequence_step: 1
      });

      if (results.length >= limit) break;
    }

    // Photon Global POI supplement when Overpass is sparse or throttled (~250ms, works for any niche/city)
    if (results.length < Math.min(limit, 25)) {
      try {
        const pRes = await axios.get(PHOTON_URL, {
          params: {
            q: `${niche} ${bbox.city}`,
            lat: bbox.lat,
            lon: bbox.lng,
            limit: Math.min(50, limit - results.length + 10)
          },
          headers: { 'User-Agent': USER_AGENT },
          timeout: 5000
        });
        const features = Array.isArray(pRes.data?.features) ? pRes.data.features : [];
        for (const f of features) {
          const p = f.properties || {};
          const name = String(p.name || '').trim();
          if (!name) continue;
          const [lng, lat] = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates : [null, null];
          const dedupeKey = `${name.toLowerCase()}|${lat ? Number(lat).toFixed(3) : ''}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);
          const addr = [
            [p.housenumber, p.street].filter(Boolean).join(' '),
            p.district || p.city || bbox.city,
            p.state,
            p.postcode
          ].filter(Boolean).join(', ');
          results.push({
            business_name: name,
            website: null,
            email: null,
            phone: null,
            phone_e164: null,
            phone_type: 'unknown',
            address: addr || bbox.city,
            city: p.city || bbox.city,
            country: resolveIso2Country(p.countrycode || p.country || bbox.country) || bbox.country,
            category: String(niche || '').trim() || p.osm_value || 'Business',
            google_category: p.osm_value || null,
            search_keyword: String(niche || '').trim(),
            latitude: lat,
            longitude: lng,
            lat,
            lng,
            hours: null,
            maps_link: lat && lng ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}` : null,
            place_id: p.osm_id ? `osm_${p.osm_type || 'N'}_${p.osm_id}` : null,
            facebook_url: null,
            instagram_url: null,
            has_no_website: 1,
            website_status: 'no_website',
            business_status: 'OPERATIONAL',
            source: 'osm-overpass',
            status: 'new',
            sequence_step: 1
          });
          if (results.length >= limit) break;
        }
      } catch {}
    }

    return results;
  },

  async lookupByBusiness({ name, city }) {
    if (!name || !city) return null;
    try {
      const bbox = await resolveCityBbox(city);
      if (!bbox) return null;
      const safeName = escapeRegex(String(name).split(/[-|@(]/)[0].trim().slice(0, 40));
      if (safeName.length < 3) return null;
      const q = `[out:json][timeout:6];nwr["name"~"${safeName}",i](${bbox.south},${bbox.west},${bbox.north},${bbox.east});out center 3;`;
      const els = await queryOverpass(q);
      const hit = els[0];
      if (!hit || !hit.tags) return null;
      const t = hit.tags;
      const email = String(t.email || t['contact:email'] || '').split(';')[0].trim().toLowerCase() || null;
      return {
        website: normalizeUrl(t.website || t['contact:website'] || t.url),
        email: email && email.includes('@') ? email : null,
        phone: String(t.phone || t['contact:phone'] || '').split(';')[0].trim() || null,
        facebook_url: normalizeUrl(t['contact:facebook'] || t.facebook),
        instagram_url: normalizeUrl(t['contact:instagram'] || t.instagram),
        source: 'osm-overpass'
      };
    } catch {
      return null;
    }
  }
};
