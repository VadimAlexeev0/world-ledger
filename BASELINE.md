# World Ledger: Baseline v1

Status: **confirmed**, 17 Oct 2026. Supersedes `context.md` (Aug 2026), "Unified Product & System Design v0.2" (Jul 2026) and all earlier repos. Those were read for lessons only. Every decision below was confirmed explicitly.

---

## 1. North star

World Ledger is an autonomous, event-first record of what is happening in the world.

- It ingests sources in any language and extracts literal, quote-verified claims.
- It resolves those claims onto canonical events and entities.
- It judges credibility through explicit offensive-realist reasoning about evidence and incentives.
- It presents the result as a live chronological stream that updates as understanding changes.

It is built as a consumer product. It is operated for, and used only by, the owner until a much later stage.

## 2. Decision register

| # | Area | Decision |
| --- | --- | --- |
| D1 | Audience | Consumer-grade architecture. Single user (the owner) until much later. |
| D2 | Autonomy | **The system never waits for a human.** When unsure, it applies its best judgement and records the uncertainty in the ledger. Uncertain items are listed for later correction (§5.4). |
| D3 | Ledger | Event-first. History is append-only. Current Understanding is a projection over the history, never an overwrite. |
| D4 | Corrections | Admin fixes (merge, split, entity correction, label override) are appended as `correction` records with admin attribution. History stays visible. |
| D5 | Experience | Home is a **chronological stream of material updates**: new events, plus updates that change understanding, contestation or trust. Repeat coverage strengthens sources silently. |
| D6 | First slice | Claims and competing claims. |
| D7 | Claims | Each claim belongs to one event. Claims can also link to **Theses**, long-running propositions that span events. Both are in V1. |
| D8 | Trust | Hybrid. A reasoning LLM produces dimension values and a rationale. Deterministic rules derive the trust label. |
| D9 | Lens | **Offensive realism**, applied everywhere and across all domains, as the product's baseline voice and operating outlook. Later, personalization reframes from that baseline. |
| D10 | Literalness | Extraction is lens-free. Every claim cites a **verbatim reporting span**: the exact sentence in the document that carries the claim, attributed to the outlet that relayed it. Code verifies each span. |
| D11 | Entities | Canonical and linked to Wikidata. Identity is enforced by D1 unique keys. |
| D12 | Event links | Typed edges between events are in V1. |
| D13 | Taxonomy | Occurrence types are adapted from CAMEO/PLOVER and extended with non-political families. |
| D14 | Language | Multilingual in, English out. Translation into the reader's language comes later. |
| D15 | Sources | All world news, including **state-affiliated media from every bloc**, each labelled with its origin group. Full body text is required. Telegram is deferred. A source must carry original reporting, full text without a paywall, and a distinct viewpoint; outlets that mostly relay wire copy or serve paywall teasers are removed. Regional outlets are read from their home desks. Candidates are vetted with fetch probes from Cloudflare itself (TrialRun kind `fetch`), since many origins treat Workers differently from a desktop. Wires are read where they allow it: Reuters through its news sitemap and Browser Run, dropping sitemap items in another language than the source's and the translation desks' paths, which its sitemap tags as English (`/de/`, `/fr/`, `/pt/`, `/latam/`: copies of the English story), and its commentary; AP refuses both paths and arrives only through outlets that carry it. Independent and exile outlets with their own reporting (Mada Masr, Meduza, Hong Kong Free Press) take the camp of their editorial line, as does a movement's own outlet (Al-Masirah, the Houthis', takes Iran's). Copies an outlet credits only to AFP or AP (Dawn, Hong Kong Free Press, The Times of Israel, VnExpress, and Africanews, whose byline names only itself, by the credit in the body: two in three of its stories) are the agency's reporting, not the outlet's voice, and are dropped; a premium teaser a kept source still serves (a Drop Site post for paying subscribers) ends `scrape_failed` at capture (`sourceTrims`). An outlet without a feed is read from its latest-news page (WAFA, `listingPages`), matching article links on the page's own host by path and query; a page that builds its list with scripts is rendered in Browser Run twice an hour, and a source's first read records the items already in its feed or on its listing as `skipped` without capturing them, since the ledger starts at go-live (two days of every feed at once would spend a day's budget on old news) and a listing gives no dates; a link found later appeared within one read, so a page that names no date of its own takes the time its link was found (page metadata is not trusted for this: Taiwan's ministries stamp every page with the same years-old date). A site whose article pages are built from an API is read from the API (the Commission's press corner, `articleApi`). Extraction keeps only the article's own text (audit of every source, 2026-10-18, where furniture was 1–19% of a body): figures with their captions and credits, short blocks that are nearly all link (related headlines, teasers, app and newsletter buttons), invisible characters and common furniture lines are removed everywhere, embedded posts are kept as statements, and each site's own promo blocks, bios and timestamps go by its `sourceTrims` rules; a lead the site sets apart from the body is kept where it names the speaker or the occasion the body leaves out (Tasnim, the Kremlin, gov.uk), not where it repeats the body (TASS) or is only a deck. To hold the cost budget (owner decision 2026-10-18), the heaviest overlapping feeds are cut: Al Jazeera Arabic is dropped (same owner as the English service, so it never corroborates it), TASS loses its world-relay and society desks and Yonhap is read from its North Korea and national desks without flashes and digests. **Spread over volume** (owner review of every source, 2026-10-18): claims shine where accounts differ, so Western outlets that report the same facts are cut to one per viewpoint (Reuters, BBC, France 24, Politico and Politico Europe), beside the Western-aligned parties to conflicts (Kyiv Independent, Times of Israel, Israel Hayom, Yonhap, Japan Times). Each side of a conflict is read in its own voice: Readovka for the Russian front in depth, Al-Masirah for the Houthis, WAFA for the Palestinian Authority, Global Times for Chinese nationalism. Independent outlets whose own reporting surfaces what larger newsrooms leave out are read too: ground reporting from war zones (Drop Site News, its daily digests included, +972 Magazine, Radio Dabanga, Ayin, The New Humanitarian, The Irrawaddy), investigations (Bellingcat, OCCRP, Declassified UK, Airwars, The Intercept), and places few others cover (Eurasianet, Libya Herald, The Haitian Times, The Wire). Feeds that are mostly local news (Folha, La Nación, Bangkok Post) or rewritten wire copy (CNA) are cut. Saba refuses Cloudflare (403), the Financial Times refuses it behind a hard paywall, and Haaretz serves three in four reports as a premium teaser behind a registration wall. Der Spiegel (a quarter of its stories behind SPIEGEL+) and The Standard (half its politics and business stories a premium teaser) were dropped for their paywalls (owner decision 2026-10-19). Paywalls are never passed by posing as a search crawler; such outlets come in only under licence. **Official voices** (owner picks, 2026-10-18): governments and international bodies are read in their own words, each in its state's origin group so a ministry and the state's media never corroborate each other: the White House, State and War Departments; No 10, the FCDO and the MoD; the Élysée and France Diplomacy; the German Foreign Office; the UN (Secretary-General and Security Council pages only); the European Commission and the EEAS (headquarters only: its delegations post local events and op-eds); NATO; China's defence ministry (its spokesperson); Japan's prime minister and foreign ministry; Taiwan's president and foreign ministry; India's MEA; Iran's foreign ministry. State media added beside them: RT, Tasnim, Xinhua (politics, foreign-relations and Hong Kong, Macao and Taiwan desks, without its flashes), KCNA (top news and documents, in its own North Korea bloc) and the Saudi Press Agency. Agencies that mostly relay others or carry domestic news are vetoed (Ukrinform, Sputnik, BelTA, IRNA, Mehr, ECNS, teleSUR, Granma, Prensa Latina, EFE, QNA, WAM, SANA, VOA, APP, Focus Taiwan and the national agencies of Indonesia, Vietnam, Central Asia, the Caucasus, Zimbabwe, Nigeria, Kenya and South Africa), as are Turkey's, Qatar's, South Africa's, Nigeria's, Brazil's, Mexico's and the German chancellery's offices. A site whose robots.txt bars AI crawlers or all crawlers is not read (Kyodo, KBS, the African Union, Rossiyskaya Gazeta, Russia's foreign ministry); Ukraine's president and foreign ministry, Israel's government portal, ISPR, Korea's presidential office, Pakistan's foreign ministry, OHCHR, DD News and the UN Secretary-General's site refuse Cloudflare. **Pruning** (owner, 2026-10-21): Efecto Cocuyo and China's foreign ministry (HTTP 403 on a sixth or more of capture runs, nothing captured), Fox News (its world coverage mostly relays wire copy), Responsible Statecraft (a think tank's argument, which scope excludes), Science (HTTP 403) and the Taipei Times (HTTP 403, nothing captured) are switched off (`active: false`); Reuters stays whole and every government feed stays. Digests that restate an outlet's full stories are skipped at capture (Anadolu's Morning Briefing, TASS's IN BRIEF, Yonhap's newspaper headlines, Reuters' Morning Bid), and a roundup is read item by item, its items outside scope left out. **Scope:** geopolitics and world events, domestic politics, economy and trade with public impact, science, technology and health, disasters and climate. Sport, entertainment, lifestyle, culture and opinion are out. |
| D16 | Backfill | None. The ledger starts empty at go-live. |
| D17 | Latency | About **5–10 minutes** from fetch to feed. Updates are batched per event. |
| D18 | Reporting | Grounded written reports and personalization are a later layer. |
| D19 | Research agent | Built after the core loop is proven. |
| D20 | Consumer surfaces now | Multi-user auth with profiles and roles, plus an admin console. Social features and billing are deferred. |
| D21 | Native | Expo reaches **reader parity** in V1: login, stream, and event, claim, thesis and entity pages. There is no admin in native. |
| D22 | Stack | pnpm and a fresh Better-T-Stack project. TanStack Start web, a Hono + oRPC API Worker, Expo native, a pipeline Worker. Deployed with Alchemy. |
| D23 | Data | One D1 database as the system of record, R2 for source text, Vectorize for retrieval. Volume is about 1–3k documents a day. |
| D24 | Pipeline | One Workflow per document, plus one integrator Durable Object per event (§6). |
| D25 | Creation | A **single global CreationGate** Durable Object serializes creation of new events and theses. A confident attach skips the gate; a low-confidence attach passes through it, since it may have lost a race with a fresh event. |
| D26 | Domain | `worldledger.co.uk` serves web and `api.worldledger.co.uk` serves the API, with cookies shared across subdomains. The `canary` stage uses `canary.` and `api-canary.` with its own cookie prefix. |
| D27 | Push | A FeedHub Durable Object holds WebSocket (Hibernation API) connections and sends "something changed" pings. Clients re-read the API. |
| D28 | Auth | Better Auth 1.7. Sign-up is invite-only, with admin and reader roles. |
| D29 | Models | All calls go through Cloudflare AI Gateway with the owner's own Anthropic key. **Claude Haiku 5.5 runs every pipeline stage, with no fallback model**; Sonnet 5.5 drafts gold labels and proposes bundles. Effort per stage is tuned from real output (§6.9). |
| D30 | Quality | Evaluation comes first. Claude proposes about 50 gold documents, as bundles, from the first days of ingest. An LLM drafts the labels and the owner corrects them. |
| D31 | Priority | Quality first. Cost is measured from day one and tuned later. |
| D32 | Rebuild | The repo is replaced by a fresh scaffold, with no git history kept. This file is carried over. |
| D33 | Cost architecture | **LLM calls scale with documents, not with events touched.** One placement call per document attaches its occurrences, links its claims and judges materiality; code writes the ledger; narration rewrites an event's account once per settled material change; the assessor judges only claims whose label a judgement can change. Chosen by the owner over a larger budget, 2026-10-18, each part trialled against the stage it replaced. |
| D34 | Reading | The reader gets enough to judge a story for themselves: what happened, who says so, how established each part is, where accounts differ, who reports it and who does not, and what is still unknown. Analysis is kept apart from the record. Pages are **scannable first, with detail on demand** (owner feedback 2026-10-18: "a wall of text"): headlines before paragraphs, standing shown as marks, long prose folded (§7.6). |
| D35 | Identity | **Entities and claims keep one identity, decided when the data is written.** The extractor sees the ledger's entities its document names and files mentions under them; one global EntityRegistry Durable Object creates and merges entities; organization and armed group match as one family. Claims carry their own time, and claims a full day apart are never the same proposition or rival accounts. An hourly sweep for duplicates is a backstop, not part of correctness. Owner feedback 2026-10-18 ("Saudi coalition vs Saudi Arabia… no duplicates"). |
| D36 | Record structure | **The extractor structures what a reader needs, and code keeps it.** A fact or allegation states only its content, and whose it is lives in its assertions, so a denial denies the same claim; rival accounts a report gives side by side are related; each claim says whether the report leads with it (`central`) and gives any figure as a number with a bound and a measure; each occurrence has a headline, and a happening that is planned but not yet begun is `scheduled`. This feeds key claims first, figures, Coming up and the story graph of a topic (§6.3, §6.6, §7.6). Trialled call by call on 2026-10-19 (extract-14 to 16, narrate-6 and 7), at about 22% more per document. Owner decision: "If quality is worth it can justify the price increase". |

