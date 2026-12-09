# What World Ledger is

World Ledger reads the world's news as it is published and keeps a record of it: what happened, who says so, and how far each statement holds. A reader gets stories written from that record, where every sentence opens to the claims it rests on and every claim to the source's own words.

This file says what the product does and why. [architecture.md](architecture.md) says how it is built, [design.md](design.md) how it looks and behaves, and [writing.md](writing.md) how it writes.

## 1. Vision

World news as an endless web of stories, events, entities and the relations between them, every piece drawn from source documents.

- **Fidelity first.** The model for it is a market data terminal: not the look, but the precision. Every statement shows its verification state and its sources. Every figure shows who gives it.
- **Reading is a delight.** Plain, dense prose with no hedging. Visuals that explain a story at a glance. Everything static and readable at once.
- **Fully autonomous.** Agents add claims, details, relations and flags without approval. The owner, the person who runs the deployment, hides or deletes rarely, and approves the auditor's riskier edits.
- **What a model may add:**
  - only what captured documents or Wikidata establish;
  - its own knowledge is used to find and connect things, never stated as fact;
  - analysis is labelled and kept apart.
- **Fast.** A report reaches the feed five to ten minutes after it is fetched.
- **Nothing is lost.** History is append-only: every edition of a story, every judgement of a claim and every correction is kept.

## 2. First principles

**What a reader needs, in order:**

1. **What matters now?** Home.
2. **What happened, and how sure is it?** The story page.
3. **Who is involved, and how are they connected?** Entity pages and the graph.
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
- a ledger record (`cl_…`, `ev_…`, `st_…`, `ent_…`);
- or a Wikidata fact (`Q…/P…`).

An uncited addition goes back to the model with the reason. The model gets freedom; code keeps the grounding.

**History stays visible.** A change after publication is shown as a change: a corrected sentence keeps its earlier wording, and a withdrawn event says it was withdrawn.

**What things cost shapes the design:**

- **Input is cheap and cached,** so prompts carry generous reference material.
- **Output is dear,** so the model cites IDs and writes only what is new, and code computes everything derivable: figures, labels, sources, coordinates.
- **Thinking is the largest cost.** Clear numbered rules and code-side checks reduce how much deliberation a task needs.

## 3. The reader experience

### 3.1 The shape of the ledger

| Unit | What it is | Example | Who writes it |
| --- | --- | --- | --- |
| **Topic** | A long arc, followed for months | The Russia–Ukraine war | The story editor assigns; code assembles |
| **Story** | A developing situation: the unit readers follow | Russian strikes on Ukraine's power grid | The story editor |
| **Event** | One happening: the unit claims attach to | Tuesday's strike on the Burshtyn plant | The reader files; the story editor polishes |
| **Claim** | One checkable proposition, with assertions by parties | "The strike cut power to 40,000 homes" | The reader |
| **Assertion** | That a party, through a document, asserted, supported or denied a claim, with the cited sentences | Ukrenergo, in a Reuters report | The reader |
| **Entity** | A person, organisation, state, armed group, place or instrument | Ukrenergo | The entity editor |
| **Relation** | Entity to entity, typed, dated, backed by claims | Iran backs the Houthis (2015–) | The reader proposes; the entity editor maintains |

Stories link to stories (follows, caused by, response to). Events keep their own typed links. Topics hold stories. "The reader" in this table is the agent that reads documents; a person reading the product is "a reader".

### 3.2 Home

From the top (layout in [design.md](design.md) §5.2):

1. **Today:** the date, and a line saying so when the ledger is paused.
2. **The lead story:** its title, standfirst and latest development, beside a large cover tile.
3. **Four story cards,** two across. Each shows a cover tile, the title, its first line, its latest development, and coverage in words, with the disputed count if there is one.
4. **More stories:** a two-column list of headlines, each with its latest line.
5. **Latest**, beside **Coming up**:
   - Latest is the feed of every material update. Each entry has a headline that states the change ("toll rises to 19", "Kyiv denies"), its story, and the kind of change: new, development, corroborated, contested or correction.
   - A story's updates within six hours group into one moment. New corroborations are counted, not listed.
   - Twelve moments show, then "Show earlier".
   - Coming up lists scheduled happenings by date, each linked to its story.

Only stories an editor has written up appear. Code ranks them by impact, how fast independent reporting is growing, how far trust is moving and how recent they are, with a guard so one topic cannot fill the list. The first five are top stories, and the first of those is the lead.

### 3.3 Story page

**The header, always present:**

- a way back, the topic and the status;
- the title;
- a standfirst in plain prose with marks;
- a meta line: when it last changed, coverage in words, disputed points, and "Open in graph".

**The glance grid:**

- the story's visual blocks as tiles (§3.9), packed with no holes;
- each tile opens its block in full in a sheet.

