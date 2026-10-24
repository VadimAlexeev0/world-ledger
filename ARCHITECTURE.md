# How World Ledger is built

The system that turns captured documents into the ledger and the ledger into what a reader sees. [AGENT-LOOP-PLAN.md](AGENT-LOOP-PLAN.md) says what the product does and why. [DESIGN.md](DESIGN.md) governs the interface, [WRITING.md](WRITING.md) the words, and this file the machinery. [FINDINGS.md](FINDINGS.md) records what trials have measured, and why the machinery is as it is.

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
   - each model turn is one step, retried on its own;
   - a step returns only what its turn added (new messages, memory, results), as JSON text; the engine replays cached steps on resume, so the conversation rebuilds without extra storage;
   - a turn whose output passes 512 KiB (half the 1 MiB step limit), such as a long document's reasoning or candidates, is kept in R2 and its step returns a pointer that every replay follows;
   - a crash resumes at the last turn, never at the start;
   - Workflows bill CPU time, not the minutes spent waiting on a model, and give retries, timeouts and an instance per subject for free;
   - when a session ends, its transcript is archived to R2 for the console.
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
- `sessions/{id}.json`: transcripts of finished sessions;
- `sessions/{id}/steps/{step}.json`: a session's step outputs too large for the Workflow engine;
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
| `relation` (`rel_`) | Subject, type, object, valid from and to, precision, proposed-type reason, label, merged into, visibility |
| `relation_claim` | Relation, claim, backs or disputes |
| `edition` | Append-only text per story, entity or topic. A story's edition is its whole editorial: title, standfirst, blocks, event headlines, template, significance, status. The current edition is the latest. |
| `feed_entry` (`up_`) | The feed: story, event, kind (new, development, corroborated, contested, correction, relation), headline, claims, material |
| `marker` (`mk_`) | Subject, kind, origin (rule or model), reason, evidence, priority, model's note, status, dismissal reason |
| `correction` (`cor_`) | Subject, action (hide, delete, audit_edit, undo), payload, status (applied, proposed, rejected), author, reason |
| `change` | The write log: ledger clock, actor (session or user), kind, idempotency key, IDs touched, and the receipt a replay returns |
| `agent_session`, `agent_turn` | Each agent session and each model turn, with usage and outcome |
| `story_card` | Projection: the home card and ranking inputs per story |
| `search` | FTS5 over names, aliases, titles, headlines and propositions |

**Hide and delete** set the subject's visibility and append a correction. Undo appends another correction and restores the visibility the latest standing correction found. A hidden record still counts toward standings; a deleted one doesn't count anywhere (§3.12 of the plan). `correct` in `packages/store` writes all three as one batch, idempotent by the caller's key; through `Ledger.correct` the story goes back to its editor and FeedHub pings open pages.

## 4. The write path

```
capture queue: document fetched ──┬─► ReadDocument Workflow (one per document, keyed by its ID)
cron (5 min): sweep, still waiting ┘           │ turns: scope → read → file → check
                                               ▼
                                     Ledger DO (single writer) ── D1 batch + change log
                                               │ marks stories/entities dirty, enqueues projections
                                               ├─► alarm: dirty story quiet ≥ 3 min ─► EditStory Workflow
                                               │         (high impact: 30 s)          turns: judge → write → check
                                               ├─► dirty entity, quiet ≥ 15 min ─► EditEntity Workflow
                                               └─► tasks queue: project(story | entity | topic | home)
owner ─► console ─► Audit Workflow (tier 1) ─► Ledger DO (safe fixes; proposals for the rest)
```

**Starting readers.** Capture's queue consumer starts a reader the moment it fetches a document, so the cron adds nothing to the time from fetch to feed. The cron runs every five minutes:

- it discovers new links, reading every source's feeds and listing pages (some in a browser), so a one-minute cron would read every source five times as often for no gain;
- it sweeps up fetched documents with no reader after ten minutes: ones capture failed to start, and ones that waited for the gate.

A reader starts only when the gate is open:

- a model key is set;
- the owner's live-processing switch is on (`setting.live_processing`), and the document was captured since it was turned on;
- the day's budget is unspent (below).

**Read now** (owner, 21 Oct 2026). While the switch is off, the owner can pick captured documents in the console, up to 20 at a time, and have them read at once. They go through the same ReadDocument Workflows, under the same model key and daily budget; only the switch is not asked. For three hours after (`READ_NOW_HOLD_MS`, `setting.read_now_until`), the editors follow what was filed as they would live: the Ledger DO's story and entity gates open while that hold lasts. The sweep never takes the hold for the switch, so nothing else starts by itself (`apps/pipeline/src/reader/read-now.ts`).

