# System Map Context

This map indexes Quarry's live architecture, boundaries, and change-impact paths. The code under `client/`, `server/`, and `templates/` remains the source of truth; this map cites it and never duplicates it.

## Universes

| Universe | Meaning | Areas in Quarry |
|---|---|---|
| `live` | Active production path; edit and cite these. | `client/app/`, `client/components/v2/`, `client/context/QuarryContext.tsx`, `server/routes/`, `server/models/` (`Lead`, `Campaign`, `Contact`, `WebsiteAudit`, `Setting`), `server/services/`, `shared/stages.js`, `templates/dentist/orvessa-dental-clinic/` |
| `leftover` | Still on disk, not the active v2 path. Do not edit unless explicitly asked. | `client/components/scanner/`, `client/components/leads/`, `client/components/modals/`, `server/models/Mockup.js`, `Outbox.js`, `RescuedReply.js`, `Template.js` |
| `ghost` | Named in config, not built locally yet. | `templates/flooring` (listed in `templates/registry.json`) |

## Name Collisions (One Home)

- Sidebar **"Preview pages"** = `TemplatesScreen.tsx` (`screen === 'templates'`) backed by `/api/templates`.
- Sidebar **"Find details"** = `FindDetailsScreen.tsx` (`screen === 'research'`) backed by `/api/osint`.
- Sidebar **"Deals"** = `PipelineScreen.tsx` (`screen === 'pipeline'`).
- **Google Reviews** (`reviews_count` / `Reviews Data`) vs **Preview Opens** (`preview_opens` / `Preview Opens`): keep regexes strictly separated so review counts never overwrite open counts.