## 3. Domain language

`context.md` will be regenerated from this section.

**Source**

- A publisher or feed. Its metadata covers **origin group** (ownership or state affiliation and bloc), country, language and kind: outlet, wire, state media, public broadcaster, official, aggregator.
- It is never a credibility score.

**Document**

- One captured item. Its metadata lives in D1 and its extracted body text in R2.
- A document with no body text is a **Scrape Failure** and is never processed.

**Mention**

- A span in a document that refers to an entity: a surface form plus its context.

**Entity**

- A canonical person, organization, state, place or instrument.
- It carries aliases in several languages and an optional Wikidata QID.
- Its **dossier** holds role history and links to events, claims and theses.

**Occurrence**

- Extraction output: something a document reports as having happened, with a type, a place, a time and its precision, and participants.
- It is not a ledger record.

**Event**

- A ledger record of one occurrence, or one that is still developing, scoped at a level useful for understanding.
- It is visible from the moment it is created.

**Event Update**

- An append-only record of how an event changed. Its kind is one of: `created`, `claims`, `context`, `assessment`, `correction`, `materiality`, `merge`, `split`. `materiality` marks an integration that raised the event's impact level without new claims; an escalation is always material.

**Material Update**

- An event update that changes understanding, contestation, trust or impact. Only material updates enter the stream.

