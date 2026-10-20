# How World Ledger is built

The system that turns captured documents into the ledger and the ledger into what a reader sees. [AGENT-LOOP-PLAN.md](AGENT-LOOP-PLAN.md) says what the product does and why. [DESIGN.md](DESIGN.md) governs the interface, [WRITING.md](WRITING.md) the words, and this file the machinery.

Written 20 Oct 2026 for the lean-loop rebuild. The owner asked for the system to be re-architected from scratch, with every legacy part removed: the classic pipeline, ledger versions, and the classic reader, console and native screens. Only parts that are fit for purpose were kept. They are named in §2.

---

## 1. Principles

1. **Records are the truth; everything a reader sees is a projection.**
   - History is append-only (D3): every write is a change in the log.
   - Every edition of a story's text is kept.
   - Pages are rebuilt from records by code, never edited.
2. **The model reads, decides and writes text. Code verifies and computes.**
   - Every model addition cites a document sentence, a ledger ID or a Wikidata fact, and code checks it.
   - Labels, counts, figures, coordinates, layout and ranking are code's.
3. **One writer.** Every ledger write goes through one Durable Object, so nothing races:
   - no creation gate;
   - no per-event integrator;
   - no duplicate created by two documents at once.

   About 1,000 documents a day is a few writes a minute, far inside one object's capacity.

4. **Durable sessions.** An agent session is a Workflow:
   - each model turn is a step, retried on its own;
   - the conversation lives in R2, so steps stay small;
   - a crash resumes at the last turn, never at the start.
5. **Pages are computed when the ledger changes, not when they are read.**
   - A write marks what it touched.
   - A projection task rebuilds the story, entity and topic pages and the home cards.
   - A page read is one fetch.
6. **Pure where possible.**
   - Rules, validation, sentence splitting, the assembler, tiles and geometry are pure TypeScript in packages, tested without Workers.
   - Workers hold only bindings and orchestration.
7. **One model path.**
   - Every call goes through the harness in `packages/agent`, on OpenRouter through AI Gateway.
   - Each turn is recorded with tokens, reasoning, cost, latency and the serving provider.
   - There is no fallback model (D29).

## 2. Layout

```
apps/pipeline    Worker: cron, capture (kept), agent Workflows, the Ledger writer DO, projections, FeedHub
apps/server      Worker: Hono + oRPC + Better Auth; reader and owner routers over projections
apps/web         TanStack Start: the reader at /, the slim console at /console
apps/native      Expo: the reader, at parity

packages/ledger  Domain core, pure: ids, keys, sentences, citations, taxonomy, trust rules-5,
                 the contracts agents submit, and their validation
packages/agent   The session harness: OpenRouter client, turns, tools, submit validation, self-check
packages/reader  Projections, pure: records → views, tiles and packing, geometry (built for /next)
packages/db      Drizzle schema and migrations for the one D1: auth, sources, documents, ledger
packages/api     oRPC routers
packages/auth    Better Auth config
packages/qa      Visual QA (Puppeteer) and D1 tools
packages/infra   Alchemy stack
packages/ui      Shared components; tokens move here for web and native
```

**Kept from before the rebuild,** because each is proven and self-contained:

- capture (`apps/pipeline/src/ingest`): discovery, fetch, Browser Run, article extraction, source trims, near-duplicates, sweep;
- the source registry and its vetting history;
- auth and invites;
- the infra stack;
- the trust rules, ported as rules-5 (§6).

**Removed:**

- the classic stages: triage, extract, resolve, place, gate, integrate, narrate, assess, theses, dedupe and backlog;
- ledger versions: slots, the site switch, the extra databases and the vector indexes;
- the old `llm`, `ledger` and `evals` packages;
- the classic reader, admin console and native screens;
- the classic ledger tables.

## 3. Storage

**One D1** (D23). It holds auth, settings, sources and documents (capture), plus the ledger tables below.

**R2** (`documents`) holds:

- `documents/{id}.txt`: bodies;
- `sessions/{id}.json`: session transcripts;
- `views/{kind}/{id}.json`: page projections.

**Search** is SQLite FTS5 in D1, with no vector index. Candidate retrieval is by shared entities and time first, then lexical search. Agents search further through tools when unsure. Vectors come back only if trials show misses that words and entities can't catch.

**Ledger tables.** IDs are time-sortable (`prefix_` + base-36 time + random). Times are epoch milliseconds.

