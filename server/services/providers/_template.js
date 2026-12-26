/**
 * Quarry Provider Template (works with reverse-api-engineer generated clients)
 *
 * 1. Generate a JS HTTP client using `reverse-api-engineer`
 * 2. Copy this file to `server/services/providers/<your-source>.js` (no leading underscore)
 * 3. Restart Quarry backend -> it is auto-discovered in Scan Map and OSINT Tier-0
 * 4. Verify with: node server/scripts/test-provider.js <your-source> "Plumber" "Austin, USA"
 */

module.exports = {
  id: 'my-directory',
  name: 'My Directory (Fast)',
  description: 'Fast JSON directory provider for any niche',
  countries: ['*'], // ['*'] for global, or ISO-2 list like ['US', 'CA', 'GB']
  niches: ['*'],    // ['*'] works for any niche

  async search({ city, niche, limit = 100 }) {
    // Call your reverse-api-engineer generated client here and map results:
    void city;
    void niche;
    void limit;
    return [
      // {
      //   business_name: 'Example Business',
      //   website: 'https://example.com',
      //   phone: '+1 512 555 0100',
      //   email: 'hello@example.com',
      //   address: '100 Main St, Austin, TX',
      //   city: 'Austin',
      //   country: 'US',
      //   latitude: 30.2672,
      //   longitude: -97.7431,
      //   rating: 4.8,
      //   reviews_count: 42,
      //   hours: 'Mo-Fr 09:00-17:00',
      //   source: 'my-directory'
      // }
    ];
  },

  async lookupByBusiness({ name, city, phone }) {
    // Optional fast Tier-0 OSINT lookup (<3s). Return null if no match.
    void name;
    void city;
    void phone;
    return null;
    // return { website: null, email: null, phone: null, bookingUrl: null, rating: null, reviewsCount: null };
  }
};
