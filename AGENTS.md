# Quarry - Agent Entry

Monorepo for local business discovery, OSINT verification, Notion-backed preview sites, and multi-channel outreach.

## Where To Go

| Task | Read first |
|---|---|
| Understand the repo layout, live vs leftover files, or impact | [map/AGENTS.md](map/AGENTS.md) |
| Frontend dashboard (v2 screens, context, state) | `client/components/v2/` and `client/context/QuarryContext.tsx` |
| Backend API, SQLite, OSINT, Notion sync, Campaigns | `server/server.js`, `server/routes/`, `server/models/`, `server/services/` |
| Local niche preview templates (gitignored) | `templates/registry.json` and `templates/dentist/orvessa-dental-clinic/` |
| External Vercel preview API (`/api/lead`) | `/home/beast/Projects/quarry-previews/api/lead.js` |

## Key Commands

- Full dev (server + Next.js client): `npm run dev`
- Build Next.js client: `npm run build:client`
- Run backend test suite: `npm run test:server`
- Rebuild map indexes: `python3 map/_tools/index.py`
- Verify map links: `python3 -I map/_tools/links.py`

## Rules

- Never commit `.env`, `server/db/*.db*`, or `templates/` (proprietary templates stay gitignored).
- Never hallucinate emails, phone numbers, or social profiles; use local/free tools first.
- If you add, rename, or move a route, model, screen, or template, update `map/` and run `links.py`.
- Verify code changes with `npm run build:client` and/or `npm run test:server` before reporting completion.
