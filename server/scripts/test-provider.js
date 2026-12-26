#!/usr/bin/env node
/**
 * 1-command smoke test for any Quarry provider (built-in or reverse-api-engineer generated).
 * Usage: node server/scripts/test-provider.js <provider-id> "<niche>" "<city>" [limit]
 */
const { listProviders, getProvider } = require('../services/providers');

async function main() {
  const [, , providerId, niche = 'Dentist', city = 'London, UK', limitArg = '5'] = process.argv;
  if (!providerId) {
    console.log('Available providers:', listProviders().map(p => `${p.id} (${p.name})`).join(', '));
    console.log('Usage: node server/scripts/test-provider.js <provider-id> "<niche>" "<city>" [limit]');
    process.exit(0);
  }

  const provider = getProvider(providerId);
  if (!provider) {
    console.error(`Provider "${providerId}" not found.`);
    process.exit(1);
  }

  const limit = Math.max(1, Math.min(50, parseInt(limitArg, 10) || 5));
  const t0 = Date.now();
  if (provider.supportsSearch) {
    const rows = await provider.search({ city, niche, limit });
    const ms = Date.now() - t0;
    const withPhone = rows.filter(r => r.phone).length;
    const withWeb = rows.filter(r => r.website).length;
    const withEmail = rows.filter(r => r.email).length;
    console.log(`[${provider.id}] ${rows.length} leads in ${ms}ms | phone:${withPhone} web:${withWeb} email:${withEmail}`);
    if (rows[0]) {
      console.log('Sample[0]:', JSON.stringify(rows[0], null, 2));
    }
  } else if (provider.supportsLookup) {
    const hit = await provider.lookupByBusiness({ name: niche, city });
    const ms = Date.now() - t0;
    console.log(`[${provider.id}] lookup in ${ms}ms:`, JSON.stringify(hit, null, 2));
  }
}

main().catch((err) => {
  console.error('Test failed:', err.message);
  process.exit(1);
});
