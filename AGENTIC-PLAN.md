# World Ledger on a frontier agent: plan

Approved by the owner on 19 Oct 2026, with the decisions below. The work goes on branch `agentic` and is tested on canary only.

**Owner decisions (19 Oct 2026)**

- **Scope:** the full agentic core (§4).
- **Versions:** they live in the app (§2), with one global switch in admin that decides what the site shows. A reader-facing version picker and an admin preview picker are deferred.
- **Outage:** a model profile never uses another model. Work queues and waits, and the owner is emailed when the API goes down and when it recovers.
- **Lifted limits:**
  - Captured documents are backfilled off-stream to enrich past events.
  - Feeds cut for volume are restored: each is re-vetted and the owner confirms it.
  - Low-impact triage skipping stays.
- **Research agent (D19):** designed together with the owner before any of it is built.

## 1. What changes, from first principles

The product does not change (BASELINE §1): literal, quote-verified claims on canonical events and entities, judged through offensive realism, presented as a live stream. What changes is the set of constraints the pipeline was designed around.

| Was designed around | Becomes |
| --- | --- |
| Price per token (D33: one call per document, rules-only labels for 3 in 4 claims, triage skipping low impact, feeds cut, batch API) | **Requests**: a free endpoint is limited per minute, per day and in concurrency. Canary captures about 2,000 documents a day. |
| A small model's reliability: narrow one-shot calls, worked examples, code doing all consolidation | A **frontier model's judgement**: it can investigate, check its own work and fix errors when told what failed. |
| Small contexts: documents capped at 60k characters, 10 candidates × 40 claims, an 80k placement budget | **Attention**: 1M tokens fit, but recall degrades in the middle. A long context gives headroom, not a dumping ground. |
| Haiku always available | **Availability**: a free model can be throttled or withdrawn without notice. |

**Design rule: spend tokens on investigation and verification, spend requests carefully, and keep every context focused.**

- **Fewer, deeper sessions.**
  - One agent session per document replaces triage, extract, resolve and place (today 4–6 calls).
  - One session per event change replaces link, narrate and assess.
- **Agents pull context through read tools; code primes them.** Code still retrieves the likely candidates into the first prompt, so most documents need 1–3 turns. The agent searches further only when unsure. Today, when code's candidate set misses, the model cannot recover.
- **Agents write only through validated tools.** Code keeps every invariant:
  - verbatim spans;
  - IDs that exist;
  - family and time guards;
  - append-only history;
  - the deterministic trust rules (D8 stays: labels remain explainable and symmetric);
  - single writers (the Durable Objects).

  A rejected write returns the exact reason, for example "span not found; nearest text in the document is …", and the agent fixes it. Today a failed span is dropped and the claim is lost.

- **Focused contexts.**
  - Layout: the brief first, then the material, then a short restated checklist at the end.
  - Working sets stay under about 150k tokens. Anything larger is paged through tools.
  - The probe (§3) measures mid-context recall on our own documents before we rely on it.
- **Closed world.** Agents read only the ledger, captured documents from vetted sources, and Wikidata. There is no open web, because you confirm every source, robots rules apply and paywalls are never passed.

## 2. Ledger versions: your versioning switch (Phase 0)

You asked for versions of the database that share sources but keep their own processing, so you can try models. This is also how the new architecture gets tested: it runs as a version beside the current one, on the same documents.

**Databases**

- **Core database**, one per stage. It holds auth, sources, documents and their capture state, ingest runs, settings and the version registry. Ingestion runs once, however many versions exist. Bodies stay in the shared R2 bucket.
- **One ledger database per version.** It holds:
  - each document's processing state;
  - events, claims, assertions, entities, theses, topics, markers and corrections;
  - `llm_call` records and eval results;
  - a mirrored copy of the source and document rows, so the existing queries keep their joins.

  Wiping a version wipes only its own database.

- **Slots.** D1 is bound at deploy time, so versions occupy pre-provisioned slots. Creating a version in admin claims a free slot. More slots need one deploy.

**As built**

- **Slot a is the primary** and keeps living in the core database, so nothing moved. It always exists and is never wiped from the Versions page.
- **Slots b and c** each have their own database (`ledger-b`, `ledger-c`) and their own entity, event and claim indexes.
- **Copying.** Every ingest round copies the core's sources into each version, and the documents changed since the version's watermark (`updated_at`, then id), up to 5,000 a round. A version only takes documents discovered from its start date.
  - A document the primary already triaged, processed or expired reaches the version as captured.
  - Capture state keeps flowing in until the version's own processing starts on the document.
- **Keys.** A version's key is its slot and generation (`b1`). Slot a at generation 0 keeps the plain names it had before versions existed.
- **Wiping** bumps the generation, so queued or running work for the old generation ends without writing.
- **The gold set** stays in the core. An eval run in a version copies it in first.

**What a version is**

A version has:

