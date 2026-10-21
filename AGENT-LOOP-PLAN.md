# World Ledger: product and agent loop plan

Draft v2 for the owner's confirmation, 20 Oct 2026. Branch `lean-loop`, cut from `agentic` 20e5ff1.

This plan rethinks the product from first principles; nothing earlier is treated as fixed.

- It replaces `AGENTIC-PLAN.md`. Versions are removed with the rest of the legacy system (owner, 20 Oct).
- It replaces BASELINE §7.6, the reading experience.

✔ marks decisions the owner confirmed in conversation on 20 Oct. Once the plan is confirmed, they go into `BASELINE.md` as D37 onward.

---

## 1. Vision

**World news supercharged by AI**: an endless web of stories, events, entities and the relations between them, every piece drawn from source documents.

- **Fidelity first** ✔. The "Bloomberg terminal" means the quality and precision of the data, not its look. Every statement shows its verification state and sources. Every figure shows who gives it.
- **Reading is a delight** ✔.
  - Plain, dense prose with no hedging.
  - Visuals that explain a story at a glance, in the manner of a high-budget explainer studio but without the bombast.
  - Everything static and readable at once.
- **Fully autonomous** ✔.
  - The model adds claims, details, relations and markers without approval.
  - The owner hides or deletes, rarely.
  - The owner approves the auditor's risky edits.
- **What the model may add** ✔:
  - only what captured documents or Wikidata establish;
  - its own knowledge is used to find and connect things, never stated as fact;
  - analysis is labelled and kept apart.

These stay:

- sources and scope (D15);
- literal claims that keep the source's wording;
- trust labels derived by rules from judged dimensions (D8);
- the offensive-realist lens for analysis (D9);
- 5–10 minutes from fetch to feed (D17) ✔;
- append-only history (D3).

## 2. First principles

**What a reader needs, in order:**

1. **What matters now?** Home.
2. **What happened, and how sure is it?** The story page.
3. **Who's involved, and how are they connected?** Entity pages and the graph.
4. **How does it fit the bigger picture?** Topic pages.
5. **Can I trust this exact sentence?** Marks and evidence.
6. **Let me keep going.** Every name is a doorway into the web.

**What only a model can do:**

- understand a document;
- identify what the ledger already holds;
- judge how established a claim is and what each party gains;
- connect events and entities;
- write;
- choose how to present a story.

Code does everything else.

**Every addition cites its basis, and code checks the citation.** A citation is:

- a document sentence (`s14`, optionally with a quote inside it);
- a ledger record (`cl_…`, `ev_…`, `st_…`, `en_…`);
- or a Wikidata fact (`Q…/P…`).

An uncited addition goes back to the model with the reason. The model gets freedom; code keeps the grounding.

**What things cost:**

- **Input is cheap and cached** ($0.002 per million cached tokens on Muse), so prompts carry generous reference material.
- **Output is dear,** so the model cites IDs, writes only what's new, and code computes everything derivable: figures, labels, sources, coordinates.
- **Thinking is the largest cost.** It made up 60–85% of output on canary. Clear numbered rules and code-side checks reduce how much deliberation a task needs.

## 3. The reader experience

### 3.1 The shape of the ledger ✔

| Unit | What it is | Example | Who writes it |
| --- | --- | --- | --- |
| **Topic** | A long arc, followed for months | The Russia–Ukraine war | Story editor assigns; code assembles |
| **Story** | A developing situation: the unit readers follow | Russian strikes on Ukraine's power grid | **Story editor** |
| **Event** | One happening: the unit claims attach to | Tuesday's strike on the Burshtyn plant | Reader files; story editor polishes |
| **Claim** | One checkable proposition, with assertions by parties | "The strike cut power to 40,000 homes" | Reader |
| **Entity** | A person, organisation, state, armed group, place or instrument | Ukrenergo | Entity editor |
| **Relation** | Entity → entity, typed, time-bounded, backed by claims | Iran —backs→ Houthis (2015–) | Reader proposes; entity editor maintains |

Stories link to stories (follows, caused by, response to…). Events keep their typed links. Topics hold stories.

### 3.2 Home ✔

From the top (layout in [DESIGN.md](DESIGN.md) §5.2):

1. **Today:** the date, and when the ledger last changed.
2. **The lead story:** its title, standfirst and latest development, beside a large cover tile.
3. **Four story cards,** two across. Each shows:
   - a cover tile;
   - the title;
   - its first line;
   - its latest development;
   - coverage in words, plus the disputed count if there is one.
4. **More stories:** a two-column list of headlines, each with its latest line.
5. **Latest**, beside **Coming up**:
   - **Latest** is the live feed of every material update. Each entry has a headline that states the change ("toll rises to 19", "Kyiv denies"), its story, and the kind of change: new, development, corroborated, contested or correction.
   - A story's updates within six hours group into one moment. New corroborations are counted, not listed.
   - Twelve moments show, then "Show earlier".
   - **Coming up** lists scheduled happenings by date, each linked to its story.

Code ranks stories by impact, how fast independent reporting is growing, how far trust is moving and how recent they are, with a guard so one topic can't fill the list. The first five are top stories, and the first of those is the lead.

### 3.3 Story page ✔

**The header, always present, for fidelity:**

- a way back, the topic and the status;
- the title;
- a standfirst of 2–3 sentences, in plain prose with marks;
- a meta line: when it last changed, coverage in words, disputed points, and "Open in graph".

**The glance grid:**

- the story's visual blocks as tiles (§3.9), packed with no holes;
- each tile opens its block in full in a sheet.

**The story editor composes the blocks.**

- It starts from a **template** and may reorder, swap or drop blocks for this story, so stories can open differently: a map first, a figure first, a quote first.
- Its order is the order of importance. The packer keeps that order as far as the grid allows.

