# World Ledger

A record of the world's news in which every sentence opens to the claims it rests on, who makes them, and how far they hold.

World Ledger reads what outlets, wires, state media and governments publish, across blocs. Agents file each report as claims that cite the source's own sentences, judge how established each claim is, and write stories from the record. Code checks every citation and derives every label. The result reads like a news site and can be checked like a ledger.

**Read it:** [worldledger.co.uk](https://worldledger.co.uk). The ledger there is paused: it shows stories from October 2026, when the pipeline was last run.

![The home page: a lead story with its map, story cards, and the line that says the ledger is paused](docs/images/home.png)

## What a reader gets

**Every sentence carries its standing.** A disputed or uncorroborated sentence ends with a mark; an established one stays plain. Opening a mark shows the claims behind the sentence, who asserts and who denies each, and the cited sentence from the source.

![A sentence's evidence: the claims behind it, each with its standing and who asserts it](docs/images/evidence.png)

**Rival accounts stay side by side.** When parties give different figures or different causes, the ledger keeps each with who says it, and resolves none away.

![Where accounts differ: three figures for one attack, each with its source's own words](docs/images/accounts.png)

**Everything connects.** People, organisations, states and places have their own pages, their relations are typed, dated and backed by claims, and the graph explorer walks from any of them.

![The graph explorer, centred on one state, with filters by standing, relation and date](docs/images/graph.png)

## How a claim earns its standing

A standing is not a score, and not a model's opinion. For each claim an editor agent judges a fixed set of dimensions: how independently it is corroborated, how close the evidence is, what the asserting party gains, how strongly it is disputed. A pure, versioned function derives the label from those. Code caps corroboration first: ten outlets quoting one ministry is one voice, and support from one bloc alone is shown as such.

| The reader sees | Meaning |
| --- | --- |
| ● Established | Independently supported across blocs, or a credible statement against interest. That a party said or did something needs only independent reporters |
| ◉ Within one bloc | Independent support, all from one bloc |
| ◐ Disputed | Contested by parties able to know |
| ○ Not yet corroborated | One origin so far |
| ⊘ Doubtful | Self-serving and implausible, or contradicted by a statement against interest |

[docs/product.md](docs/product.md) §5 has the rules in full, and the `/method` page explains them on live examples.

## How it works

```
sources ─► capture ─► reader ─► Ledger writer ─► story editor ─► ledger ─► reading app
 feeds      fetch,    claims     one Durable      judges claims,   D1       pages assembled
            extract   citing     Object, one      writes the               from records,
            (no       source     batch per        story                    cached by the
            model)    sentences  write                                     ledger's clock
```

- **The model reads, decides and writes text. Code verifies and computes.** Every addition cites a document sentence, a ledger record or a Wikidata fact, and an uncited one goes back with the reason. Labels, counts, figures, coordinates, layout and ranking are code's.
- **One writer.** Every write goes through one Durable Object and an append-only change log, so nothing races and nothing is lost.
- **Durable sessions.** Each agent is a Workflow whose every model turn is a retried step. A crash resumes at the last turn.
- **An auditor on a stronger model** rereads stories, applies safe fixes with an undo, and proposes the rest to the owner. A blind sample re-judges claims and measures how far labels lean by bloc.
- **Corrections teach.** The owner's corrections become cases; a teacher agent turns recurring ones into prompt changes, each replayed against real work before the owner approves it.

It runs on Cloudflare: Workers, D1, R2, Queues, Workflows and Durable Objects, declared with [Alchemy](https://alchemy.run). The web app is TanStack Start; the API is Hono, oRPC and Better Auth; the schema is Drizzle. [docs/architecture.md](docs/architecture.md) is the full account.

## Run it locally

Node 24 and pnpm 10. No keys, no cloud account:

```sh
pnpm install
pnpm demo
```

That fills a local database with a fixture ledger of ten stories and serves the reading app at <http://localhost:3001>. It also prints a local owner's sign-in, for the console and the correction tools. The fixture's claims, events and entities are the pipeline's own output on documents captured in October 2026; its story texts were written by hand to the editors' contract, as the reference the interface was designed against. The screenshots above are of it. [docs/development.md](docs/development.md) covers the rest, including deploying your own.

## Layout

```
apps/
  pipeline    capture, the agents' Workflows, the Ledger writer
  server      the API
  web         the reading app and the owner's console
  native      the phone app (Expo): reading, without the owner's tools
packages/
  domain      the pure rules of the record: citations, trust rules, agent contracts
  agents      the session harness, and each agent's prompts and spec
  store       the ledger in D1: filing, editing, corrections, audits
  views       records to pages: the assembler, tiles, geometry
  api  db  auth  ui  infra
tools/
  qa          visual QA, the local demo and seed, API tests
  bench       the reader benchmark
docs/         product, architecture, design, writing, findings, and more
```

## Status

Built in October 2026 by one person working with coding agents. Capture, the agents, the ledger, the web app and the owner's tools all work, and were measured in trials that [docs/findings.md](docs/findings.md) records with their numbers. The pipeline has not yet run continuously, 19 sources wait on a browser-rendering switch that is off, and the native app covers reading but not the owner's tools. [docs/roadmap.md](docs/roadmap.md) says exactly what is and is not done.

## Documentation

|  |  |
| --- | --- |
| [Product](docs/product.md) | What it is, the editorial lens, the trust model |
| [Architecture](docs/architecture.md) | Storage, the write path, the agents, the read path |
| [Sources](docs/sources.md) | What it reads and the bar a source must meet |
| [Design](docs/design.md) and [Writing](docs/writing.md) | The standards for the interface and the prose |
| [Learning](docs/learning.md) and [Playground](docs/playground.md) | How prompts improve, and how models are compared |
| [Findings](docs/findings.md) | What trials measured |
| [Operations](docs/operations.md) and [Development](docs/development.md) | Running a deployment; working on the code |

## Licence

[MIT](LICENSE).
