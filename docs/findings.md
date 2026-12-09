# What trials have shown

Measurements from trials and benchmarks, kept so the next change starts from evidence rather than memory. [architecture.md](architecture.md) says how the system is built; this file says what was measured and what it settled. Each finding gives its date (all in October 2026 unless it says otherwise) and where its data lives. Add to it whenever a trial settles something, and correct it when a later trial overturns it.

How to read it:

- The reader benchmark behind §1 and §2 is kept in `tools/bench`. Its run data is local and not in the repository, so the numbers here are the record.
- The other trials ran from one-off scripts under `apps/pipeline/scripts`. Those left the tree in commit 1e2fc02 once the playground replaced them ([playground.md](playground.md)); they can be read in the history.
- "Canary" was the test deployment of the time, "the owner" is the person running the deployment, and dry-1 to dry-4 are end-to-end trial runs.

---

## 1. How the reader is measured

- **The rig** is `tools/bench/` (`pnpm --filter @world-ledger/bench bench`).
  - `run.ts` runs variants of the reader on one corpus document, judges the records, and reports.
  - `variants.ts` holds the variants. Each changes one thing from `base`, so a difference has one cause.
  - `judge.ts` has Opus 5.5 (tier 1) grade a record against a rubric.
  - Sessions and judgements are saved under `tools/bench/.local/bench/<round>/`, which is local and not committed.
- **Rubrics** are a document plus checkpoints, each a fact the record must get right in content, attribution, modality and time.
  - `mada-masr-troops.json`: 28 checkpoints on Mada Masr's 18 Oct report on the troop vote. It has 67 sentences.
  - `kyiv-roundup.json`: 25 checkpoints on a Kyiv Independent live-blog round-up. It is the holdout, and no prompt was tuned on it.
- **Score:** the share of checkpoints earned (a partial earns half), less 3 points for each major error and 1 for each minor one. A judgement costs Opus $0.08–0.15.
- **Noise sets what counts as a finding.**
  - The same record judged twice differs by about 3 points. Two runs of one variant differ by 5–9.
  - Compare means of three or more runs. A gap under about 5 points is not a finding.
- **The judge misses errors (20 Oct).** Three sentences were checked by hand across eight runs:
  - The judge failed to count 5 of 15 real errors.
  - It missed more of Muse's errors (3 of 6) than Haiku's (1 of 6). Half of Muse's lead over Haiku in that round came from errors the judge didn't count.
  - Anything code can check, such as a date's precision, a claim's modality or who asserts it, should be scored by code against the rubric, not by the judge.
- **A rubric can disagree with the prompt.**
  - The Mada Masr rubric wants Sisi's request "attributed to Sisi".
  - Prompt rule 26 has the outlet narrate the act ("Sisi asked lawmakers…") and the speaker assert its content.
  - Runs that followed the rule lost points. Settle such a conflict in the rubric or the rule before reading a score.
- **Not yet measured:**
  - filing into a populated ledger, since every run so far used an empty ledger and every decision was "new";
  - the story editor's writing.

## 2. Reader models

All on the Mada Masr rubric with prompt reader-4 and the current harness, 20 Oct:

| Model | Runs | Mean | Range | Cost per document | Time |
| --- | --- | --- | --- | --- | --- |
| Muse, high effort | 3 | 91.3 | 90–93 | $0.025–0.033 | ~6 min |
| Haiku 5.5, low effort | 3 | 87.7 | 84–94 | $0.038–0.047 | ~3.5 min |
| Sonnet 5.5, medium effort | 1 | 91 | — | $0.26 | 69 s |
| Opus 5.5, medium effort | 1 | 92 | — | $1.06 | 4 min |

On the Kyiv round-up, the holdout no prompt was tuned on, with the same prompt and harness (20 Oct):

| Model | Runs | Mean | Range | Cost per document | Time |
| --- | --- | --- | --- | --- | --- |
| Muse, high effort | 3 | 80.3 | 78–83 | $0.020–0.033 | 6–7.5 min |
| Haiku 5.5, low effort | 3 | 79.0 | 73–87 | $0.029–0.037 | ~3 min |
| Sonnet 5.5, medium effort | 2 | 81 | 76–86 | $0.32–0.37 | ~1.5 min |

- **The holdout confirms the tie, about 11 points lower.**
  - All three models are again within noise.
  - Every model scores about 11 points below its Mada Masr score. Part of the reader-4 prompt is fitted to the article it was tuned on, or round-ups are harder; probably both.
  - The commonest errors are the same kinds as on Mada Masr in every model: misattribution and speech put in the outlet's voice.
  - Every model failed the checkpoint for Beglov's confirmation in all 8 runs. The rubric wants a confirmation recorded as a stance on the attack, not as a separate fact. Prompt rule 29 is not working.
  - Muse made no malformed tool calls on this document.
- **Prompt reader-5 (21 Oct) lifted the holdout by 6 points and held Mada Masr.** Muse, 3 runs each:
  - Kyiv went from 80.3 (78–83) to 86.3 (83–88). Mada Masr went from 91.3 to 91.7 (91–92).
  - The changes, aimed at what every model got wrong:
    - rule 29 now shows a confirmation as a supports stance on the claim it confirms;
    - rule 11 says hoped-for talks are not scheduled;
    - rule 19 makes a next-day development its own occurrence;
    - rule 27 keeps an appositive that continues a reported clause with its speaker;
    - two code notices: a confirming or denying sentence that no stance cites, and an occurrence kept to its month while its sentences name the day.
  - On Kyiv, the Beglov checkpoint went from partial in all 3 runs to passing in all 3. Hoped-for talks, the next-day restoration and the relayed intelligence report went from mixed to passing in all runs.
  - On Mada Masr, the Axios report date is still partial in 2 of 3 runs.
  - The Kyiv errors left:
    - headline lines that summarise someone's account ("…, Zelensky says") recorded in the outlet's voice;
    - details in a paragraph about one official's report put in the outlet's voice;
    - a relay left out when an official passes on another party's account;
    - new strike news marked background.
- **The headline rule (rule 30, 21 Oct) lifted Kyiv again:** from 86.3 to 89.7 (88–91), Muse, 3 runs.
  - The rule: headlines and key-development lists restate the body, so cite the body and never make a headline the outlet's assertion.
  - A code count of the outlet's assertions citing the headline lines dropped from 0–7 per run to 0 in all three.
- **The owner chose Muse for extraction (20 Oct)** on this evidence: as good as any reader measured, and the cheapest.
- **A stronger model does not read better on this rubric.**
  - All four are within noise of each other.
  - Opus missed nothing the document reported. Sonnet dropped four background items.
- **Each model has its own blind spots, and the counts come out even.**
  - Muse recorded Raei's warning of "grave danger" as a threat in 3 of 3 runs. It is a forecast.
  - Haiku put the sources' explanation of a word ("a gesture of Egyptian support") in the outlet's voice in 3 of 3 runs.
  - Every model mostly cut the Axios report's stated date (10 September) to the month.
  - On these three sentences, Muse and Haiku each erred 6 times in 9, Sonnet 0 in 3 and Opus 2 in 3.
- **The errors left need prompt and code fixes, not a bigger model.** They are of the same kinds in every model:
  - a source's explanation continued into the next clause, put in the outlet's voice;
  - a report's date cut to the month;
  - a conditional forecast written as fact.
- **Muse is the cheapest and the slowest.**
  - Its tool calls were malformed in every round-5 session on Mada Masr: stringified arrays, stray brackets, empty arguments, missing fields. It made none on the round-up.
  - The harness repairs or rejects them, and every session finished.
- **Haiku 5.5 effort (round 3, older harness):** medium 86.3, high 84 at about $0.25 a document, low 81. High effort is not worth it.
- **Prompt history on Muse:**
  - first baseline 77;
  - reader-1 87.5, reader-2 82.5 and reader-3 89.5–92 (rounds 1–4);
  - reader-4 91.3.
  - Reader-4 lifted Haiku low from 82.7 to 87.7. Its new rules were speech against acts, spokesperson relays and conditions kept.

## 3. The harness

- **The self-check adds about 2 points:** 87 without it, 89.5 with it (round 2).
- **Code notices help only when they are precise.** A date notice that fired on a date the model had rightly inferred cost points, until notices were limited to dates that fell back to the publication day.
- **Lookups take lists.** Muse makes one tool call per turn, so a tool that takes one query costs a turn per query.
- **Malformed tool calls are repaired, not refused:**
  - lenient parsing with bracket repair;
  - safe corrections such as defaults, tidying and modality synonyms.
  - Structured output, alone or with OpenRouter's response-healing plugin, made Muse worse.
- **Anthropic needs a fixed prefix.**
  - With a different tool set per phase, or a different effort between requests, the cache read stayed at 0.
  - One tool set for every phase and one effort per session fixed it.
- **Haiku 5.5 is priced by prompt length.** Past 100k prompt tokens (cache reads and writes included), the whole request costs five times as much. Phases that start fresh from the opening keep the reader under that.
- **Strict structured output on Anthropic doesn't fit our schemas.** Its limits are 24 optional fields and 16 unions, and it has no minimum or maximum.
- **`session_id` on Muse requests:** the cache hit 11 of 12 turns with it and 8 of 12 without (probe, 20 Oct).
- **DeepSeek V4.1 Flash on Command Code caches low effort apart (probe, 24 Oct).** Each probe sent three to six calls on one ~7.5k-token prefix, 1.5 seconds apart:
  - at one effort, every call after the first read 99% of its prompt from cache;
  - a high call after a low one read none of it, in each of four runs, and a low call after a high one read none either; medium and high read each other's;
  - in the cc stage's first read, the read turn after the low-effort scope read 0 of 15.6k tokens from cache, while every later turn of the session read 14.6k or more.
  - **Medium for the scope was tried and undone the same day.** Once readers have run, a session's first turn already reads the shared system prompt and tools from cache (12,288 tokens), so a low scope costs the read only the document's own ~2.6k tokens, about $0.0004 a read. At medium, the first live scope (a Haitian Times piece on US citizenship checks) reasoned 19,069 tokens over 110 seconds for $0.012. The scope stays at low.
  - Every other turn caches: editors' first turns read the shared system prompt (10k of 16.6k), and only Haiku's first write turn misses, since it is another model.