| Template | Default order |
| --- | --- |
| Armed conflict | Lead: key figures or map → timeline → rival accounts → figures over time → actors → what's next |
| Diplomacy and talks | Lead: actors or quotes → rival accounts (positions) → timeline → what's next |
| Election or vote | Lead: key figures → timeline → actors → what's next |
| Disaster or outbreak | Lead: map + key figures → figures over time → timeline → responses |
| Economy, sanctions, trade | Lead: figures over time → key figures → actors → what's next |
| Statement or dispute | Lead: rival accounts or quotes → timeline → actors |
| Courts and investigations | Lead: timeline → quotes → what's next |
| Science, technology, health | Lead: key figures or quotes → timeline → what's next |

**Reading parts follow the grid,** each with its label in a left column:

- **Statement blocks** under the editor's own titles ("What happened", "What each side says"). They are plain sentences with marks.
- **Event by event** ✔, newest first, with earlier events folded.
  - Each event is an anchored section with its headline, time and place, key claims, figures and quotes, and can be linked directly.
  - There are no separate event pages.
- **Analysis:** the realist reading of what the story means for the parties' power and security. It's labelled as interpretation and folded.
- **How this was checked:** how many sentences the self-check reread, and each revision with its reason and earlier wording.
- **Connected stories,** with how each connects (follows, caused by, response to).

Who is reporting, by region and bloc, and who is silent, is the coverage tile and its sheet.

### 3.4 Entity page ✔

- **Profile:**
  - a Wikidata image (portrait, flag, logo);
  - a one-line description;
  - key Wikidata facts (office, country, founded);
  - a short profile from claims.
- **Now:** the stories it's in at present.
- **Relations:** an actor network with typed, dated edges, each opening to the claims behind it.
- **Timeline:** its events over time.
- **Track record** ✔, for parties that make claims:
  - how its claims fared, counted by standing, with the claims behind each number one tap away;
  - a note on method: only claims the ledger has judged, and what the counts do and don't mean.

**On the page:**

- a header with the face, name and Wikidata line;
- tiles for relations, in the news and track record, plus a timeline tile (to build);
- reading parts: profile, relations written as sentences, and appearances.

### 3.5 Topic page

A long arc, assembled by code from its stories; the layout is in [DESIGN.md](DESIGN.md) §5.2.

**Header:**

- the title;
- a short arc summary with marks;
- status;
- when it last changed.

The arc summary comes from the story editor of the story that last changed the topic materially.

**Glance grid:**

- **Arc:** the topic's stories on one timeline, as a W tile with each story's span;
- **Figures over time:** topic-level series, such as a running toll, merged across stories by measure and party;
- **Key actors:** the network of the entities that recur across its stories;
- **Who's reporting:** coverage across all its stories.

**Reading parts:**

- **Stories:** cards, ordered by the same ranking as home, with ended stories folded;
- **Latest:** the topic's recent moments, in the same form as the home feed.

**New assembler work:**

- `topic(id)` in `packages/reader`;
- an `arc` tile kind (W, XL);
- merging series across stories.

### 3.6 Marks and evidence ✔

- **Every sentence of prose carries a mark, and only the exceptions show it at rest** (UI review, 20 Oct). A disputed, not-yet-corroborated or doubtful sentence ends with its standing glyph. An established sentence shows a quiet dot only while the reader points at it. Glance views (tiles, timelines, cards) flag only disputed and doubtful, since most fresh news is not yet corroborated.
- **Opening a mark shows:**
  - the claims the sentence rests on;
  - who asserts and who denies each;
  - the **cited sentence verbatim** (translated when needed), with outlet, bloc and a link to the original article. Never the full captured text.
- **Why a claim has its label:** the judged dimensions and rationale, one more tap away.

### 3.7 Moving through the web ✔

- **Peek, then dive** ([DESIGN.md](DESIGN.md) §4.2):
  - any name, story, event, claim or marked sentence opens a preview card in place after a short rest;
  - pressing the name goes to its page;
  - on touch, the first tap peeks in a bottom sheet and the second goes.
- **Tiles open sheets.** A sheet shows the whole block, with every item and its evidence.
- **A back link, not a trail.** One link steps back along the session's path and is named for where it leads. The earlier visible trail was dropped as noise.
- **Layout:**
  - a single reading column;
  - on wide screens, part labels sit in a left column beside a 42.5rem text column;
  - there is no context rail, because peeks and sheets carry context on demand.
- **Graph explorer** ✔:
  - "Open in graph" from any story or entity, centred on it;
  - reach of 1–3 steps;
  - filter by standing ✔, and by relation type (to build);
  - scrub through time, since relations have dates (to build).
- **Search:** ⌘K across stories, entities and claims, plus a full results page (to build).

### 3.8 Writing contract ✔

The full house style, with reasons and the failures behind each rule, is [WRITING.md](WRITING.md). Writer prompts draw on it. In short:

- **Plain prose** in the sources' own terms.
- **A party's account names the party** ("Kyiv says…"). That's information, not hedging.
- **Banned:** "reportedly", "it remains unclear", "multiple outlets", and verdicts about verification. Marks carry that.
- **One standing per sentence:** a sentence never joins an established fact to a disputed claim.
- **A person, organisation, place or event is linked on its first mention in a section,** and code validates every link.
- **Dates are written as a news report would.** They're used only where the reader needs them.

### 3.9 Widget library v1 ✔

| Widget | What it shows |
| --- | --- |
| Timeline | The story's events in order |
| What's next | Scheduled happenings |
| Key figures | Each figure with who gives it and its standing |
| Figures over time | One series per party, so rival figures sit side by side |
| Rival accounts | Competing claims side by side, with who asserts each, by bloc |
| Quotes | Verbatim, translated when needed |
| Map | Places with Wikidata coordinates |
| Actor network | Entities and their typed, dated relations |

- The model chooses widgets, their items (record IDs) and short captions, and may ask for a tile size.
- **Code computes everything they display.**
- Widget specs are platform-neutral, and each platform has its own renderer.

