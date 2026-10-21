# The playground: trying models and prompts on production, without touching the ledger

The owner, 21 Oct: "I want to be able to test and compare models in a rich way side by side collapsible so I can try agentic loops and how other models compare kind of like a playground within a mock pipeline run from picked source document and see what results it would generate visually and in a way that I could follow up with you and you be able to see logs for model ran from playground so we could use to tweak prompting and have a loop, maybe even include a prompt refining using tier 1 advisor agent".

The playground replaces the dry runs, which ran the loop on a local copy of the ledger. Trials move to production's own environment and database, and no canary is involved.

## 1. Decisions (owner, 21 Oct)

- **The full chain, or part of it.** A run goes through the reader, the story editor and the entity editors, as production does. A run can be narrowed to some agents to tighten the loop. A candidate model must be testable in every use it would have: "need to be able to test a potential new model in all its uses simulated".
- **A scratch ledger per run.** Each run files into its own copy of the slice of the ledger the document touches. Production's ledger is read and never written.
- **No spend cap on the playground.** Each run shows its estimate before it starts and its cost as it goes. The console header gains the balances at OpenRouter and Anthropic, so the owner can see when to top up.
- **The advisor iterates on its own.** Given the owner's goal, the tier-1 advisor reads the source, the prompts, the transcripts and the outputs. It then changes a prompt, runs it, judges the result, and repeats for a few rounds. It shows the best version and the path it took.

## 2. What the owner sees

A Playground tab in the console (DESIGN.md §14, to be written before the screen is built):

- **Pick a document.** Any captured document, from the Read now table or by search. That includes documents already read on production, whose real result can sit beside the others as a baseline column.
- **Columns.** Each column is one configuration:
  - a model for each agent (reader, story editor's judge and writer, entity editor), each at its effort;
  - a prompt set for each agent, at the shipped version unless edited;
  - which agents run.

  Two to four columns run side by side. Each collapses to a summary line: cost, time, turns, checks failed, outcome.

- **Inside a column,** each part folds:
  - The run: each agent's session, turn by turn: the phase, the tool calls and their results, the model's text, tokens, cost, time, and any retries, nudges or refusals.
  - What it filed: claims with their assertions and standing, entities matched or new, events attached or new, relations. All are drawn with the reader's own marks.
  - What it wrote: the story's edition as the story page would show it, and each entity's profile. Where the baseline exists, the differences are marked.
  - The checks: every code check the agents' contracts run, passed or failed, with the reason.
- **A run's ID** is on every column. "Look at run pg_…" is enough for me to read the whole of it (§5).
- **Prompts** open in an editor beside the shipped text, with the difference marked. An edited prompt is saved as a named version and never goes live.
- **The advisor** takes a goal in a sentence ("headlines lead with the event, not the procedure") and the agent to tune. It shows each round as it goes: the prompt change, the column it ran, and its judgement. It stops at the round limit, at the goal, or on Stop.

## 3. How it runs

### 3.1 The same code as production

Every agent is already written to run anywhere. The reader, story editor and entity editor take their model, their step runner, their database ports and their writer as arguments. `apps/pipeline/scripts/dry-run.ts` runs the whole chain that way on a local ledger. The playground runs those same functions in a `PlaygroundRun` Workflow, with:

- **the run's scratch ledger** in place of D1, and a scratch writer in place of the Ledger Durable Object;
- **the column's models** in place of `tiers.ts`, all through the Cloudflare AI Gateway, tagged with the run's ID;
- **the column's prompt sets** in place of the shipped constants (§3.3).

What a column shows is therefore what production would do with that model and prompt. When production's code changes, the playground changes with it.

### 3.2 The scratch ledger

- **A Durable Object per column,** `ScratchLedger`, with its own SQLite. It exposes a D1-shaped binding (prepare, bind, all, raw, run, first, batch), so `createDb` and every store function run on it unchanged. A batch runs as one transaction.
- **Seeded from a snapshot.**
  - When a comparison starts, the ledger's tables are copied once from production's D1 into R2 as a snapshot. Every column loads the same snapshot, so the columns start from the same ledger even if production writes meanwhile.
  - At today's size the whole ledger copies in seconds.
  - Once it outgrows that, the snapshot narrows: every entity (the roster needs them all), plus the events, stories and claims of the last 30 days and those of the stories the document's events might join.
  - Seed time is measured and recorded in FINDINGS.md.
- **The migrations run in the Durable Object** as they run locally (`packages/db/src/local.ts`). The search index (FTS5) is rebuilt from the copied rows, as the import does.
- **Nothing reaches production's ledger.**
  - No Ledger writer call, no change clock, no feed line, no ping to open pages, no dirty mark.
  - The scratch writer runs the Ledger DO's filing, edit and profile steps (`fileDocument`, `editStory`, `applyProfile`) in order, as `dry-run.ts` does.
- **Kept for 7 days,** so a column can be continued (run the editor again on the same scratch ledger), then emptied.

### 3.3 Prompt sets

- Each agent's prompt parts (the system prompt, each phase's instructions, checklists and fixes) become one `PromptSet` object, with the shipped constants as its default and its version as its name (`reader-11`).
- The agent specs take a prompt set instead of importing the constants. Production passes the default, so its behaviour does not change.
- A playground version is the shipped set with some parts replaced. It is stored with its parent's version, its author (the owner or the advisor) and why it was made.
- **Promoting a winner is a code change I make:** WRITING.md first for any prose rule, then the prompt, then a version bump, a test and a commit. Nothing promotes itself.

