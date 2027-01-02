const axios = require('axios');
const cheerio = require('cheerio');
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const readline = require('readline');
const db = require('../db/database');
const Lead = require('../models/Lead');
const noWebsiteVerifier = require('./no-website-verifier');
const { isSocialOrAggregator, extractSocialUrls } = require('./social-domains');
const timezoneService = require('./timezone-service');
const notificationService = require('./notification-service');
const telemetryService = require('./telemetry-service');
const phoneService = require('./phone-service');
const hardwareGovernor = require('./hardware-governor');

function resolveMapsScraperBin() {
  if (process.env.MAPS_SCRAPER_BIN && fs.existsSync(process.env.MAPS_SCRAPER_BIN)) {
    return process.env.MAPS_SCRAPER_BIN;
  }
  const home = os.homedir();
  const candidates = [
    path.join(__dirname, '../bin/google_maps_scraper'),
    path.join(__dirname, '../bin/google-maps-scraper'),
    path.join(__dirname, '../tools/google_maps_scraper'),
    path.join(home, '.local/bin/google_maps_scraper'),
    path.join(home, 'go/bin/google-maps-scraper'),
    path.join(home, 'go/bin/google_maps_scraper'),
    '/usr/local/bin/google_maps_scraper',
    '/usr/local/bin/google-maps-scraper',
    '/usr/bin/google_maps_scraper'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'google_maps_scraper';
}

function getScraperBrowserDir() {
  return (process.env.PLAYWRIGHT_BROWSERS_PATH || '').trim()
    || path.join(os.homedir(), '.local', 'share', 'quarry-browsers');
}

function hasCachedScraperBrowser() {
  try {
    const entries = fs.readdirSync(getScraperBrowserDir());
    return entries.some(name => /^chromium(_headless_shell)?-\d+/.test(name));
  } catch (_) {
    return false;
  }
}

let activeMapsScans = 0;

function getScraperEnv(jobTempDir = null) {
  const browserDir = getScraperBrowserDir();
  try {
    fs.mkdirSync(browserDir, { recursive: true });
  } catch (_) {}
  const env = {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: browserDir
  };
  if (jobTempDir) {
    try { fs.mkdirSync(jobTempDir, { recursive: true }); } catch (_) {}
    env.TMPDIR = jobTempDir;
    env.TEMP = jobTempDir;
    env.TMP = jobTempDir;
  }
  return env;
}

/**
 * Safely terminates orphaned Quarry-owned Playwright headless browsers whose command line
 * lives strictly inside getScraperBrowserDir() (never touches user Brave/Chrome browsers).
 */
function reapOrphanedQuarryBrowsers({ force = false } = {}) {
  if (!force && activeMapsScans > 0) return;
  if (process.platform === 'win32') return;
  const browserDir = getScraperBrowserDir();
  if (!browserDir || browserDir.length < 8) return;
  try {
    execFileSync('pkill', ['-TERM', '-f', browserDir], { stdio: 'ignore' });
  } catch (_) {}
  const t = setTimeout(() => {
    if (!force && activeMapsScans > 0) return;
    try {
      execFileSync('pkill', ['-KILL', '-f', browserDir], { stdio: 'ignore' });
    } catch (_) {}
  }, 1500);
  if (typeof t.unref === 'function') t.unref();
}

function cleanupStaleScanTempDirs(maxAgeMs = 2 * 60 * 60 * 1000) {
  try {
    const tmpRoot = os.tmpdir();
    const now = Date.now();
    for (const entry of fs.readdirSync(tmpRoot)) {
      if (!entry.startsWith('quarry-scan-')) continue;
      const full = path.join(tmpRoot, entry);
      try {
        const st = fs.statSync(full);
        if (now - st.mtimeMs > maxAgeMs) {
          fs.rmSync(full, { recursive: true, force: true });
        }
      } catch (_) {}
    }
  } catch (_) {}
}

const BINARY_PATH = resolveMapsScraperBin();

// Worldwide city GPS boundary cache (OpenStreetMap Nominatim, free, works for any city on Earth)
const cityBoundaryCache = new Map();

/**
 * Normalizes messy/hyphenated location strings (e.g. "Dubai -UAE - Dubai - United Arab Emirates")
 * into a clean "City, Country" format for accurate Nominatim geocoding and coverage keys.
 */
function cleanLocationQuery(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // Split on commas or hyphen separators (" - ", " -UAE", "UAE- ") while keeping hyphenated city names like "Stratford-upon-Avon" or "Oud-West"
  const parts = s
    .split(/,|\s+-\s*|\s*-\s+/)
    .map(p => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return s;

  const deduped = [];
  const seen = new Set();
  for (const p of parts) {
    const k = p.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(p);
  }
  // Keep primary city + final state/country (avoid redundant 4-segment Google Maps address strings)
  if (deduped.length > 2) {
    return `${deduped[0]}, ${deduped[deduped.length - 1]}`;
  }
  return deduped.join(', ');
}

async function resolveCityBoundary(cityQuery) {
  const clean = cleanLocationQuery(cityQuery);
  if (!clean) return null;
  const key = clean.toLowerCase();
  if (cityBoundaryCache.has(key)) return cityBoundaryCache.get(key);

  try {
    const res = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: {
        format: 'json',
        limit: 5,
        addressdetails: 1,
        polygon_geojson: 1,
        polygon_threshold: 0.003,
        q: clean
      },
      headers: { 'User-Agent': 'QuarryLeadEngine/2.0 (local-research-tool)' },
      timeout: 5500
    });
    const hits = Array.isArray(res.data) ? res.data : [];
    if (hits.length === 0) return null;

    const URBAN_TYPES = new Set([
      'city', 'town', 'suburb', 'municipality', 'village',
      'borough', 'subdistrict', 'quarter', 'neighbourhood', 'district'
    ]);
    const BROAD_ADMIN_TYPES = new Set(['state', 'province', 'region', 'country']);
    const getSpan = (h) => {
      const b = Array.isArray(h?.boundingbox) && h.boundingbox.length === 4 ? h.boundingbox.map(Number) : null;
      if (!b || !b.every(Number.isFinite)) return { latSpan: 0, lngSpan: 0 };
      return { latSpan: Math.abs(b[1] - b[0]), lngSpan: Math.abs(b[3] - b[2]) };
    };
    const isUrbanHit = (h) => {
      if (!h) return false;
      const addType = String(h.addresstype || '').toLowerCase();
      const hType = String(h.type || '').toLowerCase();
      if (BROAD_ADMIN_TYPES.has(addType) || BROAD_ADMIN_TYPES.has(hType)) return false;
      const isUrbanType = URBAN_TYPES.has(addType) || (h.class === 'place' && URBAN_TYPES.has(hType));
      if (!isUrbanType) return false;
      const { latSpan, lngSpan } = getSpan(h);
      return latSpan <= 0.85 && lngSpan <= 1.2;
    };

    const hit =
      hits.find(h => isUrbanHit(h) && getSpan(h).latSpan >= 0.025) ||
      hits.find(h => isUrbanHit(h)) ||
      hits.find(h => h.class === 'place' && !BROAD_ADMIN_TYPES.has(String(h.type || '').toLowerCase())) ||
      hits.find(h => h.class === 'boundary') ||
      hits[0];
    if (!hit) return null;

    const lat = parseFloat(hit.lat);
    const lng = parseFloat(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const bb = Array.isArray(hit.boundingbox) && hit.boundingbox.length === 4
      ? hit.boundingbox.map(Number)
      : null;

    let rawSouth = lat - 0.08;
    let rawNorth = lat + 0.08;
    let rawWest = lng - 0.08;
    let rawEast = lng + 0.08;
    if (bb && bb.every(Number.isFinite)) {
      [rawSouth, rawNorth, rawWest, rawEast] = bb;
    }

    // Latitude-adjusted clamping so mega-provinces or remote islands (e.g. Tokyo Metropolis)
    // stay focused on the actual urban footprint regardless of latitude.
    const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const clampBox = (maxHalfLat, minHalfLat) => {
      const maxHalfLng = maxHalfLat / cosLat;
      const minHalfLng = minHalfLat / cosLat;
      let s = Math.max(rawSouth, lat - maxHalfLat);
      let n = Math.min(rawNorth, lat + maxHalfLat);
      let w = Math.max(rawWest, lng - maxHalfLng);
      let e = Math.min(rawEast, lng + maxHalfLng);
      if (n - s < minHalfLat * 2) {
        s = lat - minHalfLat;
        n = lat + minHalfLat;
      }
      if (e - w < minHalfLng * 2) {
        w = lng - minHalfLng;
        e = lng + minHalfLng;
      }
      return { s, n, w, e };
    };

    // Validation bounds (generous up to ~46km half-span for outer metro suburbs)
    const boundsBox = clampBox(0.42, 0.025);
    // Urban tile sweep box (focused up to ~22km half-span around city center so grid cells stay dense)
    const sweepBox = clampBox(0.20, 0.02);

    const diagKm = haversineDistanceKm(sweepBox.s, sweepBox.w, sweepBox.n, sweepBox.e);
    const radiusKm = Math.max(3, Math.min(35, Math.round((diagKm / 2) * 10) / 10));
    const radiusMeters = Math.round(radiusKm * 1000);
    const zoom = radiusMeters <= 8000 ? 14 : (radiusMeters <= 18000 ? 13 : 12);
    const rawCc = String(hit.address?.country_code || '').trim().toUpperCase();
    const countryCode = rawCc === 'GB' ? 'GB' : (rawCc || null);

    const isPoly = (g) => g && (g.type === 'Polygon' || g.type === 'MultiPolygon');
    const polyHit = isPoly(hit.geojson)
      ? hit
      : hits.find(h => isPoly(h.geojson) && isUrbanHit(h) && getSpan(h).latSpan <= 0.65);
    const geojson = polyHit && isPoly(polyHit.geojson) ? polyHit.geojson : null;

    const geo = {
      query: clean,
      displayName: hit.display_name || clean,
      lat,
      lng,
      south: boundsBox.s,
      north: boundsBox.n,
      west: boundsBox.w,
      east: boundsBox.e,
      sweepSouth: sweepBox.s,
      sweepNorth: sweepBox.n,
      sweepWest: sweepBox.w,
      sweepEast: sweepBox.e,
      radiusKm,
      radiusMeters,
      zoom,
      countryCode,
      geojson
    };
    cityBoundaryCache.set(key, geo);
    return geo;
  } catch (err) {
    console.warn(`[MapsScraperService] Nominatim boundary lookup fallback for "${clean}": ${err.message}`);
    return null;
  }
}

const INFERRED_TILE_DENSITY_THRESHOLD = 20;

function normalizeCoverageKeys(keyword, city, countryCode = null) {
  const kwRaw = String(keyword || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const keywordKey = kwRaw.length > 4 && kwRaw.endsWith('s') && !kwRaw.endsWith('ss')
    ? kwRaw.slice(0, -1)
    : kwRaw;
  const cleanedCity = cleanLocationQuery(city);
  const cityBase = cleanedCity.split(',')[0].trim().toLowerCase().replace(/\s+/g, ' ');
  const cc = countryCode ? String(countryCode).trim().toLowerCase() : '';
  const cityKey = cc ? `${cityBase}|${cc}` : cityBase;
  return { keywordKey, cityKey };
}

function recordCompletedTile(keywordKey, cityKey, tile, leadsFound = 0) {
  if (!keywordKey || !cityKey || !tile || !tile.label) return;
  try {
    db.prepare(`
      INSERT INTO scan_tiles (keyword_key, city_key, tile_label, tile_lat, tile_lng, radius_meters, leads_found, status, scanned_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', CURRENT_TIMESTAMP)
      ON CONFLICT(keyword_key, city_key, tile_label) DO UPDATE SET
        tile_lat = excluded.tile_lat,
        tile_lng = excluded.tile_lng,
        radius_meters = excluded.radius_meters,
        leads_found = MAX(scan_tiles.leads_found, excluded.leads_found),
        status = 'completed',
        scanned_at = CURRENT_TIMESTAMP
    `).run(
      keywordKey,
      cityKey,
      tile.label,
      Number(tile.lat) || 0,
      Number(tile.lng) || 0,
      Math.round(Number(tile.radiusMeters) || 8000),
      Math.max(0, parseInt(leadsFound, 10) || 0)
    );
  } catch (err) {
    console.warn(`[MapsScraperService] Failed to record scan_tile "${tile.label}": ${err.message}`);
  }
}

async function getCityCoverage(keywordIn, cityIn, countryIn = null) {
  const keyword = String(keywordIn || '').trim();
  const city = String(cityIn || '').trim();
  if (!keyword || !city) {
    return {
      success: false,
      keyword,
      city,
      cityKey: '',
      savedLeadsCount: 0,
      totalTiles: 0,
      coveredCount: 0,
      remainingCount: 0,
      tiles: []
    };
  }

  const cityGeo = await resolveCityBoundary(city);
  const parsedLoc = parseSearchLocation(city, cityGeo?.countryCode || countryIn || 'US');
  const resolvedCountryRaw = countryIn || cityGeo?.countryCode || parsedLoc.country || 'US';
  const targetCountry = (resolvedCountryRaw === 'UK' ? 'GB' : resolvedCountryRaw).toUpperCase();
  const { keywordKey, cityKey } = normalizeCoverageKeys(keyword, city, targetCountry);

  const canonicalTiles = cityGeo ? buildCityGpsGrid(cityGeo, true, 100000) : [];

  // Load explicitly recorded tile completions from SQLite
  const recordedMap = new Map();
  try {
    const rows = db.prepare(`
      SELECT tile_label, leads_found, status, scanned_at
      FROM scan_tiles
      WHERE keyword_key = ? AND city_key = ? AND status = 'completed'
    `).all(keywordKey, cityKey);
    for (const r of rows) {
      recordedMap.set(r.tile_label, r);
    }
  } catch (err) {
    console.warn(`[MapsScraperService] Failed reading scan_tiles: ${err.message}`);
  }

  // Count existing saved leads in SQLite matching this keyword inside the city's bounds
  const tileSavedCounts = new Map();
  for (const t of canonicalTiles) tileSavedCounts.set(t.label, 0);
  let savedLeadsCount = 0;

  if (cityGeo) {
    const bufLat = 7 / 111;
    const bufLng = 7 / (111 * Math.max(0.2, Math.cos((cityGeo.lat * Math.PI) / 180)));
    const kwLike = `%${keywordKey}%`;
    try {
      const existingRows = db.prepare(`
        SELECT id, COALESCE(latitude, lat) AS lat, COALESCE(longitude, lng) AS lng
        FROM leads
        WHERE COALESCE(is_test, 0) = 0
          AND (
            LOWER(COALESCE(search_keyword, '')) LIKE ?
            OR LOWER(COALESCE(category, '')) LIKE ?
          )
          AND COALESCE(latitude, lat) IS NOT NULL
          AND COALESCE(longitude, lng) IS NOT NULL
          AND COALESCE(latitude, lat) BETWEEN ? AND ?
          AND COALESCE(longitude, lng) BETWEEN ? AND ?
      `).all(
        kwLike,
        kwLike,
        cityGeo.south - bufLat,
        cityGeo.north + bufLat,
        cityGeo.west - bufLng,
        cityGeo.east + bufLng
      );

      savedLeadsCount = existingRows.length;

      for (const row of existingRows) {
        const lat = Number(row.lat);
        const lng = Number(row.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        let matchedTile = canonicalTiles.find(t =>
          Number.isFinite(t.south) && Number.isFinite(t.north) &&
          Number.isFinite(t.west) && Number.isFinite(t.east) &&
          lat >= t.south && lat <= t.north && lng >= t.west && lng <= t.east
        );

        // Leads in the 7km outer buffer (e.g., Marina / edge suburbs) map to their closest bordering tile
        if (!matchedTile && canonicalTiles.length > 0) {
          let best = null;
          let bestDist = Infinity;
          for (const t of canonicalTiles) {
            const d = haversineDistanceKm(lat, lng, t.lat, t.lng);
            if (d < bestDist) {
              bestDist = d;
              best = t;
            }
          }
          if (best && bestDist <= (best.radiusMeters / 1000) + 5) {
            matchedTile = best;
          }
        }

        if (matchedTile) {
          tileSavedCounts.set(matchedTile.label, (tileSavedCounts.get(matchedTile.label) || 0) + 1);
        }
      }
    } catch (err) {
      console.warn(`[MapsScraperService] Coverage lead count query warning: ${err.message}`);
    }
  }

  const tiles = canonicalTiles.map(t => {
    const rec = recordedMap.get(t.label);
    const savedInTile = tileSavedCounts.get(t.label) || 0;
    if (rec) {
      return {
        ...t,
        status: 'covered',
        source: 'recorded',
        savedInTile,
        recordedLeadsFound: rec.leads_found || 0,
        scannedAt: rec.scanned_at || null
      };
    }
    if (savedInTile >= INFERRED_TILE_DENSITY_THRESHOLD) {
      return {
        ...t,
        status: 'covered',
        source: 'inferred',
        savedInTile,
        recordedLeadsFound: 0,
        scannedAt: null
      };
    }
    return {
      ...t,
      status: 'remaining',
      source: 'none',
      savedInTile,
      recordedLeadsFound: 0,
      scannedAt: null
    };
  });

  const coveredCount = tiles.filter(t => t.status === 'covered').length;
  const remainingCount = tiles.length - coveredCount;

  return {
    success: true,
    keyword,
    city: cleanLocationQuery(city) || city,
    keywordKey,
    cityKey,
    countryCode: targetCountry,
    savedLeadsCount,
    totalTiles: tiles.length,
    coveredCount,
    remainingCount,
    densityThreshold: INFERRED_TILE_DENSITY_THRESHOLD,
    tiles
  };
}

/**
 * Pure-math Worldwide GPS Grid Generator:
 * Slices ANY city's urban bounding box on Earth into evenly spaced, overlapping GPS tiles
 * ordered Center-first so Google Maps sweeps every quadrant and outer suburb without
 * requiring hardcoded city/district dictionaries.
 */
function buildCityGpsGrid(cityGeo, wholeCity = false, limit = 100) {
  if (!cityGeo || !Number.isFinite(cityGeo.lat) || !Number.isFinite(cityGeo.lng)) {
    return [];
  }

  const south = Number.isFinite(cityGeo.sweepSouth) ? cityGeo.sweepSouth : cityGeo.south;
  const north = Number.isFinite(cityGeo.sweepNorth) ? cityGeo.sweepNorth : cityGeo.north;
  const west = Number.isFinite(cityGeo.sweepWest) ? cityGeo.sweepWest : cityGeo.west;
  const east = Number.isFinite(cityGeo.sweepEast) ? cityGeo.sweepEast : cityGeo.east;

  if (![south, north, west, east].every(Number.isFinite) || north <= south || east <= west) {
    return [{
      label: 'Center',
      lat: Number(cityGeo.lat.toFixed(5)),
      lng: Number(cityGeo.lng.toFixed(5)),
      south: cityGeo.south,
      north: cityGeo.north,
      west: cityGeo.west,
      east: cityGeo.east,
      radiusMeters: cityGeo.radiusMeters || 8000,
      zoom: cityGeo.zoom || 13
    }];
  }

  const heightKm = haversineDistanceKm(south, cityGeo.lng, north, cityGeo.lng);
  const widthKm = haversineDistanceKm(cityGeo.lat, west, cityGeo.lat, east);
  const maxDimKm = Math.max(heightKm, widthKm);

  let rows = 1;
  let cols = 1;

  if (!wholeCity && limit <= 60) {
    rows = 1;
    cols = 1;
  } else if (!wholeCity && limit <= 160) {
    if (maxDimKm <= 5) {
      rows = 1;
      cols = 1;
    } else {
      rows = 2;
      cols = 2;
    }
  } else {
    // Complete City (Auto) or large custom limit (> 160): scale grid to cover entire metro area
    if (maxDimKm <= 7) {
      rows = 2;
      cols = 2;
    } else if (maxDimKm <= 18) {
      if (widthKm > heightKm * 1.8 && heightKm < 13) {
        rows = 2;
        cols = 3;
      } else if (heightKm > widthKm * 1.8 && widthKm < 13) {
        rows = 3;
        cols = 2;
      } else {
        rows = 3;
        cols = 3;
      }
    } else if (maxDimKm <= 32) {
      rows = 4;
      cols = 4;
    } else {
      rows = 5;
      cols = 5;
    }
  }

  if (rows === 1 && cols === 1) {
    return [{
      label: 'Center',
      lat: Number(cityGeo.lat.toFixed(5)),
      lng: Number(cityGeo.lng.toFixed(5)),
      south: Number(south.toFixed(5)),
      north: Number(north.toFixed(5)),
      west: Number(west.toFixed(5)),
      east: Number(east.toFixed(5)),
      radiusMeters: cityGeo.radiusMeters || 8000,
      zoom: cityGeo.zoom || 13
    }];
  }

  const latStep = (north - south) / rows;
  const lngStep = (east - west) / cols;
  const vLabels = rows === 2
    ? ['North', 'South']
    : rows === 3
      ? ['North', '', 'South']
      : rows === 4
        ? ['Far-North', 'North', 'South', 'Far-South']
        : ['Far-North', 'North', 'Central', 'South', 'Far-South'];
  const hLabels = cols === 2
    ? ['West', 'East']
    : cols === 3
      ? ['West', '', 'East']
      : cols === 4
        ? ['Far-West', 'West', 'East', 'Far-East']
        : ['Far-West', 'West', 'Center', 'East', 'Far-East'];

  const tiles = [];
  for (let r = 0; r < rows; r++) {
    const cellNorth = north - r * latStep;
    const cellSouth = cellNorth - latStep;
    const tileLat = (cellNorth + cellSouth) / 2;
    for (let c = 0; c < cols; c++) {
      const cellWest = west + c * lngStep;
      const cellEast = cellWest + lngStep;
      const tileLng = (cellWest + cellEast) / 2;
      const cellDiagKm = haversineDistanceKm(cellSouth, cellWest, cellNorth, cellEast);
      const radiusMeters = Math.max(2000, Math.min(12000, Math.round(cellDiagKm * 650)));
      const zoom = radiusMeters <= 3000 ? 15 : (radiusMeters <= 7500 ? 14 : 13);
      const label = [vLabels[r], hLabels[c]].filter(Boolean).join('-') || 'Center';
      const distFromCenter = haversineDistanceKm(cityGeo.lat, cityGeo.lng, tileLat, tileLng);

      tiles.push({
        label,
        lat: Number(tileLat.toFixed(5)),
        lng: Number(tileLng.toFixed(5)),
        south: Number(cellSouth.toFixed(5)),
        north: Number(cellNorth.toFixed(5)),
        west: Number(cellWest.toFixed(5)),
        east: Number(cellEast.toFixed(5)),
        radiusMeters,
        zoom,
        _dist: distFromCenter
      });
    }
  }

  // Sweep Center first, then radiate smoothly outward across all quadrants
  tiles.sort((a, b) => a._dist - b._dist);
  return tiles.map(({ _dist, ...tile }) => tile);
}

function isOutsideCityBounds(lat, lng, cityGeo) {
  if (!cityGeo || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  // 7 km border buffer around the real city polygon bounding box so edge-of-town suburbs are kept
  const bufLat = 7 / 111;
  const bufLng = 7 / (111 * Math.max(0.2, Math.cos((cityGeo.lat * Math.PI) / 180)));
  const insideBox =
    lat >= cityGeo.south - bufLat &&
    lat <= cityGeo.north + bufLat &&
    lng >= cityGeo.west - bufLng &&
    lng <= cityGeo.east + bufLng;
  if (insideBox) return false;

  const maxAllowedKm = Math.max((cityGeo.radiusKm || 15) + 10, 24);
  const distKm = haversineDistanceKm(cityGeo.lat, cityGeo.lng, lat, lng);
  return distKm > maxAllowedKm;
}

/**
 * Cleanly terminates child processes and their descendant browser subprocesses
 * by signaling the process group.
 */
function killProcessTree(child, signal = 'SIGTERM') {
  if (!child || !child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {}
  }
}

function killProcessTreeGracefully(child, delayMs = 1500) {
  killProcessTree(child, 'SIGTERM');
  setTimeout(() => {
    killProcessTree(child, 'SIGKILL');
  }, delayMs);
}

function formatCategoryName(kw) {
  if (!kw) return 'General';
  const cleaned = kw.trim().replace(/\s+/g, ' ');
  return cleaned.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || cleaned;
}

/**
 * Strips redundant suffix words (contractors, services, companies) so templates
 * don't produce awkward duplicate strings like "Roofing Contractors contractors".
 */
function cleanBaseKeyword(keyword) {
  if (!keyword) return '';
  const kw = keyword.trim();
  const stripped = kw
    .replace(/\b(contractors|contractor|companies|company|services|service|specialists|specialist|experts|expert|pros|pro)\b/gi, '')
    .trim();
  return (stripped.length >= 3) ? stripped : kw;
}

const METRO_SUB_REGIONS = {
  'new york': ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Staten Island', 'Long Island', 'Astoria', 'Flushing', 'Harlem', 'Williamsburg', 'Jamaica', 'Yonkers', 'Hempstead', 'White Plains', 'New Rochelle', 'Mount Vernon', 'Midtown', 'Upper East Side', 'Upper West Side', 'Bushwick', 'Bay Ridge', 'Crown Heights', 'Forest Hills', 'Bayside', 'Riverdale'],
  'fort worth': ['Arlington', 'Keller', 'North Richland Hills', 'Burleson', 'Haltom City', 'Grapevine', 'Saginaw', 'Mansfield', 'Bedford', 'Euless', 'Hurst', 'Alliance', 'Weatherford', 'Benbrook', 'White Settlement', 'Crowley', 'Southlake', 'Colleyville', 'Watauga'],
  'dallas': ['Plano', 'Frisco', 'Irving', 'Garland', 'Grand Prairie', 'McKinney', 'Carrollton', 'Richardson', 'Denton', 'Lewisville', 'Allen', 'Rowlett', 'Mesquite', 'Coppell', 'Addison', 'Desoto', 'Cedar Hill', 'Duncanville'],
  'austin': ['Round Rock', 'Cedar Park', 'Pflugerville', 'Georgetown', 'Buda', 'Kyle', 'Lakeway', 'Leander', 'San Marcos', 'West Lake Hills', 'Bee Cave', 'Hutto', 'Manor', 'Dripping Springs'],
  'houston': ['The Woodlands', 'Sugar Land', 'Katy', 'Pearland', 'Pasadena', 'Conroe', 'Spring', 'Cypress', 'Kingwood', 'League City', 'Baytown', 'Missouri City', 'Friendswood', 'Richmond', 'Tomball', 'Humble', 'Rosenberg'],
  'miami': ['Miami Beach', 'Hialeah', 'Coral Gables', 'Doral', 'Kendall', 'Homestead', 'Aventura', 'North Miami', 'Fort Lauderdale', 'Hollywood', 'Pembroke Pines', 'Miramar', 'Davie', 'Plantation', 'Sunrise', 'Boca Raton'],
  'los angeles': ['Long Beach', 'Pasadena', 'Glendale', 'Santa Monica', 'Burbank', 'Torrance', 'Inglewood', 'Compton', 'Van Nuys', 'Downey', 'West Hollywood', 'Beverly Hills', 'Norwalk', 'Pomona', 'El Monte', 'North Hollywood'],
  'chicago': ['Naperville', 'Aurora', 'Joliet', 'Evanston', 'Schaumburg', 'Cicero', 'Skokie', 'Elgin', 'Arlington Heights', 'Bolingbrook', 'Oak Lawn', 'Des Plaines', 'Berwyn', 'Orland Park', 'Tinley Park', 'Oak Park'],
  'atlanta': ['Alpharetta', 'Marietta', 'Roswell', 'Sandy Springs', 'Decatur', 'Smyrna', 'Dunwoody', 'Johns Creek', 'Duluth', 'Kennesaw', 'Lawrenceville', 'Norcross', 'Cumming', 'Buford', 'Tucker'],
  'phoenix': ['Scottsdale', 'Mesa', 'Chandler', 'Gilbert', 'Glendale', 'Tempe', 'Peoria', 'Surprise', 'Avondale', 'Buckeye', 'Goodyear', 'Queen Creek'],
  'london': ['Central London', 'North London', 'South London', 'East London', 'West London', 'Camden', 'Greenwich', 'Kensington', 'Islington', 'Hackney', 'Croydon', 'Richmond', 'Wimbledon', 'Ealing'],
  'sydney': ['Central Sydney', 'North Sydney', 'Parramatta', 'Bondi', 'Manly', 'Chatswood', 'Surry Hills', 'Newtown', 'Cronulla', 'Ryde', 'Blacktown', 'Penrith'],
  'melbourne': ['Melbourne CBD', 'South Yarra', 'St Kilda', 'Richmond', 'Brunswick', 'Fitzroy', 'Carlton', 'Footscray', 'Box Hill', 'Dandenong'],
  'toronto': ['Downtown Toronto', 'North York', 'Scarborough', 'Etobicoke', 'York', 'East York', 'Mississauga', 'Brampton', 'Vaughan', 'Markham'],
  'dubai': ['Downtown Dubai', 'Dubai Marina', 'Business Bay', 'Deira', 'Bur Dubai', 'Jumeirah', 'Al Barsha', 'JLT', 'Palm Jumeirah', 'Mirdif', 'Al Quoz'],
  'amsterdam': ['Centrum', 'Jordaan', 'De Pijp', 'Oud-West', 'Oud-Zuid', 'Amsterdam Zuid', 'Amsterdam Oost', 'Amsterdam Noord', 'Nieuw-West', 'Zuidoost', 'Amstelveen', 'Diemen'],
  'rotterdam': ['Centrum', 'Kralingen', 'Delfshaven', 'Feijenoord', 'Rotterdam Noord', 'Hillegersberg', 'Charlois', 'IJsselmonde', 'Capelle aan den IJssel'],
  'manchester': ['City Centre', 'Salford', 'Didsbury', 'Chorlton', 'Ancoats', 'Deansgate', 'Rusholme', 'Fallowfield', 'Altrincham', 'Stockport', 'Trafford', 'Stretford'],
  'birmingham': ['City Centre', 'Edgbaston', 'Moseley', 'Harborne', 'Solihull', 'Sutton Coldfield', 'Jewellery Quarter', 'Digbeth', 'Erdington', 'Selly Oak', 'Kings Heath'],
  'leeds': ['City Centre', 'Headingley', 'Chapel Allerton', 'Roundhay', 'Horsforth', 'Morley', 'Pudsey', 'Garforth'],
  'dublin': ['Dublin 1', 'Dublin 2', 'Dublin 4', 'Dublin 6', 'Ballsbridge', 'Ranelagh', 'Rathmines', 'Swords', 'Tallaght', 'Dun Laoghaire', 'Blanchardstown'],
  'salmiya': ['Salmiya', 'Hawally', 'Kuwait City', 'Jabriya', 'Shaab', 'Sabah Al-Salem', 'Fahaheel', 'Mangaf', 'Farwaniya', 'Mahboula'],
  'kuwait': ['Kuwait City', 'Salmiya', 'Hawally', 'Jabriya', 'Shaab', 'Sabah Al-Salem', 'Fahaheel', 'Mangaf', 'Farwaniya', 'Mahboula'],
  'doha': ['West Bay', 'The Pearl', 'Lusail', 'Al Sadd', 'Al Wakrah', 'Al Rayyan', 'Bin Mahmoud', 'Old Airport'],
  'riyadh': ['Al Olaya', 'Al Malaz', 'Al Murabba', 'Al Nakheel', 'Al Yasmin', 'Hittin', 'Al Sulimaniyah', 'Al Rawdah'],
  'singapore': ['Orchard', 'Marina Bay', 'Tanjong Pagar', 'Bugis', 'Novena', 'Tampines', 'Jurong East', 'Woodlands', 'Bedok', 'Bishan'],
  'lisbon': ['Baixa', 'Chiado', 'Alfama', 'Avenida da Liberdade', 'Parque das Nacoes', 'Belem', 'Campo de Ourique', 'Alvalade', 'Cascais'],
  'madrid': ['Salamanca', 'Chamberi', 'Centro', 'Retiro', 'Chamartin', 'Tetuan', 'Arganzuela', 'Moncloa'],
  'barcelona': ['Eixample', 'Gracia', 'Sarria-Sant Gervasi', 'Ciutat Vella', 'Poblenou', 'Les Corts', 'Sants', 'Horta']
};

const CANONICAL_COUNTRIES = {
  'us': 'US', 'usa': 'US', 'united states': 'US', 'united states of america': 'US',
  'au': 'AU', 'aus': 'AU', 'australia': 'AU',
  'ca': 'CA', 'can': 'CA', 'canada': 'CA',
  'uk': 'UK', 'gb': 'UK', 'united kingdom': 'UK', 'england': 'UK', 'scotland': 'UK', 'wales': 'UK',
  'nz': 'NZ', 'new zealand': 'NZ',
  'de': 'DE', 'germany': 'DE', 'deutschland': 'DE',
  'fr': 'FR', 'france': 'FR',
  'ae': 'AE', 'uae': 'AE', 'dubai': 'AE', 'united arab emirates': 'AE',
  'nl': 'NL', 'netherlands': 'NL', 'holland': 'NL',
  'ie': 'IE', 'ireland': 'IE',
  'kw': 'KW', 'kuwait': 'KW',
  'qa': 'QA', 'qatar': 'QA',
  'sa': 'SA', 'saudi arabia': 'SA',
  'sg': 'SG', 'singapore': 'SG',
  'es': 'ES', 'spain': 'ES',
  'pt': 'PT', 'portugal': 'PT',
  'it': 'IT', 'italy': 'IT',
  'pk': 'PK', 'pakistan': 'PK',
  'za': 'ZA', 'south africa': 'ZA'
};

const US_STATES = {
  'al': 'AL', 'ak': 'AK', 'az': 'AZ', 'ar': 'AR', 'ca': 'CA', 'co': 'CO', 'ct': 'CT', 'de': 'DE', 'fl': 'FL', 'ga': 'GA',
  'hi': 'HI', 'id': 'ID', 'il': 'IL', 'in': 'IN', 'ia': 'IA', 'ks': 'KS', 'ky': 'KY', 'la': 'LA', 'me': 'ME', 'md': 'MD',
  'ma': 'MA', 'mi': 'MI', 'mn': 'MN', 'ms': 'MS', 'mo': 'MO', 'mt': 'MT', 'ne': 'NE', 'nv': 'NV', 'nh': 'NH', 'nj': 'NJ',
  'nm': 'NM', 'ny': 'NY', 'nc': 'NC', 'nd': 'ND', 'oh': 'OH', 'ok': 'OK', 'or': 'OR', 'pa': 'PA', 'ri': 'RI', 'sc': 'SC',
  'sd': 'SD', 'tn': 'TN', 'tx': 'TX', 'ut': 'UT', 'vt': 'VT', 'va': 'VA', 'wa': 'WA', 'wv': 'WV', 'wi': 'WI', 'wy': 'WY',
  'texas': 'TX', 'california': 'CA', 'florida': 'FL', 'new york': 'NY', 'illinois': 'IL', 'washington': 'WA', 'colorado': 'CO'
};

const AU_STATES = {
  'qld': 'QLD', 'nsw': 'NSW', 'vic': 'VIC', 'wa': 'WA', 'sa': 'SA', 'tas': 'TAS', 'act': 'ACT', 'nt': 'NT',
  'queensland': 'QLD', 'new south wales': 'NSW', 'victoria': 'VIC', 'western australia': 'WA', 'south australia': 'SA', 'tasmania': 'TAS'
};

const CA_PROVINCES = {
  'on': 'ON', 'qc': 'QC', 'bc': 'BC', 'ab': 'AB', 'mb': 'MB', 'sk': 'SK', 'ns': 'NS', 'nb': 'NB', 'nl': 'NL', 'pe': 'PE',
  'ontario': 'ON', 'quebec': 'QC', 'british columbia': 'BC', 'alberta': 'AB'
};

function parseSearchLocation(searchLocation, fallbackCountry = 'US') {
  if (!searchLocation) return { city: '', state: '', country: fallbackCountry };
  const parts = searchLocation.split(',').map(s => s.trim().toLowerCase());
  const city = parts[0] || '';
  let state = '';
  let country = fallbackCountry;

  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    if (CANONICAL_COUNTRIES[p]) {
      country = CANONICAL_COUNTRIES[p];
    } else if (US_STATES[p]) {
      state = US_STATES[p];
      if (!country || country === 'US') country = 'US';
    } else if (AU_STATES[p]) {
      state = AU_STATES[p];
      country = 'AU';
    } else if (CA_PROVINCES[p]) {
      state = CA_PROVINCES[p];
      country = 'CA';
    }
  }

  return { city, state, country, raw: searchLocation };
}

function normalizeBusinessName(name) {
  if (!name) return '';
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function isLocationContradiction(place, searchLoc) {
  if (!place || !searchLoc) return false;

  const addr = place.complete_address || {};
  const rawAddr = (place.address || '').toLowerCase();

  // Extract place country
  let placeCountry = null;
  const rawCountry = (addr.country_code || addr.country || place.country_code || place.country || '').trim().toLowerCase();
  if (rawCountry && CANONICAL_COUNTRIES[rawCountry]) {
    placeCountry = CANONICAL_COUNTRIES[rawCountry];
  }
  if (!placeCountry) {
    if (/\b(usa|united states)\b/i.test(rawAddr) || /,\s*[a-z]{2}\s+\d{5}/i.test(rawAddr)) placeCountry = 'US';
    else if (/\b(australia)\b/i.test(rawAddr) || /\b(qld|nsw|vic|wa|sa|tas|act)\s+\d{4}\b/i.test(rawAddr)) placeCountry = 'AU';
    else if (/\b(canada)\b/i.test(rawAddr) || /[a-z]\d[a-z]\s*\d[a-z]\d/i.test(rawAddr)) placeCountry = 'CA';
    else if (/\b(uk|united kingdom|england|scotland|wales)\b/i.test(rawAddr)) placeCountry = 'UK';
  }

  // 1. Direct Country Contradiction (e.g. search was Brisbane, AU and place is Brisbane, CA, US)
  if (searchLoc.country && placeCountry && searchLoc.country !== placeCountry) {
    return true;
  }

  // Extract place state
  const rawState = (addr.state || '').trim().toLowerCase();
  let placeState = null;
  if (rawState) {
    if (US_STATES[rawState]) placeState = US_STATES[rawState];
    else if (AU_STATES[rawState]) placeState = AU_STATES[rawState];
    else if (CA_PROVINCES[rawState]) placeState = CA_PROVINCES[rawState];
  }

  // 2. Direct State Contradiction
  if (searchLoc.state && placeState && searchLoc.state !== placeState) {
    return true;
  }

  // 3. Direct City Contradiction (when place city is provided and search city was specific)
  const placeCity = (addr.city || '').trim().toLowerCase();
  const searchCity = (searchLoc.city || '').trim().toLowerCase();
  if (searchCity && placeCity && searchCity !== placeCity) {
    const allowedSubRegions = (METRO_SUB_REGIONS[searchCity] || []).map(r => r.toLowerCase());
    const isSubRegion = allowedSubRegions.some(sr => placeCity.includes(sr) || sr.includes(placeCity));
    const addressMentionsSearchCity = rawAddr.includes(searchCity);

    if (!isSubRegion && !addressMentionsSearchCity) {
      if (placeState && searchLoc.state && placeState !== searchLoc.state) {
        return true;
      }
      if (['sydney', 'melbourne', 'perth', 'adelaide', 'dallas', 'houston', 'chicago', 'miami', 'los angeles', 'new york'].includes(placeCity)) {
        return true;
      }
    }
  }

  return false;
}

const EXCLUDED_CATEGORY_REGEX = /airline|supplier|wholesale|manufactur|distribut|store|school|college|association/i;

const NICHE_SYNONYMS = {
  tree: ['tree', 'arborist', 'stump', 'landscap', 'lawn', 'forestry', 'hedge', 'trimming'],
  dentist: ['dent', 'orthodont', 'endodont', 'periodont', 'prosthodont', 'oral', 'smile', 'cosmetic dentistry'],
  dental: ['dent', 'orthodont', 'endodont', 'periodont', 'prosthodont', 'oral', 'smile'],
  roof: ['roof', 'gutter', 'siding'],
  plumb: ['plumb', 'drain', 'sewer', 'water heater'],
  hvac: ['hvac', 'air conditioning', 'heating', 'cooling', 'furnace'],
  clean: ['clean', 'janitor', 'maid', 'housekeep', 'pressure wash'],
  electric: ['electric', 'wiring', 'lighting'],
  landscap: ['landscap', 'lawn', 'garden', 'yard', 'tree', 'turf', 'irrigation']
};

const UNRELATED_PRIMARY_FAMILIES = /\b(restaurant|cuisine|cafe|coffee|bakery|bistro|pizzeria|bar\b|pub\b|hotel|motel|resort|staffing|employment agency|recruiting|pest control|exterminator|roofing|roofer|plumbing|plumber|hvac|auto repair|car wash|car service|real estate|realtor|surveying|surveyor|junk removal|window cleaning|handyman|moving company|shipping|courier|postal|dentist|dental|clinic|hospital|salon|barber|spa\b|gym\b|fitness|accounting|lawyer|attorney|insurance)\b/i;

function isOffNichePlace(googleCategory, searchKeyword) {
  const cat = String(googleCategory || '').trim().toLowerCase();
  const kw = String(searchKeyword || '').trim().toLowerCase();
  if (!cat || !kw) return false;

  const kwTokens = kw.split(/[^a-z0-9]+/).filter(t => t.length >= 3);
  if (kwTokens.some(t => cat.includes(t) || t.includes(cat))) return false;

  for (const [key, syns] of Object.entries(NICHE_SYNONYMS)) {
    if (kw.includes(key) && syns.some(s => cat.includes(s))) return false;
  }

  return UNRELATED_PRIMARY_FAMILIES.test(cat) && !UNRELATED_PRIMARY_FAMILIES.test(kw);
}

function extractLatLng(place) {
  let lat = null;
  let lng = null;

  if (place.latitude !== undefined && place.latitude !== null && place.latitude !== '') {
    const val = parseFloat(place.latitude);
    if (!isNaN(val)) lat = val;
  }
  if (place.longitude !== undefined && place.longitude !== null && place.longitude !== '') {
    const val = parseFloat(place.longitude);
    if (!isNaN(val)) lng = val;
  }

  if ((lat === null || lng === null) && (place.link || place.maps_link)) {
    const linkStr = place.link || place.maps_link || '';
    const match = linkStr.match(/!3d(-?\d+(?:\.\d+)?).*?!4d(-?\d+(?:\.\d+)?)/);
    if (match) {
      const parsedLat = parseFloat(match[1]);
      const parsedLng = parseFloat(match[2]);
      if (!isNaN(parsedLat) && lat === null) lat = parsedLat;
      if (!isNaN(parsedLng) && lng === null) lng = parsedLng;
    }
  }

  return { lat, lng };
}

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function extractCity(place) {
  if (place && place.complete_address && place.complete_address.city && typeof place.complete_address.city === 'string' && place.complete_address.city.trim().length > 0) {
    const c = place.complete_address.city.trim();
    if (c.length <= 45 && !/\b(floor|tower|building|office|clinic|center|centre|block|suite|shop)\b/i.test(c)) {
      return c;
    }
  }

  const addr = place?.address;
  if (addr && typeof addr === 'string') {
    // Handle hyphen-separated international addresses (e.g. UAE/Middle East/Asia: "Building - Street - District - Dubai - United Arab Emirates")
    const hyParts = addr.split(/\s+-\s+/).map(p => p.trim()).filter(Boolean);
    if (hyParts.length >= 2) {
      const lastHy = hyParts[hyParts.length - 1];
      const isCountryTail = /^(united arab emirates|uae|saudi arabia|kuwait|qatar|bahrain|oman|pakistan|india|united kingdom|uk|netherlands|spain|portugal|ireland|singapore|australia|canada|united states|usa|egypt|jordan|lebanon|turkey|germany|france|italy|japan)$/i.test(lastHy);
      const cityCandidate = isCountryTail ? hyParts[hyParts.length - 2] : hyParts[hyParts.length - 1];
      const cleaned = cityCandidate ? cityCandidate.split(',').pop().trim() : '';
      if (cleaned && cleaned.length >= 2 && cleaned.length <= 45 && !/^\d+/.test(cleaned) && !/\b(floor|tower|building|office|block|suite|shop)\b/i.test(cleaned)) {
        return cleaned;
      }
    }

    const parts = addr.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length >= 3) {
      const statePart = parts[parts.length - 2];
      if (/\b[A-Z]{2}\b/i.test(statePart) || /\d{5}/.test(statePart)) {
        const cityCandidate = parts[parts.length - 3];
        if (cityCandidate && !/^\d+/.test(cityCandidate)) {
          return cityCandidate;
        }
      }
      if (parts[1] && !/^\d+/.test(parts[1]) && parts[1].length <= 45) {
        return parts[1];
      }
    } else if (parts.length === 2) {
      if (/\b[A-Z]{2}\b/i.test(parts[1]) || /\d{5}/.test(parts[1])) {
        if (!/^\d+/.test(parts[0]) && parts[0].length <= 45) return parts[0];
      } else if (parts[1].length <= 45) {
        return parts[1];
      }
    }
  }

  return null;
}

/**
 * Returns niche-appropriate service modifiers rather than forcing roofing terms on all businesses.
 */
function getNicheSpecificModifiers(rawKeyword) {
  const kw = (rawKeyword || '').toLowerCase();
  if (kw.includes('roof')) {
    return ['Replacement', 'Repair', 'Inspections', 'Shingle', 'Flat', 'Metal'];
  }
  if (kw.includes('dent') || kw.includes('ortho')) {
    return ['Cosmetic', 'Family', 'Emergency', 'Implants', 'Care', 'Clinic'];
  }
  if (kw.includes('plumb')) {
    return ['Emergency', 'Drain Cleaning', 'Repiping', 'Repair', 'Sewer Line', 'Water Heater'];
  }
  if (kw.includes('hvac') || kw.includes('air cond') || kw.includes('heat')) {
    return ['AC Repair', 'Heating', 'Air Conditioning', 'Maintenance', 'Installation', 'Tune Up'];
  }
  if (kw.includes('pool')) {
    return ['Custom', 'Remodeling', 'Maintenance', 'Cleaning', 'Installation', 'Service'];
  }
  if (kw.includes('tree')) {
    return ['Removal', 'Trimming', 'Emergency', 'Pruning', 'Arborist', 'Stump Grinding'];
  }
  if (kw.includes('clean') || kw.includes('maid')) {
    return ['Deep Cleaning', 'Commercial', 'Residential', 'Move Out', 'Services'];
  }
  if (kw.includes('landscap') || kw.includes('lawn')) {
    return ['Maintenance', 'Design', 'Hardscaping', 'Lawn Care', 'Commercial'];
  }
  if (kw.includes('electric')) {
    return ['Emergency', 'Repair', 'Wiring', 'Panel Upgrade', 'Commercial', 'Residential'];
  }
  if (kw.includes('paint')) {
    return ['Interior', 'Exterior', 'Commercial', 'Residential', 'Cabinet'];
  }
  if (kw.includes('spa') || kw.includes('medspa') || kw.includes('skin') || kw.includes('botox')) {
    return ['Aesthetics', 'Laser', 'Facials', 'Skin Care', 'Wellness', 'Treatments'];
  }
  if (kw.includes('cafe') || kw.includes('coffee') || kw.includes('bakery')) {
    return ['Coffee Shop', 'Specialty', 'Bakery', 'Espresso', 'Brunch', 'Roastery'];
  }
  if (kw.includes('restaurant') || kw.includes('bistro') || kw.includes('dining')) {
    return ['Local', 'Bistro', 'Grill', 'Family', 'Kitchen', 'Eatery'];
  }
  if (kw.includes('salon') || kw.includes('barber') || kw.includes('hair')) {
    return ['Hair Salon', 'Beauty', 'Barbershop', 'Styling', 'Studio', 'Grooming'];
  }
  if (kw.includes('gym') || kw.includes('fitness') || kw.includes('pilates')) {
    return ['Fitness Center', 'Personal Training', 'Health Club', 'Studio', 'CrossFit', 'Wellness'];
  }
  // Universal service business modifiers
  return ['Services', 'Repair', 'Installation', 'Care', 'Solutions', 'Pros'];
}

/**
 * Generates concise, high-recall query permutations locked to a single GPS tile viewport.
 * Pairing bare keyword (strict viewport search) + city-anchored keyword returns complementary
 * local businesses inside the exact tile without drifting back to downtown.
 */
function buildTileQueries(keyword, city, countryCode = 'US', wholeCity = false) {
  const rawKw = (keyword || '').trim();
  const baseKw = cleanBaseKeyword(rawKw) || rawKw;
  let c = (city || '').trim();

  const normCountry = (countryCode === 'UK' ? 'GB' : (countryCode || 'US')).toUpperCase();
  const countryNames = {
    GB: 'UK', AU: 'Australia', CA: 'Canada', AE: 'UAE', NL: 'Netherlands',
    IE: 'Ireland', KW: 'Kuwait', QA: 'Qatar', SA: 'Saudi Arabia',
    SG: 'Singapore', ES: 'Spain', PT: 'Portugal', IT: 'Italy'
  };
  const countrySuffix = countryNames[normCountry];
  if (countrySuffix && !c.toLowerCase().includes(countrySuffix.toLowerCase()) && !c.toLowerCase().includes(normCountry.toLowerCase())) {
    c = `${c}, ${countrySuffix}`;
  }

  const queries = [rawKw, `${rawKw} in ${c}`];
  if (wholeCity) {
    const mods = getNicheSpecificModifiers(rawKw);
    const firstMod = mods[0];
    if (firstMod && !/^services$/i.test(firstMod) && !rawKw.toLowerCase().includes(firstMod.toLowerCase())) {
      queries.push(`${firstMod} ${baseKw}`);
    } else {
      queries.push(`Best ${baseKw}`);
    }
    const secondMod = mods[1];
    if (secondMod && !/^services$/i.test(secondMod) && !rawKw.toLowerCase().includes(secondMod.toLowerCase())) {
      queries.push(`${baseKw} ${secondMod}`);
    }
    if (baseKw && baseKw.toLowerCase() !== rawKw.toLowerCase()) {
      queries.push(baseKw);
    }
  }
  return Array.from(new Set(queries.map(q => q.trim()).filter(Boolean))).slice(0, wholeCity ? 4 : 3);
}

/**
 * Generates diversified search queries across niches, specialties, and sub-regions.
 * Interleaves geographic sub-regions immediately so even smaller limits (20-100)
 * achieve wide geographic dispersion across metro boroughs and neighborhoods.
 */
let _metroCache = null;
function loadMetroAreas() {
  if (_metroCache) return _metroCache;
  try {
    _metroCache = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'metro-areas.json'), 'utf8'));
  } catch (e) { _metroCache = {}; }
  return _metroCache;
}