**Tile sizes ✔** (20 Oct). A story's visual blocks become tiles on a glance grid, sized like home-screen widgets:

| Size            | Desktop (4 columns) | Phone (2 columns) |
| --------------- | ------------------- | ----------------- |
| S, small        | 1 × 1               | 1 × 1             |
| M, medium       | 2 × 1               | 2 × 1             |
| L, large        | 2 × 2               | 2 × 2             |
| W, wide         | 4 × 1               | 2 × 1             |
| XL, extra large | 4 × 2               | 2 × 2             |

- Each tile kind lists the sizes it can be drawn at and has a layout designed for each. For example, a key figure is S or M, a map is M or L, the actor network is L or XL, and a timeline is W or L.
- Code picks the size from how much the tile holds; an editor's requested size wins where the kind allows it.
- A pure packer (`packages/reader/src/tiles.ts`) fills bands with no holes. It does this by growing tiles, shrinking a large tile to a strip, or adding a filler. Tests pack every fixture story on both grids.
- Tapping a tile opens its block in full in a sheet, with every item and its evidence.
- A story's card shows one tile as its cover, chosen in this order: map, network, chart, figure, then text.

### 3.10 Visual direction ✔

The full design system is [DESIGN.md](DESIGN.md): principles with the owner feedback behind each, tokens, type, motion, interaction, layouts, components, data visualisation, states, accessibility, engineering rules and the definition of done. In short:

- **Present it like an Apple product, with a well-paid studio's care** (UI review, 20 Oct).
  - One typeface, Inter, with optical sizing.
  - Flat tiles with no borders.
  - Colour only where it means something.
  - Plain ink for established fact.
- **Detail on intent.** Each level shows only what its decision needs: card → page → peek → sheet.
- **Static and readable instantly.** Motion only answers the hand: hover, press and opening ✔.
- **Every element is clearly pressable or clearly not.**
  - Tiles that open carry a quiet press mark: a 28px circle concentric with the tile corner, "+" to open here, "→" to go.
  - The owner rejected a pronounced cut-out notch on 20 Oct as distracting.
- **Visual life** comes from data visuals plus freely licensed Wikidata and Commons images ✔. Outlets' photos are never used.
- **Light and dark** are both designed. All text reaches 4.5:1. The chart palette is validated for colour-blind readers.
- **Maps:** SVG on tiles and cards; mapcn (MapLibre) is the candidate for the map sheet.
- **Visual QA:** `packages/qa` screenshots signed-in pages with Puppeteer as a QA account.

### 3.11 Platforms ✔

- **Web and native (Expo) are built together,** at reader parity.
- Pipeline output is platform-neutral, and design tokens are shared.

### 3.12 Owner tools ✔

- **Inline on reader pages,** when signed in as owner:
  - hide or delete;
  - "audit this";
  - the auditor's proposals, shown as a visible diff on the affected page.
- **A console, as a dashboard** ([DESIGN.md](DESIGN.md) §13; owner, 21 Oct: "not like a apple support page"):
  - a header that keeps processing, spend against the cap, credit, capture and the editors' hold in view;
  - tabs for the overview, the Read now queue, sources, agent activity and quality (audits, proposals, flags, corrections).
- **Owner tools use the reader's own parts** ([DESIGN.md](DESIGN.md) §6):
  - a "⋯" menu on any record;
  - hidden content is dimmed and labelled for the owner;
  - proposals appear as diff rows;
  - the console keeps the reader's tokens in a denser register of its own: panels, tables and charts.

### 3.13 Scope and status

Everything the reader product must do at launch.

**Status key:**

- **Live** runs at `/` on views served over oRPC from D1; locally, from a D1 seeded with the fixtures (`pnpm --filter @world-ledger/qa seed`).
- **Preview** ran at `/next` on fixtures from canary content; every Preview row is now Live.
- **Design** is specified in DESIGN.md but not yet drawn.
- **Pipeline** waits on version b data.

| Area | Feature | Status |
| --- | --- | --- |
| Home | Lead, cards, more stories, latest feed in moments, coming up; only stories an editor has written up (owner, 21 Oct) | Live |
| Home | Live-update pill; feed paging from the server | Live: home, topic and story pages; locally the server watches the write log as the Ledger DO pings in production |
| Story | Header, glance grid, statement parts, event by event, analysis, checks, connected stories | Live |
| Story | Addressable sheets (`?open=`); event anchors in shared links | Live |
| Tiles | Figure, series, timeline, what's next, dispute, quote, map, network, coverage, at every allowed size | Live |
| Tiles | Arc tile (topic); entity timeline, in the news and track record tiles | Live |
| Sheets | Every block kind in full, with rows, tables and glyph key | Live |
| Sheets | Map sheet with pan and zoom (mapcn) | Design |
| Peeks | Sentence, name, story, event, claim | Live |
| Peeks | Relation peek | Live |
| Peeks | Phone bottom-sheet peeks: a tap peeks, the sheet or a second tap goes on | Live |
| Claims | "Why this label": judged dimensions and rationale, one tap from any claim | Live: the standing in every claim's meta line opens the sheet, from the claim's assessments |
| Claims | "Not yet judged": its own dotted mark until the editor judges a claim (owner, 21 Oct) | Live |
| Entity | Profile, relations, in the news, track record, appearances | Live |
| Topic | Header, arc, figures, actors, coverage, stories, latest | Live |
| Graph | Centre, reach 1–3 (opens at 1 on phones), standing filter, relations as sentences | Live |
| Graph | Relation-type filter, time scrubber, relation focus | Live |
| Graph | Phone bottom sheet (the panel sits under the web on phones, not yet draggable) | Design |
| Search | ⌘K palette | Live (server FTS5) |
| Search | Results page; server search across stories, entities, events and claims | Live; the Ledger writer fills the `search` table, one row per name and alias, and each record counts once |
| Method | How verification works, with live examples | Live at `/method`: standings with counts and a recent claim each, the judged questions, the rules in order, blocs |
| Corrections | Correction entries in the feed; corrected sentences show their history in the peek | Live ✔ (21 Oct): the auditor's applied fixes, withdrawn events and combined duplicates write feed lines an undo takes away; a corrected sentence is dated in its peek and listed under "Corrected since publishing" |
| Owner | Hide, delete, audit this; proposal diffs; flagged relation types | Live: the "⋯" menu on stories, events and entities; "audit this" starts the Audit Workflow; proposals approve or reject through `Ledger.decide`; hidden and deleted records stay on the owner's story and entity pages, dimmed with an undo, and a relation of a proposed type wears a "Flagged" chip ✔ |
| Owner | Console: sources, cost and models, audit runs, proposals | Live at `/console` as a dashboard ✔ (21 Oct): a header with the live switch (asks first), spend against the cap, credit, capture and the editors' hold; Overview (stat tiles, 14 days of spend by agent and captures by outcome, what needs the owner, the ledger's size, the latest sessions); Read now, Sources, Activity and Quality as paged, filtered tables, each read by its own bounded, indexed query |
| States | Loading, empty, error and not found, per DESIGN.md §8 | Live |
| States | Stale | Design |
| Account | Sign-in, invite, verification, settings in the reader's style | Design |
| Platforms | Phone and tablet layouts on the web | Live at phone width, checked at 390px, with bottom-sheet peeks, full-height sheets and touch targets on marks; the graph panel's sheet is still Design |
| Platforms | Native app (Expo, Uniwind) at parity | Design |
| Data | Views served over oRPC from D1, replacing fixtures | Live locally, on the fixtures and on a ledger the real reader filled (seed-1, `plans/seed-1.json`); a story before its first edition reads on its working title, events and claims |

