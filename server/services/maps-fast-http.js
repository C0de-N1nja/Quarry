const fs = require('fs');
const { BROWSER_HEADERS } = require('./http-reachability');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildPbParam({ lat, lng, radiusMeters, zoom, offset }) {
  // Approximate Google Maps viewport distance from radius (meters)
  const d = Math.max(1000, Math.round((Number(radiusMeters) || 10000) * 1.5));
  const z = Number.isFinite(Number(zoom)) ? Number(zoom) : 13;
  return `!4m12!1m3!1d${d}!2d${lng}!3d${lat}!2m3!1f0!2f0!3f0!3m2!1i600!2i800!4f${z}.0!7i20!8i${offset}!10b1!12m22!1m3!18b1!30b1!34e1!2m3!5m1!6e2!20e3!4b0!10b1!12b1!13b1!16b1!17m1!3e1!20m3!5e2!6b1!14b1!46m1!1b0!96b1!19m4!2m3!1i360!2i120!4i8`;
}

function splitTileIntoQuadrants(tile) {
  const lat = Number(tile.lat);
  const lng = Number(tile.lng);
  const radiusMeters = Math.max(250, Number(tile.radiusMeters) || 10000);
  const halfRadius = Math.max(250, Math.round(radiusMeters * 0.5));
  const latOffset = (halfRadius / 111320);
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lngOffset = halfRadius / (111320 * cosLat);
  const nextZoom = Math.min(17, (Number.isFinite(Number(tile.zoom)) ? Number(tile.zoom) : 13) + 1);
  const baseLabel = tile.label || 'tile';

  return [
    { ...tile, lat: lat + latOffset, lng: lng - lngOffset, radiusMeters: halfRadius, zoom: nextZoom, label: `${baseLabel}-NW` },
    { ...tile, lat: lat + latOffset, lng: lng + lngOffset, radiusMeters: halfRadius, zoom: nextZoom, label: `${baseLabel}-NE` },
    { ...tile, lat: lat - latOffset, lng: lng - lngOffset, radiusMeters: halfRadius, zoom: nextZoom, label: `${baseLabel}-SW` },
    { ...tile, lat: lat - latOffset, lng: lng + lngOffset, radiusMeters: halfRadius, zoom: nextZoom, label: `${baseLabel}-SE` }
  ];
}

function parseMapPlace(raw, { rawMode = false } = {}) {
  const p = raw?.[14];
  if (!p || typeof p !== 'object') return null;
  const title = typeof p[11] === 'string' ? p[11].trim() : '';
  if (!title || (!rawMode && title.length < 2)) return null;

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

async function fetchPageWithRetry(url, { retries = 2, timeoutMs = 15000 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { ...BROWSER_HEADERS, 'Accept': '*/*' },
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (res.ok) {
        const text = await res.text();
        const data = JSON.parse(text.replace(/^\)\]\}'\s*/, ''));
        return { ok: true, data };
      }

      if (res.status === 429 || res.status === 503) {
        if (attempt < retries) {
          await sleep(1500 * (attempt + 1));
          continue;
        }
        return { ok: false, rateLimited: true, status: res.status };
      }

      if (res.status === 403) {
        return { ok: false, rateLimited: true, status: res.status };
      }

      if (res.status >= 500 && attempt < retries) {
        await sleep(400 * (attempt + 1));
        continue;
      }

      return { ok: false, rateLimited: false, status: res.status };
    } catch {
      if (attempt < retries) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      return { ok: false, rateLimited: false, status: 0 };
    }
  }
  return { ok: false, rateLimited: false, status: 0 };
}

/**
 * Fetches all paginated tbm=map results (not just the first 20) over plain HTTP
 * with optional adaptive quad-tree splitting for saturated tiles and writes NDJSON lines to outFile.
 */
async function scrapeTileFast({
  queries,
  outFile,
  liveOutFile = null,
  tile,
  depth = 10,
  shouldStop = () => false,
  adaptiveQuadTree = true,
  maxSplitDepth = 1,
  rawMode = false,
  _seenKeys = null,
  _splitDepth = 0
}) {
  const maxPages = Math.max(1, Math.min(12, parseInt(depth, 10) || 10));
  const seenKeys = _seenKeys || new Set();
  let totalWritten = 0;
  let failedRequests = 0;
  let splits = 0;
  let anyQueryHitCap = false;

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

      const result = await fetchPageWithRetry(url);
      if (!result.ok) {
        failedRequests++;
        if (result.rateLimited) {
          return { totalWritten, failedRequests, rateLimited: true, splits, rawMode };
        }
        break;
      }

      const rows = result.data?.[0]?.[1];
      if (!Array.isArray(rows) || rows.length === 0) break;

      const linesToAppend = [];
      for (const row of rows) {
        const place = parseMapPlace(row, { rawMode });
        if (!place) continue;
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

      // Only stop on a genuinely short Google response (<10 raw rows) or 2 consecutive all-duplicate pages
      if (rows.length < 10 || consecutiveEmpty >= 2) break;
      if (page === maxPages - 1 && consecutiveEmpty === 0) {
        anyQueryHitCap = true;
      }
      offset += 20;
      await sleep(120 + Math.floor(Math.random() * 140));
    }
  }

  // Adaptive quad-tree split: only zoom into 4 sub-tiles when this tile actually saturated Google's cap
  if (
    adaptiveQuadTree
    && anyQueryHitCap
    && _splitDepth < maxSplitDepth
    && (Number(tile.radiusMeters) || 10000) > 600
    && !shouldStop()
  ) {
    const subTiles = splitTileIntoQuadrants(tile);
    splits++;
    for (const subTile of subTiles) {
      if (shouldStop()) break;
      const subRes = await scrapeTileFast({
        queries,
        outFile,
        liveOutFile,
        tile: subTile,
        depth: Math.min(maxPages, 6),
        shouldStop,
        adaptiveQuadTree,
        maxSplitDepth,
        rawMode,
        _seenKeys: seenKeys,
        _splitDepth: _splitDepth + 1
      });
      totalWritten += subRes.totalWritten;
      failedRequests += subRes.failedRequests;
      splits += subRes.splits;
      if (subRes.rateLimited) {
        return { totalWritten, failedRequests, rateLimited: true, splits, rawMode };
      }
    }
  }

  return { totalWritten, failedRequests, rateLimited: false, splits, rawMode };
}

module.exports = { scrapeTileFast, parseMapPlace, buildPbParam, fetchPageWithRetry, splitTileIntoQuadrants };