**The story editor composes the blocks.** It starts from a template and may reorder, swap or drop blocks for this story, so stories open differently: a map first, a figure first, a quote first. Its order is the order of importance, and the packer keeps it as far as the grid allows. Code adds what the record supports that the editor's blocks lack, a map of where it happened and the web of its parties, and draws no timeline of fewer than three steps (design.md §6).

| Template | Default order |
| --- | --- |
| Armed conflict | Key figures or map → timeline → rival accounts → figures over time → actors → what's next |
| Diplomacy and talks | Actors or quotes → rival accounts (positions) → timeline → what's next |
| Election or vote | Key figures → timeline → actors → what's next |
| Disaster or outbreak | Map and key figures → figures over time → timeline → responses |
| Economy, sanctions, trade | Figures over time → key figures → actors → what's next |
| Statement or dispute | Rival accounts or quotes → timeline → actors |
| Courts and investigations | Timeline → quotes → what's next |
| Science, technology, health | Key figures or quotes → timeline → what's next |

**Reading parts follow the grid,** each with its label in a left column:

- **Statement blocks** under the editor's own titles ("What happened", "What each side says"): plain sentences with marks.
- **Event by event,** newest first, with earlier events folded. Each event is an anchored section with its headline, time and place, key claims, figures and quotes, and can be linked directly. There are no separate event pages.
- **Analysis:** what the story means for the parties' power and security (§4). It is labelled as interpretation and folded.
- **How this was checked:** how many sentences the self-check reread, and each revision or correction with its reason and earlier wording.
- **Connected stories,** with how each connects.

Who is reporting, by region and bloc, and who is silent, is the coverage tile and its sheet.

A story the reader has filed but no editor has written up yet opens on its working title, events and claims, and says so.

### 3.4 Entity page

- **Profile:** a Wikidata image (portrait, flag, logo), a one-line description, key Wikidata facts (office, country, founded), and a short profile written from claims.
- **In the news:** the stories it is in at present.
- **Relations:** an actor network with typed, dated edges, each opening to the claims behind it, and the same relations written as sentences.
- **Timeline:** its events over time.
- **Track record,** for parties that make claims: how its claims fared, counted by standing, with the claims behind each number one tap away. It carries a note on method: only claims the ledger has judged are counted, and what the counts do and do not mean.

### 3.5 Topic page

A long arc, assembled by code from its stories.

- **Header:** the title, a short arc summary with marks, the status, and when it last changed. The summary comes from the story editor of the story that last changed the topic materially.
- **Glance grid:**
  - **Arc:** the topic's stories on one time axis, each with its span;
  - **Figures over time:** topic-level series, such as a running toll, merged across stories by measure and party;
  - **Key actors:** the network of the entities that recur across its stories;
  - **Who's reporting:** coverage across all its stories.
- **Reading parts:** its stories as cards, ranked as on home, with ended stories folded; and its latest moments, in the same form as the home feed.

### 3.6 Marks and evidence

- **Every sentence of prose carries a mark, and only the exceptions show it at rest.** A disputed, not-yet-corroborated or doubtful sentence ends with its glyph. An established sentence shows a quiet dot only while pointed at. Glance views (tiles, timelines, cards) flag only disputed and doubtful, since most fresh news is not yet corroborated.
- **Opening a mark shows:**
  - the claims the sentence rests on;
  - who asserts and who denies each;
  - the cited sentence verbatim, translated when needed, with the outlet, its bloc and a link to the original article. Never the full captured text.
- **Why a claim has its label** is one more tap away: the rule that gave it, the judged dimensions and the editor's own words (§5). `/method` explains the whole scheme with live examples.

### 3.7 Moving through the web

- **Peek, then dive** ([design.md](design.md) §4.2): any name, story, event, claim or marked sentence opens a preview card in place after a short rest; pressing the name goes to its page. On touch, the first tap peeks in a bottom sheet and the second goes.
- **Tiles open sheets.** A sheet shows the whole block, with every item and its evidence.
- **A back link, not a trail.** One link steps back along the session's path and is named for where it leads.
- **One reading column.** On wide screens, part labels sit in a left column beside the text. There is no context rail: peeks and sheets carry context on demand.
- **The graph explorer:** "Open in graph" from any story or entity, centred on it; a reach of one to three steps; filters by standing and by relation type; and a scrubber through time, since relations have dates.
- **Search:** ⌘K across stories, entities, events and claims, plus a full results page.

### 3.8 Writing contract

The house style, with the reason and the failure behind each rule, is [writing.md](writing.md). In short:

- plain prose in the sources' own terms;
- a party's account names the party ("Kyiv says…"), which is information, not hedging;
- no "reportedly", "it remains unclear" or verdicts about verification, since the marks carry that;
- one standing per sentence;
- a name is linked on its first mention in a section, and code validates every link;
- dates as a news report would write them, only where the reader needs them.

