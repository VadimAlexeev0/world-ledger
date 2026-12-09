# Sources

What World Ledger reads, how it decides what to read, and what is switched off. The registry is one file, `apps/pipeline/src/ingest/sources.ts`; each schedule tick syncs it into the `source` table, and the console's Sources tab shows every source with its health.

## 1. What a source is

A publisher's feed, with the facts the trust rules need:

| Field | What it is | Why it matters |
| --- | --- | --- |
| `kind` | Outlet, wire, state media, public broadcaster or official (a government's or body's own releases) | Shown to the reader; never a credibility score |
| `originGroup` | Ownership or state affiliation, such as `thomson-reuters` or `uk-bbc` | The unit of independence: outlets sharing an owner or a state count once |
| `bloc` | A coarse geopolitical alignment: `west`, `russia`, `china`, `iran`, `gulf`, `india`, `turkey`, `africa`, `latam`, `asean`, and a few of one | Tells corroboration across blocs from corroboration within one ([product.md](product.md) §5) |
| `country`, `language` | Where it publishes from and in what | A document's "today" is read on its source country's calendar |
| `feeds` | RSS or Atom feeds, or a news sitemap | Where new articles are discovered |
| `fetchMode` | `direct` or `browser` | Whether a plain request returns the article (§4) |

An exile or opposition outlet takes the bloc its editorial line sides with, not its country's.

A source has no reliability rating. A claim's standing comes from who asserts it, how independently, and what they gain, judged per claim.

## 2. The bar

A source is added when it meets all of these, and removed when it stops:

- **Original reporting.** An outlet whose world desk mostly relays wire copy adds a second origin for one agency's story, which would read as corroboration. Feeds are home desks where possible.
- **Full text without a paywall.** A source with about a quarter of its articles behind a paywall is dropped: a teaser is not an article. The fetcher identifies itself as `WorldLedgerBot` and never poses as a search crawler to get past one.
- **A distinct viewpoint.** The claim system is at its best on varied accounts, so breadth across blocs matters more than depth within one. That includes partisan outlets from each side of a conflict and state media, which say what a government's line is.
- **Its robots file allows it.** A site that blocks AI crawlers, or all crawlers, is left out.
- **Officials and state agencies must carry news.** A feed of protocol notices is left out.

**What is in scope** is decided per document by the reader's first turn: geopolitics, conflict and security, domestic politics, law with public consequence, economy and energy with public impact, science, technology and health, disasters and climate. Sport, entertainment, lifestyle, culture, travel, routine local news and opinion are out; a reported analysis stays in.

**A topic in scope does not put a story in scope.** The go-live trial (8 December 2026) admitted two Africanews pieces on their topic, not their news: _Canary Islands migrants share stories of tragedy and hope_, a feature of personal accounts on migration with no new policy, toll or act, and _Ethiopian athlete Frehiwot Gesese found dead, husband suspected of murder_, a private killing with no state, political or policy side. Each cost a full reading and an edited story. A feature told through people's experiences is in scope only when it reports a development: a policy, a toll, an official act. A crime is in scope when it involves the state, a public office, political violence or a public response to it; a private crime is out however well known the victim. A criminal probe or trial in sport (betting, match-fixing, doping) is court news and in scope, though sport is not (owner, 9 December 2026, on a football betting probe in Mersin).

## 3. What capture drops

Capture calls no model, so everything here is free (`apps/pipeline/src/ingest`):

- **Sections that are out of scope,** by URL, at discovery.
- **Old items.** What a source already lists when it is first read is recorded, not captured: the ledger starts when the source does.
- **Translations** of a source's own reports into another language.
- **Agency copy** credited to a wire alone, on the outlets known to carry it (`skipAgencyCopies`). An AFP report run by two outlets in two blocs is one voice, not cross-bloc support.
- **Premium teasers,** where an outlet marks them.
- **Digests and flashes** that restate stories already carried.
- **Republications** by the same outlet: a re-slugged URL or a section copy, found by comparing shingled text over three days (`near-duplicate.ts`). Copies across outlets are kept; the trust rules already count one speaker once.
- **Bodies too short to be an article,** recorded as a scrape failure and never read.
- **Earlier versions of a re-issued story** that no reader has taken up yet (§6).

