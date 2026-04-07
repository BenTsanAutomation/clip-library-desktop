# Clip Library MVP (Desktop First)

Desktop-first Electron MVP for saving Instagram/Facebook/YouTube clips into searchable libraries with automatic metadata enrichment and rule-based categorization.

## What this build includes
- Electron desktop shell with secure preload bridge
- React/Vite renderer UI
- Local-first persistence in `app.getPath('userData')/clip-library-db.json`
- Create libraries with private/shared visibility
- Save a URL into a library
- URL normalization for YouTube / Instagram / Facebook
- Metadata extraction using:
  - YouTube oEmbed when available
  - Open Graph / page scrape fallback
- Rule-based tagging and category inference
- Search, platform filter, category filter
- Item detail editing: title, caption, summary, category, tags

## Run locally
```bash
cd apps/clip-library-desktop
npm install
npm run dev
```

This starts the Vite renderer and then launches Electron against it.

## Build a packaged app
```bash
cd apps/clip-library-desktop
npm run build:app
```

## Data persistence
The app stores local data in Electron's user data directory as:
- `clip-library-db.json`

This makes the MVP easy to test without any cloud services.

## Suggested upgrade path
1. Replace JSON storage with SQLite/Prisma or direct Supabase/Postgres.
2. Move the classifier into a shared package/service.
3. Add invite/member models and shared library sync.
4. Add AI fallback tagging only when rule confidence is low.
5. Reuse the same data contract for web/mobile clients.

## Known limitations
- Instagram/Facebook metadata is best-effort only.
- No authenticated platform ingestion yet.
- No real multi-user sync yet.
- Classification is local/rule-based, not LLM-driven.
- No packaging icons or installer polish yet.
