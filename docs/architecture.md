# How World Ledger is built

The system that turns captured documents into the ledger, and the ledger into what a reader sees. [product.md](product.md) says what the product does and why. [design.md](design.md) governs the interface, [writing.md](writing.md) the words, and this file the machinery. [findings.md](findings.md) records what trials measured, which is why the machinery is as it is.

Everything runs on Cloudflare: Workers, D1, R2, Queues, Workflows and Durable Objects, declared in one Alchemy program (`packages/infra/alchemy.run.ts`).

## 1. Principles

1. **Records are the truth; everything a reader sees is drawn from them.**
   - History is append-only: every write is a change in the log.
   - Every edition of a story's text is kept.
   - Pages are assembled from records by code, never edited.
2. **The model reads, decides and writes text. Code verifies and computes.**
   - Every model addition cites a document sentence, a ledger ID or a Wikidata fact, and code checks it.
   - Labels, counts, figures, coordinates, layout and ranking are code's.
3. **One writer.** Every ledger write goes through one Durable Object, so nothing races: no creation gate, no lock, no duplicate created by two documents arriving at once. About 1,000 documents a day is a few writes a minute, far inside one object's capacity.
4. **Durable sessions.** An agent session is a Workflow:
   - each model turn is one step, retried on its own;
   - a step returns only what its turn added (new messages, memory, results), as JSON text; the engine replays cached steps on resume, so the conversation rebuilds without extra storage;
   - a turn whose output passes 512 KiB (half the step limit), such as a long document's reasoning, is kept in R2 and its step returns a pointer that every replay follows;
   - a crash resumes at the last turn, never at the start;
   - Workflows bill CPU time, not the minutes spent waiting on a model, and give retries, timeouts and an instance per subject;
   - when a session ends, its transcript is archived to R2 for the console.
5. **A page is assembled once per change of the ledger.** Every write moves one clock. A view drawn at that clock is shared by every reader until the next write (§7).
6. **Pure where possible.** Rules, validation, sentence splitting, the assembler, tiles and geometry are pure TypeScript in packages, tested without Workers. Workers hold only bindings and orchestration.
7. **One model path.** Every call goes through the harness in `packages/agents`, through the AI Gateway, and each turn is recorded with tokens, reasoning, cost, latency and the serving provider. There is no fallback model: when a provider is down, work waits.

## 2. Layout

```
apps/
  pipeline    Worker: schedule, capture, the agents' Workflows, the Ledger writer, FeedHub
  server      Worker: Hono + oRPC + Better Auth; the reader's and the owner's API
  web         TanStack Start: the reading app at /, the owner's console at /console
  native      Expo: the reading app for phones

packages/
  domain      The pure rules of the record: IDs, keys, sentences, citations, vocabulary,
              the trust rules, and the contracts agents submit with their validation
  agents      The session harness, and a folder per agent: its prompts and its spec
  store       The ledger in D1: filing, editing, corrections, audits, cases, prompt history
  views       Records → views, pure: the assembler, tiles and packing, geometry, formatting
  api         oRPC routers and the loaders that read a view's records from D1
  db          Drizzle schema and migrations for the one D1
  auth        Better Auth configuration
  ui          Design tokens for web and native, and shared components
  infra       The Alchemy stack

tools/
  qa          Visual QA (Puppeteer and axe), the local seed, API tests, D1 access
  bench       The reader benchmark
  tsconfig    The shared TypeScript configuration
```

Dependencies run one way: `domain → agents → store → pipeline` on the write side, `domain → views → api → server, web` on the read side.

## 3. Storage

**One D1.** It holds auth, settings, sources and documents (capture), plus the ledger tables below.

**R2** (`documents`) holds:

- `documents/{id}.txt`: bodies;
- `sessions/{id}.json`: transcripts of finished sessions;
- `sessions/{id}/steps/{step}.json`: a session's step outputs too large for the Workflow engine;
- `playground/…`: the playground's snapshots and transcripts ([playground.md](playground.md) §4).

**Search** is SQLite FTS5 in D1, with no vector index. Candidates are found by shared entities and time first, then by words. Agents search further through tools when unsure.

**Ledger tables.** IDs are time-sortable (`prefix_` + base-36 time + random). Times are epoch milliseconds.

