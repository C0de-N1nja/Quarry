---
type: object
cluster: previews
universe: live
status: verified
entity: <your-showcase-repo>/api/lead.js
---

# QuarryShowcaseAPI

External Vercel serverless endpoint (`<your-showcase-repo>/api/lead.js`) live at `https://your-preview-site.vercel.app/api/lead`.

## Why this shape

Centralizes `NOTION_API_KEY` and Notion DB queries in one CORS-enabled Vercel project so every niche template deployment (`your-niche-template.vercel.app`, future niches) can hydrate leads and record opens without duplicating Notion credentials.

## Shape

- Reads `?token=` or `?businessId=`, queries Notion Leads DB, normalizes lead fields + `reviewsList` (real `Reviews Data` or 3 niche fallback reviews)
- Records `Preview Opens` + `Last Opened` with bot/prefetch filtering and a 15-second cooldown deduplication window

Citations: `<your-showcase-repo>/api/lead.js:126`, `<your-showcase-repo>/api/lead.js:211`

## Connected to

- **joins:** [notion-sync.md](notion-sync.md), [dentist-template.md](dentist-template.md)

## If you change this

- **Hits:** All deployed niche templates; deploy from `<your-showcase-repo>` on `feat/notion-dynamic-preview` (do not overwrite with older `main`)
- **Does not hit:** Quarry SQLite directly

## See

- Source: `<your-showcase-repo>/api/lead.js`