### 3.9 Widget library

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
| Coverage | Who is reporting, by region and bloc |
| Arc | A topic's stories on one time axis |

- The editor chooses widgets, their items (record IDs) and short captions, and may ask for a tile size.
- **Code computes everything they display.**
- Widget specs are platform-neutral, and each platform has its own renderer.

**Tile sizes.** A story's visual blocks become tiles on a glance grid, sized like home-screen widgets:

| Size            | Desktop (4 columns) | Phone (2 columns) |
| --------------- | ------------------- | ----------------- |
| S, small        | 1 × 1               | 1 × 1             |
| M, medium       | 2 × 1               | 2 × 1             |
| L, large        | 2 × 2               | 2 × 2             |
| W, wide         | 4 × 1               | 2 × 1             |
| XL, extra large | 4 × 2               | 2 × 2             |

- Each tile kind lists the sizes it can be drawn at and has a layout designed for each: a key figure is S or M, a map M or L, the actor network L or XL, a timeline W or L.
- Code picks the size from how much the tile holds; an editor's requested size wins where the kind allows it.
- A pure packer (`packages/views/src/pack.ts`) fills bands with no holes, by growing tiles, shrinking a large tile to a strip, or adding a filler. Tests pack every fixture story on both grids.
- A story's card shows one tile as its cover, chosen in this order: map, network, chart, figure, then text.

### 3.10 Visual direction

The design system is [design.md](design.md). In short: one typeface, flat tiles with no borders, colour only where it means something, plain ink for established fact, motion only in answer to the hand, light and dark both designed, and entity images from Wikidata and Commons only. Outlets' photos are never used.

### 3.11 Platforms

The web app is the reference. A native app (Expo) is meant to reach parity with it: the pipeline's output is platform-neutral, the views are shared (`packages/views`), and so are the design tokens (`packages/ui`). [roadmap.md](roadmap.md) says how far it has got.

### 3.12 Owner tools

- **On the reading pages,** when signed in as the owner: a "⋯" menu on any record to hide, delete, correct or audit it; hidden content dimmed and labelled; the auditor's proposals as a visible difference.
- **A console,** as a dashboard: the processing switch, spend against the cap, capture and the agents' activity, quality, the playground and what the pipeline has learnt.

[operations.md](operations.md) is the guide to both.

## 4. Editorial lens

Analysis in World Ledger uses one stated method, offensive realism, and keeps it out of the record.

**The method.**

- The international system is anarchic. Great powers maximise relative power because security is never assured.
- Analysis explains behaviour through power, security competition, capabilities, geography, balancing and buck-passing, without moral framing.
- It applies in every domain: business and technology as sources of state capability; energy, food and supply chains as leverage; science and health as capability and dependency.
- Every party's statement is evidence from an interested actor. That includes governments, militaries, armed groups, NGOs and outlets of every bloc. No actor's word is privileged for being Western, official or prominent.
- A statement against interest outweighs a self-serving one. Corroboration across blocs outweighs corroboration within one.

**Guardrails.**

1. The lens shapes judgement and explanation, never the record. The agent that reads documents is given no lens, and code verifies its citations.
2. Prompts contain the method, never conclusions: no hard-coded figures, no predetermined stance on any conflict, no vocabulary lists.
3. Symmetry is tested. The auditor re-judges a sample of claims blind, and the console shows how far the editor's labels lean from the auditor's for each bloc ([architecture.md](architecture.md) §6).
4. Competing claims are always kept and shown. The lens weighs them and never removes them.
5. Records keep the sources' own vocabulary, attributed to the source. The ledger's own voice is plain and descriptive, with analysis alongside in a labelled block ([writing.md](writing.md) §2).

## 5. Trust model

A claim's standing is not a score and not a model's opinion. The editor judges a fixed set of dimensions for each claim, and a pure, versioned function derives the label from them (`packages/domain/src/trust.ts`, rules-7).

### 5.1 The judged dimensions

| Dimension | Values | Meaning |
| --- | --- | --- |
| Self-attested | yes / no | The claim is that the asserting party itself said, announced, decided or did something ("the ministry reported 40 cases"), as opposed to a fact about the world sourced to it. Code treats every view (an evaluation) as self-attested |
| Independent corroboration | none / single bloc / cross bloc | How many independent origins support the claim. Syndicated copies count as one |
| Evidence proximity | primary / direct witness / official / secondary / unknown | The best assertion's closeness to what happened, following the chain of who relayed it |
| Incentive alignment | against interest / neutral / self-serving | For the strongest asserting party |
| Contestation | none / minor / material / high | How strongly the claim is disputed by parties able to know. For a self-attested claim, code holds it to minor unless a claim that cannot stand beside it is linked |
| Specificity | low / medium / high | Whether it is checkable. A vague claim is never confirmed by repetition |
| Plausibility | low / medium / high | Given capabilities, patterns and context, with a rationale |
| Contradicted against interest | yes / no | A party able to know has said the opposite, against its own interest |
| Enemy losses | yes / no | The claim is a belligerent's count of its adversary's losses in a war it is fighting: killed, wounded, captured, equipment destroyed. A party's toll of its own people is not |
| Provenance health | complete / partial / broken | Computed by code: whether the cited sentences verified and the relay chain is intact |