| Table | Holds |
| --- | --- |
| `entity` (`ent_`) | Type, name, name key, Wikidata QID (unique), one-line description, Wikidata description, country, image, coordinates, merged into, visibility |
| `entity_alias` | Alias key → entity, with language |
| `topic` (`tp_`) | Slug, name |
| `story` (`st_`) | Status, significance, current edition, dirty since, last material change, merged into, visibility |
| `story_topic`, `story_link` | Topic membership; typed links between stories |
| `event` (`ev_`) | Story, headline, type and family, place entity and label, country, time and precision, impact, scheduled, background, merged into, visibility |
| `event_entity`, `event_link` | Roles; typed links between events |
| `claim` (`cl_`) | Event, proposition, modality, central, self-attested, high-impact kind, quantity, time and precision, label, evidence key of its last judgement, merged into, visibility |
| `claim_relation` | Contradicts, competes or refines |
| `assertion` (`as_`) | Claim, document, source, actor entity or label, relay chain, stance, cited sentence numbers, optional quote, verbatim text and English translation, offsets, visibility |
| `assessment` | Append-only, per claim: judged dimensions, incentives, rationale, label, rules version, evidence key, session |
| `relation` (`rel_`) | Subject, type, object, valid from and to, precision, proposed-type reason, label, merged into, visibility |
| `relation_claim` | Relation, claim, backs or disputes |
| `edition` | Append-only text per story, entity or topic. A story's edition is its whole editorial: title, standfirst, blocks, event headlines, template, significance, status. The current edition is the latest |
| `feed_entry` (`up_`) | The feed: story, event, kind (new, development, corroborated, contested, correction, relation), headline, claims, material |
| `marker` (`mk_`) | A flag: subject, kind, origin (rule or model), reason, evidence, priority, status |
| `correction` (`cor_`) | Subject, action (hide, delete, audit edit, undo), payload, status (applied, proposed, rejected), author, reason |
| `change` | The write log: ledger clock, actor (session or user), kind, idempotency key, IDs touched, and the receipt a replay returns |
| `agent_session`, `agent_turn` | Each agent session and each model turn, with usage and outcome |
| `search` | FTS5 over names, aliases, titles, headlines and propositions |

The learning loop and the playground add their own tables ([learning.md](learning.md) §10, [playground.md](playground.md) §4.1).

**Hide and delete** set the subject's visibility and append a correction. Undo appends another correction and restores the visibility the latest standing correction found. A hidden record still counts toward standings; a deleted one counts nowhere. `correct` in `packages/store` writes all three as one batch, idempotent by the caller's key; through the Ledger writer, the story goes back to its editor and FeedHub pings open pages.

## 4. The write path

```
fetch queue: document fetched ──┬─► ReadDocument Workflow (one per document)
schedule (5 min): sweep ────────┘           │ turns: scope → read → file → check
                                            ▼
                                  Ledger writer (one Durable Object) ── D1 batch + change log
                                            │ marks stories and entities dirty
                                            ├─► story quiet ≥ 3 min ─► EditStory Workflow
                                            │   (high impact: 30 s)    turns: judge → write → check
                                            └─► entity quiet ≥ 15 min ─► EditEntity Workflow
owner ─► console ─► Audit Workflow ─► Ledger writer (safe fixes; proposals for the rest)
```

**Capture** (`apps/pipeline/src/ingest`) discovers links from each source's feeds and listing pages, fetches each article, extracts its text, drops near-duplicates and stores the body in R2. It calls no model. [sources.md](sources.md) covers the registry.

**Starting readers.** The fetch queue's consumer starts a reader the moment it fetches a document, so the schedule adds nothing to the time from fetch to feed. Every five minutes the schedule discovers new links and sweeps up fetched documents with no reader after ten minutes.

A reader starts only when the gate is open:

- a model key is set;
- the owner's processing switch is on (`setting.live_processing`), and the document was captured since it was turned on;
- the day's budget is unspent (below).

**Read now.** While the switch is off, the owner can pick captured documents in the console, up to 20 at a time, and have them read at once. They go through the same Workflows, under the same budget; only the switch is not asked. For three hours after, the editors follow what was filed as they would live (`apps/pipeline/src/reader/read-now.ts`).

**Edit again.** The owner's menu on a story starts its editor now, without the quiet spell (`apps/pipeline/src/editor/again.ts`).