- **Rejected self-checks cost 15% of the seed-1 reading (21 Oct).** Across the 17 seed-1 sessions, 22 turns went on rejected checks:
  - **16 were empty fixes.** Muse sent `{"verdict": "fix", "reason": …}` with nothing to fix, then the corrections in the next turn. The schema listed the reason before the corrections, and models write fields in order. The schema now orders verdict, read, file, reason.
  - **9 were orphaned joins:** "o3.with: o1 must open a new story itself", after o1 had switched to attach in the freshness turn. The join meant "beside o1", so code now rewrites it to a new event in o1's story and tells the model (`tidyFile`'s rejoin).

## 4. The write path

- **Wikidata requests per document (20 Oct).** Counted by code on the three store fixtures (`packages/store/test/fixtures/`), with a client that counts instead of calling Wikidata.
  - For each entity the roster lacks, candidates ask Wikidata by its name, and again by the document's own wording when that differs.
  - The client spaces requests 1.1 s apart, as Wikidata asks, so every request adds about a second before the file turn can start.

  | Fixture | Entities | Requests, empty ledger | Requests, ledger already holding them |
  | --- | --- | --- | --- |
  | anadolu-haiku | 12 | 16 (about 18 s) | 6 |
  | mada-masr-haiku | 33 | 42 (about 46 s) | 12 |
  | mada-masr-muse | 55 | 79 (about 87 s) | 23 |
  - In an empty ledger, a long document waits about a minute and a half on Wikidata.
  - Skipping an entity whose one exact ledger match already holds a QID cuts the requests by 62–71% once the ledger knows the entities (decided 20 Oct).
  - The last column is a worst case, with every name missed by the roster. Normally the roster finds known names in the text, and they need no lookup at all.

