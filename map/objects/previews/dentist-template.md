---
type: object
cluster: previews
universe: live
status: verified
entity: templates/dentist/orvessa-dental-clinic/src/components/NotionHydrator.tsx
---

# DentistTemplate

Standalone Next.js dentist preview site deployed at `https://your-niche-template.vercel.app` (gitignored locally under `templates/dentist/orvessa-dental-clinic/`).

## Why this shape

`src/app/[slug]/page.tsx` renders dynamic `<title>` tags from the business slug while `layout.tsx` shows a pre-paint loading curtain until `NotionHydrator.tsx` fetches the lead's live data and reviews from `your-preview-site.vercel.app/api/lead`, preventing any flash of "ORVESSA" branding.

## Shape

- `src/app/[slug]/page.tsx`: dynamic metadata + renders home page for `/<business-slug>`
- `src/components/NotionHydrator.tsx`: `sessionStorage` per-tab tracking (`&track=0` on sub-pages), placeholder replacement, Google Reviews badge/card hydration
- Mobile-optimized for 320px+ screens (`overflow-x: clip`, `min-w-0`, `16px` mobile inputs)

Citations: `templates/dentist/orvessa-dental-clinic/src/components/NotionHydrator.tsx:1`, `templates/dentist/orvessa-dental-clinic/src/app/%5Bslug%5D/page.tsx:1`

## Connected to

- **owned-by:** [template-registry.md](template-registry.md) (`dentist` niche)
- **joins:** [quarry-showcase-api.md](quarry-showcase-api.md)

## If you change this

- **Hits:** Live deployment requires `npm run build && npx vercel --prod --yes` inside `templates/dentist/orvessa-dental-clinic/`
- **Does not hit:** Quarry repo git history (`templates/` is gitignored)

## See

- Source: `templates/dentist/orvessa-dental-clinic/src/components/NotionHydrator.tsx`