**Current Understanding**

- A structured projection over an event's history. Every statement in it references claim IDs.

**Event Link**

- A typed, directed edge between two events. The types are `follows`, `caused_by`, `retaliation_for`, `escalation_of`, `de_escalation_of`, `response_to`, `part_of`, `contradicts`, `supersedes` and `related`.
- Each link carries a rationale and a confidence.

**Topic**

- A broad ongoing subject that contains events. It is never itself an event.

**Claim**

- A normalized proposition within the scope of one event.
- It is supported, challenged, denied or contextualized by assertions.

**Thesis**

- A durable proposition about the world that persists across events, e.g. "Iran enriches uranium to 60%".
- It aggregates event-scoped claims over time and has its own assessment history.

**Assertion**

- A record that an actor, through a document, asserted, supported, denied or contextualized a claim.
- It carries a verbatim reporting span (in the original language, plus an English translation), its character offsets, a stance, and the **relay chain** (e.g. "officials", relayed by an outlet).

**Competing Claim**

- A claim that conflicts with another claim about the same event or thesis. Neither is resolved away.

**Assessment**

- A versioned LLM output for a claim or thesis: dimension values, an offensive-realist incentive analysis of each asserting party, and a written rationale.
- Assessments are append-only.

**Trust Label**

- Derived by rules from the latest assessment. One of `confirmed`, `corroborated`, `contested`, `unverified`, `doubtful`.

**Uncertainty Marker**

- A record of something the system decided without being confident (§5.4). It is visible in the ledger and listed for later correction.

Avoid these terms: story or article cluster (use Event), fact as a record type (use Claim with a label), truth score, bias score, candidate store, processing batch, flag-and-wait.

## 4. Editorial lens: offensive realism as method

**Method.**

- The international system is anarchic. Great powers maximize relative power because security is never assured, and regional hegemony is the ceiling they pursue.
- Analysis explains behaviour through power, security competition, capabilities, geography, balancing and buck-passing. It does not use moralistic framing.
- The lens applies **in every domain**:
  - business and technology as sources of state capability and economic power;
  - energy, food and supply chains as leverage;
  - science and health as capability and dependency;
  - disasters and their effect on states' relative positions.
- Every party's statements are evidence from an interested actor. That includes governments, militaries, armed groups, NGOs and outlets of every bloc.
- No actor's word is privileged for being Western, official or prominent.
- A **statement against interest** outweighs a self-serving one.
- **Cross-bloc** corroboration outweighs corroboration within one bloc.

**Guardrails.**

1. The lens shapes judgement and explanation, never the record. Extraction prompts are lens-free and spans are verified by code.
2. Prompts contain the method, never conclusions. No hard-coded figures, casualty counts, predetermined stances on any conflict, or vocabulary lists.
3. Symmetry is tested. The evaluation set contains mirrored cases (the same kind of claim from opposing great powers or blocs), and assessments must treat them alike.
4. Competing claims are always kept and shown. The lens weighs them and never removes them.
5. Ledger records keep the sources' own vocabulary, attributed to the source. The product's own voice is plain and descriptive, with realist analysis alongside.

## 5. Trust model

### 5.1 Assessment dimensions

The assessor (an LLM) judges these for theses and for the claims whose label a judgement can change (§6.7); for every other claim, code fills them with neutral values and the rules still clamp corroboration from the assertions.

| Dimension | Values | Meaning |
| --- | --- | --- |
| `self_attested` | yes / no | The claim is that the asserting party itself said, announced, decided or did something ("the ministry reported 40 cases"), as opposed to a fact about the world sourced to it ("40 cases were recorded, the ministry said"). The terms, timing or effect of a party's own decision stated as fact ("the price changes take effect from November 9"), and what its own gazette, decree or release establishes about its conduct, are self-attested too: a government's word about itself is never confirmed by the outlets that relay it (owner decision 2026-10-18). Extraction records it as the claim's form (lens-free); the assessor may correct it. |
| `independent_corroboration` | none / single-bloc / cross-bloc | How many independent origin groups support the claim. Syndicated copies count as one. |
| `evidence_proximity` | primary / direct-witness / official / secondary / unknown | The best assertion's closeness to the occurrence, following the relay chain. |
| `incentive_alignment` | against-interest / neutral / self-serving | For the strongest asserting party, in realist terms. |
| `contestation` | none / minor / material / high | How strongly the claim is disputed by parties able to know. |
| `specificity` | low / medium / high | Whether it is checkable. Vague claims are never confirmed by repetition. |
| `plausibility` | low / medium / high | The realist judgement given capabilities, patterns and context, with a rationale. |
| `provenance_health` | complete / partial / broken | **Computed by code**: whether the span verified and the relay chain is intact. |

`prominence` (the raw coverage count) is stored but **never feeds trust**.

### 5.2 Trust label rules

A pure, versioned function in `packages/ledger`. The thresholds are calibrated in evaluation. The rules below are illustrative:

- `confirmed`: cross-bloc support, primary or direct-witness evidence, contestation at most minor, and high specificity.
- `contested`: material or high contestation.
- `doubtful`: a self-serving, single-bloc claim with low plausibility, or one contradicted by an against-interest statement.
- `unverified`: a single origin with no other signal.
- `corroborated`: anything else with independent support.

Independent corroboration is clamped from the backing assertions (`asserts` or `supports`) before the rules run (`rules-4`): one **original speaker** or one origin group means `none`, and one bloc caps it at `single_bloc`. The model can only lower it. A speaker is the resolved actor entity, else the actor's name; an anonymous label ("officials") is tied to the first outlet that carried it, so the same unnamed officials relayed by ten outlets are one speaker.

A **self-attested** claim asks whether a statement or act happened, not whether its content is true, so independent reporters (the outlet, or the wire it names) stand in for speakers, and the party's own statement or act counts as primary evidence with neutral incentive. Five outlets in four blocs reporting a ministry's announcement corroborate it; a self-attested claim is never more than `corroborated`, since a party's own record is not independent confirmation. The figures in it stay a separate, sourced claim. Trial `as1` showed why: under `rules-3` every official act and announcement was `unverified`, however widely and independently it was reported. Each assessment records an **evidence key**: a hash of the claim, each assertion's stance, speaker and provenance, the backing blocs, the competing claims, any override and the rules version. A rerun is skipped when the key has not changed, so repeat coverage of a speaker already counted costs nothing.