- **Wikidata's limits (read 20 Oct from Wikimedia's pages).** Reads are free and need no key. The limits are new in 2026, counted per minute, and may change:
  - **A bot with a compliant User-Agent** gets 200 requests a minute. The count is keyed on the contact in the User-Agent, not on the IP. A compliant User-Agent names the bot and gives a website, an email or a wiki user, e.g. `WorldLedgerBot/0.1 (https://worldledger.co.uk)`.
  - **Without one**, the limit is 10 a minute per IP. On Cloudflare that IP is shared with every other customer.
  - **Logging in** helps only for an established editor (an account over 7 days old with more than 1,000 edits: 2,000 a minute) or a bot-flagged account (exempt, approved by the community).
  - **The robot policy** asks an unauthenticated client to send one request at a time and stay under 5 a second, and to honour a 429's or 503's Retry-After, or wait at least 5 seconds without one.
  - Sources:
    - [Wikimedia APIs/Rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits)
    - [API:Etiquette](https://www.mediawiki.org/wiki/API:Etiquette)
    - [Robot policy](https://wikitech.wikimedia.org/wiki/Robot_policy)
    - [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)
- **So every session asks through one gate (20 Oct).** Without it, concurrent sessions spacing their own requests would add up to several clients at once.
  - The `WikidataGate` Durable Object sends one request at a time, at most 150 a minute.
  - It pauses for as long as a 429 or 503 asks, and keeps each answer for 30 days.
- **The first identity audit of a filled ledger (21 Oct).**
  - **How:** `apps/pipeline/scripts/seed-ledger.ts` filed 17 corpus documents from three clusters through the production runner and writer, six at a time. Then `apps/pipeline/scripts/audit-ledger.ts` had Opus audit the whole ledger. The audit cost $0.48.
  - **Reading:** all 17 filed; none failed and none was refused. Muse cost $0.37 in all ($0.010–0.045 a document, 4–12 turns). The ledger held 6 stories, 81 events, 523 claims, 159 entities and 43 relations.
  - **News events were right:** every report of the same news joined the same event. In 11 of 17 sessions the freshness turn fired, and the reader attached to the events filed while it worked.
  - **5 background events were filed twice:**
    - **3 by a gap in the event search.** An event known only to its month is stored at the 1st, and a report that gave the day searched only ±7 days around it. Fixed: the search now uses the wider window of either date's precision, as the filing guard already did.
    - **2 by sessions filing at once.** A second freshness conflict files regardless, by design, so these fall to the story editor's young-merge.
  - **7 entities were split by spelling,** about 11 extra records in 159. In nearly every pair one record had the Wikidata ID and the other had none; the reader was never shown the first, because the ledger search needed every word of the name. Fixed: an entity that matches nothing on every word is also shown same-type entities sharing any word. Variants with no word in common ("Mecca Pact", "Makkah Joint Defence Agreement") are left to the entity editor's duplicate proposals.
  - **One bad alias:** the United States held the alias "Sanaa". A wrong ID reference or a metonym becomes an alias, and then the roster offers the entity for every later mention. Fixed: a name reached by ID reference joins the aliases only when it shares a word with one of the entity's names.
  - **Left to the story editor:**
    - 19 near-identical claim pairs within events;
    - 5 claims on the wrong event;
    - 1 duplicate story pair.

    The editor's judge turn relinks claims filed in parallel and merges young duplicates; these pairs are its trial targets.
- **The second audit, with those fixes (21 Oct).** Same 17 documents, same settings; Muse $0.31, audit $0.48.

  | Audit finding                  | Seed-1 | Seed-2 |
  | ------------------------------ | ------ | ------ |
  | Duplicate events               | 5      | 5      |
  | Duplicate stories              | 1      | 2      |
  | Duplicate entities             | 7      | 5      |
  | Duplicate claims               | 19     | 20     |
  | Misfiled claims or events      | 5      | 2      |
  | Wrong merges and entity errors | 2      | 0      |
  - The bad alias and the wrong entity are gone, and misfiling fell from 5 to 2.
  - **Duplicate events and stories now come from readers working side by side, not from search.** Every one of the 5 event pairs and 2 story pairs was filed by sessions reading at once, and in each the later session was shown the other's events in its freshness turn.
    - For events the turn worked where the match was plain: the Makkah pact signing and the parliament's emergency session were attached. The pairs left were ones the reader judged apart, mostly by a day's difference: the drone interceptions were dated the 17th by one outlet and the 18th by another.
    - **For stories the turn had a gap.** It told the reader how to attach to an event, but not that its new story could move into the other session's story on the same news, so it kept its own. The conflict turn now says so; with the rejoin, one changed decision moves the whole group.
  - **Entity duplicates also come from parallel sessions or from names with no word in common.** "Saudi-led coalition" and "Saudi-led coalition in Yemen" were opened at once; "Mecca Pact", "Makkah agreement" and "Makkah Defence Alliance" share no word with "Makkah Joint Defence Agreement" (Q140932341). The freshness check looks at events only, so both cases fall to the entity editor.

- **The third audit, with the story move and the check fixes (21 Oct).** Same 17 documents; Muse $0.37, audit $0.52.

  | Audit finding                  | Seed-1 | Seed-2 | Seed-3 |
  | ------------------------------ | ------ | ------ | ------ |
  | Duplicate events               | 5      | 5      | 6      |
  | Duplicate stories              | 1      | 2      | 0      |
  | Duplicate entities             | 7      | 5      | 6      |
  | Duplicate claims               | 19     | 20     | 22     |
  | Misfiled claims or events      | 5      | 2      | 9      |
  | Wrong merges and entity errors | 2      | 0      | 4      |
  - **Duplicate stories went to none:** readers side by side now move into one story.
  - **Rejected self-checks fell from 18 to 11:** empty fixes from 12 to 7, orphaned joins from 3 to none.
  - **The other counts move by run as much as by fix.** One 17-document sample can't separate them, so a change to misfiling needs a larger set (the dry run of 100 documents).
  - **What seed-3's misfilings were:** 7 of 9 were background claims put on a neighbouring event, such as the Riyadh airport toll on the campaign event rather than on the 10 October attack. Moving a young claim is the story editor's job; these are its trial targets.
  - **What its entity errors were:** two were countries typed as places (Yemen, Lebanon); one was an office ("Prime Minister of Egypt") recorded as a person; one was a name that didn't fit its body.

- **Not yet measured:**
  - how often the gate's cache answers, in production;
  - the same counts with real roster results, on the corpus documents;
  - how often the writer refuses a filing (a conflict or a gone reference), which needs concurrent sessions;
  - D1 latency of a filing batch: local timings on Miniflare don't predict it.

## 5. The editors

- **The entity editor's first round (21 Oct, on the seed-1 ledger).** Three entities (Sisi, the Houthis, Egypt's House of Representatives) on Muse: 3–5 turns, $0.004–0.005 each, every write landing as designed (relation dates and backing, labels by rule, an edition at revision 1).
  - One profile opened "Deutsche Welle and Anadolu Agency say", repeating the page's mark in words. Its prompt's outlet rule lagged writing.md; entity editor prompt 2 states rule 15 as the story editor has it.
  - The Houthi profile's self-check joined a Houthi threat and a Saudi accusation in one sentence. Code refuses mixed standings, but the trial ledger had no labels yet; in production the story editor judges first.
- **The story editor's first trials (21 Oct, on seed-2's largest story: 45 events, 215 claims).**

  | Run | Turns | Cost | Minutes | Rejected | Merged of the audit's 12 pairs |
  | --- | --- | --- | --- | --- | --- |
  | 1, clock 8 hours after filing | 16 | $0.050 | 7.6 | 4 | none (records no longer young) |
  | 2, clock 10 minutes after filing | 10 | $0.038 | 10.1 | 0 | 6 |
  - **Young means filed within 6 hours** and since the last edition. The first run's clock was past that, so every merge was refused; in production the editor runs minutes after a filing. A trial must pass `--now`.
  - **Merges:** code's suspects found 7 of the audit's 12 pairs and the editor merged 6 of them (one event, five claims), plus five claim merges the audit hadn't listed. Four of those five were right; one merged "parliament postponed the vote" on the session into "parliament will vote" on the vote itself. A same_as now has to leave both claims on one event.
  - **Left unmerged:** the duplicate story (suspected at 42% alike and shown as new, but judged apart), the drone interceptions dated a day apart, and two background events code didn't suspect.
  - **Harness:** Muse sent the judgements as a JSON string in all nine parts. It parses once a stray closing brace is dropped, but when a parsed array held a bad value, the error reported was "expected array, received string", so the model retried blind. Two turns were lost that way; the parsed submission's own errors are now reported.
  - **The edition:** run 2 named roles on first mention and wrote real analysis (Cairo's leverage from acting only on a Saudi request; Raei's warning as deterrence). Its first facts block opened with background (Egypt's part in the 2015 coalition); a lead resting only on background events is now noticed in the self-check.
  - **Caching:** run 1's check phase read nothing from cache in three turns (about $0.015 of $0.050), though its prefix repeated. Not yet explained.

- **The first dry run on production's captured documents (21 Oct, `apps/pipeline/scripts/dry-run.ts`).** 15 documents from production's capture: reader, filing, story editors, then entity editors, all on Muse.

  | Stage | Runs | Done | Skipped | Failed | Cost | Median time |
  | --- | --- | --- | --- | --- | --- | --- |
  | Reader | 15 | 13 | 2 (opinion, sport) | 0 | $0.173 | 3.8 min |
  | Story editor | 16 | 16 | 0 | 0 | $0.171 | 3.5 min |
  | Entity editor | 176 | 130 | 46 (too few claims) | 0 | $0.100 | 4 s |
  - **$0.034 per admitted document, editors included.** At about 950 captured documents a day, that would bind the $20 cap, but most of the editors' cost here came from stories with a single document. How it amortises over larger stories is what the next batches measure.
  - **Most entities cost nothing.** 46 had too few claims for a profile, and most of the 130 done were enriched from Wikidata without a model call; the rest cost about $0.003 each.
  - **Seven of the 15 documents were Global Times.** The capture's source mix shapes the dry run; step 17's source review sets it.
  - **The reader filed 38 assertions under "the author".** Code took them for a party's statement, so the editor's self-check added "Global Times says" to six sentences of the outlet's own reporting. Because the speaker key comes from the label, "the author" at two outlets would also have counted as one speaker. checkRead now files such stand-ins under the outlet, and a self-check fix may no longer name an outlet for its own undisputed report.
  - **The editions read well.** They gave the title and lead to the development and attributed what was not established. The analysis sections argued in realist terms (one called Beijing's spokesperson's remarks pressure on Taipei to drop its curbs). Seen faults: one standfirst joined three unrelated developments; one restated a party's claim with its own name twice ("Toppling the Iranian regime is a key objective for Benjamin Netanyahu, Netanyahu says"); significance was 2 everywhere.

- **The second dry run (21 Oct, 30 documents, reader 8 and editor 3).**

  | Stage | Runs | Done | Skipped | Failed | Cost | Median time |
  | --- | --- | --- | --- | --- | --- | --- |
  | Reader | 30 | 26 | 4 (two local cultural events, a royal feature, an arts feature) | 0 | $0.296 | 3.8 min |
  | Story editor | 28 | 28 | 0 | 0 | $0.233 | 3.0 min |
  | Entity editor | 260 | 206 | 53 | 1 (a dropped connection) | $0.212 | 3 s |
  - **$0.0285 per admitted document, editors included**, against dry-1's $0.034. It took 84 minutes, six readers and three editors at a time.
  - **Only two of 28 stories had more than one document:** Witkoff's St Petersburg trip (TASS, RT and Reuters, Russian and Western outlets) and British inflation. So editors cost about one run per admitted document, and 661 of 668 claims were unverified, capped by a single outlet.
  - **The self-check destroyed the Witkoff analysis.** The writer weighed what each side gains ("Washington is using parallel talks and economic incentives to test whether Russia will trade cooperation for movement toward ending the war"). The self-check, reading rule 31's "attributes what is not established", replaced it with "Washington says …, Sergey Lavrov says …, and two sources with the visit say …". Editor prompt 5 tells the self-check how to attribute inside a judgement, and code refuses an analysis fix with two or more accounts in one sentence. Re-edited with editor 5 ($0.006), the analysis kept its judgements ("Moscow would seek material gains without yielding bargaining power"), each premise attributed in a clause, though all three sentences opened "If, as … says": Muse copied the one example the self-check question gave, as writing.md §6 warns small models do. The rule now lives in writing.md (§3, Analysis) with its failure, and editor prompt 6 takes it from there with two varied examples and a bad one.
  - **Editor 6 re-edits ($0.022 for two):** the Witkoff analysis stayed judgement with each premise named inside its sentence, but all three sentences took the shape of the prompt's first example ("Lavrov saying … lets Moscow seek …"); the second example's form was not used. The inflation story's analysis weighed the Bank's "policy room" and the pressure toward bank taxes in two different forms. Faults left: the self-check made a standfirst sentence clumsy ("beating the 3.4% Reuters poll forecast that Reuters says was more than expected"), and a second sentence joined two developments, which the self-check now asks about. Significance stayed 2 for both. Muse follows the shape of whatever it is shown; Sonnet varied its prose in the writing benchmark.
  - **writing.md had not changed since the reader was designed**, so this session's prose rules lived only in prompts and code. It now holds them, each with its failure: an outlet's own undisputed report told plainly, the party named once, no passive that hides the speaker, no lead on background, no sentence repeated word for word, one development per sentence, and the analysis rule. The entity editor's prompt and code now ban the passive hedge too (entity editor 3).
  - **Other faults seen:** a facts block repeating the standfirst word for word, and "the man is believed to belong to the hacking group Qilin" (now noticed and refused, commit e0f1421); a fix that moved "He is set to meet Putin" to after a sentence about Washington; significance 2 in all 28 editions (editor 3 predates the anchors).
  - **Failures:** the one failure was a dropped connection to the gateway, which the model client now retries. In dry-3, two readers failed on a local D1 query whose cause was lost; sessions now record the database's own message.

- **The third dry run (21 Oct, 55 documents, reader 8 and editor 3).**

  | Stage         | Runs | Done | Skipped | Failed | Cost   | Median time |
  | ------------- | ---- | ---- | ------- | ------ | ------ | ----------- |
  | Reader        | 55   | 43   | 9       | 3      | $0.535 | 3.3 min     |
  | Story editor  | 60   | 60   | 0       | 0      | $0.418 | 2.5 min     |
  | Entity editor | 427  | 338  | 89      | 0      | $0.252 | 2 s         |
  - **$0.0280 per admitted document**, in 131 minutes.
  - **Scope held:** seven of the nine skips were Reuters company news (earnings, outlooks, a labour agreement), each turned away in one turn for about $0.0015; the other two were a Para Games result and a watchmaker feature.
  - **Background no longer opens stories:** none of dry-3's 60 stories rests only on background events, against 5 of dry-2's 28 (reader 8's rule 2 and code's background joins).
  - **One digest made half the stories.** Anadolu's "Morning Briefing" restated 28 items in a line each and opened 28 thin stories (72 claims): $0.055 to read (the slowest read, 11 minutes) and $0.13 to edit, 15% of the run for one document that only repeats stories the agency carries in full. Capture now skips it, and production's titles showed three more such series: TASS's "IN BRIEF", Yonhap's "Top headlines in major S. Korean newspapers" and Reuters' "Morning Bid" markets column. Government briefings and live blogs stay: they carry statements and reporting of their own.
  - **The digest also filed what scope rules out:** a Slavia Prague draw, a Turkish coach's appointment, Prince Harry on his family and Spotify's AI tracks became stories, because scope was judged on a document's main news. Reader 9 reads a roundup item by item; re-reading the same digest, it kept 26 occurrences, all in scope, for $0.028 against $0.055.
  - **Cross-bloc stories appeared:** seven stories had more than one document, the largest Witkoff's trip, from the State Department, Anadolu, TASS and the Kyiv Independent.
  - **Failures:** two readers failed on a local D1 query whose cause the session did not keep, and one on a dropped connection. Sessions now record the database's message, the model client retries a dropped connection, and the dry run retries a failed step as a Workflow does.
  - **Significance was 2 for 59 of 60 editions** (editor 3 predates the anchors).

- **The fourth dry run (21 Oct, 30 production documents from 15:50–18:30 UTC, reader 10 and editor 8, Haiku writing), now production's ledger.**

  | Stage | Runs | Done | Skipped | Failed | Cost | Mean time |
  | --- | --- | --- | --- | --- | --- | --- |
  | Reader | 30 | 27 | 3 (a metro payment update, a trade association's election, Puig's quarterly sales) | 0 | $0.404 | 4.8 min |
  | Story editor | 28 | 28 | 0 | 0 | $0.613 | 3.1 min |
  | Entity editor | 111 of 358 (stopped) | 96 enriched or written | 15 | 0 | $0.110 | 1.3 min with a model, seconds without |
  - **$0.042 per admitted document** before the entity editors finished, against $0.028 for dry-3: the story editor now costs $0.022 a story, three times editor 3's, because Haiku writes (the owner's choice of quality over cost) and editions use more of each story's claims.
  - **The entity phase was too slow locally** (about 2.8 entities a minute, three at a time), so it was stopped at 111. The rest went to production's own entity editors (below), as the owner asked for every trial from here on (21 Oct: "Make sure all our trials are run on production database to help build up our graph and data").
  - **Imported into production** (`apps/pipeline/scripts/import-ledger.ts`), since its documents were production's own, under their IDs. The import carried 28 stories, 62 editions, 1,007 claims, 358 entities, 74 relations, the search index and 90 sessions with their cost, and marked the 27 documents read and the 3 turned away. Production's ledger was empty, so nothing clashed.
  - **What reading the 28 editions found** (writing.md first, then editor 9 and reader 11):
    - **attribution as a refrain:** six facts in a row opened _The Saudi account says_, five _Sources say_, four _Iran's Foreign Ministry says_;
    - **hedges and non-news:** _The strikes apparently slowed…_ and _no further details on the new type are available_;
    - **a disputed outlet report told as fact:** Premium Times' finding that INEC missed a deadline, beside a rival-accounts block in which INEC says it published (the told-as-fact notice skipped any outlet's own report, disputed or not);
    - **dated event headlines:** _Erdoğan dismisses SPK chairman on 20 October_, _MSCI repeats Türkiye status warning last week_;
    - **procedural key figures:** the Makkah pact's card led with "3: Secretary General's term, in years".
  - **Other faults left for the owner:** a scope miss, Abuja's faulty traffic lights, admitted while a metro payment update was turned away; thin single-document stories (an interview teaser, a protest story with one fact); _Former Serbian president Aleksandar Vucic_, which the document may say but Wikidata would not.

