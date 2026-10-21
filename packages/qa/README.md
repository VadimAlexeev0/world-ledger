# QA tools

Local tools for checking the web app by eye and for accessibility. Credentials, session cookies, screenshots and axe results live in `.local/` (gitignored). Chrome comes from Puppeteer's cache: if it is missing, run `pnpm --filter @world-ledger/qa exec puppeteer browsers install chrome`.

Canary is frozen until cut-over. Don't shoot it, relay to it or create accounts on it: even a sign-in writes a session row there. Use the local stack.

## The local stack

The reader runs on this machine against a local D1 in the repository's `.local/d1`. Nothing in it touches a remote resource.

1. `pnpm --filter @world-ledger/qa seed` fills the local D1.
2. `pnpm --filter server dev:local` serves the API on port 3000.
3. `VITE_SERVER_URL=http://localhost:3000 pnpm --filter web dev:bare` serves the app on port 3001.
4. `pnpm --filter @world-ledger/qa account local` creates the QA reader account in the local D1. Run it once, and again after a fresh seed: it keeps the saved credentials and puts the account back if the database lost it.
5. `pnpm --filter @world-ledger/qa shot plans/pages.json --local [--dark] [--phone]` signs in and shoots.
6. For the owner's console and record menus, `account local --owner` makes a second account with the owner's role, and `plans/console.json` (marked `"owner": true`, or any plan with `--owner`) signs in as it. Both are local only.

### On a ledger the real reader filled

`apps/pipeline/scripts/seed-ledger.ts` fills a local ledger from corpus documents with the real reader (`apps/pipeline/.local/seed-1/`). Copy its `d1` folder rather than pointing at it, since the server and the account tool write to the database they open, then point the whole stack at the copy with `LOCAL_D1_DIR`:

1. `cp -a apps/pipeline/.local/seed-1/d1 .local/seed-1/`
2. `LOCAL_D1_DIR=$PWD/.local/seed-1/d1 pnpm --filter @world-ledger/qa account local`
3. `LOCAL_D1_DIR=$PWD/.local/seed-1/d1 pnpm --filter server dev:local`, with the web app as above.
4. `pnpm --filter @world-ledger/qa shot plans/seed-1.json [--dark] [--phone]`. Its paths name records in seed-1, so it needs that ledger. `plans/dry-1.json` does the same for the dry run's ledger (`apps/pipeline/.local/dry-1/`), which has editions from both editors; `plans/why.json` shoots the method page and "why this label" on it, by mouse and by touch.

A ledger kept on disk takes any migration it lacks when it is opened.

## Tools

- `pnpm --filter @world-ledger/qa account [stage]`: creates a verified reader account (sign-up is invite-only and sends mail, so a bot can't use it). On `local` it writes to the local D1; on a deployed stage it goes through wrangler.
- `pnpm --filter @world-ledger/qa shot [--local] [--dark] [--full] [--phone | --width 1440] [--no-axe] / /graph`: signs in as that account and screenshots pages into `.local/shots/`. A JSON plan file can script hovers, clicks, scrolls and element shots; see the header of `src/shot.ts`.
  - The local stack is the default (`--local` says so outright): the app on port 3001 talks to the API on port 3000 directly. Only `--stage <stage>` shoots a deployed stage.
  - `--relay <stage>` shoots the dev server but answers its API calls from that stage's API. It is off by default; don't use it with canary.
  - `--dark` shoots dark mode. `--width 390` shoots at that width, and `--phone` is short for it. Named shots get a `-dark` or `-<width>` suffix, so each run keeps its own files.
- Every shot is also checked with axe-core against WCAG 2.1 A and AA, after its scrolls, clicks and hovers. Each violation prints as one line, full results go to `.local/axe/<shot>.json`, and a summary by rule ends the run. Any violation makes the exit code 1. `--no-axe` skips the check. The dev server's devtools are left out.
- Plans in `plans/` are the committed QA set. Each covers one surface (pages, peeks, sheets, press mark, the live views, touch), and flags apply on top of a plan. A shot that taps runs on an emulated touch screen. A shot with `post` (local stack only) first POSTs that path to the local server: `/dev/update/<story>` files a copy of the story's newest update as new, and the server, which watches the write log, pings open pages as production does (`plans/fresh.json`). Reseed afterwards to drop the copies. Headless Chrome reports no hover, so the tool lifts `(hover: hover)` rules out of their media query before shooting. DESIGN.md §12 says when a change needs a plan entry.
- `pnpm --filter @world-ledger/qa bundle`: after `npx vite build` in `apps/web`, sums the gzipped JS a first visit to each route loads (the entry, the signed-in layout and the route's chunks, with their static imports) against DESIGN.md §11.3's 200KB budget, and lists what loads later (the map, the chart, toasts). Exits 1 when a route is over.
- `pnpm --filter @world-ledger/qa d1 "<sql>" [stage]`: runs a query against a deployed stage's D1. `prod` is production, whose data the owner opened to development on 20 Oct 2026; its live processing stays off until the owner turns it on.

Wrangler uses the Alchemy profile's token; an auth error means run `pnpm exec alchemy profile refresh` in `packages/infra`.