### 5.3 Event level

An event carries **boundary confidence** (low / medium / high), a measure of whether it is scoped correctly, plus an aggregate of its key claims' labels. There is no event truth score.

### 5.4 Uncertainty markers (never blocking)

The system always proceeds with its best judgement. In each of these cases it writes an Uncertainty Marker on the affected record, and the marker shows in the UI:

- An ambiguous event match. The system attaches to its best guess, sets boundary confidence to low and records the alternative event ID. The admin can move the report to the alternative: a split of the claims only that report asserts, followed by a merge into the alternative (two ordinary corrections).
- A suspected duplicate or merge candidate. It records the pair and does not merge automatically.
- A high-impact claim (casualties, attribution of an attack, WMD, change of leadership) resting on a single origin, or one whose label flipped two or more times in 24 hours.
- An ambiguous entity resolution on a central entity. It records the alternative candidates.
- Broken provenance on an assertion that the current understanding depends on.
- Repeated stage failure (dead-lettered work).

Markers appear in the **admin console queue** and a **daily email digest**. Resolving one appends a `correction` record (D4).

## 6. Pipeline

### 6.1 Shape

```
cron ─► discover (per source) ─► Queue:fetch ─► fetch + extract body ─► R2 text, D1 document
                                                                          │
                       Workflow ProcessDocument (instance id = document id)
                         1 triage    cheap model: language, newsworthiness, impact hint
                         2 extract   mid model, structured output, the ledger's known entities; spans verified in code
                         3 resolve   extractor's link → alias → Vectorize → Wikidata → LLM picks only if ambiguous
                                       └─ new ─► EntityRegistry DO (global): recheck names and QIDs → find or create
                         4 place     SQL + Vectorize candidates → one call per document: attach / create
                                       each occurrence, link each claim, judge impact and materiality
                                       └─ create ─► CreationGate DO (global): recheck events created since → create or redirect
                         5 hand-off ─► EventIntegrator DO (one per event)
                                                                          │ ~3 min debounce; early flush on high impact
                       EventIntegrator: code plan from placement's links (+ relink call only when reports raced)
                                        → D1 batch (one transaction) + receipt
                                        → material news change ─► narrate (debounced): title, summary, understanding, links, topics
                                                                          │
                       Queue:assess   ─► rules for every claim; reasoning model only where judgement can change the label
                       Queue:thesis   ─► thesis matching (new theses via CreationGate)
                                                                          │
                       FeedHub DO ─► WebSocket "changed" pings ─► clients re-read the API
```

### 6.2 Why these primitives

| Need | Primitive | Reason |
| --- | --- | --- |
| Fetch fan-out and backpressure | Queues | At-least-once delivery, batching, a dead-letter queue (DLQ), autoscaling. Messages carry IDs only, which fits the 128 KB limit. |
| Multi-step LLM work per document | Workflows | Durable per-step retries, no wall-clock limit, and the instance ID gives idempotency. About 3k docs × 5 steps a day is roughly 450k steps a month, which the included tier covers. |
| A single writer for creation and integration | Durable Objects | D1 has no row locks, so racing writers would produce duplicate events or lost updates. |
| Coalesced integration | DO alarms | Several documents about one event are integrated in one batch and narrated once, which is cheaper and more coherent. Receipts make it idempotent. |
| Live push | DO WebSocket Hibernation | Idle sockets aren't billed. This is the pattern the docs recommend. |
| Gated pages | Browser Run (formerly Browser Rendering) quick actions | A fallback when a direct fetch fails or extracts nothing, and the first path for sources whose direct fetch never yields a body (`fetchMode`). A render the site refuses with 401, 403, 429 or 5xx, or that times out, is retried with the fetch queue's backoff, since bot walls block at random or in bursts (Reuters refused 30% of renders with 401 on 2026-10-19). |

### 6.3 Extraction (per document)

- Input is the full text, delimited and treated as untrusted data. The model has no tools.
- **Known entities.** Code finds the capitalized names in the text (every name inside them, and a name ending in a lowercase word such as "the Saudi-led coalition"), looks them up in the alias table, and lists up to 40 matching entities with name, type and a short description, about 1–2k input tokens. The extractor files a mention under a known entity by ID and takes its name and type as listed, judging identity from the whole report (a city is not its government, a coalition is not the state that leads it). Code accepts an ID only when the entity exists and is of the mention's family.
- Output, in a strict schema:
  - occurrences: a CAMEO/PLOVER-derived type, a headline, place, a normalized time range with precision, participants, and whether the happening is `scheduled`;
  - claims: proposition, modality, `central`, an optional figure (`quantity`) and an optional `rival`;
  - assertions: actor mention, relay chain, stance, and the **verbatim reporting span**;
  - mentions.
