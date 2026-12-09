# Running a deployment

A guide for the owner: the person who deploys World Ledger, decides what it reads and spends, and corrects what it gets wrong. Everything here is done in the console at `/console`, on the reading pages themselves, or from the repository. [learning.md](learning.md) has the reasoning behind the learning loop and [development.md](development.md) the setup.

## Who can do what

- **Anyone reads.** The reading pages need no account.
- **The owner** is the account whose email is `OWNER_EMAIL` when it signs up. It takes the admin role, and with it the console and the "⋯" menus on record pages.
- **Invited readers** can sign in but see what everyone sees. The owner sends invites; sign-up without one is refused. Invite and verification mail needs a sender address on a domain the Cloudflare account can send from (`packages/infra/alchemy.run.ts`).

## What spends, and what stops it

Nothing spends on models until the owner says so.

| Control | Where | What it does |
| --- | --- | --- |
| **Processing** | Console header | On: a reader starts on every document captured from then on, and the editors follow. Off (the default on a new deployment): nothing starts by itself. |
| **Read now** | Console → Read now | While processing is off, has up to 20 chosen documents read at once. For three hours after, the editors follow what was filed. |
| **Edit again** | A story's "⋯" | Runs the story's editor now. |
| **Audit** | A story's "⋯", or Quality | Starts the auditor, on the most capable model: one story, the stories edited since the last audit, or a sample. |
| **Daily budget** | `DAILY_BUDGET_USD` (default 20) | At the cap, running sessions finish and new documents wait for the next UTC day. The owner is emailed once. |
| **Pace** | `COMMANDCODE_DAILY_USD` (empty for none; production $7 from 8 Dec 2026, none from 9 Dec, when the owner chose to use the plan's whole allowance) | Command Code's spend is spread over the UTC day: readers start only while the day's spend is under its share so far, newest documents first, and the rest wait. No email: waiting is the plan. The owner's own requests (Read now, Edit again, Redo with a note) answer only to the daily budget: on 9 December the pace refused six story edits for five hours, because the readers it let start took each share as it came. |
| **The plan's own limits** | Command Code's account (`/alpha/billing/credits`) | Command Code meters a five-hour and a weekly window and the month's credit, and refuses every call past them, so a reader started then fails. Readers and the owner's requests wait while either window is within $1 of its cap or the credit is spent, and start again when it resets. Unreadable meters hold nothing. |
| **A source's pause** | Console → Sources | A paused source is not captured. |
| **Browser rendering** | `BROWSER_RENDERING` (default off) | On: sources that need a rendered page are read through Cloudflare Browser Run, which bills for browser time, and a page any source fails to serve directly is tried once in the browser. Off: they stay listed and are not read ([sources.md](sources.md)). A paused source is never rendered. |
| **A job's model** | Console → Models | Which model and provider each job runs on. Every job starts on Command Code. |

Capture itself calls no model. It costs Workers requests, queue messages and Workflow steps, and storage for what it keeps. To stop that too, pause every source; to stop even the quarter-hourly schedule, remove the pipeline Worker's cron trigger (a deploy puts it back).

Playground runs and the teacher are not held by the daily budget. Each shows its cost as it goes ([playground.md](playground.md) §1).

## The console

| Tab | For |
| --- | --- |
| Overview | The system's state at a glance: what was captured, read and written, what failed, what it cost |
| Read now | Captured documents waiting, to pick and have read |
| Sources | Every source, whether it is being ingested, and Pause or Resume, one or several at once |
| Models | Every job and the model it runs on; move a job to another model or provider, or back to its default |
| Activity | Every agent session, with its transcript |
| Quality | Flags to confirm or dismiss, the auditor's proposals, corrections with their undo, audits |
| Playground | Models and prompts compared on real documents; the prompts' history |
| Learning | What your corrections taught |
| Ledger | Saved ledgers: save the ledger, start fresh, or restore a saved one (processing must be off) |

## Every action asks why

Every action you take in the console or on a record's page opens the "Why" sheet before it goes through: a correction, a flag's verdict, a prompt decision, the switch.

- **The reason** is what the pipeline learns from. Say what was wrong and why, as you would to a colleague: "The claim says he led the delegation, not the company." Ctrl+Enter (⌘+Enter) sends it.
- **The kind of fault** (for a correction): out of scope, misattributed, not what the source says, missed what matters, duplicate, wrong link, wrong standing, wrong name or type, prose, or other.
- **How far it reaches** sets which later sessions see it as a precedent:
  - _This record_: sessions working on the same story or entity;
  - _This source_: also any reader of a document from that source;
  - _This kind_: any session on work of the same kind (a relation's type, an event's type);
  - _Everywhere_: every session of that agent. One "everywhere" case can carry a lesson alone; otherwise a lesson needs two cases with the same cause.

Each action leaves a case. The agent, its session, the model, the prompt revision and the record as it stood are captured without asking.

## Correcting the record

On a story or entity page, the "⋯" beside a claim, quote, event or entity (shown on hover) opens the owner's menu:

- **Hide… / Delete…**
- **Merge into another…** (it is the same as another) and **Move to another event…**
- **Change its type…**, **Change its line…** (the words under an entity's name), **Fix a sentence…** (rewrite or drop one), **Fix who said it…**, **Re-judge its standing…**
- **Edit again…** (the editor rewrites the story now) and **Audit this…** (the auditor rereads it)
- **Redo with my note…**: the agent redoes the work with your note in its prompt, and your note becomes the case.

Each lands in Quality's corrections, with Undo where it can be undone. A merge or a move cannot be. Readers see a correction as one: the corrected sentence keeps its earlier wording, struck through, with the reason ([design.md](design.md) §3).

## Flags

Quality lists the flags raised by rules and by the agents' own notes. **Confirm** one, with the correction it calls for if any, or **Dismiss** it as not a problem. Both ask why. How often each kind turns out right shows in Learning. A kind right less than half the time after ten verdicts is marked "Being tuned", and the teacher is told of it.

The agents' notes are leads, not faults: of eleven checked in the first trial, three held ([findings.md](findings.md) §9).

## The prompts' history

Playground → Prompts keeps every revision of each agent's prompt, like a version history:

- the live revision, with its parts;
- every revision, newest first, with who made it (the code, the teacher, the advisor, you) and why;
- the difference from its parent, part by part;
- **Make live**, **Roll back** and **Reject**, each with a why;
- your own edit, saved as a draft that goes live only when you make it live.

A session records which revision it ran, so a fault can be traced to the prompt that made it. A deploy that brings new prompts in the code imports them on top of what you made live ([learning.md](learning.md) §6.1).

## The Learning tab

- **Tiles:** cases this week; faults per 100 outputs, with twelve weeks' trend; lessons live and waiting; recurrences (the same fault after its lesson); flag precision; the teacher's last run and its cost.
- **Waiting for you:** each proposed lesson as a card:
  - the teacher's reasoning;
  - a warning if the change touches attribution, literalness, neutrality or place names;
  - the replay's verdict on each case and control: fixed, still wrong, worse, or unchanged;
  - the cases it rests on, and "Show the change" for the exact edit;
  - Approve… and Reject….

  A card marked "Trial" came from a development session's trial, not from your cases.

- **Charts:** cases by kind of fault, week by week, and faults per 100 outputs for each agent, with a dashed line where a lesson went live.
- **Cases:** every case, newest first. A row opens to the record before and after, the session that made it, and where it has been shown since as a precedent.
- **Lessons made live:** each lesson's faults of its kind before and since, and its recurrences. Two recurrences put it "Back with the teacher".
- **The teacher:** its runs, what each read and proposed, its cost, and its notes for code.

### The teacher

The teacher reads the cases no teacher has read, one agent at a time, and checks each against the record and the session behind it. Then it proposes lessons: exact edits to the agent's prompt, each resting on two cases with the same cause.

Each lesson is replayed before it reaches you. On each of its cases, and on a few recent pieces of work nobody corrected, the agent runs twice on a scratch copy of the ledger: once with the live prompt and once with the lesson. A judge reads each pair, and the verdicts are on the card.

- **"Run the teacher…"** in Learning starts it now. Its first trial, one lesson replayed five times, cost $1.35 on Opus and $0.17 in reader runs.
- **On its own**, while processing is on and the day's budget lasts, it starts on five new cases about one agent, on a live lesson whose fault came back twice, and once a week while any case waits. It never starts beside an open run, nor within six hours of its own last run.
- **Changes that belong in code** (a check, a threshold) come as notes for code on the run, for a developer to build. Changes to prose rules also belong in [writing.md](writing.md).

### Precedents, between lessons

A single case does not change a prompt; it waits for a second with the same cause. Until then it works as a precedent. The next sessions within its reach see it after their opening, as the owner's corrections of earlier work like this, at most three at a time, nearest first. They follow your reasoning where the situation is the same; it never overrides their rules.

## Deploying

The whole stack is one Alchemy program, `packages/infra/alchemy.run.ts`: a D1 database, an R2 bucket, two queues with their dead-letter queues, an AI Gateway, and three Workers (pipeline, server, web).

- **Secrets and settings** live in `packages/infra/.env`, which is not committed. `packages/infra/.env.schema` lists them with what each is for.
- **A stage** is one complete copy of the stack. `pnpm exec alchemy deploy --stage <name>` in `packages/infra` deploys one; `alchemy plan --stage <name>` shows what a deploy would change, and is worth reading first whenever the database or bucket appears in it.
- **Domains.** A stage named in `deployedStages` gets its custom domains and its own cookie prefix. Any other stage is served on `workers.dev`. To run your own, change `ROOT_DOMAIN` and the stages to yours.
- **A new stage starts empty and quiet:** processing off, no sources read until the first schedule tick syncs the registry, and no owner until `OWNER_EMAIL` signs up.
- **A second graph on other models.** A stage can run its own agents on another provider while copying the documents another stage captured, so two sets of models can be compared on the same news ([architecture.md](architecture.md) §5). `cc` is such a stage.
- **Europe.** The database carries a western-Europe location hint and the Workers' request handlers are placed beside it. The bucket carries none, so it is created near whoever first deploys. Do not add or change a hint on an existing database or bucket: Alchemy replaces a resource whose hint changes, and its data goes with it.

## Looking at the data

- `pnpm --filter @world-ledger/qa d1 "<sql>" <stage>` runs a query against a stage's D1.
- **The owner request.** Whoever may write a stage's database can ask for Read now, Edit again, an entity's editor again, a hide (the console's own correction, with its reason, which the owner can undo) and a merge of duplicates (the owner's precise fix, final like the console's) without the console, by setting `setting.owner_request`; the next schedule tick takes it up and writes how it went to `setting.owner_request_done` ([architecture.md](architecture.md) §4).
- **Model calls** are logged in the stage's AI Gateway, each with its tokens and cost.