- a name;
- a pipeline (`classic` = today's Haiku stages, `agentic` = §4);
- a model per role (provider, model, reasoning effort);
- its own live switch;
- a scope: everything, a sample (say 1 in 4), chosen sources, or from a date;
- a limit: dollars for paid models, requests for free ones.

**Admin**

- A Versions page to create, configure, wipe and switch versions on and off.
- One global **Site shows** setting picks the version every page reads, the admin's included. There is no per-user picker (deferred).

**Keyed by version**

Queue messages, Workflow instance IDs, Durable Object names (integrator, gate, registry), Vectorize namespaces and R2 trial prefixes all carry the version, so two versions never touch each other's state.

## 3. Models through OpenRouter (Phase 0)

- **Providers.** `packages/llm` gets a provider interface:
  - Anthropic, as today: streaming, structured outputs, caching, effort;
  - OpenRouter, via its OpenAI-compatible API: tool calls, JSON-schema output, reasoning settings.

  Both go through Cloudflare AI Gateway, which has an OpenRouter endpoint, so every call is logged as today. `llm_call` gains a provider column, and free calls still record tokens and latency.

- **Rate governor.** One Durable Object per model holds a token bucket per minute and per day, plus a concurrency cap, with priority lanes:
  1. live news reading;
  2. event editing;
  3. assessment;
  4. identity and audit sweeps;
  5. backlog and evals.

  Requests replace dollars as the budget for free models. Dollars still govern paid ones.

- **Probe first.** Before any agent is built, a trial runs the model on our own documents and measures:
  - tool-call and JSON-schema reliability;
  - span fidelity in Arabic, Russian, Chinese and Persian;
  - refusals on war reporting and state media;
  - mid-context recall (a known claim placed mid-document);
  - latency;
  - the real rate limits.

  You get the numbers before Phase 1 starts.

## 4. The agentic pipeline (Phase 1, version `agentic`)

Each agent is a Workflow, with each model turn a durable step, so a crash resumes mid-session. Turn caps bound every session.

| Agent | Runs | Replaces | Does |
| --- | --- | --- | --- |
| **Reader** | per captured document | triage, extract, resolve, place | <ul><li>Reads the whole document and decides scope.</li><li>Extracts occurrences, claims and assertions under the §6.3 record rules (unchanged).</li><li>Investigates identity with `find_entities`, `wikidata_search`, `find_events` and `read_event`.</li><li>Places each occurrence and links each claim, with reasons.</li><li>Submits through `submit_report`, fixes what validation rejects, then resubmits.</li></ul> Creation still passes the CreationGate. |
| **Event editor** | per event, on the integrator's debounce | link, narrate | <ul><li>Sees the event's whole record (every claim with its assertions, dates, labels and relations; today 60 + 20 claims) and the new reports.</li><li>Joins duplicates that parallel readers created and relates rival accounts.</li><li>Rewrites the title, summary, understanding, open questions and analysis once labels settle.</li><li>Proposes links, topics and duplicates.</li></ul> Code applies the result as one D1 batch with a receipt, as today. |
| **Assessor** | per event, after the editor | selective assessment and neutral fills | <ul><li>Judges **every** claim.</li><li>Uses `actor_record`: the actor's earlier claims, how they fared, and statements against interest.</li></ul> The rules still assign every label. |
| **Identity steward** | continuous queue | hourly sweeps, registry calls | Inspects suspected duplicate entities and events from both sides and merges only on high confidence, through the existing correction paths; otherwise it writes a marker. |
| **Auditor** | continuous sample | new | Re-reads settled events against their documents and looks for: <ul><li>missed central claims;</li><li>wrong attribution;</li><li>neutralized terms;</li><li>asymmetric judgements;</li><li>narration that misstates labels.</li></ul> It writes markers and a per-version audit score, which gives version comparison a continuous measure beside the gold set. |
| **Thesis keeper** | per durable claim | thesis matching | As today, with the stronger model and always on. |

**Unchanged:** sources and capture, the record model and schema, the trust rules, Durable Objects as single writers, receipts, append-only history, corrections, markers and the whole UI.

**Dropped for the agentic version:**

- the triage stage;
- the batch-API backlog path;
- rules-only labels;
- placement caps;
- the 60k-character document cap;
- the dollar budget for free models.

## 5. Comparison and promotion (Phase 2)

- **Setup.** On canary, version A (classic, Haiku) and version B (agentic, OpenRouter) process the same captured documents. If the rate limit cannot carry B at full volume, A takes a sample.
- **Measures:**
  - **Gold set**: the open L2 item. The frontier model drafts labels for about 50 documents in bundles, and you correct them.
  - **Audit scores.**
  - **Record health**: duplicate events and entities per 100 events, span rejections, markers per event.
  - **Speed and load**: fetch-to-feed latency and requests per document.
  - **Your own reading**: flip the global switch between versions.
- **Gate.** Symmetry evaluation must pass before promotion, because a different model family can lean differently.
- **Promotion** is your call: set Site shows on prod to the agentic version. Once it holds, delete the classic pipeline (no backward compatibility).

## 6. Order of work

1. **Probe.** OpenRouter provider and probe trial, which needs your key. **Checkpoint: probe numbers to you.**
2. **Versions.** Core and ledger database split, the version registry, the admin switch and picker; the classic pipeline runs as version A on canary.
3. **Governor.** The rate governor and lanes.
4. **Reader.** The reader agent and its tools, tried through TrialRun (no ledger writes) on the eval bundles. **Checkpoint: reader output vs today's extraction and placement, call by call.**
5. **Editor and assessor.** Event editor and assessor.
6. **Background agents.** Steward, auditor, thesis keeper.
7. **Comparison.** Version B live on canary beside A for a few days. **Checkpoint: comparison report and your promotion decision.**

BASELINE.md is updated as each decision lands, as before.

## 7. Risks

- **Free model withdrawn or throttled.** There is no fallback within a profile: work waits and you are emailed. Another version can be published with the switch, but it is only current if it was processing all along.
- **Rate limits.** Agent loops may be too slow at full volume. Mitigations: lanes, code-primed first prompts, parallel tool calls per turn, and turn caps.
- **Workers limits.** Steps per Workflow instance, CPU per step and subrequests per step. The turn caps and tool design stay inside them.
- **Data policy.** Free endpoints usually log prompts. Prompts carry only public reporting and ledger content, never user data.
- **Schema split blast radius.** Phase 0 touches every query that reads ledger tables. The change is mostly mechanical (choose the version's database), and the existing tests cover it.
