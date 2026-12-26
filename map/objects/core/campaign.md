---
type: object
cluster: core
universe: live
status: verified
entity: server/models/Campaign.js
---

# Campaign

Groups scraped and pulled leads by niche, city, and outreach channel so large lead databases stay organized per batch.

## Why this shape

`leads.campaign_id` links leads to a campaign while allowing `Campaign.delete(id, { deleteLeads })` to either cascade-delete all child `contacts`, `website_audits`, and `leads`, or unlink them (`campaign_id = NULL`).

## Shape

- SQLite `campaigns` table (`id, name, niche, location, channel, status, goal_count, notes`)
- `Campaign.list()`, `Campaign.autoAssignMatching()`, `Campaign.getLeads()`, `Campaign.delete()`

Citations: `server/models/Campaign.js:1`, `server/routes/campaigns.js:1`, `client/components/v2/CampaignsScreen.tsx:1`

## Connected to

- **owns:** [lead.md](lead.md) via `leads.campaign_id`
- **joins:** [quarry-context.md](quarry-context.md) (`activeCampaignId`)

## If you change this

- **Hits:** `server/routes/campaigns.js`, `server/controllers/searchController.js` (`searchMaps` auto-tag), `client/components/v2/CampaignsScreen.tsx`, `client/components/v2/ProspectsScreen.tsx`
- **Does not hit:** `templates/`, `quarry-previews/`

## See

- Source: `server/models/Campaign.js`
