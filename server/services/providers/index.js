const fs = require('fs');
const path = require('path');

const PROVIDERS_DIR = __dirname;
let cachedProviders = null;

function loadProviders(forceReload = false) {
  if (cachedProviders && !forceReload) return cachedProviders;
  const loaded = [];
  let entries = [];
  try {
    entries = fs.readdirSync(PROVIDERS_DIR);
  } catch {
    return [];
  }

  for (const file of entries.sort()) {
    if (!file.endsWith('.js') || file === 'index.js' || file.startsWith('_')) continue;
    const fullPath = path.join(PROVIDERS_DIR, file);
    try {
      if (forceReload) delete require.cache[require.resolve(fullPath)];
      const mod = require(fullPath);
      if (!mod || typeof mod.id !== 'string' || typeof mod.name !== 'string') {
        console.warn(`[Providers] Skipping invalid provider ${file}: missing id or name`);
        continue;
      }
      const hasSearch = typeof mod.search === 'function';
      const hasLookup = typeof mod.lookupByBusiness === 'function';
      if (!hasSearch && !hasLookup) {
        console.warn(`[Providers] Skipping ${file}: must export search() or lookupByBusiness()`);
        continue;
      }
      loaded.push({
        id: mod.id.trim(),
        name: mod.name.trim(),
        description: String(mod.description || '').trim(),
        countries: Array.isArray(mod.countries) && mod.countries.length > 0
          ? mod.countries.map(c => String(c).trim().toUpperCase())
          : ['*'],
        niches: Array.isArray(mod.niches) && mod.niches.length > 0
          ? mod.niches.map(n => String(n).trim().toLowerCase())
          : ['*'],
        supportsSearch: hasSearch,
        supportsLookup: hasLookup,
        search: hasSearch ? mod.search.bind(mod) : null,
        lookupByBusiness: hasLookup ? mod.lookupByBusiness.bind(mod) : null
      });
    } catch (err) {
      console.warn(`[Providers] Failed loading ${file}: ${err.message}`);
    }
  }

  cachedProviders = loaded;
  return loaded;
}

function listProviders() {
  return loadProviders().map(({ id, name, description, countries, niches, supportsSearch, supportsLookup }) => ({
    id,
    name,
    description,
    countries,
    niches,
    supportsSearch,
    supportsLookup
  }));
}

function getProvider(id) {
  const key = String(id || '').trim().toLowerCase();
  return loadProviders().find(p => p.id.toLowerCase() === key) || null;
}

function getProvidersForCountry(iso2) {
  const code = String(iso2 || '').trim().toUpperCase();
  return loadProviders().filter(p => p.countries.includes('*') || (code && p.countries.includes(code)));
}

module.exports = {
  loadProviders,
  listProviders,
  getProvider,
  getProvidersForCountry
};
