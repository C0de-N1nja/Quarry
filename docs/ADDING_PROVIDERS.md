# Adding Fast Providers to Quarry (with Reverse API Engineer)

Quarry ships with zero-config global providers (**Google Maps**, **OpenStreetMap Overpass**, and **Trustpilot Public**) that work for any niche and any city out of the box.

Because `server/services/providers/index.js` auto-discovers every `.js` file inside `server/services/providers/`, you can add any regional or industry directory in minutes without touching Quarry core code.

## 3-Step Workflow

### 1. Capture the site API with `reverse-api-engineer`
Install the dev tool once (never required by Quarry end users):
```bash
uv tool install "reverse-api-engineer[manual]"
```
Run a capture session in manual mode (opens Chrome; run one search on your target directory, then close the window):
```bash
reverse-api-engineer
```
Pick JavaScript when generating the HTTP client.

### 2. Wrap it in a Quarry Provider file
Copy `server/services/providers/_template.js` to `server/services/providers/<your-source>.js` (remove the leading underscore) and wire your generated HTTP call into `search({ city, niche, limit })` and/or `lookupByBusiness({ name, city, phone })`.

Guidelines for clean open-source providers:
- Keep `niches: ['*']` whenever the directory supports arbitrary keywords.
- Set `countries: ['*']` for global directories or an ISO-2 list (e.g. `['AE', 'QA', 'KW']`).
- Enforce a short request timeout (`5-10s`) and polite pacing (`250-500ms` between pages).
- Never bypass CAPTCHAs or login walls; fail gracefully to `[]` or `null` on `403`/`429`.

### 3. Test & Run
Verify your provider in 1 command:
```bash
node server/scripts/test-provider.js <your-source> "Plumber" "Austin, USA" 5
```
Restart the Quarry backend. Your provider will automatically appear in **1. Leads -> Scan Map (Source selector)** and **3. Find Emails (OSINT Tier-0)**.
