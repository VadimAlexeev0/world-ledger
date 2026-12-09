# Learning from the owner

How the pipeline gets better from the corrections of the person who runs it. Every action the owner takes carries its reasoning; that reasoning reaches later agent sessions at once as a precedent, and, when a fault recurs, becomes a tested change to an agent's prompt that the owner approves. [operations.md](operations.md) says how to use it from the console, [design.md](design.md) §15 specifies its screens, and [findings.md](findings.md) §9 records what its trials found.

## 1. The idea

- **The models are frozen.** They are called through an API and their weights cannot change. So learning can change only three things:
  - what an agent is shown when it works (its context);
  - what it is told to do (its prompt);
  - what code checks around it.
- **One correction is a case, not a rule.** A single judgement generalised too early overfits: the playground advisor's first trial tuned a prompt for three rounds toward a premise that was false ([findings.md](findings.md) §8). So a case is kept as said and applied narrowly at once. A rule is distilled only from several cases, tested, and approved.
- **Two speeds:**
  - **Precedents are fast and narrow.** The owner's reasoning on a past case, quoted, is shown to an agent working on the same story, entity or source, or meeting the same kind of fault. They are live at once, because they are the owner's own words, scoped by what they concern.
  - **Lessons are slow and broad.** A teacher distils a general rule from recurring cases. It is tested by replaying the cases it came from, and goes live only when the owner approves it.
- **Test before trust.** A lesson is replayed on the cases it came from, which must now come out right, and on a control set, which must not get worse. The owner sees the before and after.
- **The loop closes.** The system measures the rate of each kind of fault, reopens a lesson whose fault comes back, and tracks how often each kind of flag was right.
- **A prompt is the agent's policy, so it is kept like code.** Each version is a whole snapshot with its parent, author, reason, cases and test evidence. A rollback is a new version, so history is never rewritten.
- **The owner stays the authority.** Nothing general changes the pipeline without approval, and no lesson may weaken the record's core rules: attribution, literalness, no outside knowledge, neutrality, recognised place names ([writing.md](writing.md)).

## 2. The choices behind it

| Question | Answer |
| --- | --- |
| Which actions ask why | Every owner action, and the reason is required |
| Corrections | Precise ones, and "Redo with my note" |
| How teaching reaches the pipeline | Precedents at once; lessons on the owner's approval |
| How a lesson is tested | Replay of the cases it came from, plus a control set |
| Where a lesson goes | Into the prompt's own text, in place, as a new revision |
| Prompt history | Version control for every agent's prompt, shown in the console |

Bookkeeping is exempt from "why": provider top-ups and reader invites teach nothing about the pipeline. Playground runs carry a note of their own.

## 3. Capture: "why" on every action

- **One "Why" step for every action.** A sheet opens before the action goes through and asks for:
  - **the reasoning** (required): what was wrong, or why this call;
  - **the kind of fault**, one of the chips below, which the auditor's checks share;
  - **how far it reaches:** this record only; this source; this kind of story or entity; everywhere.
- **Kinds of fault** (`packages/domain/src/vocabulary.ts`):

  | Kind | Covers |
  | --- | --- |
  | Out of scope | Read or admitted when it should not have been, or the reverse |
  | Misattributed | Who says it is wrong |
  | Not what the source says | Says more or less than the source; softened or sharpened |
  | Missed what matters | Left out something central |
  | Duplicate | The same entity, event, claim or story twice |
  | Wrong link | Matched to the wrong entity, event or story |
  | Wrong standing | A claim's trust label |
  | Wrong name or type | An entity's name or type, or a place name |
  | Prose | Writing faults: refrains, hedges, dated headlines |
  | Flag | The flag was right, or the flag was wrong |
  | Operational | Sources, reading, switches |
  | Other | Anything else |

- **Captured with it, without asking** (`packages/store/src/cases`):
  - the record before and after;
  - the agent session that produced what was corrected: the reader through the assertion's document, the editor through the edition's session, the auditor through its proposal;
  - that session's model, prompt revision and transcript;
  - the source, the story and the entities involved.
- **Actions covered:**
  - **on data:** hide, delete, undo, rename; approve or reject an auditor's proposal; the precise corrections of §4; confirm or dismiss a flag;
  - **operational:** pause or resume a source; Read now; Edit again; start an audit; switch processing on or off; make a prompt revision live.
- **The API refuses an action without its why** (`packages/api/src/why.ts`), so no path skips it. Each action that goes through leaves a row in `owner_case`.

## 4. Precise corrections, flags and "Redo with my note"