**Edit again** (owner, 21 Oct 2026). The owner's menu on a story starts its editor now, through the Ledger DO's `reedit` and the EditStory Workflow, as after a filing but without the quiet spell; a story whose editor still runs waits in `ready`. It is gated like Read now and holds the editors' window too (`apps/pipeline/src/editor/again.ts`).

**Requests through the database** (owner, 21 Oct 2026: trials run on the production ledger). Whoever may write a stage's D1 can ask for Read now and Edit again without the console: `setting.owner_request` set to `{"read": [document IDs], "edit": [story IDs], "entities": [entity IDs]}` is taken up by the next cron through the same paths (entities go to their editors after the usual quiet spell, as after a filing), and `setting.owner_request_done` says how it went (`apps/pipeline/src/owner-request.ts`).

**The Ledger DO** is one global object. It exposes:

- `file`, for a reader's filing;
- `edit`, for an editor's judgements, merges and edition;
- `profile`;
- `correct`, for owner corrections and undoing auditor edits;
- `audit`, for the auditor's findings;
- `decide`, for the owner's approval or rejection of a proposal.

**Each call does the following:**

1. Validates against current state.
2. Writes one D1 batch.
3. Appends a `change` row with the next ledger clock.
4. Marks what it touched dirty.
5. Returns a receipt.

Calls run one at a time, so a D1 round trip cannot let a second filing in between the first's freshness check and its write. Each call is idempotent by its key: a filing's `change` row is keyed `file:<document>` and holds its receipt, so a replayed call returns the first receipt and writes nothing.

**Filing** (`fileDocument` in `packages/store`) is a pure planner and a runner:

- References are checked against the ledger as it is, following `merged_into`.
- Entities resolve at write time:
  - a roster ID or an `existing` decision is that entity;
  - a new entity whose QID the ledger holds, or with one exact match of name and type, is that entity, and an entity without a QID learns the new one;
  - an exact match holding a different QID is a namesake and stays apart;
  - several matches file under the oldest and raise an `ambiguous_entity` marker.
- One D1 batch writes the rest: stories, events and participants, claims and assertions, claim relations, relations and their backing, feed entries, markers, search rows, the document's `processed` status and the `change` row.

**Freshness.** A reader session records the ledger clock when it loads candidates. Before writing, the writer looks at the events created after that clock (not ones that merely gained a report) that share an entity with an occurrence the filing opens, inside its time window. If there are any, `file` returns them and writes nothing. The session gets a turn in its check phase, with those events beside what it filed, and confirms or switches; it files again acknowledging that clock. Sessions filing at once can overtake each other more than once, so a session gets up to three such turns (`CONFLICT_TURNS`); a conflict past the third is filed regardless, and the story editor's young-merge catches what is left. Two documents about one happening converge without a lock.

**Refused filings.** A filing whose references no longer hold is refused with the reasons and the IDs that are gone, such as an event deleted since the session saw it or a `same_as` claim of another event. The session gets one more turn in its check phase, with the reasons and the ledger's current candidates, and the gone IDs are withdrawn from what it may use. A second refusal fails the document with a marker.

**Scheduling** lives in the DO, with its state in the object's own SQLite: it is private to the writer and must be strongly consistent, while D1 holds the records every reader reads. It keeps which stories and entities are dirty, since when and at what impact; which are quiet enough for an editor; and which filings it has already marked. The alarm:

- gives a dirty story its editor once it has been quiet for 3 minutes, or 30 seconds when its news is high or critical impact;
- gives an entity its editor after 15 minutes quiet;
- allows at most one editor per story; a write during an edit re-marks the story dirty.

The editors are not built yet. Their hooks (`startEditStory`, `startEditEntity` in `apps/pipeline/src/ledger/ledger.ts`) start nothing, and quiet subjects wait in `ready`.

**Budget:**

- the daily cap (`DAILY_BUDGET_USD`, $20) is summed from `agent_turn` costs since midnight UTC;
- at the cap, sessions already running finish, and new documents stay `fetched` and wait: the sweep starts them on the next UTC day, and the backlog's 24-hour expiry is suspended while the gate is shut;
- the owner is emailed once a day when the cap is reached;
- at the cap, editors run only for stories with high impact;
- capture never pauses;
- a stage on Command Code also keeps that provider's turns under `COMMANDCODE_DAILY_USD`, spread evenly over the day and an hour ahead (`pacedCap`), because its plan meters a month of credit. The sweep of such a stage reads one document at a time, starting the newest waiting one, of those captured since the switch went on, only once the last reader has finished (a reader running over an hour counts as stuck), and reaching the pace shuts the gate without an email (`apps/pipeline/src/budget.ts`). What it does not read is never expired: it waits as `fetched` for a later batch (owner, 24 Oct 2026).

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