- **Editor 9 on production (21 Oct, the first trial run through production's Workflows; "Edit again" through a request in the database).** Re-editing the seven worst stories cost $0.13 ($0.019 each, 1.8 minutes, run in parallel):
  - INEC's disputed finding is now the critics' (_Mujeeb Abdulwasiu … says INEC has already missed the 90-day deadline_), and the hedges and the unsaid detail are gone.
  - The Tera story became five sections from more of its claims, and its event headlines lost their dates (_Tera shares fall about 60 percent_).
  - The Saudi–France facts vary their attribution and put it after the news (_…, the statement adds_), but every sentence still carries one, since one party's statement is all the story has.
  - Not fixed: the Castro story's "What Iran says" kept the ministry's name three times; the Makkah pact still led with treaty procedure (_10+ years before withdrawal is allowed_), perhaps because the text has no other figures, where leaving the block out would have been right.
- **Production's first real data found a D1 limit** the local stack does not enforce: at most 100 bound parameters a query. A request naming 254 entities failed; lookups now go 90 at a time. The reader pages loaded on production with 1,007 claims without error.
- **One slow read stops every writer (21 Oct).** The first console asked for each source's last capture run with a subquery per run: 25 seconds and 4.8 million rows read on production, repeated by React Query's retries. D1 runs one query at a time, so between 18:31 and 19:05 UTC every other query waited behind it.
  - 17 entity editors failed on their first ledger query, and 6 more stalled with no turn. The database was not there to record their failures either, so their sessions were left at "running" with no turns.
  - The editors' code was sound; the reads were not. The console now reads each tab with its own bounded query, served by an index. Each was timed on production before it shipped (design.md §13.4); the slowest, the last run per source, takes 76 ms over 20,000 runs.
  - Repaired the same evening: the 6 stalled sessions were closed as failed with the reason, and the 23 entities were marked for their editors again through the owner request. Their editors start once the Ledger writer's three-hour guard on an edit it thinks is still running lapses (about 21:30–22:05 UTC), inside the owner's follow hold.
  - The Activity tab now marks a session still running with no turn after 30 minutes as "Stalled", so the next such hold shows on the console.
- **Five sources stamp local time as UTC** (21 Oct): The Wire (+5:30), Al-Masirah (+3), Global Times and Taipei Times (+8), Daily Maverick (+2). 96 production documents were dated up to five hours ahead. A publication time past the first sighting now gives way to it, at capture and in the data.

- **All 100 documents (dry-1 to dry-3), editors included:**

  | Stage | Runs | Done | Skipped | Failed | Cost | Per admitted document |
  | --- | --- | --- | --- | --- | --- | --- |
  | Reader | 100 | 82 | 15 | 3 | $1.004 | $0.0122 |
  | Story editor | 104 | 104 | 0 | 0 | $0.823 | $0.0100 |
  | Entity editor | 863 | 674 | 188 | 1 | $0.563 | $0.0069 |
  | **All** |  |  |  |  | **$2.390** | **$0.0291** ($0.0239 per captured document) |
  - **The daily cost at production's volume:** production captured 896 documents from 54 sources in the 24 hours to 21 Oct, 11:30, Reuters 197 of them. At $0.0239 per captured document that is about **$21 a day**, before the auditor (about $0.15 a sample and $1–3 a "since" audit on Opus) and with the digests now skipped. The $20 cap would bind late in the day.
  - **What could move it:** the three ledgers were separate, so documents that would have joined one story in production opened stories of their own; in production more filings join, fewer stories open, and more entities recur (most entity runs are free or immaterial already). Larger stories cost more to re-edit. Neither effect was measured here.
  - **Levers, if the owner wants under $20:** Reuters' feeds (22% of capture; its company news costs little to skip, but its admitted business stories cost full price), a longer quiet spell before the story editor so several filings share one edit, or entity profiles only past a higher claim count.

- **The auditor's first trials (21 Oct, Opus; `apps/pipeline/scripts/audit-story.ts`).**
  - **Two story audits ($0.46) found real faults:**
    - the analysis softening "the Iranian regime" to "Iran";
    - sentences crediting "the author";
    - a sentence tying two unrelated developments together.
  - **One misread:** it asked claims to support the analysis block's own judgements. Auditor prompt 2 says those judgements are the editor's.
  - **Wasted turns:** one audit spent three rejected turns because "the author" was taken for a party (fixed at the source, above).
  - **A blind sample** re-judged a story's 8 judged claims for $0.10. All 8 labels agreed with the editor's; dimensions agreed fully except incentive alignment (7 of 8) and specificity and plausibility (5 of 8).
  - **Expected cost:** about $0.1–0.4 per story audit, so a "since" audit of eight stories is $1–3.
- **The auditor's samples on single-outlet stories tested nothing (21 Oct, Opus, $0.54).** Four blind samples of 12 claims on dry-1 stories (Beijing's drone export controls, the Quad meeting, the mainland spokesperson on Taiwan, the US–India trade deal) agreed on 48 of 48 labels.
  - Every dry-1 story rests on one document, and one outlet caps a claim at unverified by rule: 573 of dry-1's 575 claims are unverified, the other two doubtful. The judged dimensions did differ (contestation and specificity agreed on 8 of 12 in one story, incentive alignment on 8 of 12 in another), but the rules absorb those differences when nothing corroborates.
  - **Changed:** sample mode now picks a story more than one document carries when there is one, and samples first the claims whose label the judgement decides (more than one outlet backs them, or a claim rivals them).
  - **On the dry-2 Witkoff story** (three documents, Russian and Western outlets) a sample of 20 claims agreed on 19 ($0.165). The one difference: a claim carried across blocs that the editor confirmed and the auditor held at corroborated. Specificity agreed on only 9 of 20, the weakest dimension in every sample so far.
  - **On dry-3's two largest cross-bloc stories** (Witkoff's trip, five documents from Western, Turkish and Russian outlets; Trump urging Zelenskyy to a deal, three) samples of 20 agreed on 20 and 19 ($0.21 each). The one difference: a claim the editor left unverified that the auditor judged doubtful.
  - **Across all seven samples (108 claims)** the labels agreed on 106 (98%). Both differences put the editor one step softer than the auditor. By the bloc of the backing outlets, China (24 claims), the West (36), Russia (23) and India (12) each lean 0, so the **symmetry spread is 0**; Turkey's 7 claims fall short of the 8 a bloc needs. Specificity is the dimension the two agree on least (45–95% a story). Most sampled claims still rest on one outlet, where the rules leave judgement little room; the measure gets sharper as stories gather documents in production.
  - **Symmetry is now scored.** Each sample adds its claims to a running tally by the bloc of the outlets backing them; the console shows, bloc by bloc, how far the editor's labels lean from the blind auditor's, and the widest gap between two blocs with eight or more sampled claims. On single-outlet stories every lean is 0 for the same reason as above.