| Table | Holds |
| --- | --- |
| `entity` (`ent_`) | type, name, name key, Wikidata QID (unique), one-line description, Wikidata description, country, image, coordinates, merged into, visibility |
| `entity_alias` | Alias key → entity, with language |
| `topic` (`tp_`) | Slug, name |
| `story` (`st_`) | Status, significance, current edition, dirty since, last material change, merged into, visibility |
| `story_topic`, `story_link` | Topic membership; typed links between stories |
| `event` (`ev_`) | Story, headline, type and family, place entity and label, country, time and precision, impact, scheduled, background, merged into, visibility |
| `event_entity`, `event_link` | Roles; typed links between events |
| `claim` (`cl_`) | Event, proposition, modality, central, self-attested, high-impact kind, quantity, time and precision, label, evidence key of its last judgement, merged into, visibility |
| `claim_relation` | contradicts, competes or refines |
| `assertion` (`as_`) | Claim, document, source, actor entity or label, relay chain, stance, cited sentence numbers, optional quote, verbatim text and English translation, offsets, visibility |
| `assessment` | Append-only, per claim: judged dimensions, incentives, rationale, label, rules version, evidence key, session |
| `relation` (`rel_`) | Subject, type, object, valid from and to, precision, proposed-type reason, label, visibility |
| `relation_claim` | Relation, claim, backs or disputes |
| `edition` | Append-only text per story, entity or topic. A story's edition is its whole editorial: title, standfirst, blocks, event headlines, template, significance, status. The current edition is the latest. |
| `update` (`up_`) | The feed: story, event, kind (new, development, corroborated, contested, correction, relation), headline, claims, material |
| `marker` (`mk_`) | Subject, kind, origin (rule or model), reason, evidence, priority, model's note, status, dismissal reason |
| `correction` (`cor_`) | Subject, action (hide, delete, audit_edit, undo), payload, status (applied, proposed, rejected), author, reason |
| `change` | The write log: ledger clock, actor (session or user), kind, IDs touched |
| `session`, `turn` | Each agent session and each model turn, with usage and outcome |
| `story_card` | Projection: the home card and ranking inputs per story |
| `search` | FTS5 over names, aliases, titles, headlines and propositions |

**Hide and delete** set the subject's visibility and append a correction. Undo appends another correction. A hidden record still counts toward standings; a deleted one doesn't count anywhere (§3.12 of the plan).

## 4. The write path

```
cron (1 min) ─► new captured documents ─► ReadDocument Workflow (one per document)
                                               │ turns: scope → read → file → check
                                               ▼
                                     Ledger DO (single writer) ── D1 batch + change log
                                               │ marks stories/entities dirty, enqueues projections
                                               ├─► alarm: dirty story quiet ≥ 3 min ─► EditStory Workflow
                                               │         (high impact: 30 s)          turns: judge → write → check
                                               ├─► dirty entity, material change ─► EditEntity Workflow
                                               └─► tasks queue: project(story | entity | topic | home)
owner ─► console ─► Audit Workflow (tier 1) ─► Ledger DO (safe fixes; proposals for the rest)
```

**The Ledger DO** is one global object. It exposes:

- `file`, for a reader's filing;
- `edit`, for an editor's judgements, merges and edition;
- `profile`;
- `correct`, for owner and auditor corrections;
- `audit`.

**Each call does the following:**

1. Validates against current state.
2. Writes one D1 batch.
3. Appends a `change` row with the next ledger clock.
4. Marks what it touched dirty.
5. Returns a receipt.

The calls are idempotent by session and turn: a replayed call returns the first receipt.

**Freshness.** A reader session records the ledger clock when it loads candidates. If events or stories sharing its entities and time window were created after that, `file` returns them. The session then gets one turn to confirm or switch, so two documents about one happening converge without a lock.

**Scheduling** lives in the DO's alarm:

- dirty stories get an editor once quiet, or sooner on high impact;
- at most one editor runs per story; a write during an edit re-marks the story dirty;
- entities follow the same pattern on a slower clock.

**Budget:**

- the daily cap (`DAILY_BUDGET_USD`, $20) is summed from `turn`;
- at 100%, new reader sessions wait and editors run only for stories with high impact;
- capture never pauses.

## 5. The harness (`packages/agent`)

A **session** is one conversation:

- stable system prompt;
- reference material;
- the document or story;
- phases.

Each **phase** has:

- instructions;
- read tools;
- one `submit_<phase>` tool whose input is a zod schema plus a validator.

**The loop:**

1. Send the conversation.
2. Answer read tools.
3. Validate the submission. The rejection answer quotes exactly what failed ("s41 does not contain 'killed 13'; s41 reads: …"), and the model resubmits only the fixes.
4. When the phase is accepted, append the next phase's instructions.

The last content phase is always followed by the **self-check** (plan §6). Code lays out the output beside its evidence and asks the questions; the model answers `confirm` or submits fixes.

**Rules:**

- **The conversation only grows,** so the prompt prefix stays cached across turns.
- **One turn budget per session.** A session over budget ends `failed` with a marker.
- **Refusals and moderation stops are final.** They write a marker and are not retried.
- **Output cut off by the token limit** retries once at the next lower effort.
- **Rate limits and server errors** back off inside the step; the Workflow retries the step.
- **Each turn is recorded:** model, serving provider, effort, input, cached, output and reasoning tokens, cost, latency, stop reason, and whether the submission was accepted.
- **The harness is runtime-free:** fetch, transcript storage and clock are injected. The same session runs in a Workflow step and in a local trial script.

