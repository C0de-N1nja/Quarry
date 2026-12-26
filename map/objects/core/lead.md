---
type: object
cluster: core
universe: live
status: verified
entity: server/models/Lead.js
---

# Lead

Represents a discovered local business with contact intel, OSINT website verification, Google reviews (`reviews_json`), Notion IDs, and preview open counts.

## Why this shape

`Lead.insertBatch()` deduplicates by `place_id`, phone, or name+city and upgrades existing rows with richer fields (including `reviews_json`) while returning real SQLite `id`s for both new and matched leads.

## Shape

- SQLite `leads` table (`server/db/database.js`) + child `contacts` and `website_audits`
- Key fields: `id, business_name, website, has_no_website, phone, email, reviews_json, campaign_id, business_id, preview_url, preview_opens, last_opened_at`

Citations: `server/models/Lead.js:390`, `server/db/database.js:70`

## Connected to

- **owned-by:** [campaign.md](campaign.md) (`campaign_id`)
- **joins:** [notion-sync.md](../previews/notion-sync.md), [quarry-context.md](quarry-context.md)

## If you change this

- **Hits:** `QuarryContext.tsx` (`mapDbLead` + `enrichBusinessDetails` must preserve new fields), `notion-service.js`, `ProspectsScreen.tsx`
- **Does not hit:** `templates/` static HTML

## See

- Source: `server/models/Lead.js`