- **Significance was always 2.** All 44 editions of the first two dry runs had significance 2, including the capture of Venezuela's president and an Ebola case in Abuja, so the home page could not rank by it. Editor prompt 4 anchors every level. Re-editing four stories, the capture became 5 and the Adidas outlook stayed 2, but the Ebola case and the Netanyahu–Iran story stayed 2 where the anchors suggest 3 or 4: better at the top, still drawn to 2.
- **Haiku writes (owner, 21 Oct).** Re-editing two dry-run stories with Muse judging and Haiku writing and checking: $0.024 and $0.022, 147 and 123 seconds. Witkoff's trip got significance 3, the first edition of the dry runs above 2, and a tighter title ("US envoy Witkoff travels to St Petersburg for Russia talks"); its analysis weighed leverage in varied forms. The inflation story split its joined developments. Faults left: a standfirst sentence repeated word for word in a facts block, and "Reuters says" opening five sentences. Code refused two of Haiku's self-check fixes that named an outlet for its own report.
- **The writing benchmark (21 Oct; `apps/pipeline/scripts/judge-edition.ts`).** Five stories from the first dry run, their editions removed. Muse judged and wrote each; Haiku 5.5 and Sonnet 5.5 (medium effort) wrote and self-checked from Muse's judge phase, so only the writing differs. Opus graded each story's three editions together against the editor's writing rules: a major fault costs 10 points, a minor one 3.

  | Writer | Cost per edition | Time | Score, first judging | Score, second judging | Without the drone story | Major faults (second) |
  | --- | --- | --- | --- | --- | --- | --- |
  | Muse | $0.005–0.014, judge phase included | 1.7–3.2 min | 75.6 | 78.2 | 77.3 | 4 |
  | Haiku | $0.010–0.022 | 1–2 min | 74.2 | 75.2 | 79.8 | 7 |
  | Sonnet | $0.068–0.123 | about 20 s | 80.0 | 83.8 | 85.5 | 3 |
  - **The second judging** told the judge, as auditor prompt 2 tells the auditor, that the analysis block's judgements are the editor's own, and shuffled the order. The shuffle left Muse first every time, so position bias is not ruled out.
  - **The judge varies a lot:** Muse's Iran edition scored 78, then 88. With five stories, Sonnet beat Muse on three in the second judging and on two in the first.
  - **The drone story was confounded:** its record files Global Times' own voice under "the author" (fixed for new filings), and every writer misattributed it.
  - **The faults differ by writer.** Muse's commonest were repetition, parties given no role, and an outlet's evaluation told as fact. Haiku hedged in words twice. Sonnet's two majors were a verb stronger than its claim and an aim given to Washington.
  - **What it means:** Sonnet writes about 6–8 points better, at ten times Muse's cost. At 300–500 editor runs a day that is $30–50 a day for writing alone, past the $20 cap. Haiku shows no gain on the score. The owner chose Haiku to write (above).
  - **Opus spent judging:** $0.61 and $0.60.

- **A party's terms in the ledger's own voice (21 Oct, editor 7).** QA of dry-3 found a story from an Israel Hayom report titled _Extremist Israelis repeat nationalist violence in Judea and Samaria_ under the topic _Settler violence in Judea and Samaria_: the outlet's verdict and its name for the place, as the ledger's. The title came from the reader's event headline ("in the source's own terms"), and editor 6 kept it. Editor 7 tells the title, event headlines and new topic names to carry no party's label or verdict and to name places as the registry does (writing.md §2). Re-editing the story with Haiku ($0.014): the title became _IDF chief Zamir convenes Shin Bet, police over settler violence_; the standfirst quotes 'Jewish rioters' and 'extremist Israelis' as Israel Hayom's.
  - **What editor 7 cannot fix:** the reader matched the place to Wikidata Q513200, Israel's administrative district named Judea and Samaria, rather than the West Bank (Q36678). So the registry's name for the place is the party's term, and the editor, told to spell names as the registry does, keeps it in the event headline and the standfirst's link. The topic keeps its name too: topics are named once and the editor only chooses among them.
  - **The owner decided (21 Oct, evening):** internationally recognised names in the ledger's voice ("Judea and Samaria is a term used to remove Palestinian links to their land so it can be occupied"), and both the owner and a story editor may rename a topic. Built: filing resolves a party's designation to the recognised place and keeps the term as an alias (`packages/domain/src/places.ts`); reader 10 names places so; editor 8 renames a ledger topic named against the rules.
  - **Trialled:** the Israel Hayom document read afresh by reader 10 filed the place as West Bank (Q36678) with "Judea and Samaria" as its alias, and its headlines say "West Bank" ($0.042 for the document, reader and editor). Editor 8 re-editing dry-3's story renamed its topic to _Settler violence in the West Bank_ ("Judea and Samaria is a party's name for the place") and titled it _Zamir convenes Shin Bet and police on West Bank settler violence_ ($0.018).

## 6. Sources in production (21 Oct, for the source review before the switch)

- **Capture:** 84 sources ran 9,340 capture runs in a day, and 229 failed (2.5%). None failed every run; KCNA, failing every run on 20 Oct, recovered and captured 12 documents.
  - **The weakest:** Efecto Cocuyo (19 of 118 runs failed, HTTP 403, nothing captured that day) and China's foreign ministry (15 of 118, HTTP 403, nothing captured).
  - **Intermittent, still capturing:** Reuters (10 failures, HTTP 401) and Israel Hayom (10, HTTP 403).