Text extraction removes what is not the article: captions, related links, consent overlays, newsletter forms, and per-site furniture listed in `sourceTrims`.

## 4. Browser rendering, and what is off

Some sites answer a plain request with a bot wall or an empty shell, and only a rendered browser reads them. Those sources are marked `fetchMode: "browser"`, or their listing page is marked `render`, and are read through Cloudflare Browser Run, which bills for browser time.

**Browser rendering is off by default** (`BROWSER_RENDERING=off`). While it is off, those sources stay in the registry and are not read; nothing about them is deleted. Setting `BROWSER_RENDERING=on` and deploying brings them back.

The registry holds 84 sources. Six were switched off for quality (`active: false`, each with its reason beside it). Of the 78 that remain, **59 are read with browser rendering off** and 19 wait for it:

| Kind | Waiting for browser rendering |
| --- | --- |
| Wire | Reuters |
| Outlets | Politico, The Times of Israel, Israel Hayom, The Japan Times, South China Morning Post, Dawn, +972 Magazine, The New Humanitarian, The Wire |
| State media | Anadolu Agency, Saudi Press Agency |
| Officials | U.S. Department of War, EU External Action Service, NATO, China's Ministry of National Defense, and the foreign ministries of Japan, India and Iran |

**What that costs in coverage.** By bloc, with rendering off:

| Bloc                           | Read   | Waiting |
| ------------------------------ | ------ | ------- |
| West                           | 29     | 11      |
| Africa                         | 6      | 0       |
| Russia                         | 4      | 0       |
| China                          | 3      | 2       |
| Iran                           | 3      | 1       |
| Gulf                           | 3      | 1       |
| Latin America                  | 3      | 0       |
| India                          | 2      | 2       |
| South-east Asia                | 2      | 0       |
| Turkey                         | 1      | 1       |
| Pakistan                       | 0      | 1       |
| North Korea, Palestine, the UN | 1 each | 0       |

The gaps to know about: no global wire, no Pakistani source at all, and Turkey's state voice is missing. [roadmap.md](roadmap.md) lists finding directly readable replacements.

## 5. Adding a source

1. **Vet it against §2.** Fetch its feed and a few articles the way the pipeline will: from a Worker, with the pipeline's user agent. Sites treat data-centre requests differently from a desktop's.
2. **Add it to `sources`** with its origin group and bloc. If another source shares its owner or state, give it the same origin group.
3. **Prefer `direct`.** Mark a source `browser` only when a direct fetch never returns a body; one that fails sometimes costs almost nothing as it is.
4. **Check the extracted text,** not the page: run `extractArticle` on a few bodies and look for lines repeated across articles. Add a `sourceTrims` entry for what the general rules leave.
5. **Look again a few hours after it goes live.** The Sources tab shows each source's captures and failures, and `body_chars` in the `document` table shows whether bodies are articles or teasers. A metered paywall passes a probe and fails in volume.

## 6. Versions of one story

Yonhap re-issues a story as it develops: "(LEAD)", then "(2nd LD)", each at its own address, each carrying the last one's text and more. On 8 December 2026, 13 of its 64 captures were re-issues, arriving 24 minutes to 10 hours after the first version (two hours at the median). Reading every version files the same claims several times, so for a source whose addresses name the version (`versions` in `sourceTrims`):

- **Readers wait two hours** after capture, so the later version is usually the one read. The owner's Read now does not wait.
- **A later version skips the earlier ones still unread,** recorded with the reason and never read.
- **A later version is still read when an earlier one already was:** it carries the update, and the reader files only what is new.
