---
type: object
cluster: previews
universe: live
status: verified
entity: server/services/template-registry-service.js
---

# TemplateRegistry

Matches leads by niche keywords to live preview URLs (`templates/registry.json`) and stores per-channel outreach message templates (`channel_templates` in SQLite).

## Why this shape

Separating niche routing (`registry.json` + local `templates/` folders) from message copy (`channel_templates`) lets each niche deploy to its own Vercel URL while keeping WhatsApp/Email/Social outreach editable in the **Preview pages** tab (`TemplatesScreen.tsx`).

## Shape

- `listNicheTemplates()`, `upsertNicheTemplate()`, `matchTemplateForLead()`, `saveChannelTemplate()`, `renderForLead()`
- `templates/registry.json` is gitignored alongside proprietary template folders.

Citations: `server/services/template-registry-service.js:55`, `server/routes/templates.js:12`

## Connected to

- **joins:** [notion-sync.md](notion-sync.md), [dentist-template.md](dentist-template.md)
- **looks-like-but-is-not:** Sidebar calls this **Preview pages** (`TemplatesScreen.tsx`)

## If you change this

- **Hits:** `server/routes/templates.js`, `server/routes/notion.js`, `server/services/notion-service.js`, `client/components/v2/TemplatesScreen.tsx`
- **Does not hit:** `server/models/Campaign.js`

## See

- Source: `server/services/template-registry-service.js`
