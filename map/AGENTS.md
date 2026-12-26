# Quarry System Map

L0 catalog for walking the Quarry codebase without scanning unrelated or legacy files.

## Routing

| Need | Open |
|---|---|
| How to read this map, universes, name collisions | [CONTEXT.md](CONTEXT.md) |
| Core nouns (Campaign, Lead, QuarryContext) | [objects/CONTEXT.md](objects/CONTEXT.md) |
| Preview & Notion nouns (TemplateRegistry, NotionSync, DentistTemplate, QuarryShowcaseAPI) | [objects/previews/_index.md](objects/previews/_index.md) |
| End-to-end flows (Scraping, OSINT, Previews & Open Tracking) | [processes/CONTEXT.md](processes/CONTEXT.md) |
| Change-impact lookup ("what breaks if I touch X") | [effects/CONTEXT.md](effects/CONTEXT.md) |

## Checks

- Rebuild generated indexes: `python3 map/_tools/index.py`
- Verify all map links resolve: `python3 -I map/_tools/links.py`
