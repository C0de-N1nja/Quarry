# Quarry

> **Open-source, local-first lead intelligence, website auditing, tech stack detection, multi-channel outreach, and real-time WhatsApp Web CRM built for solo developers and agencies.**

![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)
![Next.js](https://img.shields.io/badge/Next.js-16_App_Router-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local_First-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Extension-Quarry_Companion_v2.0-10b981?style=for-the-badge)

---

## The 4-Step Workflow

Quarry runs **100% locally on your machine** (SQLite + Express + Next.js + an optional Chrome/Brave extension) and keeps the entire workflow simple:

1. **`Today`** - See human replies waiting, follow-ups due today, combined email quota, hot preview opens, and launch the built-in **`? Guide me`** interactive tour.
2. **`1. Leads`** - Scan Google Maps by city and niche, audit websites in bulk (with free local **Tech Stack Detection**), and discover verified emails and social handles.
3. **`2. Outreach`** - Send personalized **Email** (with a unique-link hard-block guard, bundled email verifier, and multi-provider `Auto` rotation), **WhatsApp** (Safe Mode + live extension), and **Instagram / Facebook / LinkedIn** (link-free safe first DMs).
4. **`3. Results` & `Campaigns`** - Open any campaign as a dedicated **History & Follow-Ups Tracker** (multi-channel counts, 7-day follow-up countdown, inline reschedule, CSV export), monitor daily deliverability and auto-bounces, and track deals on the Deals Board.

---

## What Works Out of the Box vs Optional Upgrades

| Feature | Zero API Keys Needed? | Notes |
| --- | :---: | --- |
| Google Maps Scan Map + Whole-City Sweep | Yes | Requires `npm run install:browser` once (Playwright Chromium) |
| Bulk Website Health Audit (26 signals) | Yes | Runs locally with zero paid APIs |
| **Free Local Tech Stack Detection** | Yes | Detects CMS, page builders, frameworks, CSS, hosting/CDN, and backend hints |
| Local SQLite CRM, Campaigns & Follow-Up Tracker | Yes | Multi-channel history, 7-day countdown, CSV export |
| `Today` Dashboard & `? Guide me` Tour | Yes | Powered by Driver.js |
| Pre-Send Email Verifier (Rust engine) | Yes | Bundled at `server/tools/email-verifier/check_if_email_exists` |
| WhatsApp & Social DM Safe Mode | Yes | Link-free first messages + pacing/warmup guards |
| **Quarry Companion v2.0** (WhatsApp Web) | Yes | Load `extension/` unpacked in Chrome/Brave/Edge |
| **Bulk Email Sending** (Resend / Mailjet / Gmail / Brevo / Zoho / Outlook / SendGrid / Custom SMTP) | Optional | Add keys in `.env` or directly in **`Settings -> Email Sending Accounts`** |
| **Automatic Bounce Sync** | Optional | Polls primary `RESEND_API_KEY` and `MAILJET_SMTP_*` keys in `.env` |
| **14-Day Personalized Preview Links** | Optional | Connect Notion + your own deployed template site (see below) |
| **Deep Extra OSINT CLIs** | Optional | Run `./setup-tools.sh` to install Sherlock, PhoneInfoga, etc. |

---

## Quick Start (Plug & Play)

### Prerequisites
- **Node.js 20+** (`22.x` recommended)
- Chrome, Brave, or Edge (optional, for **Quarry Companion v2.0**)

### 1. Clone & Install Everything
```bash
git clone https://github.com/C0de-N1nja/Quarry.git
cd Quarry
npm run install:all
npm run install:browser
```
- `npm run install:all` installs root (`concurrently`), `server/`, and `client/` dependencies.
- `npm run install:browser` installs Playwright Chromium so **Scan Map** works immediately.

### 2. Create Your `.env` File
```bash
cp .env.example .env
```
Quarry starts immediately with zero keys filled in (core scanning, auditing, tech stack detection, CRM, and campaign tracking all work out of the box). Fill in only the optional integrations you want.

### 3. Start Quarry
```bash
./run.sh
# or
npm run dev
```
- **Dashboard UI (Next.js):** http://localhost:3000
- **Backend API (Express):** http://localhost:5000

### 4. Load Quarry Companion v2.0 (Optional, Recommended for WhatsApp)
1. Open `brave://extensions` or `chrome://extensions`.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select the `extension/` folder inside this repo.
4. Refresh `localhost:3000` and `web.whatsapp.com` (the header will show `Live` and `Ext v2.0.0`).
5. Full extension guide: [`extension/README.md`](extension/README.md).

---

## Key Features

### Free Local Tech Stack Detection
Every website audit (single or bulk, even in fast mode) automatically inspects HTML, meta generator tags, script/stylesheet URLs, and HTTP response headers with zero paid APIs:
- **CMS / Builders:** WordPress, WooCommerce, Shopify, Squarespace, Wix, Webflow, Framer, Duda, Carrd, Weebly, GoDaddy, Ghost, Drupal, Joomla, Magento, BigCommerce, HubSpot CMS, Kajabi, ClickFunnels, Tilda, Bubble
- **Page Builders:** Elementor, Divi, WPBakery, Beaver Builder, Bricks, Oxygen
- **Frameworks & CSS:** Next.js, Nuxt, React, Vue.js, Angular, Astro, Svelte, Gatsby, jQuery, Tailwind CSS, Bootstrap, Bulma
- **Hosting / CDN & Exposed Backend Hints:** Cloudflare, Vercel, Netlify, AWS CloudFront, WP Engine, Kinsta, Flywheel, LiteSpeed, Nginx, Apache, Google Cloud, Akamai, PHP, ASP.NET, Express, Laravel, Django, Rails
- **Commercial Tools:** Analytics (GA/GTM), Ads/Pixels (Google/Meta/Microsoft), Booking tools, Live chat widgets, Call tracking, and footer agency credits
- Filter leads instantly in **Prospects** with the **`All tech stacks`** dropdown, and view or re-scan the full card on any **Business Profile**.

### Email Sending Accounts & Auto Rotation
- **Built-in `.env` defaults:** Resend (`100/day` free) and Mailjet (`200/day` free) combine for **`300` free emails/day** with automatic failover.
- **Add your own accounts in the UI:** Go to **`Settings -> Email Sending Accounts -> Add Email Account`** to plug in **Resend, Mailjet, Gmail, Brevo, Zoho, Outlook, SendGrid, or any custom SMTP server**, complete with 1-click presets, **`Test Connection`**, **`Active / Paused`** toggles, and custom daily caps.
- **Security:** SMTP passwords are stored locally in your gitignored SQLite database and are never returned to the browser.
- **Pre-send guardrails:**
  - Bundled Rust email verifier checks deliverability before sending.
  - Blocks junk/placeholder/no-reply/font-vendor credit emails (e.g. `noreply@`, `johnsmith@`, `wixpress.com`, `latofonts.com`).
  - **Unique Preview Link Hard-Block:** Selecting leads checks how many have unique preview links right away and disables the Send button in `Step 1` of the Bulk Send modal until missing links are generated (or explicitly overridden).
- **Daily History quota bars:** Every active email provider added in `.env` or Settings automatically displays its own live UTC daily quota bar on **`3. Results -> Daily History`** (resets at `00:00 UTC`).
- *Note:* Automatic background bounce syncing polls the primary `RESEND_API_KEY` and `MAILJET_SMTP_*` keys configured in `.env`.

### Social Media & WhatsApp Safe Mode
- Link-free first messages (with automatic wording rotation) on **WhatsApp**, **Instagram**, **Facebook**, and **LinkedIn**.
- **`Send Link (Replied)`** step becomes available once a prospect replies so you can share the preview link safely.
- Built-in warmup daily caps and cooldown timers for WhatsApp, plus auto-copy & open workflow for IG/FB/LI.

### Campaign History & Follow-Ups Tracker
- Compact **Campaigns** list view with your **active campaign pinned to the top**.
- Click any campaign row to open its unified detail page (`?view=campaigns&campaign=<id>` with full browser/top-bar Back button support):
  - Multi-channel counts (**Email**, **WhatsApp**, **Instagram**, **Facebook**, **LinkedIn**, **Phone**)
  - **7-day Follow-Up Schedule** (`Overdue`, `Today`, `1 day left`, `2 days left`, `3 days left`, `4+ days left`, `No date`)
  - Inline **Reschedule** (`Today`, `+1d`, `+3d`, `+7d`, custom date, `Clear`)
  - **`No Link Sent`** recovery banner with 1-click **`Generate Missing Links`**
  - Chronological **Activity Timeline** strictly scoped to that campaign
  - **Export CSV** and 1-click **`Follow up`** jump straight to that exact business and channel in `2. Outreach`

---

## Templates & Personalized Preview Links (Optional)

Quarry's private `templates/` folder is excluded from Git so your custom client demos stay private. A clean starter file is included at [`templates/registry.example.json`](templates/registry.example.json).

### How to plug in your own preview sites:
1. Copy the starter registry:
   ```bash
   cp templates/registry.example.json templates/registry.json
   ```
2. Edit `templates/registry.json` with your deployed Vercel/Netlify demo URLs and niche keywords:
   ```json
   {
     "templates": [
       {
         "niche": "dentist",
         "label": "Dentist / Dental Clinic",
         "keywords": ["dentist", "dental", "orthodont", "implant", "clinic", "oral"],
         "localPath": "templates/dentist",
         "liveUrl": "https://your-dental-preview.vercel.app",
         "authMode": "auto"
       }
     ]
   }
   ```
3. (Optional) Add your Notion keys in `.env` (`NOTION_API_KEY`, `NOTION_LEADS_DB_ID`, `PREVIEW_BASE_URL`, `PREVIEW_SIGNING_SECRET`) so clicking **`Generate link`** creates unique 14-day expiring URLs and tracks preview opens.

If you do not connect Notion/templates yet, Quarry still works for scanning, auditing, tech stack detection, CRM tracking, and Outreach (you can check the override box in Bulk Send when intentionally pitching without unique preview links).

---

## Optional Free Email Setup (300/day + Replies in Gmail)

1. **Resend (100 free emails/day):** Create a Resend account, verify your domain DNS, add `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=465`, `SMTP_USER=resend`, `SMTP_PASS`, `FROM_EMAIL`, `SENDER_NAME`, and a Full Access `RESEND_API_KEY` in `.env` (powers live delivery stats and auto-bounce labeling).
2. **Mailjet (200 free emails/day):** Create a Mailjet account, verify your domain, and add `MAILJET_SMTP_HOST=in-v3.mailjet.com`, `MAILJET_SMTP_PORT=587`, `MAILJET_SMTP_USER`, `MAILJET_SMTP_PASS` in `.env` (or add it under **Settings -> Email Sending Accounts**).
3. **Receive replies in Gmail for free:** Enable **Cloudflare Email Routing** on your domain and forward `contact@yourdomain.com` to your Gmail inbox.
4. **More providers (Gmail, Brevo, Zoho, Outlook, SendGrid, Custom SMTP):** Add directly in **`Settings -> Email Sending Accounts`**.

*(All free UTC quotas reset daily at **`00:00 UTC`**.)*

---

## Optional Extra OSINT Tools

Quarry includes an optional helper script to install extra local reconnaissance CLIs:
```bash
chmod +x setup-tools.sh
./setup-tools.sh
```
See [`docs/OSINT_ARCHITECTURE.md`](docs/OSINT_ARCHITECTURE.md) for the deterministic verification pipeline details.

---

## Troubleshooting

- **Scan Map returns `0` leads:** Run `npm run install:browser` so Playwright Chromium is installed, then try searching again.
- **Bulk Send button says `Generate Links First (X missing)`:** Intentional guardrail! Click **`Generate X Unique Links`** inside Step 1 (or **`Only send Y with links`**) so you never accidentally email leads without their custom preview link.
- **Daily email quota did not reset at local midnight:** Resend and Mailjet free tiers reset at **`00:00 UTC`**. Quarry displays a live countdown in your local timezone.
- **Quarry Companion extension is not showing on WhatsApp Web:** Confirm Developer mode is enabled and `extension/` is loaded in `brave://extensions` / `chrome://extensions`, then refresh both `localhost:3000` and `web.whatsapp.com`.
- **Tech Stack dropdown shows `(0)` for a campaign:** That campaign's websites have not been audited yet. Select leads in **Prospects** and click **Audit** (or open a Business Profile and click **Detect Tech Stack**).
- **Ports `3000` or `5000` already in use:** Stop the old terminal process before running `npm run dev`.

---

## Useful Scripts

- `npm run install:all` - Installs root, `server/`, and `client/` dependencies.
- `npm run install:browser` - Installs Playwright Chromium for Scan Map.
- `npm run dev` - Starts Express backend (`5000`) and Next.js frontend (`3000`) together.
- `npm run dev:server` - Starts only the Express API server.
- `npm run dev:client` - Starts only the Next.js frontend.
- `npm run build:client` - Builds the Next.js frontend for production.
- `npm run test:server` - Runs the backend and OSINT test suite (`node server/test/run-all.js`).

## Privacy & Local-First Design

Your `.env` secrets, SQLite database (`server/db/hunting.db`), screenshots, and private `templates/` files are all ignored by Git and stay on your machine unless you explicitly configure an external integration (Resend, Mailjet, Notion, or a custom SMTP server).

## License

This project is licensed under the **MIT License**. Free to use, fork, and customize.