- **The owner's corrections reuse the auditor's checked fixes,** which the Ledger writer already applies:
  - rewrite or drop a sentence of an edition;
  - merge two entities, events, claims or stories;
  - move a claim to another event;
  - relink two claims;
  - retype an entity;
  - hide.
- **Three are the owner's own:**
  - **fix an attribution:** an assertion's speaker;
  - **set an entity's line:** shown whatever the entity's kind, and kept by the entity editor until the owner undoes it (9 Dec 2026: the stored lines of Tim Walz and Elko New Market named the wrong kind of thing, and no correction could replace them);
  - **re-judge a claim's trust label:** recorded as the owner's assessment, which editors keep unless new reporting changes the claim.
- **Where they are offered:** in the owner's "⋯" menu on record pages and in the console, each through the "Why" step.
- **Flags get verdicts.** Each open flag can be confirmed, with the correction it calls for, or dismissed as not a problem. Both carry the why.
- **"Redo with my note."** On a story or an entity, the owner's reasoning becomes an instruction for its editor, which runs again at once. It is not offered on a document, since a document is filed once. The rerun records the note, and its result is compared with what was corrected, so the case shows whether the redo fixed it.

## 5. Precedents

- **Retrieved at a session's start** (`packages/store/src/cases/precedents.ts`): up to three cases, about 1,500 tokens at most, nearest first:
  1. the same story or entity;
  2. the same source, for the reader;
  3. the same kind of fault, by full-text search of the cases against the document's title and entities.
- **Scope limits reach.** A case marked "this record only" reaches only that record; "this source", that source's documents. Recent cases count first.
- **Where they go:** a `<precedents>` block after the agent's opening, with the owner's words quoted. The prompt says to follow their reasoning where the situation is the same, and that they never override the core rules.
- **Every session records which cases it was shown** (`case_use`), so the Learning tab can show a precedent's use and whether the fault came back anyway.

## 6. Prompts under version control

### 6.1 The prompt history

