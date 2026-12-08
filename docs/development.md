# Developing

How to run World Ledger on your machine, check a change, and find your way around. [architecture.md](architecture.md) §2 has the layout, and [operations.md](operations.md) covers deploying.

## 1. Requirements

- Node 24 (`.nvmrc`) and pnpm 10.
- Nothing else for the local demo, the tests and the visual checks.
- A Cloudflare account, and a model key, only to run the pipeline (§6).

## 2. The local demo

```sh
pnpm install
pnpm demo
```

`pnpm demo` fills a local database with ten fixture stories, starts the API on port 3000 and the web app on port 3001, and prints a local owner's sign-in for the console. It needs no key and reaches nothing outside the machine. `pnpm demo --reseed` starts the ledger over.

The fixture ledger is in `packages/views/fixtures`. Its claims, events, entities and relations are the pipeline's own output on documents captured in October 2026. Its editions, the stories' titles and prose, were written by hand to the editors' contract: they are the reference the interface was designed against, and the tests draw every view from them. By default the seed moves every record's time forward so the ledger reads as current.

**The pieces, when you want them apart:**

| Command | What it does |
| --- | --- |
| `pnpm --filter @world-ledger/qa seed [--as-captured]` | Fills the local D1 in `.local/d1` from the fixtures; `--as-captured` keeps the October times |
| `pnpm dev:server` | The API over that D1: the same router and auth as the deployed Worker, in Node (`apps/server/src/local.ts`) |
| `VITE_SERVER_URL=http://localhost:3000 pnpm dev:web` | The web app |
| `pnpm --filter @world-ledger/qa account local [--owner]` | A local reader's, or owner's, account; credentials land in `tools/qa/.local/` |

`LOCAL_D1_DIR` points all of them at another database, such as a copy of a deployed stage's.

**What the local stack does not run** is the pipeline: capture, the agents and the Ledger writer are Workers with queues, Workflows and Durable Objects. Locally, the owner's corrections go through the same store functions the Ledger writer calls, so the reading app and the owner's tools work in full; nothing new is read.

## 3. Checking a change

```sh
pnpm check-types   # every workspace
pnpm check         # lint and format (Ultracite: oxlint and oxfmt)
pnpm fix           # the same, fixing what it can
pnpm test          # every workspace's tests
```

A pre-commit hook (lefthook) runs `ultracite fix` on staged files. CI runs the type check, the lint and the tests on every push (`.github/workflows/ci.yml`).

**Where the tests are.** Each package's tests sit in its `test/` folder and run on Node with Vitest.

- `packages/domain`, `packages/views`: pure functions on fixtures, such as the trust rules, validation of what agents submit, the assembler, and tile packing on every fixture story.
- `packages/store`, `apps/pipeline`: the write path against a real local D1 with the migrations applied (`localD1()` in `packages/db`): filing, editing, corrections, audits, the scheduler, capture's parsing and extraction.
- `packages/agents`: the harness on scripted model replies; no test calls a model.
- `tools/qa/test`: the API as a whole, including the walk that proves every owner procedure refuses a visitor.

## 4. Checking the interface

A change to a screen is checked by eye and for accessibility before it is called done ([design.md](design.md) §12). With the local stack running:

```sh
pnpm --filter @world-ledger/qa exec puppeteer browsers install chrome   # once
pnpm --filter @world-ledger/qa shot plans/pages.json [--dark] [--phone]
```

- **`shot`** signs in as the local QA account, follows a plan's hovers, clicks and scrolls, and writes screenshots to `tools/qa/.local/shots/`. Every shot is also run through axe-core against WCAG 2.1 A and AA; any violation fails the run.
- **Plans** in `tools/qa/plans/` are the committed set, one per surface: pages, peeks, sheets, the console, the public (signed-out) pages, touch.
- **`pnpm --filter @world-ledger/qa bundle`**, after a build of `apps/web`, sums the JavaScript a first visit to each route loads against the budget in [design.md](design.md) §11.3.

[tools/qa/README.md](../tools/qa/README.md) has every flag.

## 5. The database

One D1, described with Drizzle in `packages/db/src/schema`.

- **Changing the schema:** edit the schema, then `pnpm db:generate`. That writes a migration to `packages/db/src/migrations` and rebuilds the bundled copy the scratch ledger runs inside its Durable Object ([playground.md](playground.md) §3.2). Commit both.
- **Applying it:** a deploy applies new migrations to the stage's D1. A local database takes any it lacks when it is opened.
- **Looking at a stage's data:** `pnpm --filter @world-ledger/qa d1 "<sql>" <stage>`.

## 6. Running the pipeline

The pipeline runs only on Cloudflare. To run your own:

1. Copy the settings: create `packages/infra/.env` with the values `packages/infra/.env.schema` describes. At least `ALCHEMY_PASSWORD`, `BETTER_AUTH_SECRET`, `OWNER_EMAIL` and `CORS_ORIGIN`, plus `COMMANDCODE_API_KEY`, which every job runs on by default. A job can move to OpenRouter or Anthropic once that provider's key is set ([architecture.md](architecture.md) §5).
2. Connect Alchemy to your Cloudflare account: `pnpm exec alchemy profile edit --add cloudflare` in `packages/infra`.
3. `pnpm exec alchemy deploy --stage <name>` in `packages/infra`. A stage whose name is not in `deployedStages` is served on `workers.dev`; for your own domain, change `ROOT_DOMAIN` and the stages in `alchemy.run.ts`.

`pnpm dev` runs the same stack in Alchemy's development mode, on local emulations of the database, the bucket and the queues. It needs the same settings and account.

A new stage captures nothing until its first schedule tick, and spends nothing on models until its owner turns processing on or picks documents to read ([operations.md](operations.md)).

## 7. Trying models and prompts

- **The playground** is the way to compare models and prompts: real documents, the full chain, a scratch copy of the ledger, in the console of a deployed stage ([playground.md](playground.md)).
- **The reader benchmark** (`tools/bench`) scores variants of the reader against rubrics: lists of the facts a record of one hard document must get right, graded by a judge model. It reads its documents from a corpus pulled from a stage (`pnpm --filter @world-ledger/qa corpus`), and needs model keys in `packages/infra/.env`. Usage is at the top of `tools/bench/src/run.ts`; what it found is in [findings.md](findings.md) §1 to §3.

Whatever a trial settles goes into [findings.md](findings.md), with its numbers, so the next person does not run it again.

## 8. Conventions

- **Code style** is Ultracite's, enforced by `pnpm check`; [AGENTS.md](../AGENTS.md) summarises it and adds this project's rules.
- **The docs lead.** A rule about prose goes into [writing.md](writing.md) first, with the failure that prompted it, and then into a prompt or a check. A screen follows [design.md](design.md); a part that looks like an existing one is that part.
- **Comments say why,** and point at the doc section that decided it (`design.md §6`).
- **Pure logic lives in packages with tests.** Workers hold bindings and orchestration; components hold layout and interaction state.
- **A prompt change is a version bump** with a test, so a session can be traced to the prompt that ran it ([learning.md](learning.md) §6.1).
- **Commit subjects are sentences** that say what is now true: "Anyone can read the ledger without an account".
