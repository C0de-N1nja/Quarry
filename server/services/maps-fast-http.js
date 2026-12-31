const fs = require('fs');
const { BROWSER_HEADERS } = require('./http-reachability');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildPbParam({ lat, lng, radiusMeters, zoom, offset }) {
  // Approximate Google Maps viewport distance from radius (meters)
  const d = Math.max(1000, Math.round((Number(radiusMeters) || 10000) * 1.5));
  const z = Number.isFinite(Number(zoom)) ? Number(zoom) : 13;
  return `!4m12!1m3!1d${d}!2d${lng}!3d${lat}!2m3!1f0!2f0!3f0!3m2!1i600!2i800!4f${z}.0!7i20!8i${offset}!10b1!12m22!1m3!18b1!30b1!34e1!2m3!5m1!6e2!20e3!4b0!10b1!12b1!13b1!16b1!17m1!3e1!20m3!5e2!6b1!14b1!46m1!1b0!96b1!19m4!2m3!1i360!2i120!4i8`;
}

function parseMapPlace(raw) {
  const p = raw?.[14];
  if (!p || typeof p !== 'object') return null;
  const title = typeof p[11] === 'string' ? p[11].trim() : '';
  if (!title || title.length < 2) return null;

  const categories = Array.isArray(p[13]) ? p[13].filter((c) => typeof c === 'string') : [];
  const addrParts = Array.isArray(p[183]?.[1]) ? p[183][1] : [];
  const phoneEntry = Array.isArray(p[178]?.[0]) ? p[178][0] : null;
  const webSite = Array.isArray(p[7]) && typeof p[7][0] === 'string' ? p[7][0] : '';
  const lat = Array.isArray(p[9]) && typeof p[9][2] === 'number' ? p[9][2] : null;
  const lng = Array.isArray(p[9]) && typeof p[9][3] === 'number' ? p[9][3] : null;

  return {
    title,
    categories,
    category: categories[0] || '',
    address: (typeof p[39] === 'string' && p[39]) || (typeof p[18] === 'string' && p[18]) || '',
    complete_address: {
      borough: '',
      street: addrParts[2] || addrParts[1] || '',
      city: addrParts[3] || '',
      postal_code: addrParts[4] || '',
      state: addrParts[5] || '',
      country: addrParts[6] || ''
    },
    web_site: webSite,
    phone: (phoneEntry && (phoneEntry[3] || phoneEntry[0])) || '',
    review_rating: typeof p[4]?.[7] === 'number' ? p[4][7] : 0,
    review_count: typeof p[4]?.[8] === 'number' ? p[4][8] : 0,
    latitude: lat,
    longitude: lng,
    timezone: typeof p[30] === 'string' ? p[30] : '',
    data_id: typeof p[10] === 'string' ? p[10] : '',
    place_id: typeof p[78] === 'string' ? p[78] : '',
    status: '',
    emails: null
  };
}

/**
 * Fetches all paginated tbm=map results (not just the first 20) over plain HTTP
 * and writes NDJSON lines to outFile so existing Quarry pipelines work unchanged.
 */
async function scrapeTileFast({ queries, outFile, liveOutFile = null, tile, depth = 10, shouldStop = () => false }) {
  const maxPages = Math.max(1, Math.min(10, parseInt(depth, 10) || 6));
  const seenKeys = new Set();
  let totalWritten = 0;
  let failedRequests = 0;

  for (const query of queries) {
    if (shouldStop()) break;
    let offset = 0;
    let consecutiveEmpty = 0;

    for (let page = 0; page < maxPages; page++) {
      if (shouldStop()) break;
      const pb = buildPbParam({
        lat: tile.lat,
        lng: tile.lng,
        radiusMeters: tile.radiusMeters,
        zoom: tile.zoom,
        offset
      });
      const url = `https://www.google.com/search?tbm=map&authuser=0&hl=en&q=${encodeURIComponent(query)}&pb=${encodeURIComponent(pb)}`;

      let res;
      try {
        res = await fetch(url, {
          headers: { ...BROWSER_HEADERS, 'Accept': '*/*' },
          signal: AbortSignal.timeout(12000)
        });
      } catch {
        failedRequests++;
        break;
      }

      if (!res.ok) {
        failedRequests++;
        // Back off on rate limit / block instead of hammering
        if (res.status === 429 || res.status === 403 || res.status === 503) {
          return { totalWritten, failedRequests, rateLimited: true };
        }
        break;
      }

      let data;
      try {
        const text = await res.text();
        data = JSON.parse(text.replace(/^\)\]\}'\s*/, ''));
      } catch {
        break;
      }

      const rows = data?.[0]?.[1];
      if (!Array.isArray(rows) || rows.length === 0) break;

      const linesToAppend = [];
      let rawCountOnPage = 0;
      for (const row of rows) {
        const place = parseMapPlace(row);
        if (!place) continue;
        rawCountOnPage++;
        const dedupeKey = place.place_id || place.data_id || `${place.title.toLowerCase()}|${String(place.phone).replace(/\D/g, '').slice(-10)}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        linesToAppend.push(JSON.stringify(place));
      }

      if (linesToAppend.length > 0) {
        const chunk = linesToAppend.join('\n') + '\n';
        fs.appendFileSync(outFile, chunk, 'utf8');
        if (liveOutFile) fs.appendFileSync(liveOutFile, chunk, 'utf8');
        totalWritten += linesToAppend.length;
        consecutiveEmpty = 0;
      } else {
        consecutiveEmpty++;
      }

      // Stop if Google returned a short page or two consecutive all-duplicate pages
      if (rawCountOnPage < 15 || consecutiveEmpty >= 2) break;
      offset += 20;
      await sleep(120 + Math.floor(Math.random() * 140));
    }
  }

  return { totalWritten, failedRequests, rateLimited: false };
}

module.exports = { scrapeTileFast, parseMapPlace, buildPbParam };