- **A revision is a whole prompt** for one agent (reader, story editor, entity editor): every part's text, so any revision can run or be compared without rebuilding it from patches. Each records (`packages/store/src/prompts/history.ts`):
  - its number per agent (reader r1, r2…) and its parent;
  - its kind: `shipped` (imported from the code), `lesson` (the teacher's), `edit` (the owner's), `advisor` (the playground advisor's) or `rollback`;
  - its status: `draft`, `proposed`, `live`, `retired` (once live, since replaced) or `rejected`;
  - the edits from its parent, as exact find-and-replace pairs where it came from them;
  - who made it and why, the cases it rests on, its replay evidence, and who made it live and why.
- **One live revision per agent.** The pipeline loads it at each session's start, cached for a minute, and the session records its revision. "Reader r14" in a transcript is exactly the text that ran.
- **A change reaches production by making a revision live.** That takes a why, like every owner action, and needs no deploy. A rollback makes a new revision with an older one's text, so the history stays a straight line.
- **The code's prompts are the seed.** Each agent's shipped prompt set carries a version string such as `reader-11`. When a deploy brings a new string, the pipeline imports it as a `shipped` revision on top of the live one, re-applying every lesson and edit made live since the last import:
  - an edit whose text is already in the new prompt was folded into the code and is skipped;
  - an edit whose text no longer occurs exactly once makes the import wait as `proposed`, with its conflicts listed, and the live revision stays until it is resolved.
- **The playground shares the history.** Its prompt editor saves a draft, a column can run any revision, and a draft that has run can be proposed.

### 6.2 Lessons are revisions

- **The teacher** runs on the auditor's tier (`packages/agents/src/teacher`, the `TeacherRun` Workflow):
  - it reads the cases no teacher has read, one agent at a time, grouped by kind of fault, with their transcripts and outputs;
  - it reads the agent's live revision and can search the ledger;
  - it tests each case's premise first, against the record and the session behind it;
  - it proposes changes, each one of:
    - **an edit folded into the prompt's own text:** an exact find and replace in the part where the rule belongs, changing a sentence or adding one beside its kin rather than appending a list;
    - **a note for code:** a check, a threshold, a scope rule. These are listed for a developer, not applied.
  - each change cites the cases it rests on: at least two with the same cause, unless the owner marked a case "everywhere".
- **Each proposal becomes a `proposed` revision** on top of the live one, and replay (§7) runs at once: playground columns compare the live revision with the proposed one on its cases and on a control set of three recent outputs nobody corrected. A judge on the same tier decides, case by case, whether the fault recurred and whether a control got worse.
- **The owner approves or rejects in the Learning tab,** with a why, seeing the change as a difference, its cases, and the replay's columns and verdicts. Approved, it becomes the live revision.
- **Proposals stack.** Several proposed revisions on one live revision are approved one at a time; each later one is rebased on the new live text, and a conflict sends it back to the teacher.
- **Guard rails:**
  - a change that touches attribution, literalness, neutrality or place names is shown with that warning, and the judge checks it never weakens them;
  - the teacher is told the prompt's length and asked to keep it, and a revision that grows a part by more than a tenth says so on its card.

## 7. Replay: rewinding a case on a scratch ledger

A lesson is tested on a copy of the ledger ([playground.md](playground.md) §3.2), put back to how it stood before the fault.

- **Reader cases:** the copy rewinds the document's filing (`packages/store/src/playground/rewind.ts`). From the filing's receipt and the reader's own decisions (new or existing entity, new or attached occurrence, new or same-as claim), the rewind:
  - deletes the document's assertions;
  - deletes the claims, events, entities and relations that filing created, where nothing else has come to rest on them since;
  - takes their search rows out;
  - sets the document back to captured.

  The reader then reads it again.

- **Editor cases:** the copy reverts the owner's correction, recreating the input that led to the fault, and the editor runs again.
- **Measured before use:** a rewind is checked by re-filing the same reader output and comparing the rows with production's, which must come out the same ([findings.md](findings.md) §9).

## 8. Self-regulation

- **Fault rate:** cases per 100 agent outputs, by agent and kind of fault, by week.
- **Recurrence:** a new case of the same agent and kind as a live lesson is linked to that revision. Two recurrences put the lesson back with the teacher, with the new cases.
- **Flag precision:** confirmed against dismissed, per kind of flag. A kind right less than half the time after ten verdicts is put to the teacher: a rule flag's threshold as a note for code, a model note's instruction as a lesson.
- **Precedent effect:** for each precedent shown, whether the same fault was corrected again on that work.
- **When the teacher starts by itself** (`packages/store/src/learning/regulate.ts`), only while processing is on and the day's budget lasts:
  - on five new cases about one agent;
  - on a live lesson whose fault came back twice;
  - once a week while any case waits.

  It never starts beside an open run, nor within six hours of its own last run. The owner can always start it from the Learning tab.

## 9. The console's Learning tab

[design.md](design.md) §15 specifies the screens, in the console's dense register. The tab shows:

- **tiles:** cases this week; faults per 100 outputs with a 12-week trend; lessons live and waiting; recurrences; flag precision; the teacher's last run and cost;
- **charts:** cases by kind of fault, by week; fault rate by agent, marked where lessons went live;
- **cases:** each with its reasoning, the before and after, the session that produced it, and where it has been used as a precedent;
- **lessons:** proposed ones with their difference, cases and replay verdicts, to approve or reject; live ones with their effect and recurrences;
- **the teacher's runs:** when, what each proposed, its notes for code, and the cost.

The prompt history sits in the Playground tab's Prompts panel and is linked from every lesson. Flags get their Confirm and Dismiss in the Quality tab: Quality is the place for work waiting, Learning for what the system learnt.

## 10. Data

- **Tables** (`packages/db/src/schema/cases.ts`, `prompts.ts`):
  - `owner_case`: the intervention and its why;
  - `case_use`: a precedent shown to a session;
  - `prompt_revision`: every revision of every agent's prompt, whole;
  - `prompt_live`: each agent's live revision;
  - `teacher_run`.
- **Sessions record two things more:** their prompt revision, and the precedents they were shown.
- **Writes:** changes to the record still go through the Ledger writer ([architecture.md](architecture.md) §4). Cases and lessons are written by the API and the pipeline, outside the ledger's clock.
- **Cost:**
  - precedents add up to about 1,500 input tokens a session, cached after its first turn: a fraction of a cent;
  - a teacher run cost $1.35 on Opus in its first trial, one lesson replayed five times, plus $0.17 of reader runs; each further lesson adds about a dollar of judging;
  - none of it counts against the pipeline's daily cap except precedents inside production sessions.
- **Privacy:** reasons are the owner's own words. They stay in the console and reach only the model providers, through the gateway.
- **Every new query is bounded and indexed,** because one slow read on D1 stops every writer ([findings.md](findings.md) §4).

## 11. How it was proven

The loop was first run end to end on scratch ledgers, not on the record:

- corrections were written for faults the trials had already found (an attribution used as a refrain, a scope miss, dated headlines), authored as "a development session" and labelled so; the console still marks such a lesson "Trial";
- the teacher proposed, the replay tested, and the Learning tab showed it all ([findings.md](findings.md) §9).

A development session can still file such trial cases through the owner request ([architecture.md](architecture.md) §4). Three things stay the owner's alone: switching processing on, correcting the record in the owner's name, and making a revision live.