- Returning nothing is allowed.
- Extraction is **full**: every proposition the document reports, with its detail and context and the outlet's own framing, and no claim cap. Only restatements within the document are left out.
- Occurrences are the news the document reports and every earlier or ongoing happening it recalls with any detail, marked `background`. An occurrence is scoped at the level a reader follows it: the model marks parts, reactions and follow-ups with `part_of`, and code folds them into their happening (news into news, background into background), since told only to avoid splitting, Haiku split nationwide riots by city. A background occurrence attaches to the past event it recalls, or creates that event dated in the past and marked as known only from background reporting. Recaps count as assertions like any other; the speaker clamp collapses repetition of earlier reports.
- Background enriches the record quietly: an event known only from background stays out of the stream until news reporting reaches it, and background on a news event enters the stream only when it is material (a revised figure, a competing account, a contradiction).
- `durable` marks only lasting propositions about the state of the world, which are what thesis matching considers.
- **Content, not attribution.** A fact or an allegation states only its content ("Kestria shelled the town"), never "according to" or "X accused Y": whose claim it is lives in its assertions, every party that says it backs the one claim, and a party that rejects it denies that claim. Before extract-14 the accuser sat inside the proposition, so denials found nothing to deny. An evaluation, intention, threat or prediction still names whose it is, and so does a self-attested claim. A claim states one thing: a sentence joining two acts, targets or figures is split, and a proposition stated twice is one claim.
- **Rivals.** Competing accounts a report gives side by side are separate claims, each asserted by its party, the later one marked as the `rival` (contradicts or competes) of the earlier. A party revising itself or a different day is never a rival.
- **Central and figures.** `central` marks the claims a reader needs to grasp the occurrence (what happened, the toll, the decisions, each party's position, the competing accounts); supporting detail is not central, and it never decides whether a claim is recorded. A claim that counts something carries `quantity`: the value, an upper value for a range, a bound (exact, about, at least, at most) and what is counted.
- **Headlines and scheduled happenings.** Each occurrence carries a headline of about twelve words in the source's terms, naming the party a one-sided account rests on ("Houthi media say Saudi strikes killed 12 in Yemen"). A happening reported as planned, called or expected and not begun by publication (an election on 27 October, a vote due Monday) is `scheduled`, dated when it is due, and always an occurrence of its own; the decision that set it is the news. Told only the rule, Haiku folded "the vote is expected on Monday" into a claim on the day's news; a worked example fixed it (extract-15).
- **Names.** A mention's name is the one name the ledger files the entity under: no parenthetical, alternative name or descriptor ("Houthis (Ansar Allah)" is split in code into the name and another name). A capital or building standing for a government ("Moscow said") is the government, with the place only as surface.
- **Claims carry time.** A proposition keeps the time of the happening it describes, resolved against the publication date, and a happening on another day is its own occurrence (with `part_of` when it belongs to the story), so each claim keeps its own date when code folds parts. Propositions are self-contained ("the drones" says which drones).
- A speaker asserts only what the document puts in their speech; a clause the outlet adds around it is the outlet's own assertion.
- Propositions keep the source's own words: a loaded or disputed term is never swapped for a neutral one, and a speaker's term goes in quotation marks so it reads as theirs. Quoted speech stays verbatim. Rewriting sources into neutral terms was tried in extract-2 and dropped as whitewashing.
- **Span check:** after Unicode and whitespace normalization, each span must be an exact substring of the R2 text. Its offsets are recorded. Spans that fail are dropped and logged.
- Non-English spans are stored in the original language, plus an English translation labelled as a translation.
- Each call records the model, prompt version, schema version, input hash, tokens and cost.

### 6.4 Entity resolution

1. A mention the extractor filed under a known entity resolves to it.
2. Otherwise an exact match of the mention's own name (or its other name) against aliases of its family. Names match by an **identity key** that ignores case, accents, punctuation, possessives, "the" and "of", word order and British or American spelling ("Russian Defence Ministry" is "Russian Ministry of Defense"); it is also the unique name key of entities without a QID. Organization and armed group are one family, since reports type one body both ways; people, states, places and instruments match only their own type. A surface form ("Khan", "Moscow") only adds candidates.
3. Otherwise, gather candidates: entities of the family found by the surface or by one distinctive word of the name ("Sisi" for "Abdel Fatteh El Sisi"; D1 sees an entity created seconds earlier, which Vectorize may not yet), Vectorize entity-index neighbours of the family, and Wikidata `wbsearchentities` results (cached in D1 and sent with a proper User-Agent).
4. A small model picks a candidate ID or `new`, seeing each ledger candidate's other names. Transliterations, spellings, titles and dropped middle names of one name are the same name when role and context agree. Code rejects any ID that isn't in the candidate list. If the pick is ambiguous and the entity is central, the system writes an uncertainty marker.
5. **New entities go through the global EntityRegistry** Durable Object, which rechecks the QID and then the names within the family, so two documents naming the same thing at once create it once. Reports processed in parallel can name one thing differently seconds apart ("Abdel Fatteh El Sisi", "Abdel Fatah al-Sisi") before either entity reaches Vectorize, so the registry also compares a new entity with those of its family created in the last 10 minutes that share a distinctive word, in one small model call; most creations share none and make no call. A match without a QID takes the request's. The registry also runs every merge, editor's or sweep's, and re-queues assessment for claims whose speakers changed, since independence is counted by speaker.
6. Insert keyed on a unique QID, or else on a unique (type, normalized name) among entities without a QID (a partial index). Two distinct people can share a name when Wikidata tells them apart.
7. **Alias hygiene.** A surface becomes an alias only when it names something ("the government" does not) and no other entity goes by it; when another entity of the family already does, the pair is queued for the sweep instead.
8. **Duplicate sweep (backstop).** Hourly, while processing is on: pairs of one family that share a name are judged by the model in batches of 12. Only a high-confidence "same" merges (the entity with a QID survives, then the more mentioned); two different QIDs never merge. A "different" strips the names that point to the wrong one; anything unsure becomes a `duplicate_suspected` marker. Judged pairs are kept so none is judged twice.

### 6.5 Placement (one call per document)

**Candidates**

- A D1 query on:
  - the time window, widened by the time's precision;
  - the country, or the neighbouring region;
  - the occurrence-type family.
- Plus Vectorize event neighbours, filtered by date bucket.
- Plus events with overlapping entities.
- At most about 10 candidates per occurrence, each with its summary and its 40 best-backed claims.

**Decision**

- One call places every occurrence of the document: `attach(event_id)` or `create`, with a reason, a confidence and the occurrence's own impact (a roundup's minor story is not rated by its lead). Occurrences without candidates ride along for their impact; when none has candidates no call is made and they are created at the triage impact.
- For an attached occurrence it **links each claim** to the event's claims: `same_as` an existing claim (same checkable proposition about the same happening at the same time), or new, with a `contradicts`, `competes` or `refines` relation where one applies. Every claim is shown with its date. Relations hold only between accounts of the same happening at the same time; a party revising its own figure refines it. **Code drops** a `same_as` or a relation between claims whose times are a full day or more apart: "four drones intercepted on the 14th" and "three on the 16th" are successive developments, not rival accounts.
- It then judges **materiality**: whether the occurrence changes what a reader of the event knows, and if so a one-sentence headline. Repeat coverage and incidental detail are not material; a background recap is material only when it revises a figure, competes or contradicts.
- Decisions that name an event or claim outside the prompt are corrected to create and new. A roundup is placed in several calls under an 80k-character prompt budget.
- When confidence is low, the system attaches to its best guess and writes an uncertainty marker.
- Trial `pl1` (61 documents) agreed with the per-occurrence matcher and integrator on 95% of placements and 88% of claim links, at a quarter of their cost; most disagreements favoured placement (a duplicate it caught, near-duplicate claims it joined).

**Creating an event**

- A `create` decision, and a low-confidence `attach`, go through the **global CreationGate**.
- The gate rechecks only events created since placement read its candidates (with a 2-minute margin for retrieval lag), ranked by shared participants within the occurrence's time window, and then redirects to one that fits, or lets the decision stand (creating the event, or keeping the tentative attach). Without such events it makes no call.
- Confident attaches skip the gate.

**Merging**

- Mature events are never merged automatically. Suspected duplicates get a marker.

### 6.6 Integration (EventIntegrator, one per event)

