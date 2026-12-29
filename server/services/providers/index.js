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
    if (!file.endsWith('.js') || file === 'index.js' || file === 'custom-provider-service.js' || file.startsWith('_')) continue;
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

  try {
    const customProviderService = require('./custom-provider-service');
    const customRows = customProviderService.listCustomProviders({ activeOnly: true });
    const existingIds = new Set(loaded.map(p => p.id.toLowerCase()));
    for (const recipe of customRows) {
      if (existingIds.has(recipe.id.toLowerCase())) continue;
      loaded.push({
        id: recipe.id,
        name: recipe.name,
        description: recipe.description || 'Custom declarative JSON source',
        countries: Array.isArray(recipe.countries) && recipe.countries.length > 0 ? recipe.countries : ['*'],
        niches: Array.isArray(recipe.niches) && recipe.niches.length > 0 ? recipe.niches : ['*'],
        supportsSearch: true,
        supportsLookup: false,
        isCustom: true,
        search: (args) => customProviderService.runCustomProvider(recipe, args),
        lookupByBusiness: null
      });
    }
  } catch {
    // Gracefully ignore if custom_providers table is not yet initialized
  }

  cachedProviders = loaded;
  return loaded;
}

function refreshProviders() {
  return loadProviders(true);
}

function listProviders() {
  return loadProviders().map(({ id, name, description, countries, niches, supportsSearch, supportsLookup, isCustom }) => ({
    id,
    name,
    description,
    countries,
    niches,
    supportsSearch,
    supportsLookup,
    isCustom: Boolean(isCustom)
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
  refreshProviders,
  listProviders,
  getProvider,
  getProvidersForCountry
};
