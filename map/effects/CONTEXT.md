# Effects / Change-Impact Index

Open the listed cards before modifying any of these shared surfaces.

| If you change | Must also check | Why |
|---|---|---|
| `leads` columns in `server/db/database.js` | [lead.md](../objects/core/lead.md), [quarry-context.md](../objects/core/quarry-context.md) | `Lead.insertBatch`, `Lead.update`, `mapDbLead`, and `enrichBusinessDetails` must all forward the new field. |
| `Campaign.delete` or `campaign_id` | [campaign.md](../objects/core/campaign.md), [quarry-context.md](../objects/core/quarry-context.md) | `CampaignsScreen` + `ProspectsScreen` rely on `removeCampaignLeadsLocally` and `fetchQuarryLeads` to stay in sync. |
| Notion column matchers in `notion-service.js` | [notion-sync.md](../objects/previews/notion-sync.md), [quarry-showcase-api.md](../objects/previews/quarry-showcase-api.md) | `Preview Opens`, `Last Opened`, `Reviews`, and `Reviews Data` must match the exact same columns in Notion and `/api/lead`. |
| Niche `liveUrl` or `registry.json` | [template-registry.md](../objects/previews/template-registry.md), [dentist-template.md](../objects/previews/dentist-template.md) | Deployed templates must support `/[slug]` and CORS on `your-preview-site.vercel.app/api/lead`. |
| `QuarryContext.tsx` polling or `bulkSyncPreviews` | [quarry-context.md](../objects/core/quarry-context.md), [osint-enrichment.md](../processes/osint-enrichment.md), [preview-and-tracking.md](../processes/preview-and-tracking.md) | `QuarryShell`, `CampaignsScreen`, `ProspectsScreen`, and `FindDetailsScreen` all consume these states. |
| Sidebar routes or navigation in `QuarryShell.tsx` | [CONTEXT.md](../CONTEXT.md) | Never call `window.history.pushState` inside a React `setState` updater (triggers Next.js Router setState-in-render error). |
