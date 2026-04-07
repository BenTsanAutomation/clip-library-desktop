# MVP Plan — Clip Library Desktop First

## Goal
Ship a founder-usable desktop application that proves the core workflow:
1. create libraries
2. save clip URLs
3. auto-tag and auto-categorize
4. browse and retrieve saved clips later

## Why desktop first
- fastest route to a runnable product without mobile share-extension complexity
- cheap to validate locally
- easy to evolve into a sync architecture later

## Architecture in this repo
- `electron/main.cjs` — desktop shell, secure IPC bridge, local data service, metadata extraction, classifier
- `electron/preload.cjs` — exposed renderer-safe API
- `src/App.tsx` — desktop UI for libraries, saves, search, item editing
- `src/types.ts` — shared contracts for libraries and items

## Current data model
Local JSON mirrors the eventual hosted schema:
- libraries
- saved_items
- metadata_json
- tags[] on item for MVP simplicity

## Next implementation steps
1. swap JSON persistence for SQLite or Supabase
2. extract ingestion/classifier into shared packages
3. add invite/member tables and shared libraries
4. add AI fallback tagging
5. add mobile/web clients against the same contracts

## API/payment implication
This desktop build has no mandatory monthly API cost.
Future optional spend:
- hosting/db: monthly later
- AI tagging: usage-based later