## 4. What the UI demands of the pipeline

| UI element | Agent output | Code |
| --- | --- | --- |
| Marks on every sentence | Prose split into sentences, each citing claim IDs | Standing and sources from the claims |
| Inline links | Entity, event and story references in prose | Validates IDs; peek data |
| Glance tiles and cover | Blocks in order of importance, optional tile size | Sizes and packs tiles; picks the cover |
| Story blocks | Template, blocks, items, captions | Computes each block's content |
| Figures over time | Figure claims grouped into series (one per party and measure) | Plots, flags rival figures |
| Rival accounts | Claim relations (contradicts, competes) | Groups by party and bloc |
| Feed delta | Headline per material update | Computes the delta (figure change, label change, new relation) |
| Top stories | Event impact, story significance | Ranking |
| Relations and graph | Relations with type, dates and backing claims | Labels by rule; graph queries |
| Entity profile | Profile text citing Wikidata and claims | Images and facts from Wikidata |
| Track record | — | Counts from assertions and labels |
| Evidence | Sentence citations | Verbatim spans, translations, links out |

## 5. Record model

**Changes:**

- **Story** (new): `story(title, standfirst, template, blocks, status, significance, topic links)`.
  - Every event belongs to one story; a story to one or more topics.
  - Story links are typed like event links.
- **Sentence citations:**
  - code splits each document body into numbered sentences, deterministically and versioned;
  - a span is one or more whole sentences, or a verified quote inside one;
  - code fills in the verbatim text and offsets.
- **Relation** (new): `relation(subject, type, object, valid_from, valid_to, precision, trust_label)` with `relation_claim(relation, claim, stance)`.
  - Claims stay on the event where they were reported, and a relation gathers the claims that back or dispute it.
  - **Types:** a fixed v1 list ✔: allied_with, member_of, leads, holds_office, backs (arms, funds, supports), opposes, at_war_with, sanctions, negotiates_with, owns or controls, part_of, located_in, successor_of.
  - The model may propose a new type. It applies at once and is flagged for the owner's second look; the auditor reviews new types.
- **Theses fold into relations** ✔. A thesis remains only for a durable proposition that isn't about two parties.
- **Entity:** gains a profile, Wikidata image and coordinates, and blocks.
- **Prose:** stored as sentences with claim citations and inline references.
- **Markers:**
  - the model raises them with a kind, a reason, evidence and a priority;
  - rule markers get the model's note, and the model may dismiss one with a sourced reason ✔;
  - code closes a marker when its condition clears.
- **Corrections** ✔:
  - `hide`: out of view, still counted;
  - `delete`: out of counts and relations;
  - `audit_edit`: applied or proposed, with a diff.

  Both hide and delete stay in history and can be undone. The manual merge, split and label-override tools go.

## 6. Agents

Each agent is a **session**:

- one conversation with a cached stable prefix;
- each model turn is a durable Workflow step;
- read tools are available throughout;
- each phase ends with `submit_<phase>`, which code validates;
- code answers with what it accepted plus precise errors, and the model resubmits only the fixes;
- one turn budget covers the session;
- reasoning tokens and the serving provider are recorded per turn.

**Self-check before completion** ✔ (owner, 20 Oct). Every agent that writes content (reader, story editor, entity editor, auditor edits) gets a final review turn once its submission passes validation.

- **The turn shows the model its own output paired with the evidence.** Code lays it out like this:
  - each claim beside the sentence it cites;
  - each prose sentence beside the claims it cites, with their standings and who asserts them;
  - each relation beside its backing claims.
- **It asks concrete questions:**
  - Does each line say exactly what its evidence supports, no more?
  - Is it attributed to the right party?
  - Is any standing overstated or understated?
  - Was any loaded term neutralized?
  - Is a central development missing?
- **The model answers `confirm`, or submits fixes** through the same validated submit tool.
- **Why this form:** a bare "are you sure?" makes models rubber-stamp or flip correct answers. Pairing output with its evidence makes the check concrete.
- **Cost:** the context is cached, and a confirmation is a few tokens, so a check costs little unless it finds something.
- **Measure:** how often the check changes something, by agent and kind, is recorded as a quality signal.

