# Learning from the owner: plan

The owner, 22 Oct: "integrating admin actions into a teachings or learning system in a sort of reinforcement learning approach where on manual intervention in pipeline wherever there's a flag etc any admin action on data has a input from user where they describe as best as possible the reasoning behind why they made that call, this information can inform later runs in pipeline… make sure there's a visual overview of this in console for supervision… to make sure our pipeline is refined and self regulating."

Status: approved 22 Oct with one change (owner: "lessons should be directly folded into prompting; add a version control system for our prompting so we see this history"), built unattended in the order of §11, each step deployed to production and checked.

## 1. From first principles

- **The models are frozen.** We call them through an API and cannot change their weights. So "learning" can only change three things:
  - what an agent is shown when it works (its context);
  - what it is told to do (its prompt);
  - what code checks around it.

  Reinforcement here means a correction's reward, its "this was wrong, because…", flows into those three. Each has a different speed and a different risk.

- **One correction is a case, not a rule.** A single judgement generalised too early overfits. The advisor's first trial (FINDINGS.md §8) tuned three rounds toward a premise that was false. So a case is kept as said, and applied narrowly at once. A rule is distilled only from several cases, tested, and approved.
- **Two speeds:**
  - **Precedents (fast, narrow).** The owner's reasoning on past cases, quoted, shown to an agent working on the same story, entity or source, or meeting the same kind of fault. Live at once: they are the owner's own words, scoped by what they concern.
  - **Lessons (slow, broad).** General rules a teacher distils from recurring cases. Each is tested by replaying the cases it came from, and goes live only when the owner approves it.
- **Test before trust.** A lesson is replayed on the exact cases it came from, which must now come out right, and on a control set, which must not get worse. The owner sees the before and after, not a promise.
- **Close the loop.** The system measures itself:
  - the rate of each kind of fault over time, which should fall;
  - a fault that recurs after a lesson meant to stop it, which reopens the lesson;
  - how often each kind of flag was right, so a noisy flagger is tuned.
- **A prompt is the agent's policy, so it is kept like code.** If a lesson is folded into the prompt's own words, the prompt changes. Then four things must always be answerable:
  - what the agent ran with, at any session;
  - what changed between two versions;
  - who changed it, and why;
  - how to go back.

  That is version control. Each version is a whole snapshot with its parent, its author, its reason, the cases behind it and its test evidence. Production reads the live version at session start. A rollback is a new version, so history is never rewritten.

- **The owner stays the authority.** Nothing general changes the pipeline without approval. Lessons never weaken the record's core rules: attribution, literalness, no outside knowledge, neutrality, recognised place names (WRITING.md). Every lesson is versioned and can be withdrawn.

## 2. Decided (owner, 22 Oct)

| Question | Answer |
| --- | --- |
| Which actions ask why | Every owner action, required |
| Corrections | More precise ones, and "Redo with my note" |
| How teaching reaches the pipeline | Precedents at once; lessons on the owner's approval |
| How a lesson is tested | Replay the cases it came from, plus a control set |
| Where a lesson goes | Folded into the prompt's own text, in place, as a new version (owner, 22 Oct) |
| Prompt history | Version control for every agent's prompt, visible in the console (owner, 22 Oct) |

Defaults I chose, which the owner can change:

- **Bookkeeping is exempt from "why":** provider top-ups and reader invites, which teach nothing about the pipeline. Playground runs already carry their own note.
- **The teacher runs on tier 1 (Opus)** once five new cases have gathered, weekly, or when the owner asks.

## 3. Capture: "why" on every action

- **One "Why" step for every action.** A sheet opens before the action goes through. It asks for:
  - **the reasoning** (required): what was wrong, or why this call, as fully as the owner can say it;
  - **what kind of fault**, one of about ten chips, shared with the auditor's checks (below);
  - **what it applies to:** this record only; this source; this kind of story or entity; everywhere.

  It remembers recent reasons for reuse, and Ctrl+Enter submits. The aim is under fifteen seconds for a routine call.

- **Kinds of fault:**

  | Kind | Covers |
  | --- | --- |
  | Out of scope | Read or admitted, but should not have been, or the reverse |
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