### 3.4 The advisor

- **On tier 1** (`tiers.audit`: Opus through the gateway). It runs as an `AdvisorRun` Workflow (`apps/pipeline/src/playground/advisor.ts`, its rounds in `advising.ts`), one model turn per step.
- **It starts from a finished column.** The owner picks the column, the agent to tune and the goal, and how many rounds it may run.
- **Each round, two sessions:**
  - **Propose.** It reads what it needs with its tools:
    - the source;
    - a prompt part in full;
    - the best column's outputs, or those of the column it started from;
    - a session's messages, a range at a time, so its context stays small.

    It submits a diagnosis and exact edits, each a find and replace on one prompt part. Code applies them and refuses any whose text does not occur exactly once, and the advisor tries again. The edited prompt is saved as a prompt version, by the advisor.

  - **A column** runs the edited agent on the same snapshot, with the base column's models.
    - Tuning the reader runs the reader alone.
    - Tuning an editor from a document starts from the base column's kept filing: each column snapshots its ledger after the reader files (`<column>-filed`). So a difference between rounds is the prompt's, not a new reading's. Without a kept filing, the reader runs again.
    - The columns sit in a playground run of the advisor's own; a column wakes the advisor when it ends.
  - **Judge.** It compares the column's outputs with the best so far against the goal and the record's standards, and gives a verdict (better, same, worse), a score out of 10, whether the goal is met, and its reasons. A better column becomes the best.
- **Rounds:** 4 by default, 1 to 8. It stops at its last round, when a better round meets the goal, or when the owner stops it. It ends with the best version, why it is best, what it tried and the total cost.
- **Its own cost** shows as it runs, beside its columns'. After each run ends I report the Opus cost, as for every Opus run.
- **Transcripts** of its sessions go to R2 under `playground/advisor/<id>/`; `advisor_run` keeps its rounds, its best version and its cost.

## 4. Data considerations

- **Production is read, never written, except the playground's own tables.** It reads the ledger to seed snapshots and the captured documents from R2. It writes its own tables in production's D1 (§4.1), its own R2 prefix, and its scratch Durable Objects.
- **Spend is counted apart.**
  - Playground turns are recorded in the scratch ledger and in the playground's tables, never in `agent_session` or `agent_turn`. They do not count against the pipeline's daily cap, and they do not appear in the console's pipeline spend or activity.
  - The console shows the playground's spend on its own line and in its tab.
- **The provider balances in the header:**
  - **OpenRouter:** read from its credits API, as the header does today.
  - **Anthropic:** has no balance API. Its Admin API reports cost, not what is left. Open question for the owner (§7).