### 6.1 Reader: per document, tier 2, within minutes

| Turn | Model | Code |
| --- | --- | --- |
| Scope (low effort) | In scope? If not: one reason, done | Records the skip |
| Read | Mentions linked to the known-entity roster; occurrences; claims citing sentences; relations the document states | Checks every citation and ID. Then loads candidates: entities, events with their claims, stories, relations among the document's entities |
| File | Entity choices; each occurrence's event and story (attach or create); claim links (same proposition, rival accounts); relation updates; stream headline per material update; markers. Calls read tools when unsure | Applies time and family guards. If overlapping events or stories appeared while it worked, code returns them to confirm or switch |
| Fix (rare) | Resubmits what was rejected | Hands the result to the integrators |

### 6.2 Story editor: per story, debounced, tier 2

| Turn | Model | Code |
| --- | --- | --- |
| Judge | Sees the whole story: its events, claims, assertions, relations and labels. Relinks claims filed in parallel; merges young duplicate events or stories (minutes old, high confidence); judges trust dimensions for new or changed claims | Rules derive the labels |
| Write | Title, standfirst and prose (sentences with citations and links); template and blocks; event headlines; figure series; story links and topics; analysis; markers | One batch write with a receipt |

Mature stories and events are never merged by an editor; that is the auditor's job, as a proposal.

### 6.3 Entity editor: per entity, on a material change, tier 2 ✔

- profile;
- relation upkeep: dates and backing claims;
- blocks (network, timeline);
- duplicate proposals. An exact Wikidata match merges; anything else goes to the auditor.

### 6.4 Auditor: started by the owner, tier 1 ✔

**Modes:** since the last audit, one subject, or a random sample (which gives a score).

**It checks for:**

- misattribution;
- neutralized wording;
- missed central claims;
- broken relations;
- duplicates;
- prose that misstates standings;
- incoherent links;
- new relation types.

Safe fixes it applies itself. Risky ones it proposes with the exact edit and a preview.

### 6.5 Removed

**Stages folded into the agents above:**

- triage;
- the separate extract, resolve, place, gate, link, narrate and assess stages;
- the thesis keeper;
- the hourly dedupe sweep (code still flags suspect pairs).

**Machinery that goes:**

- the Message Batches backlog path;
- manual merge, split and label tools.

## 7. Harness and tiers ✔

| Tier | Model | Used for |
| --- | --- | --- |
| 1 | A different family from tier 2 (GPT-6.1 Sol at medium effort or Claude Sonnet 5.5, chosen by trial) | The auditor |
| 2 | `meta/muse-spark-1.3-contributor`, high effort | Reader, story editor, entity editor |
| 3 | The same Muse model, minimal or low effort | Scope checks, simple sub-calls |

- **Muse pricing:** $0.10 in, $0.20 out and $0.002 cached per million tokens. It scores 48 on the AA index and 1906 on EQ-Bench writing. Meta trains on Contributor inputs (accepted). Its endpoint is moderated, and 5 of 5 war reports passed.
- **Config:** tiers live in one place.
- **Budget:** the cap stays at $20 a day.

**Prompting rules for a mid-sized model:**

- numbered imperative rules;
- one worked JSON example per phase;
- short code-assigned keys;
- candidate IDs as enums;
- a short "why" field only before judgement calls;
- a checklist at the end;
- the prompt ordered as stable system prompt, reference material, document, then phase instructions.

## 8. Estimated cost at canary volume

Canary volume is about 1,700 documents a day, of which about 950 are admitted.

| Part | Estimate |
| --- | --- |
| Reader | about $7 a day |
| Story editor | about $2 a day; more than the event editor's estimate, since it writes richer output |
| Entity editor | about $0.60 a day |
| Auditor | per run |
| **Total** | **about $10 a day** |

The first trial measures Muse's real thinking volume.

**Measured (20 Oct):**

- **Reader on Muse:**
  - $0.025–0.033 per document on the benchmark articles (10–12k characters);
  - $0.012–0.027 on 2–4k-character articles filed into a ledger already holding their story, at 4–11 turns.
- **At about 950 admitted documents a day,** that is roughly $11–31 a day for the reader alone. The $20 cap may bind before the editors are counted, so the dry run (§10.1, step 11) settles the cap or the source list.

## 9. Cut-over ✔

Owner, 20 Oct: rebuild from scratch, remove every legacy system on this branch, and freeze canary until cut-over. There is no side-by-side run.

1. The new system is built and trialled locally against captured canary documents, with real model calls read call by call.
2. Once it works end to end, the owner confirms one canary deploy. That deploy:
   - drops the classic ledger tables and the slot databases;
   - starts the new loop on documents captured from then on.
3. Quality is judged by reading the ledger and by the auditor's random-sample score.

**Owner, 20 Oct, later: production instead of canary.**

- Lean-loop was deployed to production. That deploy dropped the classic databases, the slot ledgers and the vector indexes, and started a fresh database; captured bodies in R2 were kept.
- Capture runs; live processing stays off until the owner approves, after §10.1. The data is disposable until then.

## 10. Order of work

The system design is [ARCHITECTURE.md](ARCHITECTURE.md).

