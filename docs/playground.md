# The playground

Where the owner tries models and prompts on real documents, side by side, without touching the ledger. A run goes through the same agents as production, on a private copy of the ledger, and shows what each configuration would have filed and written. It replaced the local dry runs the project started with. [design.md](design.md) §14 specifies its screens and [findings.md](findings.md) §8 records what building it measured.

## 1. What it is for

- **The full chain, or part of it.** A run goes through the reader, the story editor and the entity editors, as production does, and can be narrowed to some agents to tighten the loop. A candidate model must be testable in every use it would have.
- **A scratch ledger per column.** Each column files into its own copy of the ledger. Production's ledger is read and never written.
- **No spend cap.** Each run shows its estimate before it starts and its cost as it goes, and the console's header shows the balances at the model providers.
- **An advisor that iterates on its own.** Given the owner's goal, an advisor on the auditor's tier reads the source, the prompts, the transcripts and the outputs, changes a prompt, runs it, judges the result, and repeats for a few rounds.

## 2. What the owner sees

A Playground tab in the console:

- **Pick a document:** any captured document, including one already read on production, whose real result can sit beside the others as a baseline column.
- **Columns.** Each column is one configuration (`packages/store/src/playground/config.ts`):
  - a model for each agent (reader, the story editor's judge and writer, entity editor), each at its effort;
  - a prompt revision for each agent, the live one unless another is chosen;
  - which agents run.

  Two to four columns run side by side. Each collapses to a summary line: cost, time, turns, checks failed, outcome.

- **Inside a column,** each part folds:
  - **the run:** each agent's session, turn by turn, with the phase, the tool calls and their results, the model's text, tokens, cost, time, and any retries or refusals;
  - **what it filed:** claims with their assertions and standing, entities matched or new, events attached or new, relations, all drawn with the reader's own marks;
  - **what it wrote:** the story's edition as the story page would show it, and each entity's profile, with the differences from the baseline marked;
  - **the checks:** every code check the agents' contracts run, passed or failed, with the reason.
- **Prompts** open in an editor beside the live text, with the difference marked. An edited prompt is saved as a draft in the prompt history ([learning.md](learning.md) §6.1) and never goes live by itself.
- **The advisor** takes a goal in a sentence ("headlines lead with the event, not the procedure") and the agent to tune, and shows each round as it goes.

## 3. How it runs

### 3.1 The same code as production

Every agent is written to run anywhere: the reader, story editor and entity editor take their model, their step runner, their database ports and their writer as arguments. The playground runs those same functions in a `PlaygroundRun` Workflow, one `PlaygroundColumn` Workflow for each column (`apps/pipeline/src/playground`), with:

- **the column's scratch ledger** in place of D1, and a scratch writer in place of the Ledger Durable Object;
- **the column's models** in place of the tiers, all through the AI Gateway;
- **the column's prompt revisions** in place of the live ones (§3.3).

What a column shows is therefore what production would do with that model and prompt. When production's code changes, the playground changes with it.

### 3.2 The scratch ledger

- **A Durable Object per column,** `ScratchLedger`, with its own SQLite. It exposes a D1-shaped binding (prepare, bind, all, raw, run, first, batch), so the database client and every store function run on it unchanged (`scratch-d1.ts`). A batch runs as one transaction.
- **Seeded from a snapshot.** When a run starts, the ledger's tables are copied once from production's D1 into R2 (`snapshot.ts`). Every column loads the same snapshot, so the columns start from the same ledger even if production writes meanwhile.
  - At the size measured, the whole ledger copies in seconds.
  - Once it outgrows that, the snapshot should narrow: every entity (the roster needs them all), plus the events, stories and claims of the last 30 days and those of the stories the document's events might join.
- **The migrations run inside the Durable Object** from a bundled copy (`packages/db/src/migrate.ts`), and the search index is rebuilt from the copied rows.
- **Nothing reaches production's ledger:** no Ledger writer call, no change clock, no feed line, no ping to open pages, no dirty mark. The scratch writer runs the Ledger writer's filing, edit and profile steps in order.
- **Kept for 7 days,** so a column can be continued (the editor run again on the same copy), then emptied.

### 3.3 Prompt sets

- Each agent's prompt parts (the system prompt, each phase's instructions, checklists and fixes) are one `PromptSet` object, with the shipped constants as its default and its version as its name (`reader-11`).
- The agent specs take a prompt set as a parameter. Production passes the live revision, and a test proves the shipped set says exactly what the constants said.
- A playground version is a set with some parts replaced, stored with its parent, its author (the owner or the advisor) and why it was made.
- **Promoting a winner to the code is a deliberate change:** [writing.md](writing.md) first for any prose rule, then the prompt, a version bump, a test and a commit. Without a deploy, a revision can only be made live by the owner ([learning.md](learning.md) §6.1).

### 3.4 The advisor

