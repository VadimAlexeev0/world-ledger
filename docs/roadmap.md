# Where it stands, and what is next

World Ledger was built in October 2026 by one person working with coding agents. This file says plainly what works, what has only been trialled, and what is not built.

## What works

- **Capture:** discovery from feeds, sitemaps and listing pages; fetching, text extraction and duplicate handling for 59 sources without a browser ([sources.md](sources.md)).
- **The agents:** the reader, the story editor, the entity editor and the auditor, each a durable session whose every submission code checks ([architecture.md](architecture.md) §5, §6).
- **The ledger:** one writer, an append-only change log, idempotent writes, corrections with undo.
- **The reading app on the web:** home, story, entity and topic pages, the graph explorer, search, marks and evidence on every sentence, peeks and sheets, the method page, phone layouts, light and dark. Open to anyone, with no account.
- **The owner's tools:** the console, corrections on the page, the playground for comparing models and prompts, and the learning loop that turns corrections into tested prompt changes ([operations.md](operations.md)).
- **A local demo** from a clean clone, with no keys ([development.md](development.md) §2).

## What has only been trialled

**The pipeline has never run continuously.** It has read documents only in trials, in batches of 17 to 100, first on local ledgers and then on the hosted one; those trials are where every number in [findings.md](findings.md) comes from. The hosted ledger is what the last of them left: stories from 18 to 21 October 2026, shown as a paused record. Capture is paused too.

Before it runs live, these are open:

- **Cost.** The last trial measured about $0.024 per captured document, editors included, which at the capture volume of the time was about $21 a day ([findings.md](findings.md) §5). Volume follows a few large feeds, and the largest, Reuters, is now off with browser rendering. What a day costs on the 59 remaining sources is unmeasured.
- **Stories that grow.** Most trial stories rested on one or two documents. How the editors' cost and quality hold as a story gathers thirty is unmeasured, and so is whether a populated ledger helps the reader file ([findings.md](findings.md) §7).
- **The reader's measure.** Four models, from the smallest to the largest, scored within noise of each other on the benchmark's two rubrics, and its judge failed to count a third of the errors a hand check found ([findings.md](findings.md) §1, §2). The benchmark needs more rubrics, and checkpoints scored by code, before it can separate models.
- **Symmetry at volume.** The blind auditor agreed with the editor on 106 of 108 sampled labels, with no lean by bloc, but most sampled claims rested on one outlet, where the rules leave little room ([findings.md](findings.md) §5).
- **Email.** Invites, verification mail and the budget alert go through Cloudflare Email Sending. Invite and verification mail did not arrive when last tried, on 21 October, and that has not been revisited.

## What is not built

**Sources**

- Directly readable replacements for what waits on browser rendering: a global wire, a Pakistani source, Turkey's state voice ([sources.md](sources.md) §4).
- A state in the console's Sources tab for "waiting for browser rendering", so it does not read as a failing source.
- Attributing sole-agency copy to the agency as its origin, which would keep the facts of a wire report an outlet carries and still count the wire once. Today such copies are dropped.

**The reading app**

- The map sheet with pan and zoom. Maps are static SVG at every size.
- On phones, the graph's panel sits under the web and cannot be dragged.
- The "stale or offline" state ([design.md](design.md) §8).
- Five routes load 2 to 5 KB more JavaScript on a first visit than the 200 KB budget ([design.md](design.md) §11.3).

**The native app**

- `apps/native` reads the whole record without an account: Today, Graph and Search tabs, and story, entity, topic and method screens. It draws the views from `packages/views` and the tokens from `packages/ui`, so it says what the web says. A tap peeks in a bottom sheet; glance tiles open their block in full.
- Not yet on native: the owner's tools and console, the map's place labels and the series legend in tiles, dragging the graph panel, the "new updates" bar (signed-in readers' pages refresh on the feed's pings instead), and screenshots in the visual QA plans. It has been bundled and type-checked, not yet tried on many devices.

**The read path**

- Views are assembled when read and cached by the ledger's clock ([architecture.md](architecture.md) §7). Stored projections, such as the unused `story_card` table, were planned and not needed at trial size. They will be once home ranks thousands of stories.
- The playground's snapshot copies the whole ledger. Past trial size it should narrow to what a document can touch ([playground.md](playground.md) §3.2).

**Operations**

- The daily digest of flags by email.
- A second deployment as a staging ground. There is one hosted stage, plus `cc`, a stage that builds its own graph on other models from the same captures.

## Contributing

Issues and pull requests are welcome. [development.md](development.md) has the setup and the conventions; a change to how the ledger writes or looks starts with [writing.md](writing.md) or [design.md](design.md).