1. **Mockups and the widget contract** ✔ (the `/next` preview, 20 Oct).
2. **Remove legacy** ✔: classic stages, versions, the old packages, and the classic reader, console and native screens. Capture, auth and infra stay.
3. **Domain core** ✔ (`packages/ledger`): sentences, citations, taxonomy, trust rules-5, agent contracts and validation, with tests.
4. **Schema** ✔: the new ledger tables, FTS5 search, one migration from the classic schema.
5. **Harness** ✔ (`packages/agent`): OpenRouter and Anthropic clients, sessions, tools, submit validation, self-check, recording, with tests.
6. **Reader agent** ✔: trialled locally on canary documents, call by call, and benchmarked ([FINDINGS.md](FINDINGS.md)).
7. **Ledger writer** ✔: apply functions and the single-writer DO; the freshness check, refused filings, the budget gate and the Wikidata gate.
8. **Story editor** ✔: judge, write and check; rules-5 labels; trials and the dry run.
9. **Entity editor** ✔, relations and Wikidata enrichment.
10. **Projections and the reader API;** the web reader on live data. Views over oRPC from D1 and refresh after writes are built (UI milestones 1–5 and 10). The view cache, server rendering and server graph layout of §11.2 ✔ (21 Oct, before the switch as the owner asked): views keyed by the ledger's change clock and held five minutes at most; signed-in pages drawn on the server with the reader's cookie; the graph explorer's positions settled on the server.
11. **Owner tools,** the console (a dashboard since 21 Oct), and the auditor ✔ (tier 1 on Opus). Hidden records dimmed for the owner and the "Flagged" chip ✔ (21 Oct).
12. **The rest of the UI scope** (§3.13, §11) and native: corrections shown to readers before the switch ✔ (21 Oct); the read path's performance work before launch (owner, 21 Oct: view cache, server rendering, server graph layout, bundle budgets ✔); the rest after launch (§10.1, phase 5).
13. **Cut-over:** deployed to production on 20 Oct with processing off; the switch goes on when the owner approves (§10.1).
14. **The playground** ([PLAYGROUND-PLAN.md](PLAYGROUND-PLAN.md); owner, 21 Oct): models and prompts tried side by side on a picked document, through the whole chain or part of it, each run on its own scratch copy of production's ledger; a tier-1 advisor that refines a prompt over a few rounds by itself. It replaces the local dry runs.

### 10.1 Plan of action to launch (20 Oct)

**Where things stand (21 Oct, late evening):**