- **Captured with it, without asking:**
  - the record before and after;
  - the agent session that produced what was corrected (the reader through the assertion's document, the editor through the edition's session, the auditor through its proposal);
  - that session's model and prompt version, and its transcript;
  - the source, the story and the entities involved.
- **Actions covered:**
  - **On data:** hide, delete, undo, rename; approve or reject an auditor's proposal; the precise corrections of §4; confirm or dismiss a flag.
  - **Operational:** pause or resume a source; Read now; Edit again; start an audit; switch processing on or off.
- **The API refuses an action without its why,** so no path skips it. The existing corrections' optional `reason` becomes the why's reasoning.

## 4. Precise corrections, flags and "Redo with my note"

- **The owner's corrections reuse the auditor's checked fixes,** already written by the Ledger writer:
  - rewrite or drop an edition sentence (`prose`);
  - merge two entities, events, claims or stories (`merge`);
  - move a claim to another event (`move`);
  - relink two claims (`relink`);
  - retype an entity (`retype`);
  - hide (`hide`).
- **Two new ones:**
  - **Fix an attribution:** an assertion's speaker.
  - **Re-judge a claim's trust label:** recorded as the owner's assessment, which editors keep unless new reporting changes the claim.
- **Where they are offered:** in the owner menu on record pages and in the console, each through the "Why" step.
- **Flags get actions.** Each open flag can be confirmed, by choosing the correction it calls for, or dismissed as not a problem. Both carry the why. Today the 96 open flags cannot be acted on.
- **"Redo with my note."** On a story or an entity, the owner's reasoning becomes an instruction for its editor, which runs again on it at once.
  - Not offered on a document: filing is once per document.
  - The rerun's session records the note. Its result is compared with what was corrected, so the case shows whether the redo fixed it.

## 5. Precedents (live at once)

- **Retrieval at session start.** Up to three cases per session, about 1,500 tokens at most, chosen in this order:
  1. the same story or entity;
  2. the same source, for the reader;
  3. the same kind of fault, by full-text search of the cases against the document's title and entities.

  Scope limits reach: a case marked "this record only" reaches only that record; "this source", that source's documents. Recent cases count first.

- **Where they go:** a `<precedents>` block in the agent's opening, with the owner's words quoted. The prompt says to follow their reasoning where the situation is the same, and that they never override the core rules (WRITING.md first).
- **Every session records which cases it was shown,** so the Learning tab can show a precedent's use and whether the fault recurred anyway.

## 6. Prompts under version control, and lessons folded into them

### 6.1 The prompt history