- **Wikidata.** The entity editor's enrichment reads Wikidata under the same User-Agent as production and shares its 200-a-minute limit. The playground runs at most two entity editors at a time and caches what it fetched for 7 days.
- **Model limits.** Free OpenRouter models rate-limit. Columns run in parallel, and the Workflow's retries absorb a 429 as production's do. A column that keeps failing shows why.
- **Transcripts are large.** Every turn carries the document again. The full messages go to R2 under `playground/<run>/`, and D1 keeps the index and the figures. Transcripts are kept 30 days, the index for good.
- **Who sees it.** Only the owner, like the console. Transcripts hold whole articles, as captures do, and leave the system only to the model providers through the gateway.
- **One query at a time on D1.** Seeding a snapshot reads production's ledger in pages of at most 500 rows, so a reader page is never held behind it (FINDINGS.md §4, 21 Oct).

### 4.1 Tables in production's D1

- `playground_run`: one comparison. Its document, snapshot, who started it (the owner or the advisor), status, cost, when.
- `playground_column`: one configuration within a run: its models, prompt versions and agents. Also its status, cost, time and outcome, and where its transcript and outputs are in R2.
- `playground_session`: each agent session in a column: agent, model, turns, tokens, cost, time, status and outcome. Enough for the tab's summaries and for me to find the turn I need.
- `prompt_version`: a saved prompt set. Its agent, name, parent version, the parts it replaces, author, reason, when.
- `advisor_run`: the advisor's goal, rounds, best version, judgement and cost.

## 5. Following up with me

- **Every column's ID** opens all of it to me: `pnpm --filter @world-ledger/qa playground <id>` prints the run in order. That covers the configuration, each session's system prompt, every turn's messages, tool calls and results, the outputs, the checks and the figures.
- **The same reader feeds the advisor,** so we look at the same thing.
- **I can start a column myself** from a development session through the owner request (`setting.owner_request`, a new `playground` field), as trials run on production today. A run I start appears in the tab.

## 6. Order of work

Each step ends deployed and checked on production. Findings go to FINDINGS.md, rules to WRITING.md and DESIGN.md first.

1. **Spike: the scratch ledger.**
   - A `ScratchLedger` Durable Object with the D1-shaped binding.
   - The migrations, FTS5 included, run in it.
   - Production's ledger snapshotted to R2 and loaded.
   - `fileDocument` run on it for one document.
   - Measure: seed time, query latency and a filing's time against D1's.
2. **Prompt sets:** each agent takes its prompts as a parameter; production unchanged (tests prove it).
3. **The `PlaygroundRun` Workflow:** the chain from `dry-run.ts` on the scratch ledger, per column, with models and prompt sets from the column. Transcripts go to R2, the index to D1, and the `qa playground` reader prints them. The owner-request path starts a run.
4. **The header's balances** (as soon as §7 is answered; independent of the rest).
5. **The Playground tab** (DESIGN.md §14 first): pick a document, set columns, run, and follow each column live (a refetch every few seconds while a column runs). Collapsible columns, the outputs drawn with the reader's parts, the baseline column, and the prompt editor with its difference.
6. **The advisor:** the `AdvisorRun` Workflow and its tools, its rounds shown in the tab, Stop, and its cost. Built 21 Oct (§3.4, DESIGN.md §14.5).
7. **Retire the dry-run scripts' separate ledger setup;** the local stack keeps them for offline work. Done 21 Oct: `dry-run.ts` only ever runs on a local ledger, and the canary it once fed is torn down. Its header now sends trials to the playground.

## 7. Decided since

- **Anthropic's balance** (owner, 21 Oct: "Admin key + top-ups"). Anthropic has no API for the credit left (checked 21 Oct). Its Admin API reports the organisation's cost across every key.
  - The owner creates an Admin API key, kept as `ANTHROPIC_ADMIN_KEY` in `packages/infra/.env` beside the other provider keys.
  - The console enters each top-up.
  - The header shows the top-ups minus the cost the Admin API reports since the first of them.
- **The order of §6** (owner, 21 Oct: "Build it as planned"): the scratch ledger's test build first, each step deployed and reported as it lands.