- **The end state the owner set (21 Oct):** everything merged into main and deployed to production, capture running, the switch still off, and a selection of articles processed for the owner to try. Done:
  - the fourth dry run (30 of production's documents, reader 10 and editor 8) reviewed and imported into production's empty ledger (28 stories, 1,007 claims, 358 entities);
  - every trial now runs on production (owner, 21 Oct): "Read now" in the console reads chosen documents with the switch off, "Edit again" on a story's menu runs its editor, and a request set in the database does either from a development session, all through the Ledger writer and the Workflows. The first run of production's own editor Workflows came from it: editor 9 re-edited all 28 stories, and the entity editors profiled the 254 entities the dry run had not reached;
  - from the review: editor 9 and reader 11 (no attribution refrain, no "apparently", nothing on what a report doesn't say, a disputed outlet report named, no dates in event headlines, key figures that matter); a quieter home (owner, 21 Oct: "home page features stories aren't overpowering"); publication times no later than the first sighting; D1's 100-parameter limit respected.
- **Done before:** steps 1–9, 11 and 12's pre-launch part. Everything the owner asked for before the switch is built (21 Oct, afternoon):
  - corrections shown to readers: a sentence corrected after publishing is dated in its peek and listed in the story's checks, and an applied fix, a withdrawn event or a combined duplicate gets a feed line an undo takes away;
  - the owner's views: hidden and deleted records stay on the owner's story and entity pages, dimmed with an undo; a relation of a proposed type wears a "Flagged" chip;
  - the read path's performance: views cached by the ledger's change clock, signed-in pages drawn on the server, the graph explorer's positions settled on the server, every route within 200KB of gzipped JS;
  - from the QA of dry-3: editor 7 keeps a party's label and verdict out of titles, event headlines and new topic names; a web of actors keeps only faces a line touches; a face whose image fails shows initials. FINDINGS.md §5 has the one question it leaves for the owner (a place matched to a party's own administrative unit).
- **Done before, from the dry run:**
  - Both editors and the auditor are merged and trialled; the auditor's sample mode scores agreement and, by bloc, symmetry (step 6).
  - The UI has milestones 1–7 and 10.
  - **The dry run (step 11) put 100 of production's captured documents through the whole loop:** 82 admitted, 15 skipped, 3 failed (two local D1 errors and a dropped connection, now recorded and retried). **$0.0291 per admitted document**, editors included ($0.0239 per captured one). At production's 896 captured documents a day that is **about $21 a day**, before the auditor. Seven blind samples on Opus agreed on 106 of 108 labels, with no lean by bloc. FINDINGS.md §5 has the tables.
  - **Fixed from it:** editor 6 (the analysis kept a judgement; WRITING.md's rules taken into the prompt; an actors block only where relations join); reader 9 (a round-up's out-of-scope items left out); four digest series skipped at capture; figures with their units; the self-check's passive hedge, repetition and joined developments.
  - **The UI agent's three questions, answered by the owner (21 Oct) and built:** home shows only stories an editor has written up; a claim not yet judged gets its own dotted mark and words, not "not yet corroborated"; the graph opens at 1 step on phones, with names that avoid each other left for phase 5 (DESIGN.md §3 and §5.2).
- **Production** was redeployed on 21 Oct at 16:19 and again through the evening with all of it (code only); live processing is still off. Signed-in pages render on the server there, and a signed-out visit goes to sign-in before any HTML.
- **Waiting on the owner:**
  - step 12: the OpenRouter top-up (about $5 left) and the daily cap. About $21 a day was projected before Haiku took the writing (which adds roughly $0.01 an edition); the owner finds that too dear and will revisit cost once the rest of the plan is done;
  - step 17, continuing: a leaner, more authoritative source list. On 21 Oct the owner switched off Efecto Cocuyo, China's foreign ministry, Fox News, Responsible Statecraft, Science and the Taipei Times, and kept Reuters whole and every government feed;
  - step 14: the review of the dry run (local QA plans `dry-2.json` and `dry-3.json`) and the switch.
- **Tried end to end on production (21 Oct):** the Ledger DO starting EditStory Workflows (Edit again) and, after the quiet spell, EditEntity Workflows. Still untried there: a reader Workflow started by capture with the switch on, and an audit; the first switch-on (step 15) runs them, to be read call by call.

**Phase 1: put together what is built.**

1. Merge the UI branch, resolving its overlaps with the write path: the QA tool, the server and the local D1.
2. Merge the two editors. Their editions follow the reader's contract (`packages/reader/src/contract.ts`), so pages render them with no glue.
3. Run end to end locally on the seeded ledger, read call by call: corpus documents → reader → filing → editors → views → QA screenshots.

Phase 1 is done when a story from the seeded ledger renders at `/` with its edition, marks and peeks, in light and dark, on desktop and phone, with zero axe violations.

**Phase 2: finish the pipeline.**

4. **Freshness on the read path.**
   - After a filing or an edition, the views it touched refresh, and FeedHub pings the changed story IDs. This is UI milestone 10: the new-updates pill and feed paging from the server.
   - Views are computed on read and cached by the versions of their records (§11.2) ✔ (21 Oct: the change clock versions every record at once). ARCHITECTURE.md §7's R2 projections are dropped unless a performance budget fails.
5. **Owner tools and the console** (step 11, UI milestone 7):
   - the live-processing switch;
   - sources, and cost and models;
   - hide, delete and "audit this";
   - proposal diffs;
   - `Ledger.correct`;
   - hidden and deleted records dimmed on the owner's pages with an undo, and the "Flagged" chip ✔ (21 Oct).
6. **The auditor** (tier 1):
   - modes: since the last audit, one subject, or a random sample;
   - blind re-judging in sample mode gives the agreement and symmetry score (symmetry built 21 Oct: the editor's lean from the blind auditor, by the bloc of the outlets backing each claim, added up across samples);
   - safe fixes go through `Ledger.audit`, and proposals show as diffs;
   - the tier-1 model is chosen by trial. It runs on Opus 5.5 now; Sonnet 5.5 or another family is allowed.
7. **Claims and method** (UI milestone 6):
   - the "why this label" sheet, on the editor's judged dimensions;
   - the method page;
   - corrections in the feed and in peeks ✔ (21 Oct: a sentence corrected after publishing is dated in its peek and listed in the story's checks; an applied fix, a withdrawn event or a combined duplicate gets a feed line that an undo takes away).

**Phase 3: quality gates before the switch.**

8. **Reader.**
   - Fix what both rubrics show every model getting wrong:
     - a confirmation recorded as a separate fact, not as a stance (prompt rule 29 failed in 8 of 8 holdout runs);
     - a report's date cut to the month;
     - a source's explanation that runs into the next clause, put in the outlet's voice.
   - Score by code whatever code can check.
   - The aim is to lift the holdout from about 80 and hold Mada Masr at about 91.
9. **Filing.** Audit the seeded ledger for duplicate events, wrong merges and wrong entity matches. This is the first measurement of identity at write time; fix what the audit finds.
10. **Writing.** The editor's benchmark (Muse, Haiku and Sonnet, judged by Opus) sets the writer's model. If a Claude model writes measurably better, the owner's Anthropic credit pays for it.
    - **Measured 21 Oct (FINDINGS.md §5):** Sonnet scores about 6–8 points above Muse (85.5 against 77.3 without the confounded story), at ten times the cost; Haiku shows no gain.
    - **The owner's options:**
      - keep Muse for every edition;
      - Sonnet for stories of significance 4–5 only, the few that lead the page;
      - Sonnet for every edition, about $30–50 a day more.
    - **Decided 21 Oct: Haiku writes** (the write and check phases, at medium effort); Muse still judges. Trialled on two dry-run stories: $0.022–0.024 an edition, about 2.5 minutes, significance 3 where Muse gave 2.
11. **Dry run at volume.**
    - Put 100 recent captured documents through the whole loop locally.
    - Measure:
      - cost per admitted document, editors included;
      - failures;
      - timings;
      - the auditor's sample score.
    - The result sets the daily cap, or trims the source list (§8).

**Phase 4: switch on, when the owner approves.**

12. The owner tops up OpenRouter (about $8.80 was left on 20 Oct) and sets the daily cap.
13. Redeploy production with everything merged, and run the QA plans against it.
    - **21 Oct, 10:53:** redeployed (code only: the three Workers); the live switch is still unset. With an empty ledger the QA covers the shell: home's empty state and the method page, light, dark and phone, zero axe violations, as the QA account `prod` (`packages/qa`, now a known stage). The story plans need stories, so they run on production after the switch (step 15), and on dry-run ledgers locally before it (`plans/dry-1.json`, `plans/dry-2.json`).
14. The owner reviews the dry run and production's QA, and approves.
15. Switch on from the console. Read the first 50 documents call by call; the auditor samples after the first day.
16. Decide the frozen canary stage ✔: torn down on 21 Oct (owner). The editor and audit wiring therefore first runs on production at the switch, read call by call.
17. Review the sources and drop those that fail more than they are worth. On 21 Oct, KCNA failed every run (HTTP 530) and China's foreign ministry 4 runs in 10 (HTTP 403). The owner deferred this to before the switch.

**Phase 5: after launch** (step 12).

18. The rest of the UI scope:
    - graph names that avoid each other, so phones can open at 2 steps again (owner, 21 Oct);
    - the graph panel as a draggable sheet on phones (bottom-sheet peeks and full-height sheets are done);
    - the map sheet with pan and zoom;
    - the stale state;
    - account screens in the reader's style ✔ (built before launch, 21 Oct).
19. The native app at parity (UI milestone 9).

**Who does what:**

- **The UI agent:** step 1, its own merge; then steps 4, 5 and 7; then phase 5. It is the only subagent: the owner asked on 21 Oct that the lead session build the pipeline itself, to spend less usage.
- **The lead session:**
  - the editors' trials and fixes, the auditor and `Ledger.audit`;
  - merges and the end-to-end run;
  - the quality gates, steps 8–11;
  - production deploys;
  - bringing the owner each decision.

**The owner's decisions:**

- the OpenRouter top-up and the daily cap, before step 12;
- the writer's model, after step 10;
- the tier-1 model for the auditor, after its trial;
- the switch, at step 14;
- read-only access to production's database for monitoring, which auto mode blocks now;
- keeping or tearing down canary ✔ (torn down, 21 Oct).
- **Decided 21 Oct, evening:**
  - places in the ledger's own voice take internationally recognised names (the West Bank, the occupied Palestinian territories); a party's designation such as "Judea and Samaria" stays only in its quotes and claims, and filing resolves it to the recognised place (WRITING.md §2, `packages/ledger/src/places.ts`);
  - the owner renames a topic from its page, and a story editor may rename one in its edition; both are corrections with an undo;
  - the first daily cap on production is $5 (already `DAILY_BUDGET_USD=5`).

## 11. UI build plan

The `/next` preview is a working prototype on fixtures. This section turns it into the product without losing its polish. DESIGN.md is the standard every step is held to; §3.13 is the scope.

### 11.1 What carries over, and what changes

**Keep:**

- the platform-neutral assembler (`packages/reader`): views, tiles, the packer and geometry, all pure and tested;
- the web renderers in `apps/web/src/reader`;
- the detail system (`detail.tsx`);
- the tokens;
- the QA tool (`packages/qa`).

**Change:**

- **Data:**
  - the fixture reader (`reader/data.ts`) gives way to hooks over oRPC;
  - the server runs the same assembler over D1 records, so a view is computed once, on the server.
- **Routes:**
  - `/next` becomes the reader at `/`;
  - the classic UI is deleted with classic, following §9.
- **Files over about 250 lines are split** by kind before new work lands in them:
  - `sheet.tsx` gets one module per block kind under `sheets/`;
  - `text-tiles.tsx` gets one module per tile kind;
  - `network.tsx` separates layout from interaction;
  - `cards.tsx`, `peek.tsx` and `peek-content.tsx` are split the same way.
- **Tokens** move to `packages/ui/tokens`, shared by the CSS and the native theme.
- **Ad-hoc values** found in the preview become tokens or documented constants, for example the inline grid template in `Row` and arbitrary text sizes in sheets.

### 11.2 Architecture

```
D1 ──► server: load records for the view ──► packages/reader assembler ──► view (JSON)
          │                                                                 │
          └── cache by change clock ◄─────────── oRPC ◄── TanStack Query hooks ──► renderers
```

- **One procedure per view:** `home`, `story(id)`, `entity(id)`, `topic(id)`, `graph(center, depth, filters)`, `peek(ref)`, `search(q)`, `sheet(storyId, blockId)`.
  - Output types are the view types from `packages/reader`, validated with zod at the boundary.
- **Record loading per view:** the server loads only what a view needs: a story with its events, claims, entities and sources; a neighbourhood for the graph.
  - The assembler is refactored from "all records in memory" to "the records for this view", behind the same functions.
- **Caching:**
  - views are keyed by the versions of the records they read: the ledger's change clock, which every write moves, versions them all at once ✔;
  - the client caches with TanStack Query;
  - peeks prefetch on hover intent.
- **Rendering:**
  - pages render on the server for signed-in readers ✔;
  - the client hydrates;
  - the graph lays out on the server above a size budget ✔ (the explorer's always; tiles in the browser).
- **Live updates:**
  - the server pushes changed story IDs over a Durable Object socket;
  - an open page shows the "new updates" pill and refetches when the reader asks.

### 11.3 Code quality

- **Shared parts:** every screen is assembled from DESIGN.md §6. A lookalike of an existing part is refactored into it during review.
- **The widget module contract** (DESIGN.md §11.2) is followed for every new tile kind.
- **Types end to end:** records → views → props, with no `any` and no casts at boundaries; zod validates input.
- **Pure logic lives in `packages/reader` with tests.** Components hold no logic beyond layout and interaction state.
- **Lint and format:** Ultracite clean, with inline disables only with a reason. Typecheck and tests run on every change.
- **Accessibility tests:** axe runs on each route in the QA tool, with zero violations as the bar.
- **Visual QA:**
  - QA plans move from `.local` into `packages/qa/plans/` and are committed;
  - one plan per screen covers states, sizes, light and dark, hover and opened.
  - Screenshots are looked at before a change is called done; a baseline comparison comes later.
- **Performance budgets** (DESIGN.md §11.3) are checked per route with a bundle report.

### 11.4 Milestones

1. **Hygiene:**
   - split the oversized files;
   - move tokens to `packages/ui`;
   - commit QA plans;
   - add axe to the QA tool.
2. **Data path:**
   - oRPC procedures and hooks for home, story and peek over version b, with the fixtures as test data;
   - loading, empty and error states.
3. **Entity and graph:** entity page and graph on live views; relation peek; relation-type filter; time scrubber.
4. **Topic page and arc tile.**
5. **Search:** server search, the palette on live data, the results page.
6. **Claims and method:** the "why this label" sheet, the method page and corrections.
7. **Owner tools:** inline menu, hidden and deleted states, proposal diffs, the console.
8. **Phone and tablet:** breakpoints for every screen (DESIGN.md §5.1), the 2-column glance grid, bottom-sheet peeks, the full-height sheet, the graph panel, touch targets. This is pulled earlier if phone reading on canary matters sooner.
9. **Native:** Expo screens mirroring the web renderers, on the shared tokens and views.
10. **Live:** push updates and the new-updates pill.
11. **Cut-over:** the reader moves to `/` and classic UI is deleted, with §9.

Each milestone ends with its QA plan run in light and dark, on desktop and phone, and a canary deploy for the owner to see.

### 11.5 Definition of done

A milestone is done when every screen it touches meets DESIGN.md §12, its scope rows in §3.13 read "Live", and the owner has seen it on canary.