1. The object holds pending placements for its event. A debounce alarm (3 minutes; 1 minute for a new event; 30 seconds when a high-impact report creates an event or raises an existing event's impact; 2 hours for a background recap) loads the event's claims from D1. A merged event forwards its pending work to the event it was merged into, where every claim is compared again.
2. **Code builds the write plan** from placement's links: each extracted claim joins the existing claim it was linked to, or founds a new claim with the extraction's proposition, modality, high-impact kind, durability, self-attestation and figure; relations come from the links. Links hold only on the event placement chose, so a report the gate redirected arrives unlinked. A claim is central once any report it carries leads with it, and keeps the first figure given. Rivals a report marks become claim relations wherever each claim landed, with the same time guard; relating two claims the event already held is not news, since repeat coverage restates the same dispute.
3. **Relinking.** Placement compared each report with the event as it stood when the report was placed, so reports placed in parallel never saw each other's claims. When a batch holds unlinked claims and either another document's new claims or claims added since placement looked, one small call compares just those, with their dates and the same time guard; otherwise no call is made. A failed call leaves the claims new and writes a marker.
4. **Materiality and headline by code:** an update is material when placement judged a report material and it still adds a claim or a relation after relinking, when an unlinked report adds a high-impact claim or a relation, or when news raises the event's impact (impact only rises, from news reports). The first news on an event is always material. The headline is the opening occurrence's headline for a new event, else placement's, else the top new claim, which names its asserter when it is a fact or an allegation outside the outlet's own voice ("Veloria's defence ministry: Kestria shelled the town"). **Scheduled events:** an event known only from previews (`scheduled`) waits in _Coming up_ and stays out of the stream, like a background event, until news reporting that it has begun arrives; then that report is its first news. Scheduled events are not narrated.
5. The plan is applied as **one D1 batch** (a single transaction), together with a receipt keyed on (event, extraction-set hash). The receipt also stores the plan's side effects. Only reporting not yet integrated (`event_document.integrated_at` is null) enters a plan, so replays are no-ops.
6. After the commit, the stored effects run: enqueue `assess` and `thesis`, upsert claim vectors, write markers, ping FeedHub. Then the receipt is stamped `effects_applied_at`. A crash between the commit and the stamp replays the effects on the next run, and every effect is idempotent.
7. **Narration.** A material change on a news event schedules one call that rewrites the event's title, summary and Current Understanding from its claims (central claims first, then the best-backed, to 60, plus the 20 newest, with dates, labels and who asserts or denies them; a multi-day event is told in order, and different days are successive developments, not conflicts), and proposes event links, topics and suspected duplicates from related events. It sees the event's entities, so names are spelled one way, the related events' summaries, so a link takes its most specific type (`part_of` before `related`), and the topics of events sharing its parties, so it reuses a topic's name; topics are also keyed by identity key, so a respelled name joins its topic. It waits for the labels of the claims the change added (assessment releases it, or it runs after 3 minutes), runs 30 seconds after any other change settles, and reruns when assessment changes a label, since the account presents each claim by how established it is; on canary narration ran before assessment and attributed every claim. It runs at most every 10 minutes per event, so a burst of reports costs one rewrite. Confirmed and corroborated claims are stated plainly and the rest attributed, to at most two names, to the party whose account it is (narrate-8); told only that a claim may be presented as established, Haiku named three outlets for a date six reported. Until then a new event's title is its occurrence headline. Events known only from background are not narrated. A failed narration leaves the previous account and writes a marker.
8. Corrections that rewrite an event (merge, split) run inside that event's integrator, serialized with integration. After 4 failed attempts a batch is given up: its documents end `failed` with markers.

### 6.7 Assessment and Theses

**Assessment**

- **Judgement only where it can change the label.** The assessor judges a claim that is high-impact, an allegation, denied by anyone, in a `competes` or `contradicts` relation, or not self-attested with backing that would clamp to cross-bloc (the only path to `confirmed`). Every other claim gets neutral dimensions from code (proximity unknown, incentive neutral, specificity and plausibility medium, contestation none), its extraction's `self_attested`, and the clamped corroboration, and the rules assign its label (recorded with model `rules`). A claim the assessor judged before keeps that judgement under rules, its corroboration re-clamped from the current backing, and the assessor's call on self-attestation outranks extraction's. On 749 claims the assessor had judged, code-only labels matched 92% exactly; with the selection rule above, about a quarter of claims go to the assessor and 98–99% of labels match what it would assign (simulation, then trial `ex10` with extraction's own `self_attested`). Owner decision 2026-10-18, on condition that trials agree.
- Runs with adaptive thinking. **One call judges up to eight claims of one event**, so the event context and the reasoning about its parties are shared; each claim is still judged on its own evidence, and a claim the model skips gets one retry, then a marker. An owner label override (a `correction`) outranks the rules.
- New claims are assessed as soon as they are integrated. Existing claims touched by an integration are reassessed after a 5-minute settle, and only those whose evidence key changed.
- Inputs: the claim, every assertion with its origin group and relay chain, the competing claims, and the asserting actors' dossiers.
- Outputs: the §5.1 dimensions, an incentive analysis and a rationale. The rules then assign the label.
- Thesis reassessment is queued with a 10-minute delay, so a burst of new links or label changes costs one assessment: each later run finds its basis (`basis_updated_at`) already current. Identical messages in one queue batch run once.

**Thesis matching**

- Candidates come from the Vectorize claim and thesis indexes, plus entity overlap.
- The LLM decides whether to link the claim to an existing thesis or create a new one.
- New theses are created through the CreationGate.

### 6.8 Failure model

- Every message and step carries a stable ID and an idempotency key.
- Each queue has a DLQ. A dead-lettered item writes an uncertainty marker.
- No document is silently dropped. Each one ends `processed`, `skipped` (with the triage reason) or `failed` (with a marker).
- A daily budget (`DAILY_BUDGET_USD`, measured from `llm_call`) pauses optional stages, such as thesis matching, at 80% of the budget, and new document processing at 100%. Discovery and fetching never pause. Paused documents are picked up when spend allows, if they are under 24 hours old.
- A refusal or unusable output is final: the step fails and writes a `refusal` or `stage_failure` marker, because a resend would usually fail the same way and pay again. An answer cut off by the output limit is retried once at the next lower effort. A refused task is acknowledged, not retried. Prompts over 150k characters are refused before the call. A budget-paused task is requeued with a delay and spends no retry attempt.
- A cron sweep settles stuck work. A document `processing` for 12 hours ends `failed` with a marker. A `fetched` document older than 24 hours is `skipped` as backlog, but only while automatic processing is on, so captured samples survive a period with processing off. A `discovered` document past its fetch attempts ends `scrape_failed`. A document `queued` for the backlog for a week, whose run was stopped, waits as `fetched` again.
- Event IDs derive from (document, occurrence), so a retried creation step never creates a second event.
- Vector writes after integration go through an `index_vectors` task, retried on the queue, because Vectorize rate-limits writes. A committed integration never fails on a vector write.
- A direct fetch that fails falls back to browser rendering (some origins refuse Worker subrequests). A bare domain that fails at the network level is retried on `www.`.
- Reprocessing is allowed only for `failed` or `skipped` documents that never reached an event.
- Prompt inputs escape `<`, `>` and `&` in source text, so article text cannot close or open the prompt's XML tags. Extraction input is not escaped, because spans must stay verbatim.

### 6.9 Cost and quality model

Cost is output tokens (mostly thinking) times calls, so spend follows marginal information, not volume. The fan-out units are per document (triage, extract, resolve, place), per occurrence that races a fresh event (gate), per batch whose reports raced each other (link), per settled material change on a news event (narrate), per batch of an event's claims that judgement can change (assess) and per durable claim (thesis).