- **On the auditor's tier,** as an `AdvisorRun` Workflow (`apps/pipeline/src/playground/advisor.ts`, its rounds in `advising.ts`), one model turn per step.
- **It starts from a finished column.** The owner picks the column, the agent to tune, the goal, and how many rounds it may run.
- **Each round has two sessions and a column:**
  - **Propose.** The advisor reads what it needs with its tools: the source; a prompt part in full; the best column's outputs, or those of the column it started from; a session's messages, a range at a time, so its context stays small. It submits a diagnosis and exact edits, each a find and replace on one prompt part. Code applies them and refuses any whose text does not occur exactly once, and the advisor tries again. The edited prompt is saved as a revision by the advisor.
  - **A column** runs the edited agent on the same snapshot, with the base column's models. Tuning the reader runs the reader alone. Tuning an editor starts from the base column's kept filing (each column snapshots its ledger after the reader files), so a difference between rounds is the prompt's, not a new reading's.
  - **Judge.** The advisor compares the column's outputs with the best so far against the goal and the record's standards, and gives a verdict (better, same, worse), a score out of 10, whether the goal is met, and its reasons. A better column becomes the best.
- **Rounds:** 4 by default, 1 to 8. It stops at its last round, when a better round meets the goal, or when the owner stops it. It ends with the best version, why it is best, what it tried and the total cost.
- **Its first lesson** was about itself: tuned toward a goal whose premise was false, it tuned for three rounds anyway. It now tests a goal's premise before changing anything ([findings.md](findings.md) §8).
- **Transcripts** of its sessions go to R2 under `playground/advisor/<id>/`; `advisor_run` keeps its rounds, its best version and its cost.

## 4. Data

- **Production is read, never written, except the playground's own tables.** It reads the ledger to seed snapshots and the captured documents from R2. It writes its own tables in D1 (§4.1), its own R2 prefix, and its scratch Durable Objects.
- **Spend is counted apart.** Playground turns are recorded in the scratch ledger and the playground's tables, never in `agent_session` or `agent_turn`. They do not count against the pipeline's daily cap, and the console shows them on their own line.
- **Wikidata.** The entity editor's enrichment shares production's rate limit, so the playground runs at most two entity editors at a time and caches what it fetched for 7 days.
- **Model limits.** Columns run in parallel, and the Workflow's retries absorb a rate limit as production's do. A column that keeps failing shows why.
- **Transcripts are large,** since every turn carries the document again. The full messages go to R2 under `playground/<run>/`, and D1 keeps the index and the figures. Transcripts are kept 30 days, the index for good.
- **Who sees it:** only the owner, like the rest of the console. Transcripts hold whole articles, as captures do, and leave the system only to the model providers through the gateway.
- **One query at a time on D1.** Seeding a snapshot reads the ledger in pages of at most 500 rows, so a reader's page is never held behind it ([findings.md](findings.md) §4).

### 4.1 Tables

In `packages/db/src/schema/playground.ts`:

- `playground_run`: one comparison, with its document, snapshot, who started it (the owner or the advisor), status, cost and time;
- `playground_column`: one configuration within a run, with its models, prompt revisions and agents, its status, cost, time and outcome, and where its transcript and outputs are in R2;
- `playground_session`: each agent session in a column, with agent, model, turns, tokens, cost, time, status and outcome;
- `advisor_run`: the advisor's goal, rounds, best version, judgement and cost.

Prompt versions live in the shared prompt history, `prompt_revision` ([learning.md](learning.md) §10). `prompt_version` holds the versions saved before that history existed, which it takes in as drafts.

## 5. Reading a run outside the console

- **Every run's ID opens all of it:** `pnpm --filter @world-ledger/qa playground <id>` prints the run in order, with the configuration, each session's system prompt, every turn's messages, tool calls and results, the outputs, the checks and the figures. A developer, or a coding agent working with the owner, reads the same thing the owner sees.
- **A run can be started without the console** by whoever may write the stage's database, through the owner request ([architecture.md](architecture.md) §4). It appears in the tab like any other.

## 6. How it was proven

The scratch ledger was built and measured first, on production's own data, before anything was built on it (`apps/pipeline/src/playground/check.ts`): the migrations run in the Durable Object, the ledger snapshotted and loaded, and one document filed on the copy, with seed time, query latency and filing time compared against D1's ([findings.md](findings.md) §8). The check can be run again through the owner request.

## 7. Provider balances

The console's header shows what is left at each model provider, so the owner can see when to top up.

- **OpenRouter** reports its credit through an API.
- **Anthropic has no API for the credit left.** Its Admin API reports the organisation's cost across every key. So the owner keeps an Admin API key as `ANTHROPIC_ADMIN_KEY`, enters each top-up in the console, and the header shows the top-ups minus the cost reported since the first of them (`apps/pipeline/src/status.ts`).
