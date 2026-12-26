---
type: object
cluster: previews
universe: live
status: verified
entity: server/services/notion-service.js
---

# NotionSync

Idempotently pushes leads to Notion ("Ongoing Leads & Client Campaigns"), generates deterministic `business_id` + niche slug URLs, and syncs `Preview Opens` + `Last Opened` back to SQLite.

## Why this shape

Schema-adaptive column matching (`/\breviews?\b/` excluding `preview|open`) avoids breaking if Notion column names vary slightly, while never overwriting `Preview Opens` with Google `reviews_count`.

## Shape

- `pushLead()`, `ensureTrackingColumns()`, `syncPreviewOpens()`
- `preview-link-service.js`: `buildPreviewLink(lead, { includeBusinessSlug: true })` creates `https://<niche-domain>/<business-slug>?businessId=...`

Citations: `server/services/notion-service.js:276`, `server/services/notion-service.js:486`, `server/services/notion-service.js:753`

## Connected to

- **owns:** Notion lead pages + `Preview Opens` sync
- **joins:** [lead.md](../core/lead.md), [template-registry.md](template-registry.md), [quarry-showcase-api.md](quarry-showcase-api.md)

## If you change this

- **Hits:** `server/routes/notion.js`, `server/routes/templates.js`, `quarry-previews/api/lead.js`
- **Does not hit:** `server/services/osint-service.js`

## See

- Source: `server/services/notion-service.js`