**Tiers** are configured in one place (`packages/agent/src/tiers.ts`):

| Tier | Model | Used for |
| --- | --- | --- |
| 1 | Chosen by trial: GPT-6.1 Sol (medium) or Claude Sonnet 5.5 | Auditor |
| 2 | `meta/muse-spark-1.3-contributor`, high effort | Read, file, judge, write |
| 3 | The same, low effort | Scope |

## 6. Agents

**Reader** (`ReadDocument`, one per document):

| Phase | Model gets | Model submits | Code checks and does |
| --- | --- | --- | --- |
| scope (tier 3) | The document as numbered sentences | In scope, and why | Out of scope: the document ends `skipped` |
| read | Plus the roster: known entities whose names occur in the text | Mentions (roster ID or a new entity), occurrences, claims with assertions citing sentence numbers and optional quotes, relations the document states | Sentence numbers exist; quotes occur in their sentences; IDs exist; enums hold. Then loads candidates: events sharing entities within the time window with their claims, their stories, relations among the document's entities |
| file | Plus the candidates; tools to search the ledger and Wikidata and to read an event, story or entity | Per occurrence: attach, new event in a story, or new story. Per claim: same as, rival of, refines, or new. New entities with QIDs. Relation backing. Headline per material update. Markers | Time and family guards; IDs in candidates or found by tools; one decision per item |
| check | Each claim beside its sentence; each decision beside what it attached to | Confirm, or fixes | Then `Ledger.file`; a freshness conflict gets one more turn |

**Story editor** (`EditStory`, one per story revision):

| Phase | Model gets | Model submits | Code checks and does |
| --- | --- | --- | --- |
| judge | The whole story: events, claims with assertions and quotes, current labels, the last edition, relations, likely related stories | Dimensions and incentives for every new or changed claim. Relinks between claims filed in parallel. Merges of young duplicate events or stories (minutes old, high confidence) | Rules-5 derive labels; evidence keys skip unchanged claims |
| write | Plus the new labels | The edition: title, standfirst, statements, blocks, event headlines, template, significance, status, topics, story links, analysis. Markers | Every citation, link, block reference and size; WRITING.md §7 budgets |
| check | Each sentence beside its claims and their standings | Confirm, or fixes | Then `Ledger.edit` |

**Entity editor** (`EditEntity`):

- writes a profile citing claims and Wikidata facts;
- keeps relations up: dates and backing claims;
- proposes duplicates.

An exact QID match merges in code; anything else goes to the auditor.

**Auditor** (`Audit`, started by the owner, tier 1):

- **modes:** since the last audit, one subject, or a random sample;
- in sample mode it re-judges claims blind, and agreement with the editor plus symmetry between mirrored parties form the score;
- safe fixes go through `Ledger.audit`; risky ones become proposals with the exact diff.

**Trust (rules-5)** is decided with the owner on 20 Oct:

- rules-4 unchanged, plus a fifth label `one_bloc` ("Within one bloc", ◉);
- `one_bloc` applies to claims about the world backed only from one bloc;
- the editor judges every new or changed claim;
- relations take their standing from their claims by rule.

## 7. The read path

**Projections:**

- A `project` task rebuilds:
  - a story's view in R2;
  - its home card in `story_card`;
  - the pages of its entities and topics.
- The assembler is `packages/reader`, fed the story's records and current edition.
- Home is built from the cards (ranked at read time with recency), the latest `update` rows and scheduled events.

**API** (`packages/api`):

- `reader.home`, `reader.story(id)`, `reader.entity(id)` and `reader.topic(id)` return projections;
- `reader.graph(center, depth, filters)` queries relations;
- `reader.peek(ref)` returns a small view, from a projection where one exists;
- `reader.search(q)` uses FTS5;
- `reader.feed(cursor)` pages the feed;
- `owner.*` serves the console and inline tools.

**Live:**

- FeedHub pings changed story IDs over a hibernating WebSocket;
- an open page shows the new-updates pill;
- clients re-read.

## 8. Failure model

- No document is dropped silently. Each ends `processed`, `skipped` (with the reason) or `failed` (with a marker).
- Sessions are Workflow instances keyed by subject and revision, so a retry never starts a second.
- Writes are idempotent by session and turn.
- A session stuck past its deadline ends `failed`.
- A cron sweep settles stale work.
- Prompt inputs escape `<`, `>` and `&` in source text; quotes are verified against the raw text.

## 9. Local development and trials

- **Trials run locally** against a Miniflare D1 that has the real migrations applied, with real model calls. They are read call by call (owner, 19 Oct).
  - `packages/agent/scripts/trial.ts` takes captured documents from canary, runs sessions, and saves each transcript.
  - Local writes go through the same `applyFiling` and `applyEdition` functions the DO calls.
- **Canary is frozen until cut-over.** The owner confirms the cut-over deploy, which drops the classic tables and the slot databases.
