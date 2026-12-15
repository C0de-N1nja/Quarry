---
type: object
cluster: core
universe: live
status: verified
entity: client/context/QuarryContext.tsx
---

# QuarryContext

Central React state provider for v2 screens, managing `leads`, `searchResult`, `campaigns`, `activeCampaignId`, OSINT polling, and non-blocking parallel `bulkSyncPreviews`.

## Why this shape

All v2 screens read from one shared context so background tasks (OSINT batch polling, 3x parallel preview generation, `syncPreviewOpens`) keep running even when the user switches tabs.

## Shape

- `enrichBusinessDetails()` normalizes DB rows into `BusinessItem` (must explicitly carry `campaign_id`, `preview_opens`, `preview_url`).
- `bulkSyncPreviews()` skips already-ready leads, strips heavy UI arrays, and syncs in 3-lead chunks with live `previewSyncState`.

Citations: `client/context/QuarryContext.tsx:180`, `client/context/QuarryContext.tsx:945`

## Connected to

- **owns:** `previewSyncState`, `researchState`, `activeCampaignId`
- **joins:** [campaign.md](campaign.md), [lead.md](lead.md), [notion-sync.md](../previews/notion-sync.md)

## If you change this

- **Hits:** `QuarryShell.tsx`, `CampaignsScreen.tsx`, `ProspectsScreen.tsx`, `FindDetailsScreen.tsx`, `OutreachScreen.tsx`
- **Does not hit:** `server/db/database.js` directly

## See

- Source: `client/context/QuarryContext.tsx`