- **A revision is a whole prompt** for one agent (reader, story editor, entity editor): every part's text, so any revision can run or be compared without rebuilding it from patches. Each records:
  - its number per agent (reader r1, r2…) and its parent;
  - its kind: `shipped` (imported from the code), `lesson` (the teacher's), `edit` (the owner's, in the prompt editor), `advisor` (the playground's advisor), `rollback`, or `rebase`;
  - its status: `draft`, `proposed`, `live`, `retired` (once live, since replaced) or `rejected`;
  - the edits from its parent: exact find-and-replace pairs where it came from them; the parts it changed otherwise;
  - who made it and why, the cases it rests on, its replay evidence, and who made it live and why.
- **One live revision per agent.** Production loads it at each session's start, cached for a minute, and the session records its revision. "Reader r14" in a transcript is exactly the text that ran.
- **Changes reach production by making a revision live.** That takes a why, like every owner action, and needs no deploy. A rollback makes a new revision with an older one's text, so the history stays a straight line.
- **The code's prompts are the seed.** Each agent's shipped prompt set keeps its version string (`reader-11`).
  - When a deploy brings a new string, the pipeline imports it as a `shipped` revision on top of the live one, re-applying every lesson and edit made live since the last import (a rebase).
  - Where an edit's text is already in the new prompt, it was folded into the code and is skipped.
  - Where an edit's text no longer occurs once, the import waits as `proposed` with its conflicts listed, and the live revision stays until it is resolved.
  - A development session that edits prompts starts from the live text (`pnpm --filter @world-ledger/agent prompts:pull`), so lessons are not lost to a deploy.
- **The playground's saved versions become drafts in the same history,** including the advisor's three from 21 Oct. The prompt editor saves a draft. A column can run any revision, and a draft that has run can be proposed.

### 6.2 Lessons are revisions

- **The teacher** (tier 1, an agent spec like the advisor's):
  - It reads the new cases since its last run, grouped by agent and kind of fault, with their transcripts and outputs.
  - It reads the agent's live revision and searches the ledger as the advisor does.
  - It must test each case's premise first, as advisor-2 does.
  - It proposes changes, each one of:
    - **an edit folded into the prompt's own text:** exact find and replace in the part where the rule belongs, as the advisor's are. It changes a sentence or adds one beside its kin, rather than appending a list at the end;
    - **a proposal for code:** a check, a threshold, a scope rule. These are listed for a development session, not applied.
  - It must cite the cases each change rests on, at least two unless the owner marked a case "everywhere".
- **Each proposal becomes a `proposed` revision** on top of the live one. Replay (§7) runs at once: playground columns compare the live revision with the proposed one on its cases and on a control set of three recent outputs nobody corrected. A judge, on tier 1, decides per case:
  - did the fault recur;
  - did the control get worse.
- **The owner approves or rejects in the Learning tab,** with a why, seeing:
  - the change as a difference;
  - its cases;
  - the replay's columns and verdicts.

  Approved, it becomes the live revision.

- **Proposals stack:** several proposed revisions on one live revision are approved one at a time. Each later one is rebased on the new live text, and a conflict sends it back to the teacher.
- **Guard rails:**
  - A change that touches attribution, literalness, neutrality or place names is shown with that warning, and the judge checks it never weakens them.
  - The teacher is told the prompt's length and asked to keep it. A revision that grows a part by more than a tenth says so on its card.

## 7. Replay: rewinding a case on a scratch ledger

- **Reader cases:** the scratch ledger, seeded from a fresh snapshot, rewinds the document's filing. From the filing's receipt (key to ID) and the reader's own decisions (new or existing entity, new or attached occurrence, new or same-as claim), the rewind:
  - deletes the document's assertions;
  - deletes the claims, events, entities and relations that filing created, where nothing else has come to rest on them since;
  - takes their search rows out;
  - sets the document back to captured.

  The reader then reads it again.

- **Editor cases:** the scratch ledger reverts the owner's correction, recreating the input that led to the fault, and the editor runs again.
- **Measured before use:** a rewind is checked by re-filing the same reader output and comparing it with production's rows, which should come out the same. This works much as the scratch ledger's first check did (FINDINGS.md §8).

## 8. Self-regulation

- **Fault rate:** cases per 100 agent outputs, by agent and kind of fault, weekly.
- **Recurrence:** a new case of the same agent and kind as a lesson made live is linked to that revision. Two recurrences put it back to the teacher, with the new cases.
- **Flag precision:** confirmed against dismissed, per kind of flag. A kind below one in two after ten decisions is put to the teacher:
  - a rule flag's threshold, as a code proposal;
  - a model note's instruction, as a lesson.
- **Precedent effect:** for each precedent shown, whether the same fault was corrected again on that work.
- **Triggers:** the teacher runs on five new cases, a reopened lesson, a weekly tick, or the owner's "Run the teacher". Its cost shows like the advisor's, and I report the Opus cost after each run.

## 9. The console: a Learning tab

DESIGN.md §15 is written first. The tab is in the console's dense register (§13).

- **Header tiles:**
  - cases this week;
  - faults per 100 outputs, with a 12-week sparkline;
  - lessons made live, and revisions waiting for approval;
  - recurrences;
  - flag precision;
  - the teacher's last run and cost.
- **Charts:**
  - cases by kind of fault, by week, stacked;
  - fault rate by agent, one line each, marked where lessons went live.
- **Cases:** a table of when, action, record, agent, kind, the reasoning's first line, precedent uses, and its lesson. A case opens to:
  - the full reasoning;
  - the before and after;
  - the session that produced it, with a link to its transcript;
  - where it was used as a precedent, and what happened.
- **Lessons:** proposed, live and withdrawn, as cards.
  - **A proposed lesson** shows its text (or its edit, as a difference), the cases it rests on, the replay's verdicts with a link to the replay's columns, and Approve or Reject, each with a why.
  - **A live lesson** shows its effect: faults of its kind before and since, and recurrences.
- **Teacher runs:** when, what each proposed, and the cost.
- **Prompts' history** (the Playground tab's Prompts panel, and linked from every lesson): per agent, a timeline of revisions, newest first. Each shows:
  - its number and kind;
  - who made it and why;
  - its cases and evidence;
  - its difference from its parent;
  - "Make live" or "Roll back to this", each with a why.

  Any two revisions can be compared. The live one is marked in words.

- **In Quality,** flags get Confirm and Dismiss. Quality stays the place for work waiting, Learning the place for what the system learnt.

## 10. Data considerations

- **Tables in production's D1:**
  - `owner_case` (the intervention and its why; `case` is an SQL keyword);
  - `case_use` (a precedent shown to a session);
  - `prompt_revision` (every revision of every agent's prompt, whole), which takes in the playground's `prompt_version`;
  - `prompt_live` (each agent's live revision);
  - `teacher_run`.
- **Sessions gain two fields:** their prompt revision, and the precedents they were shown.
- **Writes:** data changes still go through the Ledger writer. Cases and lessons are written by the API and the pipeline, outside the ledger clock.
- **Cost:**
  - Precedents add up to about 1,500 input tokens a session, cached after its first turn: a fraction of a cent, about $0.0002 on Haiku. Muse's figure is measured in step 6.
  - A teacher run is about $0.5–2 on Opus.
  - A lesson's replay is about $0.05–0.4: a few columns, plus the judge.
  - None of it counts against the pipeline's $5 daily cap except precedents inside production sessions.
- **Privacy:** reasons are the owner's own words. They stay in the console and reach only the model providers, through the gateway.
- **D1 discipline:** every new query is bounded and indexed (FINDINGS.md §4, "One slow read stops every writer").

## 11. Order of work

Each step ends deployed to production and checked, with findings in FINDINGS.md, prose rules in WRITING.md and screens in DESIGN.md first.

1. **The design:** DESIGN.md §15 (the Learning tab, the "Why" sheet) and §14.4 (the prompt history).
2. **Prompt version control:**
   - `prompt_revision` and `prompt_live`, seeded with each agent's shipped prompt as r1;
   - production loading the live revision at session start, and sessions recording it;
   - the rebase on a new shipped version, and `prompts:pull`;
   - the playground's versions taken in as drafts, and columns running any revision;
   - the history in the Prompts panel, with "Make live" and "Roll back".
3. **Capture:**
   - the `case` table and the API's required why on every action;
   - the "Why" sheet wired into every action: owner menu, proposals, sources, Read now, Edit again, audits, the switch, making a revision live;
   - automatic context.
4. **Flags:** Confirm and Dismiss in Quality.
5. **Precise corrections:** the auditor's fixes offered to the owner, fixing an attribution, and re-judging a label, through the Ledger writer and the owner menu.
6. **"Redo with my note"** for stories and entities.
7. **Precedents:** retrieval, the `<precedents>` block in each agent's opening, and `case_use`. Then a playground trial with and without precedents on real cases.
8. **Replay:** rewinding a filing and reverting a correction on scratch ledgers, measured against production.
9. **The teacher:** its spec, its Workflow, proposed revisions with replay columns and the judge.
10. **The Learning tab:** cases, proposed revisions to approve or reject, metrics, the teacher's runs.
11. **Self-regulation:** fault rate, recurrence links, flag precision, triggers.
12. **The end-to-end proof** (§12), FINDINGS.md, and the owner's guide.

## 12. What I will not do unattended

- **I will not switch processing on.** The switch stays the owner's call.
- **I will not correct production's ledger in the owner's name,** nor write reasons for the owner.
- **The end-to-end proof runs on scratch ledgers:**
  - corrections from FINDINGS.md's acknowledged faults (the attribution refrain, the Abuja scope miss, the dated headlines), authored as "a development session" and labelled so;
  - the teacher proposes, the replay tests, and the Learning tab shows it all.

  The live loop starts with the owner's first real action.

- **I will not make a revision live.** A proposed revision waits for the owner, so the pipeline never changes its general behaviour by itself. Seeding r1 from the shipped prompts changes nothing: it is the text production runs today.