function generateSearchQueries(keyword, city, limit = 100, countryCode = 'US', wholeCity = false) {
  const rawKw = (keyword || '').trim();
  let c = (city || '').trim();
  const baseKw = cleanBaseKeyword(rawKw);

  // International location anchoring: if country is provided and not already in city string
  const normCountry = (countryCode === 'UK' ? 'GB' : (countryCode || 'US')).toUpperCase();
  const countryNames = {
    GB: 'UK',
    AU: 'Australia',
    CA: 'Canada',
    AE: 'UAE',
    NL: 'Netherlands',
    IE: 'Ireland',
    KW: 'Kuwait',
    QA: 'Qatar',
    SA: 'Saudi Arabia',
    SG: 'Singapore',
    ES: 'Spain',
    PT: 'Portugal',
    IT: 'Italy'
  };
  const countrySuffix = countryNames[normCountry];
  if (countrySuffix && !c.toLowerCase().includes(countrySuffix.toLowerCase()) && !c.toLowerCase().includes(normCountry.toLowerCase())) {
    c = `${c}, ${countrySuffix}`;
  }

  const cityLower = c.toLowerCase();
  const metroKey = c.split(',')[0].trim().toLowerCase();
  const metroAreas = loadMetroAreas()[metroKey];
  if (Array.isArray(metroAreas) && metroAreas.length > 0) {
    const metroState = c.includes(',') ? c.split(',')[1].trim() : '';
    const withState = (a) => metroState ? `${a}, ${metroState}` : a;
    const mq = [`${rawKw} in ${c}`];
    for (const a of metroAreas) mq.push(`${rawKw} in ${withState(a)}`);
    for (const a of metroAreas) mq.push(`${baseKw} services in ${withState(a)}`);
    const want = wholeCity ? Math.min(30, mq.length) : Math.max(6, Math.ceil(limit / 10));
    return Array.from(new Set(mq)).slice(0, want);
  }

  // Identify sub-regions if known major metro
  let subRegions = [];
  for (const [key, regions] of Object.entries(METRO_SUB_REGIONS)) {
    if (cityLower.includes(key)) {
      subRegions = regions;
      break;
    }
  }

  // Fallback geographic sectors for any city
  const statePart = c.includes(',') ? c.split(',')[1].trim() : '';
  const geoSectors = [
    `North ${c}`, `South ${c}`, `East ${c}`, `West ${c}`,
    `Northwest ${c}`, `Southwest ${c}`, `Northeast ${c}`, `Southeast ${c}`,
    `Downtown ${c}`, `Central ${c}`, `Uptown ${c}`, `Midtown ${c}`
  ];

  const cityBase = c.split(',')[0].trim().toLowerCase();
  const targetAreas = subRegions.length > 0
    ? subRegions.map(r => {
        const rLower = r.toLowerCase();
        if (rLower === cityBase) return c;
        if (rLower.includes(cityBase)) return statePart ? `${r}, ${statePart}` : r;
        // Keep the parent city in district queries (e.g. "Jordaan, Amsterdam, Netherlands")
        // so generic district names like "Centrum" or "City Centre" never drift across the country.
        return `${r}, ${c}`;
      })
    : geoSectors;

  const nicheModifiers = getNicheSpecificModifiers(rawKw);
  const isTradeContractor = /roof|plumb|hvac|electric|paint|construct|contract|remodel|flooring|concrete|masonry|landscap|tree|insulat/i.test(rawKw);

  const pool = [];

  // 1. Primary core city anchors
  pool.push(`${rawKw} in ${c}`);
  if (baseKw !== rawKw && baseKw.length >= 3 && !/^(tree|lawn|pool|maid|pest|glass|lock|roof|water)$/i.test(baseKw)) {
    pool.push(`${baseKw} in ${c}`);
  }
  if (isTradeContractor) {
    pool.push(`${baseKw} Contractors in ${c}`);
  } else {
    pool.push(`Best ${baseKw} in ${c}`);
  }
  pool.push(`${baseKw} Services in ${c}`);

  // 2. Pass 1: Cover EVERY unique sub-region / geographic sector before repeating modifiers
  for (const area of targetAreas) {
    pool.push(`${rawKw} in ${area}`);
  }

  // Pass 2: Add high-intent modifiers across areas only after all areas are covered
  for (const area of targetAreas) {
    if (isTradeContractor) {
      pool.push(`${baseKw} Contractors in ${area}`);
    } else {
      pool.push(`Best ${baseKw} in ${area}`);
    }
  }

  // 3. Interleave Universal & Niche-Specific Modifiers across Sub-Regions
  const mainMod = nicheModifiers[0] || 'Services';
  const secMod = nicheModifiers[1] || 'Repair';
  for (const area of targetAreas) {
    pool.push(`${mainMod} ${baseKw} in ${area}`);
    pool.push(`${baseKw} ${secMod} in ${area}`);
  }

  // 4. Core City Specialties
  pool.push(`Commercial ${baseKw} in ${c}`);
  pool.push(`Residential ${baseKw} in ${c}`);
  pool.push(`Emergency ${baseKw} in ${c}`);
  pool.push(`Top Rated ${baseKw} in ${c}`);
  pool.push(`Best ${baseKw} in ${c}`);
  pool.push(`Local ${baseKw} in ${c}`);

  // 5. Deeper Expansion for Large Runs (limit > 100, 500, 1000+)
  if (limit > 100) {
    for (const area of targetAreas) {
      pool.push(`Commercial ${baseKw} in ${area}`);
      pool.push(`Residential ${baseKw} in ${area}`);
      pool.push(`Best ${baseKw} in ${area}`);
      pool.push(`Local ${baseKw} in ${area}`);
    }
  }

  if (limit > 500) {
    for (const area of targetAreas) {
      pool.push(`Emergency ${baseKw} in ${area}`);
      pool.push(`Top Rated ${baseKw} in ${area}`);
      for (const mod of nicheModifiers.slice(2)) {
        pool.push(`${baseKw} ${mod} in ${area}`);
      }
    }
  }

  if (limit > 1000) {
    for (const area of targetAreas) {
      pool.push(`Affordable ${baseKw} in ${area}`);
      pool.push(`Licensed ${baseKw} in ${area}`);
      pool.push(`24 Hour ${baseKw} in ${area}`);
      pool.push(`${baseKw} Companies in ${area}`);
      pool.push(`${baseKw} Specialists in ${area}`);
    }
  }

  // Eliminate any duplicate query strings while preserving interleaved order
  const deduped = Array.from(new Set(pool));

  // Whole-city mode sweeps up to 30 distinct district/sector queries; custom limit scales ~8-10 places per query
  const neededQueries = wholeCity
    ? Math.min(deduped.length, 30)
    : Math.max(3, Math.min(deduped.length, Math.ceil(limit / 8)));
  return deduped.slice(0, neededQueries);
}