- **The prefix never changes:** the system prompt, the opening and the tool list (every phase's tools, offered on every turn) stay the same for the whole session, so they are cached once and read back at a tenth of the price or less. Code answers a call to another phase's tool with the tools this phase takes.
- **A phase can start fresh.** The file and check phases begin from the opening alone, with the record rendered into their instructions; earlier turns are archived for the transcript. Each prompt then holds what the phase needs, which keeps it short: Claude Haiku 5.5 charges five times as much for a request past 100k prompt tokens, and a read of a long document with its thinking passed 140k before this.
- **Reasoning goes back as each provider needs it:** Anthropic's thinking blocks return unchanged and in order (dropping old ones is allowed only oldest first, and a fresh phase drops them all); Muse's reasoning returns only within the exchange in progress.
- **One turn budget per session.** A session over budget ends `failed` with a marker.
- **Refusals and moderation stops are final.** They write a marker and are not retried.
- **Output cut off by the token limit** is answered with a request to submit in smaller parts; effort is never lowered.
- **Every turn resends the conversation, and caching is unreliable,** so turns are the cost to cut:
  - code puts everything it can predict into the phase message (candidates, their claims, Wikidata matches for new entities), so a read tool is an escape hatch, not a step;
  - read tools are few and their answers complete, and the model is told to make all its lookups in one turn;
  - code corrects what it safely can and says so in the acceptance (decisions nothing needed, exact repeats, keys it merged itself), and rejects only judgements;
  - a rejection names exactly what failed and shows the text it failed against.
- **Rate limits and server errors** back off inside the turn; the Workflow retries the step.
- **Each turn is recorded:** model, serving provider, effort, input, cached, output and reasoning tokens, cost, latency, stop reason, and whether the submission was accepted.
- **Dates follow the publisher's calendar.** Everything is stored and computed in UTC; a document's "today" and "on Tuesday" are read on its source country's local calendar, which the opening states with the weekday.
- **The harness is runtime-free:** a session's state is plain JSON that moves one turn at a time (`advance`). The same session runs as Workflow steps and in a local trial script.

**Tiers** are configured in one place (`packages/agent/src/tiers.ts`):

| Tier | Model | Used for |
| --- | --- | --- |
| 1 | `claude-opus-5-5` on Anthropic, direct through the gateway (owner, 20 Oct), medium effort | Auditor, benchmark judge |
| write | `claude-haiku-5-5` on Anthropic through the gateway (owner, 21 Oct), medium effort | The story editor's write and check phases |
| 2 | `meta/muse-spark-1.3-contributor` on OpenRouter through the gateway, high effort | Read, file, judge; the entity editor |
| 3 | The same, low effort | Scope |

The owner chose Muse for extraction on 20 Oct: on two rubrics it read as well as Haiku, Sonnet and Opus, at the lowest cost ([FINDINGS.md](FINDINGS.md) §2). After the writing benchmark the owner chose Haiku for the story editor's writing (21 Oct), paid from the Anthropic credit; its judging stays on Muse, so each edition's judgements and words come from different families. An edition costs about $0.022–0.024 on Haiku against $0.007–0.015 on Muse.

Each tier names its provider, and one model function routes each request to that provider's client (`routeModels`). The Anthropic client speaks the Messages API behind the same interface: thinking blocks travel as reasoning, the prefix is cached, and cost is computed from list prices because the API returns none.

**Caching.** Muse is served by one provider (Meta), which caches prompts implicitly; a cached read costs 2% of fresh input. Every request carries the session's ID as `session_id`: in a probe (20 Oct) the cache hit 11 of 12 turns with it and 8 of 12 without.

**A stage can run its own graph on other models** (owner, 24 Oct 2026). A profile in `tiers.ts` moves some tiers to another provider, `MODEL_PROFILE` names the stage's profile, and the model client carries it into every session. The `cc` stage has its own D1, bucket, workers and site (cc.worldledger.co.uk):

- its `commandcode` profile reads, files and judges on DeepSeek V4.1 Flash through Command Code's provider API (`packages/agent/src/commandcode.ts`), and writes on Haiku and audits on Opus as production does;
- Command Code is reached through the AI Gateway as the custom provider `custom-commandcode`, so its calls are logged with the rest; replies carry no cost, so code prices each turn from the list prices, double at DeepSeek's weekday peak hours;
- it captures nothing: each cron copies the documents production fetched since the last copy, row and body, as `fetched` (`apps/pipeline/src/ingest/mirror.ts`); production's D1 and bucket are bound to it read-only by use, through alchemy refs, and nothing writes to them.

## 6. Agents

**Reader** (`ReadDocument`, one per document):

| Phase | Model gets | Model submits | Code checks and does |
| --- | --- | --- | --- |
| scope (tier 3) | The document as numbered sentences | In scope, and why | Out of scope: the document ends `skipped` |
| read | Plus the roster: known entities whose names occur in the text | Mentions (roster ID or a new entity), occurrences, claims with assertions citing sentence numbers and optional quotes, relations the document states; in parts of about 40 claims, the last marked done | Sentence numbers exist; quotes occur in their sentences; IDs exist; enums hold; part_of folds into its root. Then loads candidates: events sharing entities within the time window with their claims, their stories, relations among the document's entities, and Wikidata matches for each new entity by name and by the document's own wording, unless its one exact ledger match already holds a QID |
| file | Plus the candidates; `search_ledger`, `read_record` (an event or a story) and `search_wikidata` for when the candidates leave it unsure | Per occurrence: attach, new event in a story, or new story. Per claim: same as, rival of, refines, or new. New entities with QIDs. Relation backing. Headline per material update. Markers | Tidies what it safely can; time and family guards; IDs in candidates or found by tools; one decision per item |
| check | Each claim beside its sentence, with its modality, date and quantity; each decision beside what it attached to; the substantive sentences no claim cites; what code noticed (`notice-read.ts`: speech in the outlet's voice, a missing relay, a date its sentence contradicts or a report's date given to the act, a range or approximation recorded as exact, an accusation recorded as fact, something still to come with no scheduled occurrence) | Confirm, or fixes as patches | Then `Ledger.file`; a freshness conflict or a refused filing gets one more turn |

A typical document takes four turns: scope, read, file, check. Long documents add read parts; a doubtful filing adds one round of lookups.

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

**Auditor** (the `Audit` Workflow, started by the owner, tier 1):

- **Modes** (`AuditParams`):
  - one story;
  - every story edited since the last "since" audit, newest first, at most eight;
  - a random sample.
- **A story audit** reads the story as its editor saw it, with the current edition. It reports findings under eight checks (misattribution, neutralized wording, missed central claims, broken relations or wrong entity types, duplicates, misstated standing, incoherent links, new relation types), each with its exact edit: a prose fix quoting the sentence it replaces, a relink, merge, move, hide or retype. A self-check turn follows. Code resolves the keys and checks each prose fix as the editor's sentences are checked, refusing the precise notices (an outlet named for its own report, mixed standings, a party's claim told as fact).
- **Safe fixes are applied by `Ledger.audit`, in one batch:** prose fixes in the current edition (a sentence changed since is proposed instead), entity retypes, and rival claim links. Each sits beside an applied correction that records what it changed, so `correct` can undo it exactly. Pages refresh; a story goes back to its editor only when its evidence changed.
- **Everything else becomes a proposed correction** with its exact edit: merges, moves, same_as links and hides. The owner approves or rejects it through `Ledger.decide`. An approval writes the edit with the editors' own merge statements, and an approved hide can be undone; merges and moves cannot.
- **In sample mode** it re-judges a sample of a story's judged claims blind: the story with labels, judgements and edition removed, by the editor's own rules on the auditor's tier. Code settles the labels and scores agreement with the editor, overall and per dimension, and keeps the last score for the console (`audit_last_sample`). It also adds the sample's claims to a running tally by the bloc of the outlets that back each claim (`audit_symmetry`). For each bloc the console shows how far the editor's labels lean from the blind auditor's, in steps along the labels, and the widest gap between two blocs with at least eight sampled claims. An editor harsher on one bloc's claims than another's, against the same blind judge, shows as that gap; 0 is even. Mirrored evaluation bundles (BASELINE.md §8) remain the offline test.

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
- Sessions are Workflow instances keyed by agent, subject and revision, so starting one twice is a no-op.
- Writes are idempotent by key: a filing by its document, so a replayed call returns the first receipt and writes nothing.
- A session stuck past its deadline ends `failed`.
- A cron sweep settles stale work.
- Prompt inputs escape `<`, `>` and `&` in source text; quotes are verified against the raw text.

## 9. Local development and trials

- **Trials run locally** against a Miniflare D1 that has the real migrations applied, with real model calls. They are read call by call (owner, 19 Oct). Whatever a trial settles goes into [FINDINGS.md](FINDINGS.md) (owner, 20 Oct).
  - `packages/agent/scripts/trial.ts` takes captured documents from canary, runs sessions, and saves each transcript.
  - Local writes go through the same functions the DO calls: `fileDocument` (`packages/store`) now, and the editor's apply function once it is built. The reader's ports over a local D1 are `readerPorts`.
- **Canary is frozen until cut-over.** The owner confirms the cut-over deploy, which drops the classic tables and the slot databases.
