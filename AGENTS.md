# Quarry — Agent Instructions

## Overview
- **Product:** Quarry — Autonomous Local Business Client Hunting, OSINT Intelligence, Preview-Site & Pitch Engine.
- **Architecture:** Monorepo with Node.js backend (`server/`), Next.js frontend (`client-next/`), legacy Vite client (`client/`), shared modules (`shared/`), and outreach/site templates (`templates/`).

## Key Commands
- Install all: `npm run install:all`
- Full dev (server + Next.js client): `npm run dev`
- Server only: `npm run dev:server`
- Client only: `npm run dev:client`
- Build client: `npm run build:client`
- Run server tests: `npm run test:server` (`node server/test/run-all.js`)

## Repo Map
- `server/` — Express/Node backend, lead discovery, OSINT enrichment, pitch & audit generation
- `client-next/` — Active Next.js dashboard UI
- `client/` — Legacy Vite frontend (do not modify unless explicitly requested)
- `shared/` — Shared types/utilities
- `templates/` — Industry website & pitch templates
- `docs/` — Architecture and setup documentation

## Working Rules
- **OSINT & Evidence:** Never hallucinate emails, phone numbers, or social handles; cite verifiable public sources.
- **Scraping Hierarchy:** Use local/free tools first (`only-cli`, Jina Reader, local headless Chromium, installed OSINT CLIs in `/home/beast/github-tools`) before escalating to paid APIs/Firecrawl.
- **Token Hygiene:** Query `graphify-out/graph.json` if present before brute-force grepping across `server/` and `client-next/`.
- **Verification:** Run `npm run test:server` or `npm run build:client` after changes. Never commit `.env` secrets or leave temporary screenshots in `~/` or `~/Desktop`.
