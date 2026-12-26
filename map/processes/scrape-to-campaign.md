---
type: process
status: verified
consumes: [keyword, location, limit, activeCampaignId]
produces: [Lead, Campaign]
---

# scrape-to-campaign

Scrapes Google Maps businesses (including up to 5 real reviews when `MAPS_EXTRA_REVIEWS=true`), deduplicates into SQLite, and attaches them to the active campaign.

## Input → Movement → Output

Takes a niche keyword, city, and limit from **Find prospects**. Runs `google_maps_scraper` with query-scaled timeouts and graceful flush, merges into SQLite via `Lead.insertBatch()`, and assigns all returned lead IDs to `activeCampaignId` if set. Outputs hydrated leads into `QuarryContext` and **Prospects**.

## Why this shape

`Lead.insertBatch()` returns real SQLite `id`s for both newly inserted and upgraded duplicate leads so downstream **Find details** and **Campaigns** never receive missing IDs. `QuarryContext.tsx` filters strictly to the searched city so zero-result scans never pull leads from unrelated cities.

## Steps

1. `QuarryContext.tsx` (`scanRegion`) posts `{ keyword, location, limit, jobId, campaignId }` to `POST /api/search/maps` (`server/controllers/searchController.js:68`).
2. `maps-scraper-service.js` spawns `google_maps_scraper`, extracts `reviews_json` (`server/services/maps-scraper-service.js:930`), and persists via `Lead.insertBatch()` (`server/models/Lead.js:390`).
3. `searchController.js` calls `Campaign.assignLeads(campaignId, ids)` (`server/controllers/searchController.js:77`).

## If you change this

- **Hits:** `server/services/maps-scraper-service.js`, `server/models/Lead.js`, `server/models/Campaign.js`, `client/context/QuarryContext.tsx`
- **Does not hit:** `templates/`, `quarry-previews/`

## See

- Objects: [campaign.md](../objects/core/campaign.md), [lead.md](../objects/core/lead.md), [quarry-context.md](../objects/core/quarry-context.md)
- Source: `server/services/maps-scraper-service.js`