class MapsScraperService {
  getBinaryPath() {
    return BINARY_PATH;
  }
  generateSearchQueries(keyword, city, limit = 100, countryCode = 'US', wholeCity = false) {
    return generateSearchQueries(keyword, city, limit, countryCode, wholeCity);
  }
  async resolveCityBoundary(city) {
    return resolveCityBoundary(city);
  }
  buildCityGpsGrid(cityGeo, wholeCity = false, limit = 100) {
    return buildCityGpsGrid(cityGeo, wholeCity, limit);
  }
  async getCityCoverage(keyword, city, countryIn = null) {
    return getCityCoverage(keyword, city, countryIn);
  }
  recordCompletedTile(keywordKey, cityKey, tile, leadsFound = 0) {
    return recordCompletedTile(keywordKey, cityKey, tile, leadsFound);
  }
  normalizeCoverageKeys(keyword, city, countryCode = null) {
    return normalizeCoverageKeys(keyword, city, countryCode);
  }
  isOutsideCityBounds(lat, lng, cityGeo) {
    return isOutsideCityBounds(lat, lng, cityGeo);
  }
  /**
   * Multi-Scraper Lead Extractor:
   * Combines high-speed native Go Google Maps engine with clean directory fallback,
   * deduplicates by composite business identity, and merges authentic records.
   */
  async searchMapsLeads(keywordIn, cityIn, limit = 100, jobId = null, countryIn = null, options = {}) {
    const keyword = (keywordIn || '').trim();
    const city = (cityIn || '').trim();
    if (!keyword || !city) {
      throw new Error('Both keyword (niche) and city are required');
    }

    const resume = Boolean(options?.resume);
    const wholeCity = Boolean(options?.wholeCity) || resume;
    const deferComplete = Boolean(options?.deferComplete);
    const campaignId = options?.campaignId ?? null;
    const fastMode = options?.fastMode;
    const extractEmails = options?.extractEmails;
    const effectiveLimit = wholeCity
      ? 100000
      : Math.max(1, Math.min(10000, parseInt(limit, 10) || 100));

    // Resolve exact worldwide city GPS bounding box & ISO country code via OpenStreetMap Nominatim (free)
    const cityGeo = await resolveCityBoundary(city);
    const parsedLoc = parseSearchLocation(city, cityGeo?.countryCode || countryIn || 'US');
    const resolvedCountryRaw = (parsedLoc.country && parsedLoc.country !== 'US' ? parsedLoc.country : null) || cityGeo?.countryCode || countryIn || parsedLoc.country || 'US';
    const targetCountry = (resolvedCountryRaw === 'UK' ? 'GB' : resolvedCountryRaw).toUpperCase();

    const activeJobId = jobId || `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    telemetryService.initJob(activeJobId, {
      keyword,
      city,
      limit: effectiveLimit,
      country: targetCountry,
      wholeCity,
      resume,
      campaignId
    });

    const searchQuery = `${keyword} in ${city}`.trim();
    const allHarvestedLeads = [];
    const startedAt = new Date().toISOString();
    const startTime = Date.now();
    let skippedClosed = 0;
    let skippedWrongLocation = 0;
    let skippedCategory = 0;

    try {
      let resumeTilesOverride = null;
      if (resume && cityGeo) {
        const preCoverage = await getCityCoverage(keyword, city, targetCountry);
        const remaining = (preCoverage.tiles || []).filter(t => t.status === 'remaining');
        if (remaining.length === 0 && (preCoverage.totalTiles || 0) > 0) {
          if (!deferComplete) {
            telemetryService.updateStatus(activeJobId, 'completed', {
              percent: 100,
              found: 0,
              inserted: 0,
              upgraded: 0
            });
          }
          return {
            success: true,
            jobId: activeJobId,
            query: searchQuery,
            alreadyFullyCovered: true,
            resumed: true,
            coverage: preCoverage,
            found: 0,
            inserted: 0,
            upgraded: 0,
            skipped_closed: 0,
            skipped_wrong_city: 0,
            skipped_category: 0,
            with_website_count: 0,
            no_website_count: 0,
            qualified_count: 0,
            new_qualified_count: 0,
            leads: []
          };
        }
        resumeTilesOverride = remaining;
      }

      // Primary Tool: High-Speed Native Go Google Maps Scraper (Multi-goroutine browser engine)
      if (this.isBinaryAvailable()) {
        try {
          const binLeads = await this.scrapeWithNativeBinary(
            keyword,
            city,
            effectiveLimit,
            activeJobId,
            targetCountry,
            wholeCity,
            cityGeo,
            { resume, tilesOverride: resumeTilesOverride, campaignId, fastMode, extractEmails }
          );
          if (Array.isArray(binLeads)) {
            allHarvestedLeads.push(...binLeads);
            if (binLeads.skippedClosed) skippedClosed += binLeads.skippedClosed;
            if (binLeads.skippedWrongLocation) skippedWrongLocation += binLeads.skippedWrongLocation;
            if (binLeads.skippedCategory) skippedCategory += binLeads.skippedCategory;
          }
        } catch (binErr) {
          console.warn(`[MapsScraperService] Native binary run warning: ${binErr.message}`);
          if (allHarvestedLeads.length === 0) throw binErr;
        }
      } else {
        console.warn('[MapsScraperService] Google Maps scraper binary is not installed on the system.');
      }

      telemetryService.updateStatus(activeJobId, 'deduplicating', { percent: 99 });

      // Intra-batch Deduplication: Dedupe by composite key BEFORE reporting and inserting
      const dedupedLeads = [];
      const seenKeys = new Set();

      for (const lead of allHarvestedLeads) {
        const nameNorm = (lead.business_name || '').toLowerCase().trim();
        const phoneNorm = (lead.phone || '').replace(/\D/g, '');
        const linkNorm = (lead.maps_link || '').split('?')[0].toLowerCase();

        const key = lead.place_id ? `pid:${lead.place_id}` : phoneNorm.length >= 7
          ? `${nameNorm}|phone:${phoneNorm.slice(-10)}`
          : (linkNorm ? `${nameNorm}|link:${linkNorm}` : `${nameNorm}|city:${(lead.city || '').toLowerCase()}`);

        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        dedupedLeads.push(lead);
      }

      // Calculate runs metrics for leads of THAT run only:
      let withWebsiteCount = 0;
      let noWebsiteCount = 0;
      let qualifiedCount = 0;

      for (const lead of dedupedLeads) {
        const isNoWeb = lead.has_no_website === 1 || lead.website_status === 'no_website' || lead.website_status === 'social_only' || !lead.website;
        if (isNoWeb) {
          noWebsiteCount++;
          const r = parseFloat(lead.rating) || 0;
          const rev = parseInt(lead.reviews_count, 10) || 0;
          if (r >= 4.0 && rev >= 15) {
            qualifiedCount++;
          }
        } else {
          withWebsiteCount++;
        }
      }

      // Insert deduplicated leads into SQLite database with Smart Deduplication & Authenticity Merge
      const batchResult = Lead.insertBatch(dedupedLeads);

      // Record execution in runs table
      const durationSec = Math.round(((Date.now() - startTime) / 1000) * 10) / 10;
      try {
        db.prepare(`
          INSERT INTO runs (
            keyword, location, requested_limit, found, inserted,
            skipped_closed, skipped_wrong_city, skipped_category,
            with_website_count, no_website_count, qualified_count,
            started_at, duration_sec
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          keyword,
          city,
          limit,
          dedupedLeads.length,
          batchResult.count,
          skippedClosed,
          skippedWrongLocation,
          skippedCategory,
          withWebsiteCount,
          noWebsiteCount,
          qualifiedCount,
          startedAt,
          durationSec
        );
      } catch (runLogErr) {
        console.warn(`[MapsScraperService] Failed to record run in database: ${runLogErr.message}`);
      }

