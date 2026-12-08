# Working on World Ledger

Instructions for coding agents, and a fair summary for people. World Ledger reads the news, files it as claims that cite their sources, and writes stories from that record. [README.md](README.md) introduces it and [docs/](docs/README.md) holds the standards.

## Commands

```sh
pnpm install
pnpm demo          # the reading app on a local fixture ledger: no keys, nothing remote
pnpm check-types   # every workspace
pnpm check         # lint and format (Ultracite: oxlint and oxfmt)
pnpm fix           # the same, fixing what it can
pnpm test          # every workspace's tests
```

Run the type check, the lint and the tests before calling a change done. For a change to a screen, also shoot it and read the screenshots ([docs/development.md](docs/development.md) §4).

## Where things go

```
apps/pipeline   capture, the agents' Workflows, the Ledger writer (Workers)
apps/server     the API Worker                  apps/web   the reading app and console
packages/domain   pure rules of the record      packages/agents   harness, prompts, specs
packages/store    the ledger in D1              packages/views    records to pages, pure
packages/api      routers and view loaders      packages/db       schema and migrations
tools/qa          visual QA, local demo, API tests              tools/bench   reader benchmark
```

- Dependencies run one way: `domain → agents → store → pipeline`, and `domain → views → api → server, web`. Do not import against the flow.
- Pure logic lives in a package with tests. Workers hold bindings and orchestration; components hold layout and interaction state.
- "The reader" is the agent that reads documents (`packages/agents/src/reader`). The reading app's code is `packages/views` and `apps/web/src/reading`.

## Rules of this project

1. **The model reads, decides and writes text; code verifies and computes.** Anything code can check or derive, code does. Do not ask a prompt for what a function can compute.
2. **The docs lead.** A rule about prose goes into [docs/writing.md](docs/writing.md) first, with the failure that prompted it, then into a prompt or a check. A screen follows [docs/design.md](docs/design.md): reuse its parts, and add a new part there before building it.
3. **Never neutralise a source.** Claims keep the source's wording and quotes are verbatim. The ledger's own voice is plain and names places as [docs/writing.md](docs/writing.md) §2 says.
4. **A prompt change is a version bump with a test,** so every session can be traced to the prompt it ran ([docs/learning.md](docs/learning.md) §6.1).
5. **Whatever a trial measures goes into [docs/findings.md](docs/findings.md)** with its numbers.
6. **Comments say why** and cite the doc section that decided it (`design.md §6`, for a file in `docs/`). Keep section numbers stable: add sections at the end.
7. **History is append-only.** A correction is a new record with an undo; nothing edits the past in place.
8. **Nothing spends or deploys on its own initiative.** Turning processing on, resuming a source, running an audit or a playground run on a deployed stage, and `alchemy deploy` are the owner's decisions ([docs/operations.md](docs/operations.md)). Read `alchemy plan` before any deploy, and never add or change a location hint on an existing database or bucket.

## Code style

Ultracite enforces most of it; `pnpm fix` applies it. Beyond what it can check:

- Explicit types at boundaries; `unknown` over `any`; narrowing over assertions; no casts across a package boundary, where zod validates.
- `const` by default, arrow functions, `for...of` over `.forEach()`, early returns over nesting, named constants over magic numbers.
- `async`/`await`, with every promise awaited.
- React: function components, hooks at the top level, no components defined inside components, semantic HTML with labels and keyboard handlers. Every route passes axe with zero violations.
- No `console.log` in app or package code; throw `Error` objects with messages that say what was expected.
- Tests: assertions inside `it()` or `test()`, no `.only` or `.skip`, flat suites.