- **Volume is lopsided.** In the last day Reuters captured 121 documents, Anadolu 38, The Japan Times 34, Yonhap 28 and TASS 27. Many official sources captured none: their first listing was taken as the baseline, and they publish rarely.
- **In the two dry runs (45 documents)** Reuters gave 13, all admitted, about 29% of the reader's spend. Several were consumer business (an earnings report, an investment, supplements and cosmetics); reader prompt 8 now rules routine market and company news out at the scope step, which costs about $0.002 a document. Global Times gave 7 (6 admitted).
- **For the owner's decision:** drop or replace Efecto Cocuyo and China's foreign ministry, and decide whether Reuters' business feeds stay.
- **The owner's first pruning (21 Oct).** Switched off: Efecto Cocuyo and China's foreign ministry (HTTP 403s, nothing captured), Fox News (world coverage mostly relayed wire copy), Responsible Statecraft (a think tank's argument, which scope excludes), Science (HTTP 403, nothing captured) and the Taipei Times (HTTP 403 on 14 of 170 runs, nothing captured). Kept: Reuters whole, the BBC, France 24, Politico, Drop Site, Declassified UK and every government feed.
  - **Volume is concentrated.** In the day to 21 Oct, 11:30, Reuters discovered 222 documents (world 106, business 78, legal 28), the Japan Times 38, Yonhap 32, the Times of Israel 20 and the BBC 14; 19 of the 44 Western sources discovered none. Pruning small sources makes the list leaner but saves little; cost follows the few large feeds.
  - **Eight government feeds discovered nothing in a day** though their listings had items: the White House, the Pentagon, NATO, the EEAS, the Élysée, Germany's foreign office, the Kantei and the UK's defence ministry. Not a fault: their feeds had published nothing since the baseline taken at the 20 Oct deploy (the White House's newest item was 20 Oct, 20:36 UTC; the baseline 22:40).

## 7. Open questions

- **Does a populated ledger help, and does it matter which model filled it?** The owner asked on 20 Oct. The trial:
  - fill a local ledger with the eight other corpus documents on the Egypt–Saudi story;
  - file the Mada Masr document into an empty ledger, one filled by Muse, and one filled by Sonnet;
  - have the judge grade the filing: right joins, duplicates, wrong merges and entity matches.
  - The store's writer and local ports are ready for it: `readerPorts` and `fileDocument` in `packages/store` run on a local D1 (`localD1()`). The owner chooses how many documents to seed only if the trial shows seeding helps.
- **Where a stronger model pays.** The reader shows no gain. Filing and the story editor's writing are untested and are the likeliest places.

## 8. The playground

- **A scratch ledger works on production (21 Oct, [playground.md](playground.md) §6).** A Durable Object's SQLite, answering as D1 through a D1-shaped binding, seeded from a snapshot of production's ledger in R2. Measured on production's data, through the owner request's `scratchCheck`:

  |  | Production's D1 | The scratch ledger |
  | --- | --- | --- |
  | Rows, 26 tables (3,581 documents, 1,305 claims, 2,836 search rows) | as is | the same in every table |
  | One story's editor view (`loadStoryView`) | 231 ms | 106 ms, identical |
  | Full-text search for "Iran" | 20 hits | 20 hits |
  | Hiding a claim (`correct`, a batch) | untouched: 0 hidden before and after | 44 ms, 1 hidden |
  - The snapshot took 8.3 s and 5.8 MB of JSON in R2; seeding a scratch ledger from it took 4.0 s, and the ledger came to 8.2 MB.
  - A Durable Object's clock stands still during synchronous work, so the migrations timed at 0 ms: time only what crosses I/O.
  - The binding is checked locally too: filing the benchmark fixtures through it leaves the same rows in every table as through D1 (`apps/pipeline/test/scratch-d1.test.ts`).
  - At this size every column can have its own full copy. Narrowing the snapshot (playground.md §3.2) waits until seeding passes about 30 s.

- **The first playground run (21 Oct, `pg_0mvimyp2ma615d41731`).** Anadolu's report that Türkiye sent the Makkah defence pact to parliament (3,115 characters, unread on production), two columns, each the whole chain on its own scratch ledger: as shipped, and the reader on Claude Haiku 5.5 at medium effort.

  |  | Shipped (reader on Muse) | Reader on Haiku 5.5 |
  | --- | --- | --- |
  | Reader | 7 turns, $0.0168 | 4 turns, $0.0140 |
  | Story editor (Haiku writes in both) | 8 turns, $0.0369 | 7 turns, $0.0325 |
  | Entity editors | 5 sessions, $0.0296 | 5 sessions, $0.0307 |
  | Column | 32 turns, $0.083, about 12 minutes | 32 turns, $0.077, about 12 minutes |
  - Both readers joined the document to the existing Makkah pact story, and its editor wrote edition 4 in each column.
  - The readers differed on entities. Haiku kept the speaker's name as the document spells it, "Numan Kurtulmuş"; Muse dropped the diacritic. Haiku's filing gave the "Mecca Agreement on Joint Defense" a profile of its own.
  - Production's ledger was untouched: the same claim count, the document still unread, and neither speaker entity in it.
  - One run is a sample of one. It shows the playground works end to end, not which reader is better.

- **The advisor's first trials (21–22 Oct, playground.md §3.4).** The reader of the first run's shipped column (`pgc_0mvimyp2m813a13897d`) was tuned toward one goal on Opus 5.5. The goal said the reader had filed "Mecca Agreement on Joint Defense" as a new entity "beside the existing Makkah Defence Pact". That premise was mine, and it was wrong: production's ledger holds no entity for the pact, only a story titled "Makkah Defence Pact goes to Turkish parliament for approval" and claims that use the name.

  |  | advisor-1 (`adv_0mvioxffo8bb6fc3c9a`) | advisor-2 (`adv_0mvipgpm05fcaa9091d`) |
  | --- | --- | --- |
  | Could look up the ledger | no: source, outputs, transcripts | yes: `search_ledger` and `read_record` on the rounds' snapshot |
  | Rounds | 3, each judged worse (2/10) | 1, ended: "the goal's premise does not hold" |
  | Opus cost | $1.41 (6 sessions, $0.17–0.29 each) | $0.19 (1 session) |
  | Columns (the reader alone, Muse) | $0.03 | none |
  - advisor-1 took the premise on trust. Each round it edited filing rule 4 ("An entity with nothing found needs no decision: it is new") so the reader would look for the ledger's other names, with examples not taken from the document, as its rules ask. The judge marked each round worse, and for the right reasons. Round 1's reader dropped the treaty altogether. Round 2's reader kept the "duplicate" and filed duplicate claims. Round 3's edit made no difference.
  - advisor-2 searched the ledger four times and read the pact's two events. It reported that the pact exists only as a story title and in claims' wording, and that filing the treaty as a new entity was right. It proposed nothing. It noted one smaller point: an existing claim gives the official name as "Makkah Agreement for Joint Defence", and the new entity carries this document's spelling.
  - Lesson: a tuner given a goal will tune toward it. Before it edits, it needs to see the ledger the agent saw, and a rule to test the goal's premise against it. Both are in advisor-2. The judge alone does not catch a false premise; it judges against the goal it is given.
  - Measured for a Sonnet 5.5 check (half Opus's price for every token): a one-pass judgement of two reader columns took 29k tokens in and 1k out, $0.165 on Opus, so about $0.08 on Sonnet. One full-chain column read once comes to about $0.05. The reader's filing is most of what a check reads: about 30,000 of the 40,000 characters a full column produced on a 3,100-character document.
  - Found while reading the trial in the tab: a column's "Written" showed every subject's newest edition, including production's own editions that came with the snapshot. A reader-only column showed a story edition it never wrote, and a full-chain column showed one profile production had written. "Written" now shows only editions whose session is the column's own (22 Oct).

## 9. Learning from the owner

- **The rewind, measured on production's data (22 Oct, learning.md §7).** A replay of a reader's case re-reads its document on a scratch copy, so the copy must first be rewound to before that document was filed. Through the owner request's `rewindCheck`, eight documents production had read were rewound one by one on one scratch copy. After each, the check counted references left dangling across the whole ledger, and compared the other documents' assertions before and after.

  | Document | Assertions removed | Claims removed | Time           |
  | -------- | ------------------ | -------------- | -------------- |
  | 9d7e0ab5 | 33                 | 28             | 1.3–2.0 s each |
  | 0f410cc0 | 44                 | 43             |                |
  | dfb92cba | 16                 | 12             |                |
  | c8edaf4e | 7                  | 2              |                |
  | b6181e0a | 139                | 139            |                |
  | 8d099018 | 34                 | 28             |                |
  | 39ea8063 | 2                  | 2              |                |
  | f3f09c8f | 67                 | 67             |                |
  - No reference dangled, and no other document's assertion moved.
  - **Two faults found on the way, both fixed before the measurement:**
    - The rewind removed an entity that another filing also named. It now keeps any entity another document's filing refers to.
    - On a long filing it failed with "too many SQL variables". A statement that names one list twice bound 160 parameters, past D1's 100. It now binds at most 90 a statement.

- **Most of the agents' own notes are not faults (22 Oct).** Production held 96 open notes raised by models. To build the first trial, I checked eleven that described a fault against the record as it stands now:
  - **Three held.** Each was a relation whose only backing claim does not state the tie:
    - "al-Nuzayli holds office in the Yemeni Government Forces", on a claim listing the weapons used;
    - "Asuku holds office in the PBAT movement", on his statement about an inauguration;
    - "Orlando Sanchez Jr. leads Lockheed Martin", on "the delegation led by Orlando Sanchez Jr.".
  - **Seven did not hold.**
    - Five had already been put right. Three claims whose speaker was noted as only "He" now name their speakers, two officials. Two event headlines noted as stating too much now read "says … could" and "reported".
    - In the other two the note was wrong. The Wikidata match for Stephen Hubbard is right, and "al-Sisi leads Egypt" is a fair reading of "President of Egypt".
  - **One I could not settle.** A note said a story called Aleksandar Vučić "former president". He is the sitting president, so that would be a fault, but I found no edition with those words.
  - Most of the rest note that a claim rests on one outlet. That is a standing the auditor judges, not a fault.
  - Lesson: a note is a lead, not a case. The teacher checks each case's premise against the record before it learns from it, and a development session writing trial cases has to check them as well.
- **The first trial of the teacher (22 Oct, `tch_0mvja08jme5092c8cf8`, [learning.md](learning.md) §11).** The three relation cases above went to production as trial cases written by "a development session". A trial run of the teacher read them; no production session sees them as precedents.
  - **The teacher (Opus, $0.29)** confirmed each case's premise against its session and record and found one cause: the reader backed a lasting tie with any claim that mentioned the person, because the title it rested on appeared only in the entity's description, never as a claim.
  - **Its lesson, reader r5** (proposed, not live), made four exact edits:
    - rule 32 now asks for a claim that states that very tie, and gives a title said in passing as the outlet's claim first, with invented names in its example;
    - one line in the read checklist;
    - one question each in review and edit, which grows the review questions by more than a tenth.
  - **It also proposed one change for code:** flag a relation whose cited claim names neither of its entities.
  - **The replay** ran the reader twice on each case's document and on two controls: the live prompt (r1) beside r5, each on its own scratch copy. The columns cost $0.17 on OpenRouter. Five Opus judge sessions read the pairs for $1.06.

    | Run | Live r1 | Candidate r5 | Judge |
    | --- | --- | --- | --- |
    | Sanchez, Lockheed Martin | repeats the fault: Putin, Peskov, Klitschko and others tied on claims that only mention them | every title recorded as a claim and cited | **fixed** |
    | al-Nuzayli | cites a title claim; the fault is gone | cites a title claim that also names the forces | unchanged |
    | Asuku | cites a title claim; the fault is gone | the same | unchanged, but worse elsewhere: an inflated headline, a new story instead of the existing one, unrelated to the lesson |
    | Control 1 (Pezeshkian, Munir) |  | the same ties, and a quote rightly credited to the SNSC secretary rather than Rezaei | not worse |
    | Control 2 (Peskov) | no relation | records the title, then the tie | not worse |

  - **Two of the three faults no longer occur under the live prompt.** Both came from the imported dry run's sessions, read on an older reader prompt (no prompt revision recorded). The fault holds in production's own recent session. A case from an old session can teach a lesson the live prompt has already learned. The replay shows this, so the card reads "unchanged" rather than "fixed".
  - **One pair of runs is a sample of one.** The judge called most differences noise: dates to the day or the month, claims split or joined. The Asuku case's "worse" was noise of this kind. Before approving, read the reasons, not only the tally.
  - **Opus spend for the trial: $1.35** (teacher $0.29, judges $1.06), plus $0.17 of reader columns. The revision waits for the owner, marked as a trial.
- **The teacher's code proposal, built (22 Oct).** Code now returns to the reader any relation whose cited claim names neither of its entities, by a name the read gives or the ledger records (`check-read.ts`). The read and both forms of the self-check pass through it.
  - **On production's 150 relation citations it fires on 7:**
    - four ties rest on claims about something else: al-Nuzayli on the weapons list, Asuku on the inauguration, "Netanyahu holds office in Israel" on "France had been hit by an invasion of extremist Islam", and "Trump holds office in the United States" on "Mass immigration to France caused the French riots";
    - three alliances rest on the Makkah Defence Pact's clause "Any external armed attack on any of the Parties will be considered an attack against all the Parties". It states the tie but not who the parties are, so the reader is sent back for a claim that names them.
  - **It cannot catch the Sanchez case.** "The Lockheed Martin delegation led by Orlando Sanchez Jr." names both entities. Whether a claim states the tie stays the reader's judgement, and r5's to teach.
  - **Names match leniently,** because a read rejected four times fails: one distinctive word of any name ("Sanchez"), a demonym ("Yemeni" for Yemen), or every word of a name made only of common words ("government forces").

## 10. Going live on Command Code (8 Dec)

- **What a read cost on DeepSeek.** The `cc` stage's two days (24–25 Oct, 83 reader sessions on DeepSeek V4.1 Flash through Command Code) averaged 5.2 turns, 27.8k uncached and 84.9k cached input tokens, and 24.1k output tokens a read, 18.0k of them reasoning: **$0.0189 a read** at Command Code's list prices. Thinking is three quarters of the cost. Over the same days the entity editor spent $1.65 (235 sessions), the story editor's judging $1.11 and Haiku's writing $1.42, against $1.57 for reading: the editors cost about twice the reading. The owner decided to run for a while before setting any budget.
- **What production captured.** 1,271 documents a day in November, from 78 sources; the busiest were Anadolu (153 a day), the Saudi Press Agency (98, 17% failing), TASS (77) and Global Times (65, 16% failing). The owner cut capture to about 15 outlets and 11 official channels, about 430 a day.
- **Reuters refuses Cloudflare's browser.** Its article pages have answered 401 since 26 Oct. On 8 Dec a render of its World page through Browser Run returned a 1.5 KB DataDome challenge instead of the page, in 0.5 seconds of browser time. Reuters stays paused.
- **Command Code's plan (GOAT), as its docs give it on 8 Dec:** up to $20 of usage in 5 hours, $50 a week and $100 a month, so about **$3.30 a day** over a month. DeepSeek V4.1 Flash costs $0.15 in, $0.60 out and $0.003 a million cached tokens, as the catalogue prices it. Its estimate of a typical request (800 new input tokens, 50k cached, about 150 out) allows 256,000 DeepSeek requests a month but 29,900 Haiku ones and 1,190 Sonnet ones, so Claude costs roughly 9 and 200 times as much a request there. The owner ruled Claude out on Command Code. A read here is not a typical request: five calls and 24k output tokens, three quarters of it thinking. At October's $0.07 a fully processed document, $3.30 a day covers about 50.
- **GLM-5.3 Flash answers the writer's calls.** On 8 Dec it returned a structured headline and made a tool call through Command Code's Chat Completions, at $0.15 in and $0.50 out. It is the writer from go-live, not yet measured.
- **The first trial on Command Code (8 Dec, 20 documents from 12 sources, prod).** Readers on DeepSeek V4.1 Flash (high effort), editors judging on the same model, GLM-5.3 Flash writing.
  - **Scope:** three of 20 turned away in one call each for under $0.003 together: a comic-book author's obituary (BBC), a Cape Town neighbourhood ranking (Africanews) and a Turkish history podcast (Medyascope). Admitted and arguable: a breast-cancer risk calculator (Agência Brasil, filed as science), migrants' stories in the Canaries and an athlete's murder in Ethiopia (both Africanews).
  - **Reading:** 17 documents read for $0.471, **$0.028 each**, in 4 to 14 minutes (409 seconds on average). Output was 628k tokens, 432k of it thinking (69%). The White House's announcement of Mike Waltz's appointment cost the most: $0.076, 14 turns and 228 assertions. Altogether 792 claims, 316 entities and 69 events.
  - **Editing:** 13 story editors had finished at the count, $0.30 together, about **$0.023 a story**. DeepSeek's judging took 101 seconds a call. GLM's writing took 16 seconds and cost $0.07 for 30 calls. Reading and editing came to about **$0.04 a document** before the entity editors.
  - **GLM's two faults.** Four times in a row it put the rest of a submission inside the `blocks` string (`"blocks": "[…], \"title\": …}"`), and one editor gave up. In another story, after three such rejections, it submitted "test" as the title, standfirst and sentences. The self-check rewrote the sentences but not the title, and a story went out titled "test". Code now lifts a spilled submission back to its fields, and refuses placeholder text.
  - **The self-check broke a dependent sentence.** In the Ukraine losses story it moved the past day's figure to the lead, which left "That is 25% more than the previous record" pointing at the wrong number. Code now refuses such a fix (editor-10, writing.md §5).
  - **Two faults found before any model call.** The provider layer called Workers' fetch as a method ("Illegal invocation"), so 13 readers failed their first turn. And a document whose read failed could never be read again, because Workflows silently skip an instance ID already used. Both are fixed, and the 11 failed documents were read again under fresh instance IDs.
- **Command Code's own count of the day's use.** Its account endpoints (`/alpha/billing/credits`, `/alpha/usage/summary`) gave 532 requests and **$0.958** for 8 Dec by 19:00 UTC, with $47.26 of the month's credit left and the 5-hour window at $0.98 of $14. For the same calls our turns recorded **$1.43** (DeepSeek $1.26, GLM $0.17): the catalogue's prices overstate Command Code's charge by about half. The weekly window's cap read $35, not the $50 the docs give.
- **Where the trial's money went, by phase (8 Dec, all agents):** judging $0.32 (25%), reading $0.29 (23%), the entity editors $0.27 (21%), the reader's self-check $0.10, writing $0.10, filing $0.07, the story editors' self-check $0.05, scope $0.01. Thinking was 75–90% of output in the four costliest phases. About **$0.075 an admitted document** with everything.
- **Section feeds instead of home feeds (8 Dec, probed directly):**

  | Outlet | Home feed | Section feeds | A day, before → after |
  | --- | --- | --- | --- |
  | Times of Israel | everything | Israel & the Region, Israel Inside | 42 → about 28 |
  | Dawn | home | Pakistan | 38 → 29 |
  | Agência Brasil | latest news | politics, international | about 50 → about 5 |

  Africanews has only one feed, and its links name no section. Medyascope's category feeds answer 403, so its home feed stays, with its numbered programme episodes skipped by title. Indian Express already reads its India desk.

- **Yonhap re-issues a story as it develops.** Of 64 captures on 8 Dec, 13 were "(LEAD)" or "(Nth LD)" re-issues of 51 stories. They came 24 minutes to 10 hours after the first version, 2 hours at the median (24, 43, 52, 53, 63, 120, 120, 137, 138, 297, 358 and 594 minutes). Its address names the version, so readers now wait two hours on Yonhap and skip a superseded version still unread (sources.md §6). Its three daily editorial round-ups, opinion, are skipped too.
- **A count of enemy losses filed as the record's own.** The trial's Ukraine story rested on "Russia has lost 1,674,637 troops in Ukraine since 24 February 2022", from Ukraine's General Staff. The editor judged it self-attested, uncontested, high in specificity and medium in plausibility, so it stood as "not yet corroborated" and could have become established once a second outlet carried the statement. Under rules-6 (product.md §5.2), such a count starts doubtful and is never self-attested.
- **Lower thinking effort, measured in the playground (8 Dec, `pg_0mxf2x8wr572ba0a507`, one Times of Israel article on new Iran sanctions, three columns on prod's ledger).** A ran as shipped (high everywhere but writing); B set the reader's self-check, the story editor's judging and the entity editors to medium; C set reading and filing to medium as well.

  | Column | Reader | Story editors | Entity editors | Total |
  | --- | --- | --- | --- | --- |
  | A, high as shipped | $0.032, 5 turns | $0.048 (1 story) | $0.110 (8) | $0.190 |
  | B, medium on judging and checks | $0.048, 9 turns | $0.057 (2 stories) | $0.075 (8) | $0.179 |
  | C, medium but writing | $0.034, 7 turns | $0.061 (2 stories) | $0.072 (8) | $0.167 |
  - **The entity editors are where effort pays: a third cheaper at medium,** $0.110 against $0.075 and $0.072 for the same eight entities, with profiles of the same length and sourcing.
  - **The reader saves nothing at medium.** DeepSeek's thinking per call fell by about a fifth, but rejected submissions and tools called in the wrong phase ("search_ledger is not for the read phase") added turns. B's reader, still high for reading, was rejected twice on relations and participants, so one read is mostly noise.
  - **Judging at medium thought as much as at high on its first call** (19.4k tokens against 18.7k). B and C each edited a second, related story, so their story-editor totals don't compare one to one; per story they came to $0.028 and $0.030 against A's $0.048.
  - **Quality held.** The three editions share the title, structure, attribution and verbatim quotes. B's analysis ends on a forecast ("makes escalation more likely than a negotiated end"), the only sentence of the three that a reviewer would question.
  - **Validation retries cost as much as effort.** Across the run, 31 of 168 turns were rejected and 3 more called a tool in the wrong phase: a standfirst of three sentences, an analysis of five, a fix joining two standings, relations left without a claim. Each costs a full turn of input.

- **A count of enemy losses told as fact slipped past the write check (first hour live, 8 Dec).** The re-edited Ukraine story said _"On 8 November alone, Russia lost 2,980 troops, the highest daily figure of the war"_ with no one named. The reader had filed Kyiv's counts as self-attested, and the told-as-fact notice skips a party's own word, so it never fired, though the judge had marked the claim a count of enemy losses (⊘ doubtful). The notice now goes by the judgement: a claim judged an enemy loss count is never the counting side's own word, and the editor's claim list names it as one instead of "self-attested".
- **Filing overruled the reader on an entity's identity (first night live, 8 Dec).** Reading an RT piece on Israel's coalition talks, the reader was shown the ledger's US Democratic Party as a candidate for Israel's party The Democrats and filed it as new, reasoning that it was a different thing. Filing then matched the new entity's name to the US party's Wikidata alias "Democrats" and reused it, so the ledger said Yair Golan leads the US party. Code now records the candidates the reader passed over and never reuses one by name or alias (architecture.md §4). Found by reading the reader's reasoning, not its output: a reader turn thought for 150,000 characters over that 174-sentence article.
- **What the models' reasoning shows on the first night (39 sessions, 2.4 million characters of thinking).** Read for hesitation rather than for output, it points at two contradictions in our own instructions:
  - **Entity editors:** the prompt said to drop a backing claim that does not state the tie, while code refuses a relation left with none. They reasoned about the clash 53 times; entity-editor-4 keeps the only backing and marks the relation (architecture.md §6).
  - **Entity editors, again (23:20 scan of 69 sessions):** rule 10 said to tell anything not established as what its asserters say, and only rule 11 said an outlet's own reporting is told plainly. They weighed the two 76 times, and settled on plain each time. entity-editor-5 states the exception in rule 10, as the story editor's rule 13 does (writing.md §3).
  - **Sentence splitter:** the story editor's one-sentence fact "his seat passes to Col. (res.) Nir Hagbi, …" was refused four times as two sentences, and the lead story's edit failed. sentences-2 joins a rank's bracketed status.
  - **Story editors:** the judge phase's first part is sent "with judgements empty" under an instruction to leave out every empty field, and the schema required the list; an omitted list now reads as empty.
  - **Readers** spend most thought on legitimate detail: 100,000 characters an article, mostly placing each sentence as an occurrence or a claim. Recurring open questions, left for the owner: whether an outlet speaking in its own voice should be an entity, and when an outlet's report of a party's act or admission is self-attested.
- **A reader's entity descriptions slipped one place down its list (8 December, first night live).** One reader-11 read of a White House release gave each of 14 new entities the next one's description: Tim Walz [person] "US political party", ICE [organization] "Minnesota state senator", the Democratic Party "Person described as an illegal alien from Mexico". Its own check passes and the self-check did not notice. Pages showed Wikidata's line for 11 of the 14, so the slip stayed mostly out of sight, but the reader's roster and the entity editor are shown our own line. Code now fails a new entity whose description's head noun names another kind of thing than its type (a person described as a party, a state as a president); across prod's 493 entities it flags only the three true slips left (architecture.md §6).
- **The first graph audit (8 December, 21:00, one hour live): 513 entities, 146 relations.** 172 entities sit in the graph, in 37 groups, the largest of 40. Read relation by relation against the claims that back them:
  - **Ten relations rest on no claim naming both their ends**, and seven of those do not state the tie at all: Tim Walz "holds office in" Minnesota on "Tim Walz said law enforcement should 'enforce state and local laws'", a utility worker "member of" his company on a count of attacks on its crews. The read check failed only a claim naming neither end; it now fails one that leaves out either. The reader's rule 15 already asks a claim to name its subjects, so a claim that says "the government" fails too.
  - **Israel was put at war with the Gaza Strip,** a place. War, alliance and negotiation now take a party at both ends.
  - **Four Russian officials carried the country "SU",** the Soviet Union: Wikidata lists their Soviet citizenship with no end date. Code now passes over a withdrawn ISO code to the next current country; the entity editor's next profile refresh corrects the four.
  - **Still wrong, for the owner:** Yair Golan "leads" the US Democratic Party (the filing fault fixed at 20:57) and Gadi Eisenkot "holds office in" the IDF from 2008 with no end, from a claim about his command in 2008.
  - **Missing ties, not wrong ones:** Hezbollah is in 11 events and no relation; the US State Department in 44 assertions and none. Relations come only from what documents state, so a well-known tie no article spells out stays out of the graph.
- **Reference ties on prod's data (8 December, 22:00).** Prod's stored Wikidata facts give 461 candidate ties between ledger entities; each kind of tie now has the ends it may join (Wikidata files APEC as a "member of" Canada), and a country ties only places, armed groups and an organization nothing else ties, since 189 country ties made every state a hub. Assembled on prod's data, Hezbollah gains its first ties (in Lebanon; headquartered in Beirut until October 2024, drawn as past), RT is owned by Russia from the source list, the State Department gains two former officials, and Donald Trump's membership of the Democratic Party reads "Aug 2001 to Sept 2009", past. Two gaps stay: a claim saying "in 2008" was filed with no time, so its tie cannot read as past, and "Yashar" and "Yashar party" are one party filed twice.
- **A story editor spent its 30 turns on one empty part (8 December, 22:03).** Judging the lead story's 76 claims on DeepSeek V4.1 Flash, the editor sent its third part wrapped in one more object, `{"arguments": {"done": true, "judgements": […]}}`, 16 times running. The judge schema's fields all have defaults, so each read as an empty part, and code answered "Accepted … 66 claims judged so far" with nothing changed, which the model took as a cue to send it again. The session failed at its turn budget after $0.092. Code now opens a lone wrapper object (`arguments`, `args`, `input`, `parameters`, `params`), as text or object, before checking any submission, and refuses a later judge part that adds nothing, naming the claims still owed.
- **Faults that never healed on their own (9 December, 00:15).** At midnight the graph audit still found five Russian officials with the USSR as their country and three entities with lines naming another kind of thing (Tim Walz "US political party"), three hours after the fixes. The entity editor runs only on a material change, and nothing about these had changed: their Wikidata copies were under a month old, and only an edit writes a line. A held item naming a country that no longer exists is now read again, a line naming another kind of thing is a material change, and a profile that keeps such a line is refused.
- **Overnight write refusals (8–9 December, 234 sessions).** The story editor's most frequent refusal was its own link markup: it wrote 152 links inline as "[Aram](en1)" and lost 85 writes to "write plain text and give names to link in links". Code now lifts such a link into the links list. The next most frequent: a name linked twice in a section (14, dropped with a note), two sentences given as one (10), and a word count over its limit, which now says how many words to cut and how long each sentence runs, after the lead story's edit sent the same 78-word summary twice against 77.
- **Entity upkeep starved the readers (9 December, 02:38).** Entity editors had spent $0.57 of the day's $1.26 (45%), against $0.38 for story editors and $0.29 for readers. Every story edit marks the entities it touches, so the busiest (India, the United States, Iran, Saudi Arabia, Donald Trump) were re-profiled after each story about them: 30 entity editors started together at 02:10 and carried the day's spend past the pace, and no reader had started since 00:15 while 18 fetched articles waited. A profile now rests six hours before new claims and relations about it are worth another edit; a changed citation or a wrong line still is at once, and the edit after the rest counts everything since the last revision.
- **A fix that never reached the data (9 December, 02:50).** The five Russian officials still had the USSR as their country at 02:38, though the Wikidata client had passed over withdrawn countries since 21:16 and each was read again at 01:30. The Wikidata gate keeps every item for a month as the client read it, so each "read again" was served the item read at 18:50. Kept items now carry the version of the reading, bumped whenever how an item is read changes.
- **Rival views read as disputed claims (9 December, 03:30).** The owner saw every quote under "Where accounts differ" on the US–Saudi nuclear deal story marked ◐ Disputed: Risch's _"safe, transparent"_, Grossi's _"very satisfactory"_, Menton's and Merkley's doubts. All five were evaluations linked only as competing; the editor had judged each one's contestation material or high from the others' disagreement, against its prompt's own rule for self-attested claims. Across the ledger, 6 of 53 Disputed claims were self-attested views with only competing links, and 14 more were views filed as claims about the world. Of the 39 Disputed claims with no rival linked, a sample of ten were mostly sound: allegations the other side denies. Rules-7 holds it in code (product.md §5.2).
- **The first unpaced morning (9 December, 05:00–10:30).** With the pace off, the pipeline read every relevant article as it arrived: 176 filed and 52 turned away as out of scope between 09:30 and 10:30, no session failed, and Command Code's credit fell from $47 at go-live to $33.72. Our cost estimate runs about 1.5 times Command Code's charge. Since 05:00, in our units:
  | Agent         | Spend                | Per session |
  | ------------- | -------------------- | ----------- |
  | Reader        | $3.03                | $0.039      |
  | Story editor  | $3.29 (105 sessions) | $0.031      |
  | Entity editor | $2.63                | $0.013      |
  - **Rejected attempts are a quarter of the story editor's spend** ($0.83 of $3.29). Two refusals make most of them, and every session recovers: a self-check fix that joins claims of different standing in one sentence (18 sessions, three tries at most, though the check is shown each claim's standing) and a judgement linking claims on two events as one proposition (9 sessions, put right on the first retry). No session with a refusal failed to write its edition.
  - **At about $1.30 an hour of Command Code's charge, the weekly window ($35) fills before the month's credit,** and readers wait for it rather than fail.
- **Pages titled a story from its first edition (9 December, 10:20).** Russia's page listed a story as "test", the placeholder a trial edit wrote before the editor's second edition replaced it. Entity, topic and search views read a story's title and event headlines through a subquery on the edition table, and in a select from one table drizzle writes the outer table's columns without its name: the bare "revision" was the edition's own, so every edition matched and the first one's title showed. Every re-edited story was shown under its first title off its own page. The columns are now written in full, with a test that re-edits a story and reads its title from an entity's page.
- **Disputes from unlinked claims, and a prompt that came a second late (9 December, 13:58–14:30).** 8 of the 14 "Where accounts differ" blocks on prod set side by side claims the judge never linked as rivals, some not disputes at all (Lebanon's president's "no issue with Hezbollah as a party" against "the issue is its weapons"); the Yashar–UTJ header counted 18 points disputed, 13 of them terms of one leaked draft that one side denied. Code now draws a dispute only from linked rivals and counts disagreements, not claims (5 on that story). The 18 re-edits requested to apply editor-14 ran editor-13: each tick handled the owner's request before syncing the deployed prompts, and the sync came one second later. 17 completed; one failed four times on the new check that its old prompt never asked it to satisfy. The tick now syncs prompts first.
- **Name keys with "party" (9 December, 14:15).** "Yashar party" and "Yashar" were two entities because "party" was part of the name key. Making it a filler word changed the keys of 34 entity names and 79 aliases on prod, and brought three pairs together: Yashar (a real duplicate, merged), and two that are not one thing, US Congress with Indian National Congress, and the US Democratic Party with the Democratic Party of Korea. Those two pairs keep their own entities. But filing matches a name the reader files as new by its key, to the oldest entity of its type, so a new "Congress party" from an Indian outlet would have been filed under the US Congress; among several entities a key finds, filing now takes the one carrying the very name filed.
- **An editor with nothing to judge skipped the stories (9 December, 14:30).** Asked under editor-15 to look again at the US–Iran lead, which holds the detained sailors row and the troop-pullout threats, the editor sent `{"done": true}` as its first and only judge part, with no reasoning: no claim's evidence had changed, and the phase's instructions said its first part "with done true, ends the phase". The duplicates and stories step went with it. editor-16 says the one part carries what that step found, and to look at every event against the title's situation first. Under editor-16 the editor read all nine events and the related stories and rightly kept them together: five on the sailors row and four on the war's diplomacy (Araghchi, Trump, Vance), one war between the same parties. The pullout threat was never in this story; it sat in "Tillis condemns Trump's threat to cut Ukraine aid and pull troops". What was wrong was the title, kept from an earlier edition, and under editor-17 the editor kept it again, for the story did hold the threat: one claim of it, filed on the Trump event of the same day's remarks. Merged into the same claim in the shutdown story, it left, and the next edition was titled _"US and Iran duel over Indian sailors in Hormuz"_. A claim filed in the wrong story is beyond the editor, which moves claims only within its own story; the auditor proposes such moves, and reader-15's placement rule should file fewer.