- **Measured, then re-architected (2026-10-18).** The first full pipeline cost $0.030 per document on a random sample of 40 (`rand40`), about $29 a day at ~1,000 admitted documents against a $10 budget. Extraction was a fifth of it; the rest was fan-out, about 14 calls per document after extraction (integrate 5, gate 4, assess 4.4), since each document touches about 4 events counting background. Per-event integration plans became per-document placement plus code, per-claim judgement became rules plus selective judgement, and narration runs only for material news (D33).

- **Paid for quality (2026-10-19).** extract-14 to 16 cost about 38% more per document than extract-12, mostly thinking, and narrate-6 about $0.0026–0.003 a call against $0.0017. Projected at about 22% more per document, roughly $14–21 a day against the $10 target; the owner accepted it for the gains (D36).
- **Before any model call:** discovery drops media pages and out-of-scope sections by URL in the feeds' languages. Capture skips a same-source copy (95% of its 8-character shingles already in an article from the same outlet in the last 72 hours, found by MinHash and checked exactly) and records a short body that different headlines share as boilerplate (a paywall notice, a consent pop-up, a newsletter form; furniture runs under 2,000 characters, so a longer shared body is the story re-titled and skipped as a copy); the first page that carried the furniture is failed with it if it has not reached processing. Cross-source wire copies are kept, since outlets edit wire copy too much for text matching (on canary the closest copies across outlets shared at most 87% of their text) and the speaker clamp counts them as one voice. The exception is a copy credited solely to a wire the ledger reads directly (Reuters), which is skipped at capture.
- **Triage** (low effort) rejects what is out of scope, including opinion, and skips documents it rates low impact (local or routine): about 15% of newsworthy documents, not worth full extraction (budget decision, 2026-10-18).
- **Trials, not guesses:** effort and prompts are tuned with the `TrialRun` workflow, which runs a stage's variants on chosen inputs and keeps their outputs in R2 without touching the ledger. On the first canary trial, extract-2 cut occurrences by a third and durable claims by half against extract-1. Low effort halved extraction cost again but missed high-impact figures and adopted loaded terms, so extraction stays at medium. Placement at low effort (`pl4`) halved its output but saved only 15% of its cost, since its 17k-token input is half of it, and it created nine past events that already existed against one at medium, so placement stays at medium.
- **Switch:** live processing is a setting the owner flips in the admin console (off by default, kept through a ledger wipe). Off, nothing is processed unattended even with a key configured; admin-chosen documents, the backlog, evals, corrections and trials still run, within the daily budget (default $20, owner decision 2026-10-19). On, captured documents older than a day expire unprocessed (§6.8).
- **Backlog:** what was captured while live processing was off can be processed from the admin console before it goes on. Triage and extraction, which read only the document, go through the Message Batches API at half the price, 100 documents to a `ProcessBacklog` run (most batches end within the hour, all within a day); a result that fails short of a refusal gets one live attempt. Extraction then sees only entities already in the ledger, so names are resolved at placement and by the identity sweeps. Every five minutes the 25 oldest extracted documents go on to resolution, placement and integration live, so the ledger is built in the order things happened.

## 7. Platform

### 7.1 Repository layout

```
apps/web        TanStack Start: stream, event, claim, thesis and entity pages; admin console
apps/server     Hono + oRPC + Better Auth (api.worldledger.co.uk); proxies /feed to FeedHub
apps/native     Expo (Uniwind), reader parity
apps/pipeline   cron, queue consumers, ProcessDocument Workflow, CreationGate, EventIntegrator and FeedHub DOs
packages/db     Drizzle schema and migrations (single D1)
packages/ledger domain types, zod write-plan schemas, trust rules (pure, no I/O)
packages/llm    Anthropic SDK client via AI Gateway, per-stage model config, prompts, structured outputs
packages/api    oRPC routers
packages/auth   Better Auth config
packages/evals  gold corpus, per-stage scorers, runner
packages/infra  Alchemy: D1, R2, Vectorize, Queues, Workflows, DOs, Workers, custom domains
packages/env, packages/ui, packages/config   (scaffold)
```

### 7.2 Storage and capacity

**R2** stores `documents/{id}.txt`. At about 30 MB a day that is roughly 11 GB a year, which costs very little.

**D1** holds:

- document metadata;
- entities, events, claims, theses, assertions (spans and offsets), assessments, updates, links and markers;
- auth and application data.

The estimate is 3–5 GB a year against the hard 10 GB cap:

- Usage is watched from the first deploy.
- **When D1 passes 6 GB**, cold data moves into a per-year archive D1: raw extraction outputs, superseded assessment versions, and old document metadata.

**Vectorize** has three indexes: `entities`, `events` and `claims` (which also holds theses).

- The embedding model version is stored in each vector's metadata.
- Metadata indexes (`kind`, `date_bucket`, `country`, `family`) are created before the first insert.
- The embedding model is Workers AI `@cf/baai/bge-m3` (multilingual, 1024 dimensions).

**Backups:** D1 Time Travel (30 days). A weekly export to R2 is a later addition.

### 7.3 Auth

- Better Auth runs on `api.worldledger.co.uk/api/auth/*`, using `@better-auth/drizzle-adapter` (sqlite) and `nodejs_compat`.
- Cookies use `crossSubDomainCookies` with domain `worldledger.co.uk`. `trustedOrigins` lists the web origin and the Expo scheme.
- The admin plugin defines `reader` and `admin` roles. The owner is bootstrapped as admin.
- Invite-only sign-up:
  - `databaseHooks.user.create.before` enforces an allowlist of invites (plus `OWNER_EMAIL`), which covers every sign-in method and assigns the invited role.
  - Email verification is required before sign-in, because roles follow the address. Without it, anyone could claim the owner's address first. The server sends mail through a Cloudflare `send_email` binding.
  - Password reset mails a one-hour link that lands on the web app's `/reset-password`. A reset revokes every session.
- Expo uses `@better-auth/expo` with SecureStore and sends `authClient.getCookie()` to the API.
- Rate limiting uses `database` storage keyed on `cf-connecting-ip`. No KV is used for auth.
- Known caveat: on D1, Better Auth runs without transactions, so password reset and session revocation are not atomic. This is acceptable for now.

### 7.4 Read side

- The **stream** comes from a cursor over material updates, ordered by (time, ID). It is chronological, with filters by region, topic, entity and trust label.
- `ledger.comingUp` lists scheduled events, soonest first, with the stream's filters, until the day they are due is out (or the week, month or year when that is all the reports give).
- The other routers serve event, claim, thesis, entity and topic pages, the admin console (sources, markers, corrections, cost), and the labelling view.
- **Sources** in the console: what each source brought in over the last day or week (found, captured, copies, scrape failures, waiting, processed, events reached and those no other source has, claims backed), a week drawn day by day, its last run, and the sources that need a look (a failed run, nothing new for two days, a third of items failing to scrape); by bloc, each bloc's share of what is captured and the events no other bloc has reported. Each source has a switch: a paused source (`source.paused`, which the registry sync leaves alone) is not read until resumed and leaves `/method`, while what it already found is still processed.
- **FeedHub** only pings. Clients always re-read the data from the API.

### 7.5 Models and email