      let newQualifiedCount = 0;
      try {
        newQualifiedCount = (batchResult.leads || []).filter(l => l.has_no_website === 1 && (parseFloat(l.rating) || 0) >= 4.0 && (parseInt(l.reviews_count, 10) || 0) >= 15).length;
        db.prepare('UPDATE runs SET new_qualified_count = ? WHERE id = (SELECT MAX(id) FROM runs)').run(newQualifiedCount);
      } catch (e) {}

      if (deferComplete) {
        telemetryService.updateStatus(activeJobId, 'saving', {
          percent: 99,
          currentSubRegion: 'Saving leads to campaign...',
          found: dedupedLeads.length,
          inserted: batchResult.count,
          upgraded: batchResult.upgraded || 0
        });
      } else {
        telemetryService.updateStatus(activeJobId, 'completed', {
          percent: 100,
          found: dedupedLeads.length,
          inserted: batchResult.count,
          upgraded: batchResult.upgraded || 0
        });
        // Trigger Linux Desktop Notification only after telemetry reaches completed (100%)
        try {
          notificationService.sendScrapeComplete({
            engine: 'Google Maps Radar',
            keyword,
            location: city,
            found: dedupedLeads.length,
            inserted: batchResult.count,
            upgraded: batchResult.upgraded || 0
          });
        } catch (notifErr) {
          console.warn(`[MapsScraperService] Notification: ${notifErr.message}`);
        }
      }