How widely a claim was covered is stored and never feeds trust.

### 5.2 The rules

**Code caps corroboration before the rules run.** The model may judge it lower than the sources allow, never higher. Independence needs two original speakers carried by two origin groups: ten outlets quoting one ministry, or one outlet quoting two people, is none. One bloc is at most single bloc. Unnamed "officials" are tied to the first outlet that carried them, so the same officials relayed by ten outlets are one speaker.

**Then, in order, the most informative label wins:**

| Label | When | The reader sees |
| --- | --- | --- |
| Unverified | The provenance is broken | ○ Not yet corroborated |
| Doubtful | A self-serving claim with low plausibility and no cross-bloc support, or one contradicted by a statement against interest, or a count of enemy losses with no independent support and no admission | ⊘ Doubtful |
| Contested | Contestation is material or high | ◐ Disputed |
| Confirmed | Cross-bloc support, primary or direct-witness evidence, at most minor contestation, high specificity, plausibility not low, and not self-attested | ● Established |
| Unverified | No independent support, and no credible admission | ○ Not yet corroborated |
| One bloc | Independent support, all from one bloc | ◉ Within one bloc |
| Corroborated | Independent support otherwise; or a credible statement against interest | ● Established |

- **A self-attested claim** asks whether a statement or act happened, not whether its content is true. Independent reporters stand in for speakers, and the party's own statement counts as primary evidence with neutral incentive. It is never more than corroborated, since a party's own record is not independent confirmation; the figures inside it stay a separate, sourced claim. It is exempt from "within one bloc", because any reporter can check that a party said something.
- **A view is its speaker's own, and rival views do not dispute it** (rules-7, owner, 9 December 2026). On the first night live a story on the US–Saudi nuclear deal showed Senator Risch's _"safe, transparent"_ and the IAEA chief's _"very satisfactory"_ as ◐ Disputed, beside Menton's and Merkley's doubts: the editor had judged the contestation of all six such views material or high because others disagreed, though its prompt said disagreement with what was said does not count. Nobody disputed that Risch said it. Code now treats every evaluation as self-attested, so its standing says whether it was said, and holds a self-attested claim's contestation to minor unless a claim that contradicts it is linked (a rival view only competes). The clash of views is what "Where accounts differ" shows. rules-7 asks the judge nothing new, so judgements keep their rules-6 key and code derives their labels again at a story's next edit.
- **Blame and motive are allegations, not views** (owner, 9 December 2026). The White House said _"a small-town Minnesota police chief is dead because Democrats put career criminals and illegal aliens over American citizens"_; the reader filed it and two like it as evaluations, so under rules-7 they would read as the speaker's own words, marked only on whether they were said. Blaming a party for harm, or saying why it acted, accuses it of something that is or is not so, and is judged on its content like any allegation. The reader files it as one (reader-14); a view of what something means or is worth stays the speaker's own.
- **A belligerent's count of its enemy's losses starts doubtful** (rules-6, owner, 8 December 2026). The go-live trial filed _Russia has lost 1,674,637 troops in Ukraine since 24 February 2022_ from Ukraine's General Staff as self-attested and uncontested, so it read as the record's own figure. Such a count carries a built-in incentive to inflate, nobody can check it while the fighting goes on, and its precision to the soldier is not specificity anyone could verify. So it is never self-attested (code refuses the pair), it is doubtful until another speaker supports it, and independent support lifts it by the same rules as any claim, with no ceiling. An admission by the side that took the losses counts as a statement against interest. The rule holds for every side alike: Kyiv's count of Russian losses, Moscow's of Ukrainian losses, Israel's of Hamas fighters killed. A party's toll of its own people, such as Gaza's health ministry's, is judged like any claim.
- **A relation's label follows its claims:** established backing with no established dispute holds; established claims on both sides contest it; an established dispute outweighs weaker backing.
- **A claim nobody has judged yet shows as "not yet judged" (◌),** which is not a standing: it takes one when the story is next edited.

### 5.3 What is never blocked

The system always proceeds on its best judgement and writes a **flag** on the record where it was unsure: an ambiguous match to an event or an entity, a suspected duplicate, a high-impact claim resting on one origin, a label that keeps flipping, a session that failed or was refused, or a note an agent left with its reason. Flags are listed in the console for the owner to confirm or dismiss ([operations.md](operations.md)). Nothing waits for approval before it is shown.
