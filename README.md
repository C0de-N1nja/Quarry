# Quarry

> **Free, open-source, plug-and-play client hunting tool.** Find local businesses anywhere in the world, check their websites, discover verified emails, send personalized sample sites, and manage every reply and follow-up from one calm dashboard.

![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)
![Next.js](https://img.shields.io/badge/Next.js-16_App_Router-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local_First-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Extension-Quarry_Companion_v2.0-10b981?style=for-the-badge)

Everything runs **100% locally on your own computer** (zero monthly SaaS fees, zero forced API keys, your leads never leave your machine unless you connect an external email or Notion service).

---

## Quick Navigation

- [For Normal Users: Plug & Play Setup (5 Minutes)](#quick-start-plug--play)
- [How to Find & Close Your First Client (Step-by-Step)](#how-to-find-and-close-your-first-client)
- [What Works With Zero API Keys](#what-works-out-of-the-box-vs-optional-upgrades)
- [Core Features Explained Simply](#core-features)
- [For Power Users: Lead Sources, Autopilot, Lighthouse & VPS](#power-user-features)
- [For AI Agents & Contributors: Repo Map & Key APIs](#for-ai-agents--contributors)
- [Troubleshooting](#troubleshooting)
- [Privacy & License](#privacy--local-first-design)

---

## Quick Start (Plug & Play)

### What You Need
- **Node.js 20+** (`22.x` recommended)
- Chrome, Brave, or Edge (optional, only if you want live WhatsApp Web syncing)

### 1. Download & Install
```bash
git clone https://github.com/C0de-N1nja/Quarry.git
cd Quarry
npm run install:all
npm run install:browser
```
- `npm run install:all` installs everything for both the dashboard and backend.
- `npm run install:browser` installs Playwright Chromium so **Google Maps** scanning works immediately.

### 2. Copy the Settings File
```bash
cp .env.example .env
```
You do **not** need to fill in any keys to start. Core lead finding, website checking, email discovery, campaigns, and CRM tracking work right out of the box.

### 3. Start Quarry
```bash
./run.sh
# or
npm run dev
```
Open your browser and go to:
- **Dashboard:** http://localhost:3000
- **Backend API:** http://localhost:5000

### 4. (Optional) Load the WhatsApp Extension
1. Open `brave://extensions` or `chrome://extensions`.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and pick the `extension/` folder inside this repo.
4. Refresh `http://localhost:3000` and `https://web.whatsapp.com`.
5. Full details: [`extension/README.md`](extension/README.md).

---

## How to Find and Close Your First Client

Quarry is built around one simple loop any beginner can follow:

1. **Search a city and business type (`Find Leads` -> `Search Map`)**
   - Type any trade (e.g., `Tree Service`, `Plumber`, `Dentist`, `Painter`, `Roofing`) and any city worldwide (e.g., `Tampa Bay, FL, USA`, `Leeds, UK`, `Dubai, UAE`).
   - Open **`Options`** to choose your source:
     - **`All enabled sources`** (fastest): searches all enabled open directories in parallel, removes duplicates, and merges the best details in seconds.
     - **`OpenStreetMap (Fast)`**, **`OSM Nominatim (Global)`**, **`Photon POI (Fast Global)`**, or any custom source you add.
     - **`Google Maps`**: slower whole-city sweep, includes star ratings and review counts.
   - Click **`Search`**.

2. **Pick the best businesses (`Find Leads` -> `All Leads`)**
   - Use the simple chips: **`All`**, **`No Website`**, **`Has Email`**.
   - Open **`Filters`** whenever you want to narrow by city, niche, tech stack, review count (automatically excludes 0-review OSM pins from "Under 20 reviews"), or rating.
   - Check the businesses you want and click **`Check websites`** to scan for missing SSL, mobile issues, tech stack, and broken/blocked sites (`Blocked by firewall` vs `Site down`).

3. **Find real contact emails (`Find Leads` -> `Find Emails`)**
   - Select your leads and click **`Find emails`**.
   - Quarry runs **Scrapling** (stealth fetcher) plus a polite **`crawlee`** fallback (`maxConcurrency: 1`, stops immediately on `403`/`429`) to check `/`, `/about`, `/team`, `/contact`, and `/privacy` for emails, obfuscated `[at]/[dot]` addresses, owner names (`JSON-LD`), phones, and socials.
   - Google Maps itself does not show emails, so always run **`Find emails`** after a Maps scan.

4. **Send simple, human first messages (`Messages`)**
   - Start with **short, plain-English, link-free first messages** (permission-first: ask if they want to see the sample site you built for their business).
   - Once a prospect replies or asks to see it, send their **personalized sample site link** in the follow-up.
   - Unrated or low-rated leads (`< 4.0` stars or `0` reviews) never receive fake `"great reviews"` or `"0 reviews"` text.
   - On **Email**, Quarry verifies deliverability before sending, blocks junk/no-reply addresses, and rotates across all active email providers.

5. **Organize & follow up (`Campaigns`, `Home`, `Results`)**
   - **`Home`**: Check replies waiting, follow-ups due today, hot preview opens, and your 7-day activity graph.
   - **`Campaigns`**: File-manager style folders (**Niche -> Country -> City -> Campaign**) with breadcrumbs. Switch layouts anytime inside **`View`** (`Folders`, `Grid`, `List`, `Tree`), change sort order (defaults to **Date Added - Oldest First**, so your newest campaign appears at the end), adjust density, and choose which stats to display.
   - **`Results`**: View **`History`** (live daily email quota bars, auto-bounces, CSV export) and **`Deals`** (track interested leads through to paid clients).

---

## What Works Out of the Box vs Optional Upgrades

| Feature | Zero API Keys Needed? | Notes |
| --- | :---: | --- |
| Google Maps Whole-City Sweep | Yes | Run `npm run install:browser` once |
| Fast Global Open Sources (OSM Overpass, Nominatim, Photon) | Yes | Built-in + combined parallel search with dedup |
| Paste-a-URL Custom Lead Sources (`Settings -> Lead Sources`) | Yes | Safe declarative JSON / JSON-LD / `__NEXT_DATA__` recipes |
| Website Health Check & Tech Stack Detection | Yes | 26 local signals + CMS, builder, framework, hosting, analytics |
| Google Lighthouse Deep Audit | Yes | Runs automatically on **`Check website`** inside a Business Profile |
| Email & Owner Finder (Scrapling + Crawlee) | Yes | Checks contact/about/team pages politely + obfuscated emails |
| Pre-Send Email Verifier (Rust engine) | Yes | Bundled at `server/tools/email-verifier/check_if_email_exists` |
| Honest Firewall / Site-Down Detection | Yes | Standard Chrome headers + `Blocked by firewall` / `Site down` badges |
| Campaigns Folder Workspace, CRM, Deals & CSV Export | Yes | Stored locally in SQLite (`server/db/hunting.db`) |
| WhatsApp Web Companion Extension v2.0 | Yes | Load `extension/` unpacked in Chrome/Brave/Edge |
| Bulk Email Sending (Resend, Mailjet, Brevo, Gmail, Zoho, Outlook, SendGrid, Custom SMTP) | Optional | Configure in `.env` or **`Settings -> Sending Email`** |
| Automatic Bounce Sync | Optional | Polls primary `RESEND_API_KEY` / `MAILJET_SMTP_*` keys in `.env` |
| 14-Day Dynamic Sample Site Previews | Optional | Connect Notion + deploy any niche template (see below) |
| Autopilot Scheduler (24/7 Follow-ups & Daily Digest) | Optional | Opt-in in **`Settings -> Autopilot`** (disabled by default) |
| Extra OSINT CLIs (Sherlock, PhoneInfoga, etc.) | Optional | Run `./setup-tools.sh` |

---

## Core Features

### Calm Navigation & First-Run Guide
- Clean sidebar: **`Home`**, **`Find Leads`** (`Search Map`, `All Leads`, `Find Emails`), **`Messages`** (`Replies`, `Follow-ups`, `New Message`), **`Results`** (`History`, `Deals`), plus **`Campaigns`**, **`Calendar`**, **`Sample Sites`**, **`Settings`**, and **`Guide me`**.
- Progressive disclosure keeps screens calm for new users: extra options live inside **`Options`**, **`Filters`**, **`View`**, and **`•••`** menus without removing any power feature.
- Brand-new installs (`0` leads) show a **3-step Welcome Card** on **`Home`**.

### Free Local Tech Stack Detection + Google Lighthouse
- Bulk audits inspect HTML, meta tags, scripts, and headers locally for CMS/builders (WordPress, Shopify, Wix, Squarespace, Webflow, Framer, etc.), page builders (Elementor, Divi, etc.), frameworks (Next.js, React, Vue, Tailwind, etc.), hosting/CDN (Cloudflare, Vercel, Netlify, etc.), analytics, ad pixels, booking tools, and agency credits.
- Clicking **`Check website`** / **`Re-check website`** on any individual **Business Profile** also runs **Google Lighthouse** (`Performance`, `Accessibility`, `SEO`, `Best Practices`, and `LCP` speed) via Quarry's local Chromium binary with guaranteed cleanup.

### Smart Reachability & Polite Crawling
- Sends standard desktop browser headers (`User-Agent`, `Accept`, `Accept-Language`) instead of bot user-agents so legitimate sites do not return false `403` errors.
- Crawls politely (`maxConcurrency: 1`, `250-500ms` pause between same-domain pages) and stops immediately on HTTP `403`, `429`, or `503`.
- Uses **smart DOM link discovery** (follows real same-host contact/about/team/impressum/legal/privacy/quote links before falling back to `/about`, `/team`, `/contact`) and **early exit** once both a clean email and an owner/founder name are found.
- Surfaces honest status badges on **`Find Emails`** and **Business Profile**:
  - **`Blocked by firewall`** (amber): site may still be live for local customers, but blocked direct access.
  - **`Site down`** (red): listed domain failed to resolve or timed out.

### Speed & Reliability Upgrades (Phase 1 & Phase 2)
- **Fast Scraping & Fetching:** Pooled Scrapling `FetcherSession` in `server/scripts/stealth_fetcher.py`, optional Google Maps `-fast-mode` (`MAPS_FAST_MODE=true`), and smart `crawlee` link discovery with early exit.
- **SQLite Performance & FTS5 Search:** WAL mode with tuned pragmas (`synchronous = NORMAL`, `temp_store = MEMORY`, `cache_size = -64000`, `mmap_size`, `busy_timeout`), 7-day persistent `mx_cache` table for DNS MX lookups, and a trigger-synced `leads_fts` FTS5 index powering `GET /api/leads/search-fast?q=...` (with automatic `LIKE` fallback).
- **Crash-Safe Job Queue:** Persistent SQLite `jobs` table and `server/services/job-queue-service.js` that automatically recovers stuck `running` jobs on server startup.
- **Virtualized Lead Lists:** `@tanstack/react-virtual` row virtualization in `BulkLeadTableView.tsx` and `BusinessListSidebar.tsx` for smooth scrolling on large lead databases.

### Email Sending, Quotas & Circuit Breaker
- Add providers in `.env` or directly in **`Settings -> Sending Email`** (Resend, Mailjet, Gmail, Brevo, Zoho, Outlook, SendGrid, or any custom SMTP).
- **Brevo HTTPS API support:** Custom accounts whose password starts with `xkeysib-` automatically send over HTTPS port `443` (works even on cloud VPS hosts that block outbound port `587`).
- **SMTP Circuit Breaker:** Automatically pauses a provider during a run after hard auth/account/quota errors or 3 consecutive failures instead of burning through your queue.
- **No-Link-Lost Guard:** Bulk Send checks how many selected leads have unique sample site links before sending.
- **Dynamic Lead Cap:** `/api/leads?limit=all` returns your full database with no artificial `10,000`-lead cap.

### Plain-English Outreach & Anti-Echo Safety
- All default channel templates (`email`, `whatsapp`, `instagram`, `facebook`, `linkedin`) use simple, non-technical language with link-free Message 1 copy and rating guards (`>= 4.0` before complimenting reviews; strips `0 reviews`).
- **WhatsApp self-echo protection:** Outbound pitches echoed back, `fromMe` messages, deleted placeholders, and AI/auto greetings are blocked from falsely marking leads as `replied`.
- **Preview-open bot filter:** Ignores known link-scanner User-Agents (`GoogleImageProxy`, `facebookexternalhit`, `Slackbot`, `WhatsApp`, `Outlook`, `curl`, etc.) and same-minute cross-lead prefetch bursts.

---

## Power User Features

### 1. Paste-a-URL Custom Lead Sources (`Settings -> Lead Sources`)
Turn any public business directory (JSON API, `JSON-LD`, or Next.js `__NEXT_DATA__`) into a live Quarry source without writing code:
1. Open **`Settings -> Lead Sources -> + Add source from URL`** (or click **`+ Add custom source...`** inside **`Find Leads -> Options -> Source`**).
2. Paste a public search URL (plus the sample keyword and city used in that URL) and click **`Analyze URL`**.
3. Preview 5 extracted sample businesses (adjust JSON path or field mapping if needed).
4. Name it, pick countries (`Global` or ISO-2 codes), and click **`Save Source`**.
5. Use the **`Enable` / `Disable`** toggle anytime, run **`Test`**, or **`Export JSON` / `Import JSON`** to share recipes with the community.

- **Supported placeholders:** `{{NICHE}}`, `{{CITY}}`, `{{LIMIT}}` (URL-encoded automatically).
- **Security:** Pure declarative JSON recipes stored in SQLite (`custom_providers`), zero `eval()` / `new Function()`, strict SSRF protection blocking `localhost`, `127.0.0.1`, private LAN IPs, metadata IPs, and non-`http(s)` schemes.
- **Multi-Source Combined Search:** Select **`All enabled sources (N)`** in **`Find Leads -> Options -> Source`** to query every enabled search source in parallel with automatic deduplication and field merging.
- **Developer JS providers:** You can also drop custom Node modules into `server/services/providers/<name>.js` (copy `_template.js`). See [`docs/ADDING_PROVIDERS.md`](docs/ADDING_PROVIDERS.md).

### 2. Multiple Niche Sample-Site Templates (`templates/registry.json`)
Quarry automatically matches each lead's niche/keyword to the right deployed preview site. Copy `templates/registry.example.json` to `templates/registry.json` (gitignored so private demos stay private) and add as many niches as you want:
```json
{
  "templates": [
    {
      "niche": "dentist",
      "label": "Dentist / Dental Clinic",
      "keywords": ["dentist", "dental", "orthodont", "implant"],
      "localPath": "templates/dentist",
      "liveUrl": "https://your-dental-preview.vercel.app",
      "authMode": "auto"
    },
    {
      "niche": "tree-service",
      "label": "Tree Service / Arborist",
      "keywords": ["tree", "arborist", "stump", "pruning", "storm cleanup"],
      "localPath": "templates/tree-service",
      "liveUrl": "https://your-tree-preview.vercel.app",
      "authMode": "auto"
    }
  ]
}
```
Optionally add `NOTION_API_KEY`, `NOTION_LEADS_DB_ID`, `PREVIEW_BASE_URL`, and `PREVIEW_SIGNING_SECRET` to `.env` for 14-day expiring links and open tracking.

### 3. Opt-In Autopilot & 24/7 Cloud VPS (Tailscale Mobile Access)
- Open **`Settings -> Autopilot`** to opt in (`enabled` defaults to `false`). When enabled, Quarry runs every 15 minutes during each lead's local business hours (`9 AM - 5 PM`), handles capped email follow-ups, enriches/audits idle leads, and sends an optional daily summary digest (Email or Telegram).
- **Run 24/7 on any Ubuntu 24.04 VPS** (e.g., DigitalOcean, Azure for Students, Hetzner) and access privately from your phone via **Tailscale**:
  ```bash
  git clone https://github.com/C0de-N1nja/Quarry.git && cd Quarry
  bash scripts/setup-vps.sh
  ```
  Sets up Node 22, 4 GB swap, PM2 (`ecosystem.config.js`), Tailscale, and builds the Next.js production frontend.

### 4. Optional Free Email Setup + Extra OSINT CLIs
- **Resend (`100/day` free)** + **Mailjet (`200/day` free)** + **Brevo / Mailtrap / SMTP2GO / SendPulse** stack cleanly (`00:00 UTC` daily reset).
- Forward custom domain replies to Gmail free with **Cloudflare Email Routing**.
- Run `./setup-tools.sh` for optional local OSINT CLIs (`docs/OSINT_ARCHITECTURE.md`).

---

## For AI Agents & Contributors

### Repository Map
```text
Quarry/
├── client/                          # Next.js 16 (App Router, React 19, TypeScript)
│   ├── components/v2/               # Main screens (QuarryShell, TodayScreen, DiscoverScreen,
│   │                                # ProspectsScreen, FindDetailsScreen, OutreachScreen,
│   │                                # CampaignsScreen, SettingsScreen, BusinessProfileScreen,
│   │                                # CustomSourceModal)
│   ├── context/QuarryContext.tsx    # Global client state & batch pipelines
│   └── utils/whatsappSafeMode.ts    # Safe link-free WhatsApp draft helpers
├── server/                          # Express REST API + SQLite (better-sqlite3)
│   ├── db/database.js               # Schema, migrations, default seed templates
│   ├── controllers/                 # leadController, searchController, osintController
│   ├── models/                      # Lead, Contact, Campaign, WebsiteAudit
│   ├── routes/                      # search, leads, settings, templates, etc.
│   ├── scripts/stealth_fetcher.py   # Scrapling Python engine
│   └── services/
│       ├── providers/               # Auto-discovered providers + custom-provider-service.js
│       ├── http-reachability.js     # Shared Chrome BROWSER_HEADERS + status classifier
│       ├── crawlee-contact-service.js # Polite in-memory CheerioCrawler + smart link discovery
│       ├── job-queue-service.js     # Crash-safe SQLite jobs queue + startup recovery
│       ├── lighthouse-audit-service.js # Lazy ESM Lighthouse runner w/ cleanup
│       ├── website-audit-service.js # 26-signal auditor + tech stack detection
│       ├── osint-service.js         # Contact/email/social discovery pipeline
│       ├── bulk-email-service.js    # Rotation, Brevo HTTPS API, circuit breaker
│       ├── autopilot-service.js     # Opt-in 15-min background scheduler
│       ├── template-registry-service.js # Niche preview matching + rating guards
│       ├── notion-service.js        # Preview sync + scanner/burst open filter
│       └── timezone-service.js      # Global country/timezone inference
├── extension/                       # Quarry Companion v2.0 (Manifest V3, WhatsApp Web)
├── scripts/setup-vps.sh             # One-command Ubuntu 24.04 + PM2 + Tailscale setup
├── ecosystem.config.js              # PM2 production process config
├── templates/registry.example.json  # Starter template registry (templates/* gitignored)
└── docs/                            # ADDING_PROVIDERS.md, OSINT_ARCHITECTURE.md
```

### Key API Endpoints (Default: `http://localhost:5000`)
- `GET /api/leads?limit=all` - Returns full leads list (no 10,000 cap).
- `GET /api/leads/search-fast?q=...` - Fast SQLite `FTS5` full-text lead search (falls back to `LIKE`).
- `GET /api/search/providers` - Lists built-in + active custom search/lookup providers.
- `POST /api/search/directory` - Run single provider or combined parallel search (`providerId: "all"`).
- `POST /api/search/providers/discover` - Probe a public URL for JSON / `JSON-LD` / `__NEXT_DATA__` recipes (SSRF-guarded).
- `GET / POST / DELETE /api/search/providers/custom` - Manage saved declarative recipes.
- `PATCH /api/search/providers/custom/:id/toggle` - Enable/disable a custom source (`{ isActive }`).
- `POST /api/search/providers/custom/:id/test` - Smoke-test a custom source (`{ niche, city, limit }`).
- `POST /api/leads/:id/audit-website` - Audit a lead (`{ useLighthouse: true }` runs Lighthouse too).
- `POST /api/audit/lighthouse` - Standalone Lighthouse audit for any URL.
- `GET / POST /api/settings/autopilot` - Read or update Autopilot settings.

### Useful Scripts & Verification Commands
- `npm run install:all` - Install root, `server/`, and `client/` packages.
- `npm run install:browser` - Install Playwright Chromium for Google Maps sweeps.
- `npm run dev` - Run Express (`5000`) and Next.js (`3000`) together.
- `npm run test:server` - Run backend test suite (`node server/test/run-all.js`).
- `cd client && npx tsc --noEmit` - Type-check frontend.
- `node -c server/<file>.js` - Syntax-check modified backend JS files.
- `node server/scripts/test-provider.js <id> "Plumber" "Austin, USA"` - Test any JS provider.

### Contributor & Agent Rules
- Keep commits **100% open-source safe**: never commit `.env`, `server/db/hunting.db`, API keys, personal emails/domains, or private `templates/`.
- Keep UI labels plain English and free of developer jargon.
- Avoid arbitrary code execution (`eval` / `new Function`) when parsing external data; keep SSRF guards active on all user-supplied URLs.

---

## Troubleshooting

- **Google Maps returns `0` leads:** Run `npm run install:browser` once to install Playwright Chromium.
- **Google Maps shows `0` emails right after scanning:** Normal! Google Maps does not list emails on map pins. Select leads and click **`Find emails`**.
- **Website shows `Blocked by firewall`:** That business uses Cloudflare/WAF/country filtering. Quarry stops hammering it politely and checks public search instead. Turn on a normal US/UK VPN if you want to browse it directly.
- **Website shows `Site down`:** The domain failed to resolve or timed out (often a great web-design pitch angle).
- **Daily email quota didn't reset at local midnight:** Free tiers (Resend, Mailjet, etc.) reset at **`00:00 UTC`**. Quarry displays a live countdown in your local time.
- **Custom URL says "could not find structured listings":** Some sites render listings only with client-side JavaScript (no JSON API, `JSON-LD`, or `__NEXT_DATA__`). Use built-in Google Maps, OpenStreetMap, or another open directory URL.
- **WhatsApp extension not connecting:** Verify Developer mode is on, load `extension/` in `chrome://extensions` or `brave://extensions`, and refresh both `localhost:3000` and `web.whatsapp.com`.
- **Ports `3000` or `5000` already in use:** Stop the previous terminal process before running `npm run dev`.

---

## Privacy & Local-First Design

Your `.env` secrets, SQLite database (`server/db/hunting.db`), screenshots, and private `templates/` folder are all gitignored and remain strictly on your computer unless you explicitly connect an external service (Resend, Mailjet, Brevo, Notion, custom SMTP, or Telegram).

## License

Licensed under the **MIT License**. Free to use, fork, and customize.