- Model access uses the Anthropic SDK, pointed at the AI Gateway's Anthropic endpoint. The key is a Worker secret.
- Calls stream, use structured outputs (`output_config.format`, validated again with zod), set an effort level, and cache the system prompt. Documents are capped at 60k characters.
- The output schema comes from `packages/llm/src/output-schema.ts`, not the SDK's zod helper. The helper turns `enum` into description text, while ours keeps enums as decode-time constraints, so taxonomy types, stances and labels cannot fall outside their sets.
- Local stages can set `MOCK_LLM_URL` to a mock Messages endpoint. That runs the whole pipeline (workflow, gate, integrator, tasks, API) without spend. Deployed stages always use the AI Gateway.
- Each stage's model is configured in `packages/llm/src/config.ts`:

| Stage   | Model      | Effort |
| ------- | ---------- | ------ |
| triage  | Haiku 5.5  | low    |
| extract | Haiku 5.5  | medium |
| resolve | Haiku 5.5  | low    |
| place   | Haiku 5.5  | medium |
| gate    | Haiku 5.5  | high   |
| link    | Haiku 5.5  | medium |
| narrate | Haiku 5.5  | medium |
| assess  | Haiku 5.5  | high   |
| thesis  | Haiku 5.5  | medium |
| label   | Sonnet 5.5 | high   |
| bundle  | Sonnet 5.5 | high   |

- There is no fallback model (D29). Every call is recorded in `llm_call` with effort, tokens (including cache writes), output length, cost, latency and stop reason; the admin cost page estimates each stage's thinking share from them.
- AI Gateway metadata tags every call with its stage and reference ID.
- The daily marker digest (07:00 UTC) is sent through Cloudflare Email Sending to `OWNER_EMAIL`.

### 7.6 Reading experience

The same rules apply on web and native.

- **Stream.** _Top stories_ come first: the last day's events ranked by impact × (1 + min(independent sources, 8) / 2), each with its latest development. The chronology follows, grouped by day. Within a day, all of an event's updates fold into one entry: the headline, a meta line (family · place · date · impact), the bloc strip with the count of independent sources, any disputed claims, up to two developments and one label change. A new event shows its headline alone, because its founding update only restates it. _Coming up_ lists scheduled events, soonest first, in the rail on wide screens and after the top stories on narrow ones.
- **Event.** The order is: summary; a glance strip (blocs and independent sources, claims by standing, last update); _What we know_ as a list, each statement marked by the standing of the claims it cites (disputed if any is, established only if all are); _Where accounts differ_, with competing claims side by side; _Figures_, by what they count, in time order, with who gives each and figures for the same day that differ flagged; _Open questions_; the _Analysis_, labelled as interpretation and folded to three lines; the _Key claims_ (what reports lead with), one row each with its label, who makes it and its date when it is another day than the event's (quotes and counts open on demand), then the rest folded as _Further detail_; connections as a short timeline. The kicker names the happening the event is _Part of_; a scheduled event reads "Expected" and an event known only from recaps "From later reports", on cards too.
- **Topic.** The timeline is the topic's story: each happening with its parts nested under it in order, and up to two of the events it answers (response to, retaliation for). The sidebar holds _Who's reporting_ (outlets by bloc, each opening to its articles, plus the blocs not heard from), topics, entities by role, caveats and history.
- **Vocabulary.** Readers never see internal IDs. Blocs, source kinds, standings (Established, Disputed, Not yet corroborated, Doubtful), label meanings and caveats use the plain names in `labels.ts` (web and native share them). `/method` explains the record, the labels and the standings they group into, blocs and independent sources, the sources read, and what reaches the stream.
- **Density.** Reading text keeps a measure of about 44rem. Section headings are serif. Prose over about 320 characters folds to three lines. Silence is shown as information ("No reports yet from …"), never hidden.
- **API.** Event cards carry `blocs`, the blocs whose outlets reported the event. `ledger.briefing` returns the top stories. `ledger.event` returns `reports`, each document with its outlet, kind, bloc and origin group. `ledger.topic` returns its key `entities` and the `links` among its events. Event cards carry `scheduled` and `background`; claims carry `central`, `quantity` and their time, central first. `ledger.sources` lists the outlets read.

## 8. Quality: evaluation first

**Corpus.** Claude proposes about 50 documents from the first days of ingest, grouped into **bundles**:

- several outlets covering the same occurrence;
- pairs from adversarial parties;
- state media from several blocs;
- non-English sources;
- follow-ups that should update an existing event or thesis;
- mirrored symmetry cases.

**Labelling.** A strong model drafts the labels and the owner corrects them in the admin labelling view, optionally giving each claim the trust label the ledger should reach. A refused document is counted and skipped, never retried or allowed to fail the run.

**Scorers.**

| Stage | Measured |
| --- | --- |
| Extraction | claim recall, span validity, attribution precision |
| Resolution | accuracy, QID accuracy |
| Matching | attach/create accuracy, duplicate rate |
| Integration | consolidation (distinct ledger claims per gold claim across a group's documents), competing-claim preservation in adversarial and symmetry bundles |
| Assessment | label agreement and overconfidence rate against the owner's expected label on gold claims (matched to ledger claims by assertion span), symmetry (total variation distance between mirrored bundles' label distributions; 0 is symmetric) |

**Rule.** Every prompt or model change runs the suite, and results are compared against the previous run. Each run records a flat configuration snapshot (model and effort per stage, prompt versions, plan and rules versions); the run page shows metric deltas and changed configuration keys against the last finished run of the same stage.

## 9. Delivery layers

Each layer works end to end before the next one starts.

| Layer | Delivers | Done when |
| --- | --- | --- |
| **L0 Scaffold** | Fresh Better-T-Stack; Alchemy deploy to `worldledger.co.uk` and `api.` subdomain plus pipeline and native; invite-only Better Auth with roles; empty stream page | You log in on web and Expo against production |
| **L1 Ingest** | Source registry (~20 outlets across blocs, including state media, multilingual); discovery, fetch, R2 text; source health in admin | Documents flow continuously, failures are visible, nothing is lost silently |
| **L2 Evals + extraction** | Gold bundles and labelling view; extraction with span verification; entity resolution with Wikidata | Scores recorded; span validity is 100% after filtering |
| **L3 Events + stream** | Matching, CreationGate, EventIntegrator, claims, assertions, competing claims, event links; live stream; event and claim pages on web and native | Multi-outlet bundles merge correctly; stream is live; replay produces no duplicates |
| **L4 Credibility** | Assessments, trust rules and labels, uncertainty markers, admin queue, daily digest | Label agreement and symmetry pass |
| **L5 Theses + dossiers** | Matching claims across events, entity dossiers, topic pages | Theses accumulate correctly over time |
| **Later** | Research agent, grounded reports, personalization (reframing and translation), Telegram, social, billing, public launch with legal review | — |

## 10. Non-goals for V1

Generated article prose. Personalization. Comments and votes. Billing. Telegram, audio and video. Historical backfill. Public launch. Prediction or trading signals. Fine-tuning.
