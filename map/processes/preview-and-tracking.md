---
type: process
status: verified
consumes: [Lead, TemplateRegistry]
produces: [NotionSync, DentistTemplate]
---

# preview-and-tracking

Matches each lead to its niche template URL, pushes lead + review data to Notion in 3x parallel chunks, and tracks real preview opens back into Quarry.

## Input → Movement → Output

Takes leads missing `preview_url` from **Campaigns** or **Prospects**. Sends 3-lead chunks to `POST /api/templates/bulk-sync-preview` while showing a non-blocking progress widget in `QuarryShell`. Prospects open `https://<niche-domain>/<business-slug>?businessId=...`, which hydrates from `your-preview-site.vercel.app/api/lead` and syncs real opens back via `syncPreviewOpens()`.

## Why this shape

Skipping already-generated leads, stripping heavy UI arrays, and running 3 concurrent Notion pushes avoids 413 body limits and keeps a 50-lead sync under ~20 seconds. Word-boundary matching (`/\breviews?\b/`) prevents `reviews_count` from overwriting `Preview Opens`.

## Steps

1. `QuarryContext.bulkSyncPreviews()` (`client/context/QuarryContext.tsx:945`) chunks ungenerated leads and posts to `POST /api/templates/bulk-sync-preview` (`server/routes/templates.js:45`).
2. `notionService.pushLead()` (`server/services/notion-service.js:486`) resolves the niche URL (`template-registry-service.js`), builds `<baseUrl>/<slug>?businessId=...`, and upserts Notion.
3. Visitor opens the template; `NotionHydrator.tsx` calls `your-preview-site.vercel.app/api/lead` once per tab session (`&track=0` thereafter), and `ProspectsScreen.tsx` auto-syncs opens on mount via `syncPreviewOpens(true)`.

## If you change this

- **Hits:** `server/services/notion-service.js`, `server/services/preview-link-service.js`, `server/routes/templates.js`, `quarry-previews/api/lead.js`, `templates/dentist/orvessa-dental-clinic/src/components/NotionHydrator.tsx`
- **Does not hit:** `server/services/osint-service.js`

## See

- Objects: [template-registry.md](../objects/previews/template-registry.md), [notion-sync.md](../objects/previews/notion-sync.md), [dentist-template.md](../objects/previews/dentist-template.md), [quarry-showcase-api.md](../objects/previews/quarry-showcase-api.md)
- Source: `server/services/notion-service.js`
