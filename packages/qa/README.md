# QA tools

Local tools for checking the web app by eye. Credentials, session cookies and screenshots live in `.local/` (gitignored). Chrome comes from Puppeteer's cache: if it is missing, run `pnpm --filter @world-ledger/qa exec puppeteer browsers install chrome`.

- `pnpm --filter @world-ledger/qa account [stage]`: creates a verified reader account on a stage directly in D1 (sign-up is invite-only and sends mail, so it can't be used by a bot). Run once.
- `pnpm --filter @world-ledger/qa shot [--local] [--dark] [--full] [--width 1440] /next /next/graph`: signs in as that account and screenshots pages into `.local/shots/`. With `--local` it shoots the dev server (`pnpm dev:web`, port 3001) and answers its API calls from the stage's API, so local pages show real data without a local server. A JSON plan file can script hovers, clicks, scrolls and element shots; see the header of `src/shot.ts`.
- Plans in `plans/` are the committed QA set. Each covers one surface (pages, peeks, sheets, press mark), and flags apply on top of a plan:
  - `shot plans/pages.json --local` shoots against the dev server;
  - `--dark` shoots dark mode, with a `-dark` suffix on each file;
  - `--width 390` shoots at phone width.

  Headless Chrome reports no hover, so the tool lifts `(hover: hover)` rules out of their media query before shooting. DESIGN.md §12 says when a change needs a plan entry.

- `pnpm --filter @world-ledger/qa d1 "<sql>" [stage]`: runs a query against a stage's D1.

Wrangler uses the Alchemy profile's token; an auth error means run `pnpm exec alchemy profile refresh` in `packages/infra`.