      const postCoverage = cityGeo ? await getCityCoverage(keyword, city, targetCountry) : null;

      return {
        success: true,
        jobId: activeJobId,
        query: searchQuery,
        resumed: resume,
        coverage: postCoverage,
        found: dedupedLeads.length,
        inserted: batchResult.count,
        upgraded: batchResult.upgraded || 0,
        skipped_closed: skippedClosed,
        skipped_wrong_city: skippedWrongLocation,
        skipped_category: skippedCategory,
        with_website_count: withWebsiteCount,
        no_website_count: noWebsiteCount,
        qualified_count: qualifiedCount,
        new_qualified_count: newQualifiedCount,
        leads: batchResult.leads
      };
    } catch (err) {
      telemetryService.updateStatus(activeJobId, 'error', { error: err.message });
      throw err;
    }
  }

  /**
   * Executes local gosom/google_maps_scraper binary with spawn (no shell interpolation),
   * proper timeout process termination, and memory-efficient readline streaming.
   */
  async scrapeWithNativeBinary(keyword, city, limit = 100, jobId = null, countryCode = 'US', wholeCity = false, cityGeo = null, runOptions = {}) {
    const tempId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const jobTempDir = path.join(os.tmpdir(), `quarry-scan-${tempId}`);
    const tempQueryFile = path.join('/tmp', `maps_query_${tempId}.txt`);
    const tempResultsFile = path.join('/tmp', `maps_out_${tempId}.json`);
    activeMapsScans++;
    const leads = [];
    const seenNames = new Set();
    let skippedWrongLocationCount = 0;
    let skippedClosedCount = 0;
    let skippedChainsCount = 0;
    let skippedCategoryCount = 0;

    const tempFilesToClean = [];

    if (jobId) {
      telemetryService.startWatching(jobId, tempResultsFile);
    }

    try {
      const resolvedGeo = cityGeo || await resolveCityBoundary(city);
      const isResume = Boolean(runOptions?.resume);
      const useFastMode = runOptions?.fastMode !== false;
      const tilesOverride = Array.isArray(runOptions?.tilesOverride) ? runOptions.tilesOverride : null;
      const gridTiles = tilesOverride && tilesOverride.length > 0
        ? tilesOverride
        : (resolvedGeo ? buildCityGpsGrid(resolvedGeo, wholeCity, limit) : []);
      const { keywordKey, cityKey } = normalizeCoverageKeys(keyword, city, resolvedGeo?.countryCode || countryCode);
      const targetRawPlaces = wholeCity ? Number.MAX_SAFE_INTEGER : Math.ceil(limit * 1.25);

      // Infer country and timezone once from resolved GPS / explicit countryCode (never override 'US' with name guess)
      const tzInfo = timezoneService.detectTimezone({ city, address: city });
      const inferredCountry = String(resolvedGeo?.countryCode || countryCode || tzInfo.country || 'US').toUpperCase();
      const inferredTimezone = tzInfo.timezone || (inferredCountry === 'GB' || inferredCountry === 'UK' ? 'Europe/London' : inferredCountry === 'AU' ? 'Australia/Sydney' : inferredCountry === 'AE' ? 'Asia/Dubai' : 'America/Chicago');
      const searchLoc = parseSearchLocation(city, inferredCountry);

      const formatOpenHours = (rawHours) => {
        if (!rawHours) return null;
        if (typeof rawHours === 'string') return rawHours.trim() || null;
        if (typeof rawHours !== 'object') return null;
        const dayOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
        const shortMap = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' };
        const entries = [];
        for (const d of dayOrder) {
          const val = rawHours[d] || rawHours[d.toLowerCase()] || rawHours[shortMap[d]];
          if (!val) continue;
          const text = Array.isArray(val) ? val.join(', ').trim() : String(val).trim();
          if (!text || /^closed$/i.test(text)) continue;
          entries.push({ day: shortMap[d], text: text.replace(/\u202f|\u00a0/g, ' ').replace(/[\u2013\u2014]/g, '-') });
        }
        if (entries.length === 0) return null;
        const groups = [];
        for (const item of entries) {
          const prev = groups[groups.length - 1];
          if (prev && prev.text === item.text) {
            prev.end = item.day;
          } else {
            groups.push({ start: item.day, end: item.day, text: item.text });
          }
        }
        return groups
          .slice(0, 3)
          .map(g => (g.start === g.end ? `${g.start} ${g.text}` : `${g.start}-${g.end} ${g.text}`))
          .join(' · ');
      };

      const buildLeadFromPlace = (place, currentRank) => {
        const title = (place.title || '').trim();
        const rawWeb = (place.web_site || '').trim();
        const isSocialOrNone = !rawWeb || isSocialOrAggregator(rawWeb, inferredCountry);
        const socialUrls = extractSocialUrls(rawWeb);
        const rawRating = place.review_rating ? parseFloat(place.review_rating) : null;
        const rating = (!isNaN(rawRating) && rawRating > 0) ? rawRating : null;
        const rawReviews = place.review_count ? parseInt(place.review_count, 10) : null;
        const reviewsCount = (!isNaN(rawReviews) && rawReviews >= 0) ? rawReviews : 0;
        const realCategory = place.category || (Array.isArray(place.categories) && place.categories[0]) || null;
        const businessStatus = (place.status || place.business_status || '').trim();
        const rawPhone = (place.phone || '').trim();
        const placeCity = extractCity(place);
        const placeTz = timezoneService.detectTimezone({
          phone: rawPhone,
          city: placeCity,
          address: place.address || ''
        });
        const placeAddrCountry = String(place.complete_address?.country_code || '').trim().toUpperCase();
        const leadCountry = placeAddrCountry && placeAddrCountry.length === 2
          ? (placeAddrCountry === 'GB' ? 'UK' : placeAddrCountry)
          : (!placeTz.isDefault && placeTz.country && placeTz.country !== 'US' ? placeTz.country : inferredCountry);
        const leadTimezone = !placeTz.isDefault ? placeTz.timezone : inferredTimezone;
        const e164 = rawPhone ? phoneService.normalizeNumber(rawPhone, leadCountry) : null;
        const inLocalPack = currentRank <= 3 ? 1 : 0;
        const isUnclaimed = (place.is_claimed === false || place.claimed === false || (isSocialOrNone && reviewsCount < 10)) ? 1 : 0;
        const rawReviewsArr = Array.isArray(place.user_reviews)
          ? place.user_reviews
          : (Array.isArray(place.user_reviews_extended) ? place.user_reviews_extended : []);
        const parsedReviews = rawReviewsArr
          .map(r => ({
            author: String(r?.Name || r?.name || r?.author || 'Google Reviewer').trim(),
            rating: Number(r?.Rating || r?.rating) || 5,
            text: String(r?.Description || r?.description || r?.text || r?.comment || '').trim(),
            when: String(r?.When || r?.when || r?.date || '').trim()
          }))
          .filter(r => r.text.length > 0)
          .slice(0, 5);
        // Preserve already-scraped free Maps signals (booking links, all categories, thumbnail, description, emails)
        const bookingLinks = []
          .concat(Array.isArray(place.reservations) ? place.reservations : [])
          .concat(Array.isArray(place.order_online) ? place.order_online : [])
          .map(x => (typeof x === 'string' ? x : (x?.link || x?.url || '')))
          .filter(Boolean);
        const allCategories = Array.isArray(place.categories) ? place.categories.filter(Boolean) : [];
        const mapsEmails = Array.isArray(place.emails)
          ? place.emails.map(e => String(e || '').trim().toLowerCase()).filter(e => e.includes('@'))
          : [];
        const mapsMeta = {
          categories: allCategories.length > 0 ? allCategories : undefined,
          booking_links: bookingLinks.length > 0 ? bookingLinks : undefined,
          thumbnail: place.thumbnail || (Array.isArray(place.images) && place.images[0]?.image) || undefined,
          description: place.descriptions || place.description || undefined,
          price_range: place.price_range || undefined,
          maps_emails: mapsEmails.length > 0 ? mapsEmails : undefined
        };
        const hasMapsMeta = Object.values(mapsMeta).some(Boolean);
        return {
          business_name: title,
          website: rawWeb || null,
          email: mapsEmails[0] || null,
          maps_link: place.link || null,
          hours: formatOpenHours(place.open_hours || place.opening_hours || place.hours),
          latitude: place._lat,
          longitude: place._lng,
          lat: place._lat,
          lng: place._lng,
          phone: rawPhone || null,
          phone_e164: e164,
          phone_type: 'unknown',
          carrier: null,
          address: place.address || null,
          city: placeCity,
          category: formatCategoryName(keyword.trim()),
          google_category: realCategory,
          search_keyword: keyword.trim(),
          business_status: businessStatus || 'OPERATIONAL',
          place_id: place.place_id || null,
          country: leadCountry,
          timezone: leadTimezone,
          facebook_url: socialUrls.facebook_url,
          instagram_url: socialUrls.instagram_url,
          rating,
          reviews_count: reviewsCount,
          reviews_json: parsedReviews.length > 0 ? JSON.stringify(parsedReviews) : null,
          social_evidence: hasMapsMeta ? JSON.stringify({ maps_meta: mapsMeta }) : null,
          maps_rank: currentRank,
          in_local_pack: inLocalPack,
          is_unclaimed: isUnclaimed,
          source: 'maps',
          status: 'new',
          deal_value: null,
          sequence_step: 1,
          has_no_website: isSocialOrNone ? 1 : 0,
          website_status: isSocialOrNone ? (!rawWeb ? 'no_website' : 'social_only') : 'active',
          showcase_niche: isSocialOrNone ? (keyword || 'general') : null,
          tags: isOffNichePlace(realCategory, keyword) ? 'off_niche' : null
        };
      };

      // Resolve a safe target campaign once for per-tile DB checkpointing (matches searchController guard)
      let checkpointCampaignId = null;
      try {
        const Campaign = require('../models/Campaign');
        const requestedCid = runOptions?.campaignId ? Number(runOptions.campaignId) : null;
        if (requestedCid) {
          const activeCamp = Campaign.findById(requestedCid);
          const stem = (s) => {
            const w = String(s || '').trim().toLowerCase();
            return w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
          };
          const cityTok = (s) => String(s || '').split(/,|\s+-\s*|\s*-\s+/)[0].trim().toLowerCase();
          const campCity = activeCamp ? cityTok(activeCamp.location) : '';
          const campNiche = activeCamp ? stem(activeCamp.niche) : '';
          const scanCity = cityTok(city);
          const scanNiche = stem(keyword);
          if (activeCamp && (!campCity || campCity === scanCity) && (!campNiche || campNiche === scanNiche || campNiche.includes(scanNiche) || scanNiche.includes(campNiche))) {
            checkpointCampaignId = requestedCid;
          }
        }
        if (!checkpointCampaignId) {
          const matchedCamp = Campaign.findMatchingCampaign(keyword, city);
          if (matchedCamp?.id) checkpointCampaignId = Number(matchedCamp.id);
        }
      } catch (_) {}

      const checkpointTileToDb = (tileOutFilePath) => {
        if (!fs.existsSync(tileOutFilePath)) return { savedCount: 0, ok: true };
        try {
          const lines = fs.readFileSync(tileOutFilePath, 'utf8').split('\n');
          const tileLeads = [];
          const localSeen = new Set();
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            let parsed;
            try { parsed = JSON.parse(trimmed); } catch { continue; }
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const place of items) {
            if (!place || typeof place !== 'object') continue;
            const title = (place.title || '').trim();
            if (!title || title.length < 2) continue;
            const businessStatus = (place.status || place.business_status || '').trim();
            if (/permanently[_\s-]?closed/i.test(businessStatus) || place.permanently_closed === true) continue;
            const primaryCategory = place.category || (Array.isArray(place.categories) && place.categories[0]) || '';
            if (EXCLUDED_CATEGORY_REGEX.test(primaryCategory)) continue;
            if (isLocationContradiction(place, searchLoc)) continue;
            const coords = extractLatLng(place);
            place._lat = coords.lat;
            place._lng = coords.lng;
            if (resolvedGeo && place._lat !== null && place._lng !== null && isOutsideCityBounds(place._lat, place._lng, resolvedGeo)) continue;
            const normName = normalizeBusinessName(title);
            const key = place.place_id ? `pid:${place.place_id}` : `${normName}|${String(place.phone || '').replace(/\D/g, '').slice(-10)}`;
            if (localSeen.has(key)) continue;
            localSeen.add(key);
            tileLeads.push(buildLeadFromPlace(place, tileLeads.length + 1));
            }
          }
          if (tileLeads.length === 0) return { savedCount: 0, ok: true };
          const batchRes = Lead.insertBatch(tileLeads);
          if (checkpointCampaignId && Array.isArray(batchRes?.leads) && batchRes.leads.length > 0) {
            const Campaign = require('../models/Campaign');
            Campaign.assignLeads(checkpointCampaignId, batchRes.leads.map(l => l.id).filter(Boolean));
          }
          return { savedCount: batchRes?.count || 0, ok: true };
        } catch (err) {
          console.warn(`[MapsScraperService] Tile DB checkpoint failed: ${err.message}`);
          return { savedCount: 0, ok: false };
        }
      };

      if (gridTiles.length > 1 || (isResume && gridTiles.length === 1)) {
        // Universal Worldwide Multi-Tile GPS Grid Sweep:
        // Sweeps every quadrant of ANY city on Earth concurrently and streams all lines live
        // into tempResultsFile so map pins paint across every neighborhood in real time.
        const { expandNicheKeywords } = require('../utils/local-keywords');
        const baseTileQueries = buildTileQueries(keyword, city, countryCode, wholeCity);
        const localTerms = expandNicheKeywords(keyword, inferredCountry).slice(1, 3);
        const tileQueries = Array.from(new Set([
          ...baseTileQueries,
          ...localTerms.map(t => `${t} in ${city}`)
        ]));
        const maxWorkers = hardwareGovernor.getMapsConcurrency(gridTiles.length * tileQueries.length);
        const tileConcurrency = maxWorkers >= 9 ? 3 : (maxWorkers >= 4 ? 2 : 1);
        const perTileWorkers = Math.max(1, Math.min(tileQueries.length, Math.floor(maxWorkers / tileConcurrency)));
        const tileDepth = parseInt(process.env.MAPS_DEPTH, 10) || (wholeCity ? 10 : (limit <= 250 ? 4 : 5));
        const tileTimeoutMs = wholeCity ? 300000 : 150000;
        const EMPTY_TILE_STALL_MS = wholeCity || process.env.MAPS_EXTRA_REVIEWS === 'true' ? 150000 : 90000;
        const ACTIVE_TILE_STALL_MS = wholeCity ? 120000 : 90000;

        console.log(
          `[MapsScraperService] Worldwide Multi-Tile GPS Grid (${isResume ? 'RESUME' : 'FULL'}) active for "${city}": ` +
          `${gridTiles.length} tile(s) (${tileConcurrency} concurrent x ${perTileWorkers} workers, depth=${tileDepth}), ` +
          `center=(${resolvedGeo.lat.toFixed(4)}, ${resolvedGeo.lng.toFixed(4)}), cc=${resolvedGeo.countryCode || countryCode}`
        );

        fs.writeFileSync(tempResultsFile, '', 'utf8');

        let completedTiles = 0;
        let stopRequested = false;
        let tilesAttempted = 0;
        let tilesFailedNonZero = 0;
        let lastTileError = '';
        const activeChildren = new Set();

        const stopAllActiveTiles = (reason) => {
          if (stopRequested) return;
          stopRequested = true;
          console.log(`[MapsScraperService] Stopping multi-tile sweep (${reason}). Active tiles: ${activeChildren.size}`);
          for (const child of activeChildren) {
            killProcessTreeGracefully(child);
          }
        };

        const globalCheckInterval = setInterval(() => {
          const job = jobId ? telemetryService.getJob(jobId) : null;
          if (!job) return;
          if (job.isCancelled) {
            stopAllActiveTiles(`job ${jobId} cancelled by user`);
            return;
          }
          if (job.uniqueBusinesses >= targetRawPlaces) {
            stopAllActiveTiles(`reached target candidates (${job.uniqueBusinesses}/${targetRawPlaces})`);
          }
        }, 1000);

        const runSingleTile = (tile, idx) => new Promise((resolve) => {
          if (stopRequested) return resolve();
          const jobNow = jobId ? telemetryService.getJob(jobId) : null;
          if (jobNow && (jobNow.isCancelled || jobNow.uniqueBusinesses >= targetRawPlaces)) {
            stopRequested = true;
            return resolve();
          }

          const tileQueryFile = path.join('/tmp', `maps_query_${tempId}_t${idx}.txt`);
          const tileOutFile = path.join('/tmp', `maps_out_${tempId}_t${idx}.json`);
          tempFilesToClean.push(tileQueryFile, tileOutFile);
          fs.writeFileSync(tileQueryFile, tileQueries.join('\n') + '\n', 'utf8');

          const modeTag = isResume ? ' remaining' : '';
          const tileLabel = `${city} (${tile.label} ${Math.min(gridTiles.length, completedTiles + 1)}/${gridTiles.length}${modeTag})`;
          if (jobId) {
            telemetryService.setTileProgress(jobId, tileLabel, completedTiles, gridTiles.length);
          }

          const tileArgs = [
            '-input', tileQueryFile,
            '-results', tileOutFile,
            '-json',
            '-depth', String(tileDepth),
            '-c', String(perTileWorkers),
            '-geo', `${tile.lat},${tile.lng}`,
            '-radius', String(tile.radiusMeters),
            '-zoom', String(tile.zoom)
          ];
          if (useFastMode) {
            const { scrapeTileFast } = require('./maps-fast-http');
            tilesAttempted++;
            return scrapeTileFast({
              queries: tileQueries,
              outFile: tileOutFile,
              liveOutFile: tempResultsFile,
              tile,
              depth: tileDepth,
              rawMode: Boolean(runOptions?.rawMode),
              shouldStop: () => stopRequested || Boolean(jobId && telemetryService.getJob(jobId)?.isCancelled)
            }).then((fastRes) => {
              const abortedByUser = stopRequested || Boolean(jobId && telemetryService.getJob(jobId)?.isCancelled);
              const checkpoint = (!abortedByUser && fastRes.totalWritten > 0)
                ? checkpointTileToDb(tileOutFile)
                : { savedCount: 0, ok: true };
              if (fastRes.rateLimited) {
                tilesFailedNonZero++;
                lastTileError = 'Google rate-limited Fast HTTP scan';
                stopAllActiveTiles('rate limited in fast HTTP mode');
              } else if (!abortedByUser && checkpoint.ok) {
                recordCompletedTile(keywordKey, cityKey, tile, fastRes.totalWritten);
              }
              completedTiles++;
              if (jobId && !stopRequested) {
                telemetryService.setTileProgress(
                  jobId,
                  `${city} (${tile.label} ${completedTiles}/${gridTiles.length}${modeTag})`,
                  completedTiles,
                  gridTiles.length
                );
              }
              resolve();
            }).catch((fastErr) => {
              tilesFailedNonZero++;
              lastTileError = fastErr.message;
              completedTiles++;
              resolve();
            });
          } else {
            tileArgs.push('-browser-pool-size', String(perTileWorkers));
            if (process.env.MAPS_EXTRA_REVIEWS === 'true') {
              tileArgs.push('-extra-reviews');
            }
          }
          const wantEmails = runOptions.extractEmails !== undefined
            ? Boolean(runOptions.extractEmails)
            : (process.env.MAPS_EXTRACT_EMAILS !== 'false');
          if (wantEmails) {
            tileArgs.push('-email');
          }

          const browserAlreadyCached = hasCachedScraperBrowser();
          let child;
          try {
            child = spawn(BINARY_PATH, tileArgs, {
              detached: true,
              stdio: ['ignore', 'ignore', 'pipe'],
              env: getScraperEnv(jobTempDir)
            });
          } catch (spawnErr) {
            console.warn(`[MapsScraperService] Tile ${tile.label} spawn failed: ${spawnErr.message}`);
            completedTiles++;
            return resolve();
          }

          activeChildren.add(child);
          if (jobId) {
            telemetryService.registerProcess(jobId, child);
          }

          let tileReadOffset = 0;
          let tileLinesFound = 0;
          let lastTileActivity = Date.now();
          let stderrData = '';
          let tileSpawnErrored = false;
          let extendedForBrowserDownload = false;
          let restoredTileLabelAfterDownload = false;
          let tileExitCode = null;
          let tileStalledOrTimedOut = false;
          tilesAttempted++;

          if (child.stderr) {
            child.stderr.on('data', chunk => {
              const txt = chunk.toString();
              stderrData += txt;
              if (!browserAlreadyCached && !extendedForBrowserDownload && /downloading browsers|downloading chrome/i.test(stderrData)) {
                extendedForBrowserDownload = true;
                lastTileActivity = Date.now();
                console.log('[MapsScraperService] First-time Chromium browser download detected; pausing stall timeout until download finishes.');
                if (jobId) {
                  telemetryService.setTileProgress(
                    jobId,
                    `Downloading browser (first-time setup for ${city})...`,
                    completedTiles,
                    gridTiles.length
                  );
                }
                if (killTimer) {
                  clearTimeout(killTimer);
                  killTimer = setTimeout(() => {
                    console.warn(`[MapsScraperService] Tile ${tile.label} reached extended setup budget (420000ms); concluding.`);
                    killProcessTreeGracefully(child, 1500);
                    setTimeout(() => finishTile(true), 2000);
                  }, 420000);
                }
              }
            });
          }

          const countNewlines = (buffer) => {
            let count = 0;
            for (let i = 0; i < buffer.length; i++) {
              if (buffer[i] === 0x0a) count++;
            }
            return count;
          };

          const flushTileOutput = (finalFlush = false) => {
            if (!fs.existsSync(tileOutFile)) return;
            try {
              const stats = fs.statSync(tileOutFile);
              if (stats.size <= tileReadOffset) return;
              const toRead = stats.size - tileReadOffset;
              const fd = fs.openSync(tileOutFile, 'r');
              const buf = Buffer.alloc(toRead);
              let n = 0;
              try {
                n = fs.readSync(fd, buf, 0, toRead, tileReadOffset);
              } finally {
                fs.closeSync(fd);
              }
              if (n <= 0) return;

              if (extendedForBrowserDownload && !restoredTileLabelAfterDownload && jobId) {
                restoredTileLabelAfterDownload = true;
                telemetryService.setTileProgress(jobId, tileLabel, completedTiles, gridTiles.length);
              }

              if (finalFlush) {
                tileReadOffset += n;
                const chunk = buf.subarray(0, n);
                const endsWithNl = chunk[chunk.length - 1] === 0x0a;
                const toWrite = endsWithNl ? chunk : Buffer.concat([chunk, Buffer.from('\n')]);
                tileLinesFound += countNewlines(toWrite);
                fs.appendFileSync(tempResultsFile, toWrite);
                lastTileActivity = Date.now();
                return;
              }

              const lastNl = buf.lastIndexOf(0x0a, n - 1);
              if (lastNl === -1) return;
              const completeChunk = buf.subarray(0, lastNl + 1);
              tileReadOffset += (lastNl + 1);
              tileLinesFound += countNewlines(completeChunk);
              fs.appendFileSync(tempResultsFile, completeChunk);
              lastTileActivity = Date.now();
            } catch {}
          };

          let settled = false;
          let pollTimer = null;
          let killTimer = null;

          const finishTile = (completedNaturally = true) => {
            if (settled) return;
            settled = true;
            if (pollTimer) clearInterval(pollTimer);
            if (killTimer) clearTimeout(killTimer);
            flushTileOutput(true);
            activeChildren.delete(child);
            if (jobId) {
              telemetryService.unregisterProcess(jobId, child);
            }
            const jobSnap = jobId ? telemetryService.getJob(jobId) : null;
            const abortedByUser = stopRequested || Boolean(jobSnap?.isCancelled);
            const failedBrowserSetup = tileLinesFound === 0 && (
              /could not install|failed to download|error downloading/i.test(stderrData) ||
              (!browserAlreadyCached && /downloading browsers/i.test(stderrData))
            );
            const zeroLeadFailure = tileLinesFound === 0 && (tileStalledOrTimedOut || (tileExitCode !== null && tileExitCode !== 0));
            const checkpoint = (!abortedByUser && tileLinesFound > 0)
              ? checkpointTileToDb(tileOutFile)
              : { savedCount: 0, ok: true };
            // Persist tile completion only when the tile succeeded AND its leads checkpointed to SQLite
            if (completedNaturally && !abortedByUser && !tileSpawnErrored && !failedBrowserSetup && !zeroLeadFailure && checkpoint.ok) {
              recordCompletedTile(keywordKey, cityKey, tile, tileLinesFound);
            }
            completedTiles++;
            if (jobId && !stopRequested) {
              telemetryService.setTileProgress(
                jobId,
                `${city} (${tile.label} ${completedTiles}/${gridTiles.length}${modeTag})`,
                completedTiles,
                gridTiles.length
              );
            }
            resolve();
          };

          pollTimer = setInterval(() => {
            flushTileOutput(false);
            const idleMs = Date.now() - lastTileActivity;
            if (stopRequested) {
              killProcessTreeGracefully(child);
              return;
            }
            if (tileReadOffset === 0 && !extendedForBrowserDownload && idleMs >= EMPTY_TILE_STALL_MS) {
              console.log(`[MapsScraperService] Tile ${tile.label} yielded 0 places after ${EMPTY_TILE_STALL_MS / 1000}s; moving on.`);
              tileStalledOrTimedOut = true;
              killProcessTreeGracefully(child);
            } else if (tileReadOffset === 0 && extendedForBrowserDownload && idleMs >= 420000) {
              console.log(`[MapsScraperService] Tile ${tile.label} browser download exceeded 420s; moving on.`);
              tileStalledOrTimedOut = true;
              killProcessTreeGracefully(child);
            } else if (tileReadOffset > 0 && idleMs >= ACTIVE_TILE_STALL_MS) {
              console.log(`[MapsScraperService] Tile ${tile.label} stalled for ${ACTIVE_TILE_STALL_MS / 1000}s; concluding tile.`);
              tileStalledOrTimedOut = true;
              killProcessTreeGracefully(child);
            }
          }, 800);

          killTimer = setTimeout(() => {
            console.warn(`[MapsScraperService] Tile ${tile.label} reached time budget (${tileTimeoutMs}ms); concluding tile with ${tileLinesFound} places.`);
            tileStalledOrTimedOut = true;
            killProcessTreeGracefully(child, 1500);
            setTimeout(() => finishTile(true), 2000);
          }, tileTimeoutMs);

          child.on('error', err => {
            console.warn(`[MapsScraperService] Tile ${tile.label} error: ${err.message}`);
            tileSpawnErrored = true;
            finishTile(false);
          });

          child.on('close', (code, signal) => {
            tileExitCode = code;
            if (code !== 0 && code !== null && !stopRequested) {
              console.warn(`[MapsScraperService] Tile ${tile.label} closed with code ${code} / signal ${signal}. Stderr: ${stderrData.slice(-200)}`);
              if (!tileStalledOrTimedOut) {
                tilesFailedNonZero++;
                lastTileError = stderrData.trim().slice(-240) || `exit code ${code}`;
              }
            }
            finishTile(true);
          });
        });

        try {
          let nextIdx = 0;
          const workerRunner = async () => {
            while (!stopRequested) {
              const idx = nextIdx++;
              if (idx >= gridTiles.length) break;
              await runSingleTile(gridTiles[idx], idx);
            }
          };

          const poolCount = Math.min(tileConcurrency, gridTiles.length);
          await Promise.all(Array.from({ length: poolCount }, () => workerRunner()));
        } finally {
          clearInterval(globalCheckInterval);
        }

        const totalResultsSize = fs.existsSync(tempResultsFile) ? fs.statSync(tempResultsFile).size : 0;
        const wasCancelledNow = jobId ? Boolean(telemetryService.getJob(jobId)?.isCancelled) : false;
        if (tilesAttempted > 0 && tilesFailedNonZero === tilesAttempted && totalResultsSize === 0 && !wasCancelledNow) {
          throw new Error(`Google Maps scraper failed across all ${tilesAttempted} tile(s): ${lastTileError || 'process exited with error'}`);
        }
      } else {
        // Single-tile fast path (small scans <= 60 leads, compact towns, or offline Nominatim fallback)
        const queries = generateSearchQueries(keyword, city, limit, countryCode, wholeCity);
        fs.writeFileSync(tempQueryFile, queries.join('\n') + '\n', 'utf8');

        const depth = parseInt(process.env.MAPS_DEPTH, 10) || (wholeCity ? 10 : (limit <= 250 ? 5 : (limit <= 1000 ? 8 : 10)));
        const timeoutMs = wholeCity
          ? Math.max(360000, Math.min(900000, queries.length * 45000))
          : Math.max(240000, Math.min(600000, queries.length * 45000));

        // Dynamic hardware governor: adapts concurrency to user's CPU cores and RAM headroom
        const workerConcurrency = hardwareGovernor.getMapsConcurrency(queries.length);

        const args = [
          '-input', tempQueryFile,
          '-results', tempResultsFile,
          '-json',
          '-depth', String(depth),
          '-c', String(workerConcurrency)
        ];
        if (useFastMode) {
          args.push('-fast-mode');
        } else {
          args.push('-browser-pool-size', String(workerConcurrency));
        }

        // Universal GPS viewport lock: pins Google Maps onto any city in any country worldwide
        if (resolvedGeo && Number.isFinite(resolvedGeo.lat) && Number.isFinite(resolvedGeo.lng)) {
          args.push('-geo', `${resolvedGeo.lat},${resolvedGeo.lng}`);
          args.push('-radius', String(resolvedGeo.radiusMeters));
          args.push('-zoom', String(resolvedGeo.zoom));
          console.log(`[MapsScraperService] Worldwide GPS Lock active for "${city}": center=(${resolvedGeo.lat.toFixed(4)}, ${resolvedGeo.lng.toFixed(4)}), radius=${resolvedGeo.radiusKm}km, zoom=${resolvedGeo.zoom}, cc=${resolvedGeo.countryCode || countryCode}`);
        }

        // Enable authentic Google Maps reviews extraction when enabled (used to hydrate personalized previews)
        if (!useFastMode && process.env.MAPS_EXTRA_REVIEWS === 'true') {
          args.push('-extra-reviews');
        }

        // Robust spawn execution with detached process group and SIGKILL cleanup
        let singleExitCode = null;
        let singleTimedOut = false;
        let singleStderrTail = '';
        await new Promise((resolve) => {
          let child;
          let killTimer = null;

          try {
            child = spawn(BINARY_PATH, args, {
              detached: true,
              stdio: ['ignore', 'ignore', 'pipe'],
              env: getScraperEnv(jobTempDir)
            });
          } catch (spawnErr) {
            console.warn(`[MapsScraperService] Failed to spawn scraper binary: ${spawnErr.message}`);
            return resolve();
          }

          let stderrData = '';
          if (child.stderr) {
            child.stderr.on('data', chunk => {
              stderrData += chunk.toString();
            });
          }

          let limitCheckInterval = null;
          if (jobId) {
            telemetryService.registerProcess(jobId, child);
          }

          let lastPlacesCount = 0;
          let lastProgressTime = Date.now();
          const STAGNATION_THRESHOLD_MS = 90000; // Conclude early only if no new leads found in 90 seconds (allows browser to switch queries)

          limitCheckInterval = setInterval(() => {
            const job = jobId ? telemetryService.getJob(jobId) : null;
            if (job && job.isCancelled) {
              console.log(`[MapsScraperService] Job ${jobId} cancelled by user. Terminating process.`);
              clearInterval(limitCheckInterval);
              killProcessTreeGracefully(child);
              return resolve();
            }

            // Stop early if we have harvested enough raw candidate places (>= limit * 1.25) to satisfy target after filters
            if (job && job.uniqueBusinesses >= targetRawPlaces) {
              console.log(`[MapsScraperService] Reached target candidate limit (${job.placesHarvested}/${targetRawPlaces}). Gracefully concluding harvest.`);
              clearInterval(limitCheckInterval);
              killProcessTreeGracefully(child);
              return resolve();
            }

            // Stagnation watchdog: If places were harvested and 90s pass with zero new leads,
            // conclude early instead of stalling on dead/unresponsive pages
            if (job) {
              if (job.placesHarvested > lastPlacesCount) {
                lastPlacesCount = job.placesHarvested;
                lastProgressTime = Date.now();
              } else if (job.placesHarvested > 0 && (Date.now() - lastProgressTime >= STAGNATION_THRESHOLD_MS)) {
                console.log(`[MapsScraperService] Inactivity detected: No new places for ${STAGNATION_THRESHOLD_MS / 1000}s (${job.placesHarvested} collected). Concluding harvest early.`);
                clearInterval(limitCheckInterval);
                killProcessTreeGracefully(child);
                return resolve();
              }
            }
          }, 1000);

          killTimer = setTimeout(() => {
            console.warn(`[MapsScraperService] Scraper binary exceeded timeout (${timeoutMs}ms). Terminating process...`);
            singleTimedOut = true;
            if (limitCheckInterval) clearInterval(limitCheckInterval);
            killProcessTreeGracefully(child, 2000);
            setTimeout(resolve, 2500);
          }, timeoutMs);

          child.on('error', err => {
            if (killTimer) clearTimeout(killTimer);
            if (limitCheckInterval) clearInterval(limitCheckInterval);
            if (jobId) telemetryService.unregisterProcess(jobId, child);
            console.warn(`[MapsScraperService] Scraper binary error: ${err.message}`);
            resolve();
          });

          child.on('close', (code, signal) => {
            singleExitCode = code;
            singleStderrTail = stderrData.trim().slice(-240);
            if (killTimer) clearTimeout(killTimer);
            if (limitCheckInterval) clearInterval(limitCheckInterval);
            if (jobId) telemetryService.unregisterProcess(jobId, child);
            if (code !== 0 && code !== null) {
              console.warn(`[MapsScraperService] Binary closed with code ${code} / signal ${signal}. Stderr: ${stderrData.slice(-300)}`);
            }
            resolve();
          });
        });

        const singleSize = fs.existsSync(tempResultsFile) ? fs.statSync(tempResultsFile).size : 0;
        const singleCancelled = jobId ? Boolean(telemetryService.getJob(jobId)?.isCancelled) : false;
        if (singleSize === 0 && singleExitCode !== 0 && singleExitCode !== null && !singleTimedOut && !singleCancelled) {
          throw new Error(`Google Maps scraper failed (code ${singleExitCode}): ${singleStderrTail || 'no output'}`);
        }
      }

      const candidatePlaces = [];

      // Stream JSONL results line by line with readline to prevent high memory usage
      if (fs.existsSync(tempResultsFile)) {
        const fileStream = fs.createReadStream(tempResultsFile, { encoding: 'utf8' });
        const rl = readline.createInterface({
          input: fileStream,
          crlfDelay: Infinity
        });

        for await (const line of rl) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          try {
            const parsed = JSON.parse(trimmed);
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const place of items) {
            if (!place || typeof place !== 'object') continue;
            const title = (place.title || '').trim();
            if (!title || title.length < 2) continue;

            // Step 2: Skip permanently closed businesses
            const businessStatus = (place.status || place.business_status || '').trim();
            if (/permanently[_\s-]?closed/i.test(businessStatus) || place.permanently_closed === true) {
              skippedClosedCount++;
              console.log(`[MapsScraperService] Skipping permanently closed business: "${title}"`);
              continue;
            }

            // Step 2.5: Category skip (/airline|supplier|wholesale|manufactur|distribut|store|school|college|association/i)
            // Apply EXCLUDED_CATEGORY_REGEX ONLY to the primary category (place.category, else place.categories[0]). Do NOT join all categories.
            const primaryCategory = place.category || (Array.isArray(place.categories) && place.categories[0]) || '';
            if (EXCLUDED_CATEGORY_REGEX.test(primaryCategory)) {
              skippedCategoryCount++;
              console.log(`[MapsScraperService] Skipping excluded primary category "${primaryCategory}" for "${title}"`);
              continue;
            }

            // Step 3: Location contradiction check
            if (isLocationContradiction(place, searchLoc)) {
              skippedWrongLocationCount++;
              const addr = place.complete_address || {};
              console.log(`[MapsScraperService] Skipped place "${title}" (location contradiction: search="${city}", place="${addr.city || ''}, ${addr.state || ''}, ${addr.country || ''}")`);
              continue;
            }

            // Extract lat/lng
            const coords = extractLatLng(place);
            place._lat = coords.lat;
            place._lng = coords.lng;

            candidatePlaces.push(place);
            }
          } catch (jsonErr) {}
        }
      }

      console.log(`[MapsScraperService] Total places skipped due to location contradiction: ${skippedWrongLocationCount}, excluded category: ${skippedCategoryCount}`);

      // Anchor reference center to the real geocoded city center when available,
      // falling back to median of the run's first 10 valid coordinates if offline.
      let medianLat = resolvedGeo ? resolvedGeo.lat : null;
      let medianLng = resolvedGeo ? resolvedGeo.lng : null;
      if (medianLat === null || medianLng === null) {
        const first10Coords = [];
        for (const p of candidatePlaces) {
          if (p._lat !== null && p._lng !== null) {
            first10Coords.push({ lat: p._lat, lng: p._lng });
            if (first10Coords.length === 10) break;
          }
        }
        if (first10Coords.length > 0) {
          const sortedLats = first10Coords.map(c => c.lat).sort((a, b) => a - b);
          const sortedLngs = first10Coords.map(c => c.lng).sort((a, b) => a - b);
          const mid = Math.floor(sortedLats.length / 2);
          medianLat = sortedLats.length % 2 !== 0 ? sortedLats[mid] : (sortedLats[mid - 1] + sortedLats[mid]) / 2;
          medianLng = sortedLngs.length % 2 !== 0 ? sortedLngs[mid] : (sortedLngs[mid - 1] + sortedLngs[mid]) / 2;
        }
      }

      // Step 3: Chain filter (if a business name appears in 3+ distinct cities in the result set, it's a chain)
      const businessCityMap = new Map();
      for (const p of candidatePlaces) {
        const normName = normalizeBusinessName(p.title);
        const pCity = (p.complete_address?.city || extractCity(p) || '').trim().toLowerCase();
        if (normName && pCity) {
          if (!businessCityMap.has(normName)) {
            businessCityMap.set(normName, new Set());
          }
          businessCityMap.get(normName).add(pCity);
        }
      }

      skippedChainsCount = 0;
      const chainNames = new Set();
      for (const [nameKey, cities] of businessCityMap.entries()) {
        if (cities.size >= 3) {
          chainNames.add(nameKey);
          console.log(`[MapsScraperService] Chain filter detected franchise "${nameKey}" across ${cities.size} cities: ${Array.from(cities).join(', ')}`);
        }
      }

      for (const place of candidatePlaces) {
        if (!wholeCity && leads.length >= limit) break;
        const title = (place.title || '').trim();

        // 1. Strict Worldwide City GPS Bounding-Box check (with 5km suburb buffer) + fallback 60km radius guard
        if (place._lat !== null && place._lng !== null) {
          if (resolvedGeo && isOutsideCityBounds(place._lat, place._lng, resolvedGeo)) {
            skippedWrongLocationCount++;
            const distKm = haversineDistanceKm(resolvedGeo.lat, resolvedGeo.lng, place._lat, place._lng);
            console.log(`[MapsScraperService] Skipped place "${title}" (outside "${city}" GPS boundary: ${distKm.toFixed(1)}km from center)`);
            continue;
          } else if (medianLat !== null && medianLng !== null) {
            const distKm = haversineDistanceKm(medianLat, medianLng, place._lat, place._lng);
            if (distKm > 60) {
              skippedWrongLocationCount++;
              console.log(`[MapsScraperService] Skipped place "${title}" (>60km from median: ${distKm.toFixed(1)}km)`);
              continue;
            }
          }
        }

        const normName = normalizeBusinessName(title);
        if (chainNames.has(normName)) {
          skippedChainsCount++;
          continue;
        }

        const dedupeKey = place.place_id ? `pid:${place.place_id}` : `${normName}|${String(place.phone || '').replace(/\D/g, '').slice(-10)}`;
        if (seenNames.has(dedupeKey)) continue;
        seenNames.add(dedupeKey);
        leads.push(buildLeadFromPlace(place, leads.length + 1));
      }

      console.log(`[MapsScraperService] Total places skipped by chain filter: ${skippedChainsCount}`);
    } finally {
      activeMapsScans = Math.max(0, activeMapsScans - 1);
      try { if (fs.existsSync(tempQueryFile)) fs.unlinkSync(tempQueryFile); } catch {}
      try { if (fs.existsSync(tempResultsFile)) fs.unlinkSync(tempResultsFile); } catch {}
      for (const f of tempFilesToClean) {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
      }
      // Reap any Playwright headless browsers that reparented out of the killed process group, then wipe jobTempDir
      const cleanupTimer = setTimeout(() => {
        if (activeMapsScans === 0) reapOrphanedQuarryBrowsers();
        try { fs.rmSync(jobTempDir, { recursive: true, force: true }); } catch {}
      }, 2500);
      if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
    }

    leads.skippedClosed = skippedClosedCount;
    leads.skippedWrongLocation = skippedWrongLocationCount;
    leads.skippedChains = skippedChainsCount;
    leads.skippedCategory = skippedCategoryCount;

    return leads;
  }

  isBinaryAvailable() {
    return fs.existsSync(BINARY_PATH);
  }

  reapOrphanedQuarryBrowsers(opts) {
    return reapOrphanedQuarryBrowsers(opts);
  }

  cleanupStaleScanTempDirs(maxAgeMs) {
    return cleanupStaleScanTempDirs(maxAgeMs);
  }

  parseSearchLocation(city, fallbackCountry = 'US') {
    return parseSearchLocation(city, fallbackCountry);
  }

  isLocationContradiction(place, searchLoc) {
    return isLocationContradiction(place, searchLoc);
  }

  normalizeBusinessName(name) {
    return normalizeBusinessName(name);
  }

  extractCity(place) {
    return extractCity(place);
  }

  extractLatLng(place) {
    return extractLatLng(place);
  }

  haversineDistanceKm(lat1, lon1, lat2, lon2) {
    return haversineDistanceKm(lat1, lon1, lat2, lon2);
  }

  isExcludedCategory(place) {
    const primaryCategory = (place && (place.category || (Array.isArray(place.categories) && place.categories[0]))) || '';
    return EXCLUDED_CATEGORY_REGEX.test(primaryCategory);
  }

  isOffNichePlace(googleCategory, searchKeyword) {
    return isOffNichePlace(googleCategory, searchKeyword);
  }
}

module.exports = new MapsScraperService();
