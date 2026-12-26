'use strict';

const express = require('express');
const axios = require('axios');
const { resolveIso2Country } = require('../utils/iso-country');

const router = express.Router();
const CACHE_TTL_MS = 15 * 60 * 1000;
const cityCache = new Map();

/**
 * GET /api/geo/cities?q=Bursa
 * Free global city autocomplete backed by OpenStreetMap Nominatim (cached 15m).
 */
router.get('/cities', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    return res.json({ success: true, cities: [] });
  }

  const cacheKey = q.toLowerCase();
  const cached = cityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({ success: true, cities: cached.cities, cached: true });
  }

  try {
    const resp = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: {
        q,
        format: 'json',
        addressdetails: 1,
        featuretype: 'city',
        limit: 8,
      },
      timeout: 6000,
      headers: {
        'User-Agent': 'QuarryLeadEngine/2.0 (global city lookup)',
      },
    });

    const rows = Array.isArray(resp.data) ? resp.data : [];
    const seen = new Set();
    const cities = [];
    for (const r of rows) {
      const addr = r.address || {};
      const city = addr.city || addr.town || addr.municipality || addr.village || String(r.name || '').trim();
      const country = addr.country || '';
      const rawCode = addr.country_code ? String(addr.country_code).toUpperCase() : '';
      const countryCode = rawCode.length === 2 ? rawCode : resolveIso2Country(country, '');
      const label = [city, addr.state, country].filter(Boolean).join(', ');
      if (!city || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      cities.push({
        label,
        city,
        state: addr.state || '',
        country,
        countryCode,
        lat: Number(r.lat),
        lng: Number(r.lon),
        bbox: Array.isArray(r.boundingbox) ? r.boundingbox.map(Number) : null,
      });
    }

    // Keep cache bounded
    if (cityCache.size > 200) cityCache.delete(cityCache.keys().next().value);
    cityCache.set(cacheKey, { cities, expiresAt: Date.now() + CACHE_TTL_MS });
    return res.json({ success: true, cities });
  } catch (err) {
    return res.status(502).json({ success: false, cities: [], error: err.message });
  }
});

module.exports = router;