**The owner request.** Whoever may write a stage's D1 can ask for the same without the console: `setting.owner_request`, set to `{"read": [document IDs], "edit": [story IDs], "entities": [entity IDs]}`, is taken up by the next schedule tick through the same paths, and `setting.owner_request_done` says how it went (`apps/pipeline/src/owner-request.ts`). It also starts playground runs and trial cases, which is how a development session works on a deployed stage.

**The Ledger writer** is one global Durable Object (`apps/pipeline/src/ledger/ledger.ts`). It exposes:

- `file`, for a reader's filing;
- `edit`, for an editor's judgements, merges and edition;
- `profile`, for an entity editor's work;
- `correct`, for the owner's corrections and their undo;
- `fix`, for the owner's precise fixes: a merge, a move, a retype, a rewritten sentence, a corrected attribution, a re-judged standing ([learning.md](learning.md) §4);
- `audit`, for the auditor's findings;
- `decide`, for the owner's approval or rejection of a proposal.

Each call validates against current state, writes one D1 batch, appends a `change` row with the next ledger clock, marks what it touched dirty, and returns a receipt. Calls run one at a time, so no second filing slips in between the first's checks and its write. Each is idempotent by its key: a filing's `change` row is keyed `file:<document>` and holds its receipt, so a replayed call returns the first receipt and writes nothing.

**Filing** (`fileDocument` in `packages/store`) is a pure planner and a runner:

- References are checked against the ledger as it is, following `merged_into`.
- Entities resolve at write time:
  - a roster ID or an `existing` decision is that entity;
  - a new entity whose QID the ledger holds, or with one exact match of name and type, is that entity, and an entity without a QID learns the new one;
  - an exact match holding a different QID is a namesake and stays apart;
  - a ledger entity the reader was shown for a mention and passed over, filing it as new, stays apart however the names match: the reader judged it another thing. On the first night live (8 December 2026) Israel's party The Democrats matched the US Democratic Party's Wikidata alias "Democrats", and the ledger said Yair Golan leads the US party;
  - several matches file under the oldest and raise a flag.
- An assertion in the outlet's own voice is the outlet's entity's, when the ledger has one named as the document's source and the reader gave no actor. Since go-live 2,489 of the outlet's 4,214 own-voice assertions had no entity behind them, so the outlet never appeared as the asserter in the graph (owner, 9 December 2026: the outlet is the asserter, tied to its owner from the source list). The reader lists the outlet among its entities, and an unnamed source keeps the document's words with the outlet, which vouches for it, as actor.
- A new event joins a story the ledger follows only when it shares that story's parties and its cause; a shared country is not enough. The US–Iran lead story of 9 December 2026 held both the row over detained Indian sailors and Trump's threats to pull troops out.
- One D1 batch writes the rest: stories, events and participants, claims and assertions, claim relations, relations and their backing, feed entries, flags, search rows, the document's `processed` status and the `change` row.

**Freshness.** A reader session records the ledger clock when it loads candidates. Before writing, the writer looks at the events created after that clock that share an entity with an occurrence the filing opens, inside its time window. If there are any, `file` returns them and writes nothing; the session gets a turn with those events beside what it filed, confirms or switches, and files again. Sessions filing at once can overtake each other more than once, so a session gets up to three such turns; a conflict past the third is filed regardless, and the story editor's merge of young duplicates catches what is left. Two documents about one happening converge without a lock.

**Refused filings.** A filing whose references no longer hold is refused with the reasons and the IDs that are gone. The session gets one more turn with the reasons and the ledger's current candidates. A second refusal fails the document with a flag.

**Scheduling** lives in the writer, in the object's own SQLite (`schedule.ts`): which stories and entities are dirty, since when and at what impact, and which are quiet enough for an editor. Its alarm:

- gives a dirty story its editor once it has been quiet for 3 minutes, or 30 seconds when its news is high or critical impact;
- gives an entity its editor after 15 minutes quiet, and only when what changed is material to its page. New claims and relations are material once its profile is six hours old; a cited claim that changed, or a line naming another kind of thing, is material at once (`packages/store/src/profile/material.ts`);
- allows one editor per story; a write during an edit re-marks the story dirty.

**Budget** (`apps/pipeline/src/budget.ts`):

