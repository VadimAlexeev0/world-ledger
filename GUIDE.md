# The owner's guide

How to run World Ledger from the console, and how the pipeline learns from what you do. LEARNING-PLAN.md has the reasoning behind it, and FINDINGS.md has what each trial found.

## What waits on you

1. **Processing is off.** Turning it on (Console header, "Turn on…") starts a reader on each document captured from then on. The editors follow, within the day's budget ($5). With it on, the teacher also starts on its own (see below). With it off, nothing runs unless you ask.
2. **Lessons waiting** (Console → Learning → "Waiting for you"). Each proposed change to a prompt waits for your Approve or Reject. Nothing goes live without you. A card marked "Trial" came from a development session's trial, not from your cases: read it as a demonstration, and reject it or leave it as you see fit.
3. **From before:**
   - the Anthropic admin key (ANTHROPIC_ADMIN_KEY), so the console shows the balance;
   - top-ups for Anthropic and OpenRouter;
   - whether Abuja's faulty traffic lights are in scope;
   - tearing down the old dev_vadim cloud resources.

## Every action asks why

Every action you take in the console or on a reader's page opens the "Why" sheet before it goes through. This includes a correction, a flag's verdict, a prompt decision and the switch.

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
- **Change its type…**, **Fix a sentence…** (rewrite or drop one), **Fix who said it…**, **Re-judge its standing…**
- **Edit again…** (the editor rewrites the story now) and **Audit this…** (the auditor rereads it)
- **Redo with my note…**: the agent redoes the work with your note in its prompt, and your note becomes the case.

Each lands in Console → Quality's corrections, with Undo where it can be undone.

## Flags

Console → Quality lists the flags raised by rules and by the agents' own notes. **Confirm** one, with the correction it calls for if any, or **Dismiss** it as not a problem. Both ask why. How often each kind turns out right shows in Learning → Flags. A kind right less than half the time after ten verdicts is marked "Being tuned", and the teacher is told of it.

The agents' notes are leads, not faults. Of eleven checked on 22 Oct, three held (FINDINGS.md §9).

## The prompts' history

Console → Playground → "Prompts" keeps every revision of each agent's prompt, like a version history:

- the live revision, with its parts;
- every revision, newest first, with who made it (the code, the teacher, the advisor, you) and why;
- the difference from its parent, part by part;
- **Make live**, **Roll back** and **Reject**, each with a why;
- your own edit, saved as a draft that goes live only when you make it live.

A session records which revision it ran, so a fault can be traced to the prompt that made it.

## The Learning tab

Console → Learning shows what your cases taught:

- **Tiles:** cases this week; faults per 100 outputs, with twelve weeks' trend; lessons live and waiting; recurrences (the same fault after its lesson); flag precision; the teacher's last run and its cost.
- **Waiting for you:** each proposed lesson as a card:
  - the teacher's reasoning (folded to two lines);
  - a warning if the change touches attribution, literalness, neutrality or place names;
  - the replay's verdict on each case and control: fixed, still wrong, worse, or unchanged;
  - the cases it rests on, and "Show the change" for the exact edit;
  - Approve… and Reject….
- **Charts:** cases by kind of fault, week by week, and faults per 100 outputs for each agent, with a dashed line where a lesson went live. "Table" shows the numbers.
- **Cases:** every case, newest first, by agent and kind of fault. A row opens to:
  - the record before and after;
  - the session that made it ("Read the session");
  - where it has been shown since as a precedent, and whether the fault came back there.
- **Lessons made live:** each lesson's faults of its kind per 100 outputs, before and since, and its recurrences. Two recurrences put it "Back with the teacher".
- **The teacher:** its runs, what each read and proposed, its cost, and its notes for code.

## The teacher

The teacher is Opus. It reads the cases no teacher has read, one agent at a time, and checks each against the record and the session behind it. Then it proposes lessons: exact edits to the agent's prompt, each resting on two cases with the same cause. Code checks every edit against the live text.

Each lesson is replayed before it reaches you. On each of its cases, and on a few recent pieces of work nobody corrected, the agent runs twice on a scratch copy of the ledger: once with the live prompt and once with the lesson. An Opus judge reads each pair. The verdicts are on the card.

- **"Run the teacher…"** in Learning starts it now. It runs one at a time. The first trial, one lesson replayed five times, cost $1.35 in Opus and $0.17 in reader runs; each further lesson adds about a dollar of judging.
- **On its own**, while processing is on and the day's budget lasts, it starts:
  - on five new cases about one agent;
  - on a live lesson whose fault came back twice;
  - once a week while any case waits.

  It never starts beside an open run, nor within six hours of its own last run.

- **Changes that belong in code** (a check, a threshold) come as notes for code on the run, for a development session to build. Changes to prose rules also belong in WRITING.md.

## Precedents, between lessons

A single case does not change a prompt; it waits for a second with the same cause. Until then it works as a precedent. The next sessions within its reach see it after their opening, as "the owner's corrections of earlier work like this", at most three at a time, nearest first. They follow your reasoning where the situation is the same; it never overrides their rules. Each showing is recorded, so the Learning tab can tell whether the fault came back.
