---
type: process
status: verified
consumes: [Lead]
produces: [Lead, Contact]
---

# osint-enrichment

Verifies official websites, crawls `/`, `/contact`, `/contact-us`, `/about` via Scrapling for emails and WhatsApp links, and inspects social bios.

## Input → Movement → Output

Takes selected `leadIds` + `businessNames` fallback from **Campaigns**, **Prospects**, or **Find details**. Runs concurrent workers with a 90s per-lead timeout (`osintController.js`) and dynamic frontend telemetry polling (`QuarryContext.tsx`). Outputs verified website status, emails (`contacts`), and social profiles back to SQLite and the UI.

## Why this shape

Direct Scrapling crawling (`crawlWebsiteForContacts`) extracts emails from the clinic's own domain without hitting DuckDuckGo/Google IP rate limits. `businessNames` fallback ensures streamed leads without numeric IDs still resolve cleanly.

## Steps

1. `POST /api/osint/batch` (`server/controllers/osintController.js:101`) or `POST /api/osint/:leadId` (`server/controllers/osintController.js:19`) resolves targets in SQLite.
2. `osintService.enrichLead()` (`server/services/osint-service.js:1221`) checks social profiles, verifies candidate sites, and runs `crawlWebsiteForContacts()` (`server/services/osint-service.js:1093`).
3. `QuarryContext.tsx` polls `/api/osint/telemetry/:jobId` with `maxAttempts = Math.max(600, leadIds.length * 30)` (`client/context/QuarryContext.tsx:1226`).

## If you change this

- **Hits:** `server/controllers/osintController.js`, `server/services/osint-service.js`, `server/services/stealth-service.js`, `client/context/QuarryContext.tsx`
- **Does not hit:** `templates/`, `quarry-previews/`

## See

- Objects: [lead.md](../objects/core/lead.md), [quarry-context.md](../objects/core/quarry-context.md)
- Source: `server/services/osint-service.js`