- the daily cap (`DAILY_BUDGET_USD`) is summed from `agent_turn` costs since midnight UTC;
- at the cap, sessions already running finish, and new documents stay `fetched` and wait for the next UTC day;
- the owner is emailed once a day when the cap is reached;
- at the cap, story editors run only for stories with high impact, and entity editors wait;
- capture never pauses for the budget.

## 5. The harness

`packages/agents/src/harness`. A **session** is one conversation: a stable system prompt, reference material, the document or story, then phases. Each **phase** has instructions, read tools, and one `submit_<phase>` tool whose input is a zod schema plus a validator.

**The loop:**

1. Send the conversation.
2. Answer read tools.
3. Validate the submission. The rejection quotes exactly what failed ("s41 does not contain 'killed 13'; s41 reads: …"), and the model resubmits only the fixes.
4. When the phase is accepted, append the next phase's instructions.

The last content phase is always followed by the **self-check**. Code lays out the output beside its evidence (each claim beside the sentence it cites, each sentence of prose beside its claims and their standings) and asks concrete questions; the model answers `confirm` or submits fixes. A bare "are you sure?" makes a model rubber-stamp or flip correct answers; pairing output with evidence makes the check concrete ([writing.md](writing.md) §5).

**Rules:**

- **The prefix never changes.** The system prompt, the opening and the tool list (every phase's tools, offered on every turn) stay the same for the whole session, so they are cached once and read back at a fraction of the price. Code answers a call to another phase's tool with the tools this phase takes.
- **A phase can start fresh.** The file and check phases begin from the opening alone, with the record rendered into their instructions; earlier turns are archived for the transcript. That keeps prompts short where a provider charges more past a size.
- **Reasoning goes back as each provider needs it:** Anthropic's thinking blocks return unchanged and in order; others' reasoning returns only within the exchange in progress.
- **One turn budget per session.** A session over budget ends `failed` with a flag.
- **Refusals and moderation stops are final.** They write a flag and are not retried.
- **Output cut off by the token limit** is answered with a request to submit in smaller parts; effort is never lowered.
- **Every turn resends the conversation, so turns are the cost to cut:**
  - code puts everything it can predict into the phase message (candidates, their claims, Wikidata matches for new entities), so a read tool is an escape hatch, not a step;
  - read tools are few and their answers complete;
  - code corrects what it safely can and says so in the acceptance, and rejects only judgements.
- **Rate limits and server errors** back off inside the turn; the Workflow retries the step.
- **Dates follow the publisher's calendar.** Everything is stored in UTC; a document's "today" and "on Tuesday" are read on its source country's local calendar, which the opening states with the weekday.
- **The harness is runtime-free.** A session's state is plain JSON that moves one turn at a time (`advance`), so the same session runs as Workflow steps, in the playground and in the benchmark.

**Tiers** give every phase its default model, in one place (`tiers.ts`):

| Tier | Default model | Used for |
| --- | --- | --- |
| `quick` | DeepSeek V4.1 Flash on Command Code, low effort | The reader's scope check |
| `work` | The same, high effort | Reading, filing and judging; the entity editor |
| `write` | GLM-5.3 Flash on Command Code, medium effort | The story editor's writing and its self-check |
| `audit` | DeepSeek V4.1 Flash on Command Code, high effort | The auditor, the teacher, the playground's advisor |

Until December the reading tiers ran on Muse Spark 1.3 through OpenRouter and the writing and audit tiers on Anthropic directly. On 8 December the owner moved everything to Command Code, a plan they already pay for, "and can switch to another provider later if needed". DeepSeek read and filed on the `cc` stage in October at about $0.019 a document ([findings.md](findings.md) §3). Claude is not used through Command Code: its plan allows several times fewer Claude requests than DeepSeek ones (findings.md §10). Writing moved from Haiku to GLM-5.3 Flash, a family other than the reader's, and the auditor and teacher from Opus to DeepSeek "for now". Neither is yet measured in those jobs.

**Providers are interchangeable** (`providers.ts`). A provider is an entry in a registry: its name, the protocols it speaks (OpenAI's Chat Completions, Anthropic's Messages, or both) and whether its replies carry their cost. Command Code speaks both; its models here go by Chat Completions, and Anthropic's Claude by Messages. A stage reaches a provider through `<PROVIDER>_BASE_URL` (the AI Gateway) and `<PROVIDER>_API_KEY`; a provider without a key is not offered. The models live in a catalogue (`catalogue.ts`) with their protocol and, where the provider reports no cost, their price, so the daily cap counts every turn: a model without a price cannot be chosen on such a provider. Adding a provider is a registry entry, its key and its models; adding a model is a catalogue entry.

**Every job can run on its own model.** A job is one agent's phase, keyed `reader.read` or `story_editor.write` (`packages/agents/src/jobs.ts`). It runs on its tier's default unless the owner chose another model for it on the console's Models tab (design.md §13.6). The choices are saved as the `model_choices` setting, each change recorded as a case with its reason, and the pipeline checks a choice against the catalogue and the stage's keys before it is saved. A choice that no longer fits (a model removed from the catalogue) falls back to the default. Every turn records the provider and model it ran on, so the Models tab shows each job's last week by model.

**A stage can read another stage's documents.** The `cc` stage in `alchemy.run.ts` captured nothing itself: each schedule tick copied the documents production had fetched since the last copy (`apps/pipeline/src/ingest/mirror.ts`), so two graphs read the same news. A stage with `COMMANDCODE_DAILY_USD` set spreads that much Command Code spend over the day and reads the newest documents one at a time.

## 6. Agents

**Reader** (`ReadDocument`, one per document):

| Phase | Model gets | Model submits | Code checks and does |
| --- | --- | --- | --- |
| scope (`quick`) | The document as numbered sentences | In scope, and why | Out of scope: the document ends `skipped` |
| read | Plus the roster: known entities whose names occur in the text | Mentions (a roster ID or a new entity), occurrences, claims with assertions citing sentence numbers and optional quotes, relations the document states; in parts of about 40 claims | Sentence numbers exist; quotes occur in their sentences; IDs exist; a new entity's description names the kind of thing its type is (a person is not described as a party, a state not as its president); a relation's claim names both its entities, and only parties are at war, allied or negotiating. Then loads candidates: events sharing entities within the time window with their claims, their stories, relations among the document's entities, and Wikidata matches for each new entity |
| file | Plus the candidates; tools to search the ledger, read a record and search Wikidata for when the candidates leave it unsure | Per occurrence: attach, new event in a story, or new story. Per claim: same as, rival of, refines, or new. New entities with QIDs. Relation backing. A headline per material update. Flags | Tidies what it safely can; time and family guards; IDs in candidates or found by tools; one decision per item |
| check | Each claim beside its sentence, with its modality, date and quantity; each decision beside what it attached to; the substantive sentences no claim cites; what code noticed (speech recorded in the outlet's voice, a missing relay, a date its sentence contradicts, a range recorded as exact, an accusation recorded as fact) | Confirm, or fixes as patches | Then the writer's `file`; a freshness conflict or a refused filing gets one more turn |

A typical document takes four turns. Long documents add read parts; a doubtful filing adds one round of lookups.

**Story editor** (`EditStory`, one per story revision):

| Phase | Model gets | Model submits | Code checks and does |
| --- | --- | --- | --- |
| judge (`work`) | The whole story: events, claims with assertions and quotes, current labels, the last edition, relations, likely related stories | The judged dimensions and incentives for every new or changed claim. Relinks between claims filed in parallel. Merges of young duplicate events; merges of stories on one situation, and events moved to the story they belong to | The rules derive the labels ([product.md](product.md) §5); evidence keys skip unchanged claims |
| write (`write`) | Plus the new labels | The edition: title, standfirst, statements, blocks, event headlines, template, significance, status, topics, story links, analysis. Flags | Every citation, link, block reference and size; the text budgets of [writing.md](writing.md) §7 |
| check (`write`) | Each sentence beside its claims and their standings | Confirm, or fixes | Then the writer's `edit` |

Mature events and claims are never merged by an editor; that is the auditor's job, as a proposal. Stories are the editor's to organise (owner, 9 Dec 2026), because a reader files an event where it seems to fit and nobody moved it after: the US–Iran lead story held the row over detained Indian sailors beside the threats to pull US troops out, two situations that share only their states. So the judge phase may also:

- merge into st1 a related story that follows the same situation, new or not, as long as the two share a party;
- move an event of st1 that follows another situation to the related story it belongs to, or to a new story opened for it with a working title.

Each move and each story merge is a correction applied with the edit, recording what it changed, so the owner can undo it from the console: an undo returns the event, or the merged story with the events it brought, and both stories go back to their editors. A story given or opened for an event goes to its own editor after the edit.

**Entity editor** (`EditEntity`, on a material change to the entity):

- writes a profile citing claims and Wikidata facts;
- keeps relations up: dates and backing claims. A relation is never left without a backing claim: when the only one does not state the tie, the editor keeps it and raises a marker on the relation for the auditor. On the first night live (8 December 2026) the prompt said to drop such a claim while code refused the empty relation, and the entity editors reasoned about the clash 53 times in 39 sessions, some submitting the drop and paying a turn for the refusal;
- proposes duplicates. An exact QID match merges in code; anything else goes to the auditor.

**Auditor** (the `Audit` Workflow, started by the owner, on the `audit` tier):

- **Modes:** one story; every story edited since the last such audit, newest first, at most eight; a random sample.
- **A story audit** reads the story as its editor saw it, with the current edition. It reports findings under eight checks (misattribution, neutralised wording, missed central claims, broken relations or wrong entity types, duplicates, misstated standing, incoherent links, new relation types), each with its exact edit: a prose fix quoting the sentence it replaces, a relink, merge, move, hide or retype. A self-check turn follows.
- **Safe fixes are applied by the writer's `audit`, in one batch:** prose fixes in the current edition, entity retypes, and rival-claim links. Each sits beside an applied correction that records what it changed, so it can be undone exactly.
- **Everything else becomes a proposed correction** with its exact edit: merges, moves, same-as links and hides. The owner approves or rejects it through `decide`. An approved hide can be undone; merges and moves cannot.
- **In sample mode** it re-judges a sample of a story's judged claims blind: the story with labels, judgements and edition removed, by the editor's own rules. Code settles the labels and scores agreement with the editor, overall and per dimension. It also keeps a running tally by the bloc of the outlets that back each claim, and the console shows, bloc by bloc, how far the editor's labels lean from the blind auditor's. An editor harsher on one bloc's claims than another's shows as a gap; 0 is even.

**Teacher and advisor.** Two more agents work on the agents themselves: the teacher turns the owner's corrections into tested prompt changes ([learning.md](learning.md) §6.2), and the advisor tunes a prompt toward a goal in the playground ([playground.md](playground.md) §3.4).

**Accounts.** The owner signs in with the admin role, which the account whose email is `OWNER_EMAIL` takes at sign-up. Every procedure that changes the ledger or spends requires it (`packages/api/src/index.ts`).

- **Reference ties** (owner, 8 Dec 2026). Beside the ties a claim states, a page draws the ties reference data states between the entities it shows: a Wikidata fact an entity's profile holds (party, membership, parent organization, an organization's or armed group's seat and country, office, head of state or chair, owner), each kind with the ends it may join, never a place's location (it made every state a hub, and Wikidata's country of a contested place is not our wording), and the source list's tie of a state outlet or ministry to its state. Code derives them as a page is assembled (`domain/reference-ties.ts`, `views/assemble/reference.ts`); nothing is stored, they back no claim, and no standing counts them. A tie a claim already states keeps its claims and takes its end from Wikidata when they give none. A tie ended, or last stated more than a year before the page's date, reads as past, and a dead person's ties that Wikidata leaves open end at their death. A person's military branch makes a tie only when Wikidata dates its end, for it names where they once served and mostly gives no end: undated, the Israel Defense Forces' page drew Netanyahu, Bennett, Smotrich, Rabin and his assassin as its members. A person's job, membership of a body or office makes a tie only when Wikidata dates it, since undated ones read as current: "member of UFC", "employer American Express" (owner, 9 Dec 2026). A person's party and a state's membership of a body stay, because Wikidata leaves many current ones undated (Netanyahu's Likud). A seat held for a fixed term ends with the term when Wikidata leaves it open: an elected Security Council seat after two years (Rwanda's 2013 seat read as current), never a permanent member's.
- **A tie's dates** (8 Dec 2026). The reader gives a tie `since` and `until` only as the document dates its start and its end ("defence minister since March 2024", "left the party in 2009"), never the date of one moment within it: _As Northern Command chief in 2008, Gadi Eisenkot articulated…_ was filed as holding office in the IDF "since 2008", and the claim with no time, so a tie that ended in 2011 read as current. That moment's date belongs to the claim, whose time makes the tie past once it is more than a year old (`isPast`, design.md §7.3). A tie the document calls over without dating its end ("the former minister") takes its end from Wikidata when the profile holds one.

## 7. The read path

```
D1 ──► api: load the records one view needs ──► views: assembler ──► view (JSON)
          │                                                            │
          └── cached by the ledger clock ◄──── oRPC ◄── TanStack Query ──► pages
```

- **One procedure per view** (`packages/api/src/routers/reader.ts`): `home`, `story`, `entity`, `topic`, `graph`, `peek`, `why`, `method`, `search`, `feed`, `updates`, `status`. Each output is a view type from `packages/views`, checked against its zod schema at the boundary.
- **Reading needs no account.** Those procedures answer anyone with what is visible. Only the owner is shown more: a hidden page still opens for them. Everything under `owner.*` requires the owner's session, and a test walks the whole router to prove it (`tools/qa/test/public-read.test.ts`).
- **Loading per view.** The API loads only the records a view needs (`packages/api/src/views`): a story with its events, claims, entities and sources; a neighbourhood for the graph. The assembler in `packages/views` is pure: the same functions draw the fixtures in tests.
- **Caching** (`views/cache.ts`). Every ledger write appends a `change` row, so the newest change's number versions every record at once. A view is cached under that number, in the isolate's memory and in the data centre's Cache API, so it is drawn once per change of the ledger for every reader. A view also depends on the time (what is recent, what is still upcoming), so it lives five minutes at most. The owner's story and entity pages are drawn afresh.
- **Rendering.** Pages are drawn on the server, as the owner sees them when the request carries the owner's session, and hydrate in the browser. The graph explorer is laid out on the server.
- **Live.** The writer tells FeedHub, a Durable Object holding hibernating WebSockets, which stories a write touched. An open page offers a "new updates" pill rather than moving under the reader. The socket is opened for signed-in readers only; anyone else gets fresh pages as they navigate.
- **Paused.** `reader.status` says whether processing is on and when the newest story last moved, and home says so when it is not.

## 8. Failure model

- No document is dropped silently. Each ends `processed`, `skipped` (with the reason) or `failed` (with a flag).
- Sessions are Workflow instances keyed by agent, subject and revision, so starting one twice does nothing.
- Writes are idempotent by key, so a replayed call returns the first receipt and writes nothing.
- A session stuck past its deadline ends `failed`, and the schedule's sweep settles stale work.
- Source text is escaped before it enters a prompt, and quotes are verified against the raw text.
- A failed queue message goes to a dead-letter queue, whose consumer records it.

## 9. Local development and trials

[development.md](development.md) covers setup, the local stack and the tests.

- **The whole write path runs locally** against a D1 with the real migrations applied (`localD1()` in `packages/db`): the same functions the Ledger writer calls, without Workers.
- **Trials of models and prompts run in the playground,** on a deployed stage's own data and a scratch copy of its ledger ([playground.md](playground.md)).
- **The reader benchmark** (`tools/bench`) scores reader variants against rubrics of facts a record must get right.
- **Whatever a trial settles goes into [findings.md](findings.md).**

## 10. Saved ledgers

The owner, 8 December: a fresh knowledge graph, "but make sure we have backups and they are within application so I can switch freely and later can change again". The console's Ledger tab (design.md §13.7) saves the whole ledger to R2 under a name, starts fresh, or restores a saved ledger. Each runs as a `LedgerJob` Workflow (`apps/pipeline/src/ledgers/`):

- **Save** copies every ledger table, documents included, to `ledgers/<id>/<table>/<part>.json` in parts of 2,500 rows, a step per table, then writes a manifest with each table's rows and parts.
- **Start fresh** saves first, then empties the tables children first, in slices of 2,000 rows.
- **Restore** saves the current ledger first, empties it, and writes the saved one back parents first, a step per part.

No action loses the ledger it replaces. The source registry is not part of a ledger: it holds the owner's pause choices and is synced from code. Accounts, settings, prompts, the owner's cases and the playground stay as they are. Documents' bodies stay in R2 under their keys, which saved ledgers point to. A job refuses to start while another runs or while processing is on, so nothing writes to the ledger while it changes.
