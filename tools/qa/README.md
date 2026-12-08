# QA tools

Tools for running the reading app locally, checking it by eye and for accessibility, and looking at a deployed stage's data. Credentials, session cookies, screenshots and axe results live in `tools/qa/.local/`, which git ignores.

## The local stack

The reading app runs on this machine against a local D1 in the repository's `.local/d1`. Nothing in it touches a remote resource.

`pnpm demo` at the repository root does all of it. The pieces:

1. `pnpm --filter @world-ledger/qa seed` fills the local D1 from the fixture ledger. Record times move forward so it reads as current; `--as-captured` keeps them.
2. `pnpm dev:server` serves the API on port 3000.
3. `VITE_SERVER_URL=http://localhost:3000 pnpm dev:web` serves the app on port 3001.
4. `pnpm --filter @world-ledger/qa account local` creates the QA reader's account in the local D1, and `account local --owner` a second one with the owner's role. Run them again after a fresh database: each keeps its saved credentials and puts the account back.

`LOCAL_D1_DIR` points the whole stack at another database, such as a copy of a deployed stage's ledger. A ledger kept on disk takes any migration it lacks when it is opened.

## Screenshots and accessibility

```sh
pnpm --filter @world-ledger/qa exec puppeteer browsers install chrome   # once
pnpm --filter @world-ledger/qa shot plans/pages.json [--dark] [--phone | --width 1440] [--full] [--no-axe]
pnpm --filter @world-ledger/qa shot / /graph                            # paths, without a plan
```

- **`shot`** signs in as the QA account and screenshots pages into `.local/shots/`. A plan file scripts hovers, clicks, taps, typing, scrolls and element shots; the fields are at the top of `src/shot.ts`.
- **Every shot is checked with axe-core** against WCAG 2.1 A and AA, after its interactions. Each violation prints as one line, full results go to `.local/axe/<shot>.json`, and any violation makes the exit code 1.
- **`--dark`** shoots dark mode and **`--phone`** shoots at 390 pixels. Named shots get a `-dark` or `-<width>` suffix, so each run keeps its own files.
- **The local stack is the default.** `--stage <stage>` shoots a deployed stage, and `--relay <stage>` shoots the local app while answering its API calls from that stage.

**Plans** in `plans/` are the committed set, one per surface:

| Plan | Covers | Signs in as |
| --- | --- | --- |
| `pages.json` | Home, a story, an entity and the graph | The reader |
| `public.json` | Home, a story and the graph as a visitor, and the footer | Nobody |
| `peeks.json`, `sheets.json`, `press-mark.json` | Previews, sheets and the press mark | The reader |
| `touch.json` | Taps on an emulated touch screen | The reader |
| `live.json` | Topic and entity pages, the graph's filters, search, and not-found pages | The reader |
| `fresh.json` | The "new updates" pill and feed paging | The reader |
| `account.json` | Sign-in, sign-up and password reset | Nobody |
| `console.json` | The console's tabs and the owner's menus on a record | The owner |
| `console-populated.json` | The console's tables, the playground and the prompt history with data in them. It needs a ledger with sessions, flags and playground runs, and names runs on the hosted stage, so it runs only against a copy of that ledger (`LOCAL_D1_DIR`) | The owner |
| `readme.json` | The README's screenshots, kept in `docs/images/` | Nobody |

A shot with `post` first POSTs that path to the local server, such as `/dev/update/<story>` to file a test update, so the live views can be shot without a pipeline.

## Other tools

- **`pnpm --filter @world-ledger/qa bundle`**, after `pnpm --filter web build`, sums the gzipped JavaScript a first visit to each route loads against the 200 KB budget of [docs/design.md](../../docs/design.md) §11.3, and lists what loads later.
- **`pnpm --filter @world-ledger/qa d1 "<sql>" [stage]`** runs a query against a deployed stage's D1.
- **`pnpm --filter @world-ledger/qa playground <id> [--full]`** prints a playground run: its columns, sessions and figures, and with `--full` every transcript ([docs/playground.md](../../docs/playground.md) §5).
- **`pnpm --filter @world-ledger/qa corpus <name>`** exports captured documents from a stage for the reader benchmark in `tools/bench`.
- **`pnpm --filter @world-ledger/qa test`** runs the API's tests on a local D1: the read path, the view cache, the console's queries, and the walk that proves every owner procedure refuses a visitor.

The tools that reach a deployed stage read its names from `src/stage.ts` and authenticate with the Alchemy profile's token. An authentication error means the token expired: run `pnpm exec alchemy profile refresh` in `packages/infra`.
