# How World Ledger looks and behaves

The design system for every reading surface, on web and native: what it looks like, how it behaves, how it is built, and how it is checked. [writing.md](writing.md) governs the words; this file governs everything around them. [product.md](product.md) §3 says what each screen is for, and [architecture.md](architecture.md) §7 how a page reaches the reader.

Each rule carries its reason. Where the owner set a rule, the quote is given, because the quote is the test: a new element passes when it would not draw the same remark. "The owner" is the person who runs a World Ledger deployment and has the last word on how it reads; the quotes here are from the first one, with the day each was said in October 2026.

File paths name where each part lives, under `apps/web/src/reading` unless they say otherwise. Sections 13 to 15 cover the owner's console, which is a dashboard in a register of its own.

---

## 1. Principles

1. **Content first; the chrome recedes.** "Present it like an Apple product, with the care of a well-paid design studio" (owner, 20 Oct). Type and space carry the hierarchy, not boxes, rules or badges.
2. **Detail on intent.** "Looks too busy." Nothing is shown twice at the same level, and each level shows only what its decision needs:
   - a **card** shows the headline, a picture and one line;
   - a **page** shows the story;
   - a **peek** shows the sources behind a sentence or the gist of a name;
   - a **sheet** shows everything a tile summarises.
3. **Colour means something, or it is not used.** "Colours all around the page in different spots." Ink and greys do the work. Blue marks links and the current position. Orange and red mark disputed and doubtful, and nothing else.
4. **One system, no one-offs.** "Not aligned." Every surface is assembled from the shared parts in §6, so edges line up across the product. A new need gets a new shared part, never a local exception.
5. **Static and instant; motion answers the hand.** "Everything static and readable instantly … tasteful micro-animations." Nothing animates on its own. Hover, press, focus and opening get a short, quiet response.
6. **Graphic first, never graphic only.** Every visual has its rows: a chart has a table, a map a list, a network its relations, all in the tile's sheet.
7. **Fidelity is two interactions away.** Any statement leads to its claims, its parties and the source's own words within two interactions (§3).
8. **Every element is clearly pressable or clearly not** (§4.1).
9. **Same experience everywhere.** Web and native are at parity. Light and dark are both designed, not inverted. Desktop and phone are both designed, not squeezed.

## 2. Foundations

Token values live in `packages/ui/src/tokens` as TypeScript, so web and native read one source. `tokens.css` is generated from them (`pnpm --filter @world-ledger/ui tokens`), and a test fails while the two disagree or while any text colour falls under 4.5:1 on any surface. Component styles live in `reader.css`, scoped to `.reader`. Components use tokens and the type utilities; never raw colours, sizes or ad-hoc values, except the documented constants in §6.

### 2.1 Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#ffffff` | `#000000` | Page |
| `tile` | `#f5f5f7` | `#161618` | Tiles, quiet buttons, inset panels |
| `tile-hover` | `#f0f0f3` | `#1c1c1f` | Tile under the pointer |
| `inset` | `#e8e8ed` | `#232326` | Avatar fallback, segmented-control track |
| `ink` | `#1d1d1f` | `#f5f5f7` | Primary text, established glyph |
| `ink-2` | `#5c5c61` | `#a1a1a6` | Secondary text: standfirst, labels, captions |
| `ink-3` | `#6c6c71` | `#86868b` | Meta: dates, outlets, footers |
| `hair` / `hair-2` | 8% / 14% black | 10% / 18% white | Hairlines, link underlines, quote rules |
| `accent` | `#0066cc` | `#2997ff` | Action links, links on hover, topics, current position, focus ring |
| `st-disputed` / `-text` | `#f56300` / `#b64400` | `#ff9f0a` / `#ffb340` | Disputed glyph / word |
| `st-doubtful` / `-text` | `#e30000` / `#d70015` | `#ff453a` | Doubtful glyph / word |
| `st-uncorroborated` | `#8e8e93` | `#98989d` | Hollow glyph |
| `land`, `land-marked`, `border` | `#e3e3e8`, `#d2d6e0`, white | `#2a2a2e`, `#3a3f4b`, tile | Maps |
| `series-a`, `series-b`, `series-c` | `#2a78d6`, `#1baf7a`, `ink-3` | `#3987e5`, `#199e70`, `ink-3` | Chart series (§7.1) |

Rules:

- **Every text colour reaches 4.5:1 on every surface it sits on, including hovered tiles.** Checked on 20 Oct: the light greys were re-stepped from `#6e6e73` and `#86868b` because `#86868b` gave 3.3:1 on tiles. Re-check any new token with the contrast script in §10.
- **Accent is never a fill.** It appears only as text or an outline: an action link ("Open in graph", "Show earlier"), a link under the pointer, a topic label, the newest step on a timeline, the focus ring.
- **Standing colour sits on the glyph.** It reaches a word only for disputed and doubtful.
- **No colour for emphasis.** Emphasis comes from weight, size or position.
- **Dark is designed, not inverted.** Each dark value is chosen for the black page and checked separately.

### 2.2 Type

One family, Inter, with optical sizing (`opsz` 14–32), loaded with weights 400–700. Large sizes tighten their tracking, as optical sizing expects.

| Utility | Size / line | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| `rd-display` | 52 / 1.06 | 700 | −0.034em | Page titles: story, entity, topic, search, method |
| `rd-title-1` | 36 / 1.1 | 700 | −0.03em | Today; account and not-found titles (28 on phones) |
| `rd-sheet-title` | 28 / 1.12 | 700 | −0.028em | Sheet titles; the lead story on Today (22 on phones) |
| `rd-title-2` | 24 / 1.22 | 650 | −0.022em | Section titles; large quotes |
| `rd-title-3` | 20 / 1.3 | 600 | −0.016em | Event headlines, part labels, dispute questions |
| `rd-headline` | 17 / 1.35 | 600 | −0.012em | Story cards on Today, row titles, peek titles, timeline steps |
| `rd-lede` | 21 / 1.48 | 400 | −0.014em | Standfirst |
| `rd-body` | 17 / 1.6 | 400 | −0.008em | Prose, statements, claims in sheets |
| `rd-callout` | 15 / 1.47 | 400 | −0.006em | Claims in lists, quotes, card ledes |
| `rd-footnote` | 13 / 1.38 | 400 | −0.003em | Meta lines, captions, footers |
| `rd-label` | 13 / 1.25 | 600 | −0.003em | Tile titles, eyebrows of weight, party names |
| `rd-figure` | set per use | 700 | −0.035em | Headline numbers, tabular |

Rules:

- **Sentence case everywhere.** No all-caps labels; small caps read as shouting at a glance.
- **Numbers in data are tabular** (`rd-num`, `rd-figure`), so columns of figures align.
- **At most two weights in one element.**
- **Headlines balance** (`text-balance`) and **paragraphs avoid widows** (`text-pretty`).
- **Clamped text** ends in an ellipsis and has the full text one interaction away, in a peek or sheet.
- **Quotes keep the source's text exactly.** Our curly marks wrap them, with "…" when they start mid-sentence (`quoted()`), and `dir="auto"` for right-to-left originals.

### 2.3 Space

The base unit is 4px. Every spacing is a multiple of it.

| Where                                | Value                            |
| ------------------------------------ | -------------------------------- |
| Page gutter                          | 24px; content max 70rem (1120px) |
| Header → glance grid; grid → reading | 56px; 80px                       |
| Between reading parts                | 56px each side of a hairline     |
| Tile padding                         | 20px                             |
| Tile grid gap                        | 16px                             |
| Sheet padding                        | 48px sides, 40px top             |
| Peek padding                         | 20px                             |
| Row padding                          | 20px in sheets, 12px in peeks    |

### 2.4 Shape

| Element                      | Radius |
| ---------------------------- | ------ |
| Tile                         | 22px   |
| Sheet                        | 28px   |
| Peek                         | 18px   |
| Search palette               | 20px   |
| Pill buttons, chips, avatars | full   |

- **Concentric corners.** An element inset in a rounded container takes the container's radius minus the inset. The press mark is the model: a 22px tile, an 8px inset, a 14px-radius button.
- **No borders on tiles.** Surfaces are separated by tone. Hairlines (0.5–1px, `hair`) divide rows, never box them.

### 2.5 Elevation

The page is flat. Only layers that float over it have depth: peeks, sheets, the palette, and the glass navigation bar. They share one shadow token, `--rd-shadow`: a 0.5px ring, a close soft shadow and a wide soft shadow. Nothing else casts a shadow.

### 2.6 Motion

| Interaction | Duration | Easing | What moves |
| --- | --- | --- | --- |
| Hover colour | 150ms | ease | Colour only |
| Press | 160ms | ease-out curve | Scale to 0.985–0.99 |
| Press mark on hover | 220 / 260ms | ease-out curve | Icon colour; scale 1.06; "+" turns 90°, "→" moves 1.5px |
| Peek in | 150ms | ease-out curve | Opacity, scale from 0.97, from its trigger's side |
| Sheet in | 200 / 240ms | ease-out curve | Opacity, rises 12px; on a phone, rises from the foot of the screen |
| Graph focus | 150ms | ease | Opacity of the unfocused parts |

The ease-out curve is `cubic-bezier(0.23, 1, 0.32, 1)` (`--rd-ease`).

Rules:

- **Nothing animates on load or on its own.** No fade-ins, shimmer, count-ups or auto-advancing carousels.
- **Keyboard-opened UI appears at once.** The search palette has no animation.
- **A warm peek** (one opened within 500ms of another) **appears at once**, so scanning names isn't slowed.
- **Animate only transform, opacity and colour.**
- **`prefers-reduced-motion` turns transforms and transitions off.**

### 2.7 Icons and imagery

- **Icons:** Lucide, stroke 2–2.25, at 14, 16 or 18px. An icon either carries meaning or is left out. In meta lines, icons sit inline with the text and take its colour.
- **Images:**
  - entity images come from Wikidata and Commons only: portraits, flags, logos and emblems;
  - outlets' photos are never used;
  - avatars are circles with a 0.5px ring; with no image, two initials on `inset`;
  - images load lazily at the size drawn.

## 3. The verification language

What the reader sees about how sure a statement is: the product's core promise, so it's held to one vocabulary.

**Standings and glyphs** (`marks.tsx`). Shapes work without colour:

| Standing | Glyph | Meaning |
| --- | --- | --- |
| Established | ● solid | Independent sources in more than one bloc agree, or a party admits something against its interest |
| Within one bloc | ◉ ringed | Independent sources agree, all in one bloc (rules-5, owner 20 Oct) |
| Disputed | ◐ half | Credible accounts conflict |
| Not yet corroborated | ○ hollow | One origin so far |
| Doubtful | ⊘ struck | Evidence weighs against it |
| Not yet judged | ◌ dotted | The editor hasn't judged it yet; it takes its standing when the story is next edited |

"Not yet judged" is not a standing: it shows where a claim has no label yet, between filing and the editor's turn, or while the daily cap holds editing back (owner, 21 Oct). Before it, an unjudged claim showed "not yet corroborated", a verdict no one had made, and a wrong one for a claim several outlets already back. Where a sentence rests on several claims, an unjudged one ranks just after doubtful: a disputed or doubtful claim still sets the mark, and otherwise the sentence is not yet judged.

**How loud, by place:**

| Place | Shows |
| --- | --- |
| Prose (standfirst, statements, profile) | Within-one-bloc, disputed, uncorroborated, doubtful and not-yet-judged sentences end with their glyph. An established sentence shows a quiet dot only while pointed at. |
| Glance (tiles, timelines, cards, feed) | Only disputed and doubtful. Most fresh news is not yet corroborated or not yet judged, so flagging it would flag everything. |
| Detail rows (peeks, sheets) | The glyph always. The word for disputed and doubtful, or where nothing else follows the glyph (`MetaLine`). |
| Peek title for a sentence | The word, always: it's what the peek is about. |
| Sheets with glyphs | A key to the glyphs at the foot (`StandingKey`), the dotted one included when the sheet shows it. |

**Coverage in words, not charts:** "10 outlets in 6 regions" and "2 points disputed". The disputed count is the only coloured meta. It counts disagreements, not claims: the disputed claims on one event are one point, and claims linked as rivals join theirs. Counting claims read "18 points disputed" on a story whose 13 were the terms of one leaked draft its parties denied (9 Dec).

**The self-check is visible.** A revised sentence's peek shows "Revised on review", with the reason and the earlier wording struck through. The story's "How this was checked" part lists every revision.

**Corrections are visible** (history stays visible: [product.md](product.md) §2). A correction is a change after publication, by the auditor or the owner, and reads apart from the editor's own review:

- A corrected sentence's peek shows "Corrected" with the date, the reason and the earlier wording struck through, and "How this was checked" lists corrections first, under "Corrected since".
- The feed gives a correction its own line in the story's moment, labelled "Correction" in ink: colour is kept for disputed and doubtful.
- What reaches the feed: a corrected sentence (its reason, as readers see it beside the sentence); an event withdrawn, hidden or deleted ("Withdrawn: " and its headline); duplicate events or stories combined ("Duplicate combined: " and the headline kept; "A duplicate story was combined into this one"), worded to fit the feed's 80 characters. A claim hidden, merged or moved does not: the story's next edition shows its effect.
- An undone correction never stood: its feed line goes with it.

**Never:**

- standing colour as a background or fill;
- percentages or scores of "confidence";
- verdict words in prose (see [writing.md](writing.md) §2);
- an exception mark without its sources one interaction away.

## 4. Interaction

### 4.1 What is pressable, and how it shows

A reader should never wonder whether something does anything.

| Element | At rest | Pointer over | Press | Does |
| --- | --- | --- | --- | --- |
| Tile that opens a sheet | Press mark "+" in the bottom-right corner | Tile tone deepens; mark darkens, lifts, "+" turns | Tile scales to 0.99 | Opens its sheet |
| Card or cover that goes to a page | Press mark "→" on the cover | Headline underlines; mark darkens; "→" leans | — | Goes to the story |
| Name in prose | Faint underline (`hair`) | Underline in full ink; peek after 320ms | — | Goes to its page |
| Sentence mark | Glyph for exceptions; hidden otherwise | Sentence gets a grey wash; peek | — | Keeps the peek open for reading |
| Row or headline link | Plain ink | Underline | — | Goes or opens |
| Action link ("Open in graph", "Show earlier") | Accent text | Underline | — | Goes, expands or loads more |
| Quiet link ("Source", "Original") | `ink-3` | Accent | — | Leaves the site / toggles |
| Pill button | `tile` fill | `tile-hover` | Scales to 0.985 | Its label |
| Chip toggle, segmented control | Off: plain text; on: raised `bg` with ring | — | — | Filters |
| Navigation link | `ink-2` | `ink` | — | Goes; current page in `ink` |

**The press mark** (`Notch` in `tiles/frame.tsx`):

- a 28px circle inset 8px, concentric with the tile corner;
- `bg` fill, a 0.5px ring and an `ink-3` icon;
- "+" means opens here; "→" means goes elsewhere;
- it is a picture of the action, and the whole tile is the hit target;
- tile footers leave room for it.

Rules:

- **The whole surface is the target.** Links and peeks inside it stay pressable above it (`TileFrame`).
- **One primary action per surface.**
- **The pointer cursor** appears only on real actions.
- **Hit targets** are at least 40px on touch and 24px on desktop, with spacing.
- **Focus is always visible:** a 2px accent ring offset by 2px (`rd-focus`). A focused tile shows its press mark as if hovered.

### 4.2 Peek

A peek is a preview in place (`peek/peek.tsx`; anatomy by kind in `peek/content.tsx` and `peek/record-peeks.tsx`). Its record loads from the server when the pointer reaches the trigger, so it is usually there when the card opens.

- **Opens** on pointer rest (320ms), on keyboard focus, or at once when warm (within 500ms of another). Closes 140ms after the pointer leaves both trigger and card.
- **Placement:**
  - 360px wide, aligned so its text lines up with the trigger;
  - below the trigger by preference, else above, on whichever side has room;
  - a card taller than its side fades out at its foot rather than covering the trigger; it never scrolls, since the keyboard, which stays on the trigger, could not scroll it, and the full record is one click away;
  - scrolling the page closes it.
- **Anatomy:**
  - eyebrow (kind or context);
  - title;
  - one line of context;
  - rows between hairlines (at most three claims, then "N more");
  - footer: coverage or the self-check.
- **Contents by kind:**

  | Kind | Shows |
  | --- | --- |
  | Sentence | Standing, the claims behind it, who asserts each, outlets, the self-check |
  | Name | Face, type, Wikidata line, three relations, how many stories |
  | Story | Topic, title, first line, latest development, coverage |
  | Event | Date and place, headline, story, key claims, coverage |
  | Claim | The claim, its meta, one source quote, coverage |
  | Relation (to build) | The two parties, type and dates, backing and disputing claims |

- **Touch** (`peek/sheet.tsx`, `peek/trigger.ts`):
  - a tap opens the peek as a bottom sheet (a modal dialog with a grabber), with an "Open" button named for where it goes and a Close button; a sentence's sheet has only Close;
  - a second tap on the same name goes to its page; a tap anywhere else outside, a swipe down on the grabber or Escape closes it;
  - a link inside the sheet peeks in its place;
  - a long press fires no click, so it keeps text selection;
  - the last press decides: focus that follows a tap, or returns to the name when its sheet closes, opens no card, while focus from the keyboard does.

### 4.3 Sheet

A sheet is a block in full (`sheets/sheet.tsx`, with one module per block kind in `sheets/`).

- **Behaviour:**
  - a native modal `<dialog>`, so focus is trapped and Escape works;
  - up to 56rem wide and 88% of the viewport tall, scrolling inside;
  - closes with ×, Escape or a backdrop click;
  - addressable (`?open=<block>`) on story, entity and topic pages, so it survives reload and can be shared.
- **Anatomy:**
  - eyebrow: the story's title;
  - title: the block's caption;
  - note: measure or count;
  - the visual at full size, if any;
  - rows on the two-column grid;
  - the glyph key.
- **On a phone** it is a full-height card resting on the foot of the screen, with a grabber (`grabber.tsx`); a swipe down on the grabber closes it.

### 4.4 Other interactions

- **Search palette** (`shell/palette.tsx`):
  - ⌘K or the search pill opens it at once;
  - one field, results with kind icons, arrow keys and Enter;
  - results come from the server's full-text index, five per kind, then a last row to all results;
  - empty state: the day's top stories; no results: one plain sentence;
  - on a phone each result's subtitle goes under its title.
- **Back link** (`BackLink`): one step back along the session trail, named for where it leads. It replaces a breadcrumb.
- **Keyboard:**
  - Tab follows reading order;
  - Escape closes the topmost layer;
  - ⌘K opens search;
  - Enter on a focused tile opens it.
- **Live updates** (`new-updates.tsx`, `data/fresh.ts`):
  - a ping from the ledger names the stories a write touched; it marks every view stale but redraws none, so nothing reflows under the reader, and the next page visited loads fresh;
  - home, a topic, or a story the ping names, asks how many updates the feed would show have landed since it was drawn, and offers them in a pill below the bar, "3 new updates", that takes no room and is announced politely;
  - pressing it redraws the page and goes to its top;
  - the feed's "Show earlier" goes on past the first three days, a page at a time from the server, joining a moment the page boundary cut.

## 5. Layout

### 5.1 Grids

| Grid | Desktop (≥1120px) | Tablet (720–1119px) | Phone (<720px) |
| --- | --- | --- | --- |
| Content | 70rem max, 24px gutters | Fluid, 24px | Fluid, 16px |
| Glance tiles | 4 columns, 15rem rows, 16px gap | 4 columns, 13rem rows | 2 columns, rows as tall as a column is wide |
| Reading parts | Label column + 42.5rem content (1 : 2.6), label sticky | Same | Label above content |
| Home | Lead text (3 of 5 parts) beside its cover (2 parts, 22rem tall); four cards, 2 across, each with a 10rem cover; six more stories in 2 columns, six more at a time; latest (2 parts) beside coming up (1 part) | The same, the lead's cover 18rem; coming up below latest | One column; the lead's cover 14rem, drawn as a card's cover (a tall timeline cut mid-line there and hid its newest step, 9 Dec), cards' 10rem |

Tiles come from blocks in `packages/views/src/tiles.ts`; the packer (`packages/views/src/pack.ts`) takes the column count, so the same tiles pack for 4 or 2 columns with no holes.

### 5.2 Screens

The full scope; status is tracked in the plan's §3.13.

- **Today (home):**
  - only stories an editor has written up (owner, 21 Oct): a story without an edition has only its filed title and unjudged claims, so it waits off home, reachable by link, search and entity pages, until its first edition, usually minutes later;
  - date header, and under it the ledger's own work in the last day in one footnote line ("In the last day the ledger read 212 articles from 24 outlets in 11 regions and filed 1,204 claims, 37 of them disputed.") with a link to how it checks them: what sets home apart from a feed is how widely the ledger reads and what it finds in dispute (8 Dec). A paused ledger shows its paused note instead (§8); a quiet day shows neither;
  - then the lead story (text beside its cover), four story cards, and "More stories" as a two-column list of the next six by weight; "Show more" adds six at a time, so home stays a front page, not an index (owner, 21 Oct, on 23 headlines in one list: "not good reader ux");
  - quiet (owner, 21 Oct: "home page features stories aren't overpowering"): home is read, not looked at. Headlines carry it and the pictures support them, so no picture is taller than the lead's text beside it needs, and a card's headline is set like a row title (`rd-headline`), not a heading. Each step down the page is quieter than the one before: lead, cards, list;
  - "Where accounts differ" after the top stories: up to four disputes, one per story by weight, each drawn as its dispute tile without its caption, which only repeated the section's title or the question (the question, each side in its own words and its standing), with its story's title beneath. Setting rival accounts side by side is what the ledger adds, and home showed it only as "1 point disputed" in a card's meta line (8 Dec). A story's own page draws the same tile;
  - "Latest" (moments grouped by story) beside "Coming up" (a calendar list, at most two items a story, so one story's schedule never fills it: in the fourth dry run three of nine were Abuja's traffic lights; the next four weeks, eight items at most, since on 8 Dec it ran past January 2027 and the list outgrew the feed beside it).
- **Story:**
  - back link; topic and status; title; standfirst with marks; a meta line (updated, coverage, disputed, open in graph);
  - the glance grid;
  - reading parts: what we know, event by event (newest first, earlier ones folded), analysis (folded, labelled as interpretation), how this was checked, connected stories.
- **Entity:**
  - face, name, Wikidata line, type, Wikidata and graph links;
  - tiles: relations network, in the news, track record, timeline;
  - parts: profile, relations grouped by what ties them and read from the entity's side ("Allied with: North Korea, China", "Holds office in Russia: Vladimir Putin"), each row the other party's face and name, which recentres, over when the tie held and what backs it, which opens its claims; appearances. As sentences, every row of Russia's page ended "…Russia" (9 Dec).
- **Topic:**
  - title, arc summary and status (developing while any story is; else settled);
  - tiles: the arc (the topic's stories on one time axis, drawn from two stories up), topic figures over time (merged by measure and party, at most three series a chart), key actors' network (only when at least two ties the topic's reporting states join them; a tie from reference data, "the Israel Defense Forces in Israel", tells a reader of the topic nothing: 8 Dec), who's reporting;
  - parts: stories (cards, developing first, settled ones folded), recent moments.
- **Graph:**
  - full-bleed web; a glass side panel with the centre's face and line;
  - reach (1–3 steps; it opens at 2, and at 1 on phones, where a dense web's names overlap: owner, 21 Oct, until names avoid each other, after launch) and standing filters;
  - relations as sentences, each a way to recentre;
  - a relation-type filter (chips with counts) and a time scrubber (the relations in force on one date; undated ones stay);
  - focusing a relation without leaving the page: its line lights, the rest steps back with every name still readable, and the panel shows its backing claims;
  - each relation's name on the web peeks its claims.
- **Search results** (`/search?q=`): stories, people and places, events and claims in groups, the best 25 of each with its total, in the same rows as sheets. The address follows the field as you type.
- **Method** (`/method`): how verification works: the five standings, each with the ledger's count and a recent claim to peek or ask "why this label" of, then claims not yet judged, with their count; what the editor judges; the rules in their order; blocs, with the sources each has; and what a track record means. Reached from "How this was checked" and from every "why this label" sheet.
- **Why this label** (a sheet, from any claim): a claim's standing is a button wherever its meta line shows (peeks, sheets, the graph panel). The sheet gives the standing and what it means, the claim, the rule that gave it (written for the label and what the editor found, `packages/views/src/why.ts`), the editor's own words, each judged dimension in plain words, who gains, and when it was judged with the standings it had before. An unjudged claim says so. One sheet at a time, held outside the peek, so it outlives the peek that opened it.
- **Owner console** (`/console`, the owner only): a dashboard, not a page to read (§13). A story's "⋯" also has "Edit again", which runs its editor now. Whatever spends (an audit, the switch, Read now, Edit again) or cannot be undone (an approved merge or move) asks once more and says so.
- **Sign-in:** one centred column, using the same type and pill buttons: the wordmark, a title and a line beneath it when the screen needs one, filled fields with their labels above and what is wrong below, one ink pill for the action, and links to the other account screens (`components/auth-frame.tsx`; QA plan `plans/account.json`, shot signed out).
- **Not found and error:** a one-line explanation and a way back.
- **Who reads:** anyone, with no account (owner, 8 Dec). Every reading screen above opens for a visitor as it does for a signed-in reader; only the console asks for sign-in, and only the owner is shown record menus and hidden pages. A visitor holds no live connection, so no "new updates" pill: their next page loads fresh.
- **The foot:** one quiet line under every reading screen but the graph, which fills the window, in `footnote` and `ink-3` above a hairline: "How verification works", "Source" (the repository), and at the far end "Sign in" or, signed in, "Sign out". Signing out stays on the page and draws it again as anyone sees it (`reading/shell/shell.tsx`; QA plan `plans/public.json`, shot signed out).

## 6. Components

The shared parts. Build new screens from these; extend these instead of writing lookalikes.

| Part | File | Spec |
| --- | --- | --- |
| `ReaderShell`, nav bar | `shell/shell.tsx` | 48px glass bar with hairline; wordmark, Today, Graph, search pill, theme |
| `TileFrame`, `TileBody`, `TileTitle`, `Notch` | `tiles/frame.tsx` | Tile surface, padded column with title and footer, press mark |
| `GlanceGrid`, `StillTile`, `TileContentView` | `tiles/tile.tsx` | Packs and draws tiles; a tile as a still card cover |
| Tile kinds | `tiles/*.tsx` | One renderer per kind, a layout per size (below) |
| `Rows`, `Row` | `detail.tsx` | Hairline-divided rows on a lead + content grid |
| `Eyebrow`, `MetaLine`, `ClaimMeta`, `StandingMark`, `QuoteLine`, `StandingKey` | `detail.tsx` | The detail vocabulary |
| `Prose`, `Statements`, `SentenceMark` | `prose.tsx` | Sentences with links and marks |
| `PeekProvider`, `usePeekTrigger` | `peek/peek.tsx`, `peek/trigger.ts` | Peek behaviour: a card from a mouse or the keyboard, a sheet from a tap |
| `PeekSheet`, `Grabber` | `peek/sheet.tsx`, `grabber.tsx` | The bottom sheet a tap opens; the bar a phone sheet is pulled away by |
| `RefLink`, `linkProps`, `openLabel` | `peek/ref-link.tsx`, `peek/links.ts` | A link that peeks; where each kind of record lives |
| `PeekContent` | `peek/content.tsx`, `peek/record-peeks.tsx`, `peek/parts.tsx` | Peek anatomy by kind |
| `BlockSheet` | `sheets/sheet.tsx`, `sheets/<kind>.tsx` | Sheet behaviour; detail by block, one module per kind |
| `LeadStory`, `StoryCardView`, `MoreStories` | `home/cards.tsx` | Home cards |
| `Feed`, `ComingUp` | `home/feed.tsx` | Moments and the calendar list (home and topic) |
| `Fold`, `Part` | `fold.tsx` | A labelled reading part; folded content |
| `ViewState`, `Loading`, `ErrorState`, `NotFoundState`, `EmptyLine` | `states.tsx` | Loading, empty, error and not-found for every view |
| `useHomeView` and the other view hooks | `data/views.ts` | One TanStack Query hook per oRPC view procedure |
| Graph controls and panel | `pages/graph-filters.tsx`, `pages/graph-panel.tsx` | Reach, standing, relation type, time; the centre and its relations |
| `EventEntry`, `ClaimLine` | `events.tsx` | Event sections |
| `Network`, `PlacesMap`, `SeriesChart` | `tiles/network.tsx`, `tiles/map.tsx`, `tiles/series.tsx` | Visuals used by tiles, sheets and pages |
| `Avatar` | `avatar.tsx` | Face or initials |
| `BackLink`, `Palette` | `shell/shell.tsx`, `shell/palette.tsx` | Navigation |

**Tile kinds by size.** Each size has a designed layout, not a scaled one.

| Kind | S | M | L | W / XL |
| --- | --- | --- | --- | --- |
| Figure | Number, label, who gives it (two lines where there is room: "Per General …" hid who; one on a phone, where the label says whose count); a figure fitted to the tile's width on one line ("500k–600k" broke over two lines) | Number beside label and the claim | — | — |
| Figures over time | — | Chart with legend | Chart, axis, measure | Chart, wide |
| Timeline | — | Three steps, a line each; two of up to two lines (card covers only) | Six steps, vertical; fewer than four read from the top; fewer than three steps draw no tile | Five steps on a rail |
| What's next | Next date large, its label | Up to three dates | Up to six | — |
| Dispute | — | Question; two accounts side by side | Accounts stacked | Up to three accounts |
| Quote | — | Quote, speaker, outlet | Quote large | Quote large, one line of meta |
| Map | — | Map, three labels | Map, all labels that fit | — |
| Network | — | — | Faces and lines | Faces and lines, wide; four faces or fewer take one wide row, not two, on a phone too |
| Coverage | Count and regions; three outlets or fewer, their names and regions | Region bars; one outlet a region, its name; one outlet in all, a sentence | Region bars with outlets; the same exceptions | — |
| Arc (topic) | — | — | — | Stories as bars on one time axis, three (W) or seven (XL) |
| In the news (entity) | — | Three stories, each with role and time | Up to six | Three, wide |
| Track record (entity) | — | Count, standing bar and the standings spelled out | — | The same, with what the count means |

**The record draws what the editor did not.** A timeline needs three steps to be a picture: on 9 December, the first night live, 53 of 55 stories opened on one, most of two dates, while not one drew a map and seven drew their parties. Fewer steps are told in the page's events. Code then adds, ahead of who is reporting, what the record supports and the editor's blocks lack: a map of where it happened ("Where it happened"), for two or more places, or for one in a conflict or disaster, where the place is the news; and the web of the story's parties ("Who is involved"), when two or more ties join three or more of them (two parties are a sentence), including reference ties of who is whose but never of where a party sits. A map marks places only: a dot in a country's middle says nothing its name does not. A card keeps the editor's own picture; a derived one takes the card only where the editor chose none, and before any text.

A timeline tells what has happened. Where the story also has a "Coming up", an event still to come is left to that block, so one date is not shown twice (8 Dec: the Eisenkot story listed the 14 December confidence vote in both).

Card covers use quieter variants. A dispute shows its question large with the sides as chips; a timeline shows three one-line steps, and on a card's 10rem cover two steps of up to two lines (9 Dec: three cut to a line told "US announces new phase of Ira…", less than the headline beneath); a figure shows its number and what it counts, centred, without the claim the card's own text gives. A cover shows the story's own news, so a figure stands for a story only when its standfirst states it (8 Dec: "47 votes for Eisenkot's government" and a plan's "~75 armed American personnel" led home cards for stories about neither); otherwise the next kind serves. A timeline stands for a story only with two events or more: one is a line the card's headline already gives (8 Dec, a topic page's card for the Artas raid).

**Owner controls** sit on the reading pages themselves, for the owner alone:

- a "⋯" menu on a story's title, an event's headline and an entity's name, offering hide, delete (asked twice) and, on a story, "audit this" (asked twice, with its cost);
- a "⋯" menu on a topic's title that renames it in place (owner, 21 Oct): a field with the name, Cancel and Rename; the console lists the rename as "Renamed", Was and Now, with its undo. A story editor may rename a topic too, as its edition is written, and the console lists that the same way;
- an auditor proposal or edit shows as a diff in a tile: "Was" struck in grey, "Now" or "Reads" in ink; records moved or merged by name;
- hidden or deleted content stays on the owner's story and entity pages, dimmed and labelled with an undo (§8); lists (home, the feed, search) leave it out for the owner too, and the console lists it with the undo;
- a relation of a type an editor proposed shows a neutral "Flagged" chip in the entity page's relations and the graph panel, to everyone; the peek and the actors sheet say it in words ("A new kind of relation, flagged for review"). The console lists it under "Flagged for a look".

## 7. Data visualisation

### 7.1 Charts

- **Choose the form by the job.** One number is a figure tile, not a chart. Change over time is a line. A comparison of a few values is a row of figures or bars.
- **A number carries its unit.** Currency leads it and a percent follows it (£24.5bn, 3.5%), read from the words of the claim's measure (`figureText` in `packages/views/src/format.ts`); the label names what is measured. In the second dry run inflation of 3.5% and borrowing of £24.5 billion showed as a bare "3.5" and "24.5B" (21 Oct 2026).
- **One y-axis, from zero.** Never two y-axes; two measures make two charts.
- **Marks:** 2px lines, 3px point markers with a ring of the surface colour, and hairline horizontal gridlines only. The axis shows only the first and last dates at tile size.
- **Direct labels at the line ends.** A legend appears only for two or more series, and identity is never by colour alone.
- **Text never takes a series colour.**
- **Palette:** series A blue, series B aqua, and a third series in neutral `ink-3`.
  - Validated on 20 Oct with the dataviz checker on both tile surfaces: all pairs pass colour-blind and normal-vision separation.
  - Light aqua is under 3:1, so direct labels and the sheet's table are required, and both are always present.
  - A fourth series is split into a separate chart.
  - Orange and red are never series colours; they mean disputed and doubtful.
- **Colour follows the party, not the rank:** a filter never repaints the remaining series.
- **Every chart's sheet has the table** of its points, with standing.

### 7.2 Maps

- **Projection:** a regional Mercator fitted to the places (`geometry/map.ts`), Natural Earth at 1:50m.
- **Colours:** land in `land`; countries with events in `land-marked`; borders in `border` at 0.8px.
- **Places:** 4.5px dots in ink, or the standing colour for disputed and doubtful, with a 2px ring of the surface.
- **Labels:** 12px semibold with a surface halo. They are placed in the editor's order of importance, and a label that would cover another label or dot is dropped.
- **Map sheet:** the large map plus a row per place. Candidate: mapcn (MapLibre with CARTO tiles) for pan, zoom and a real basemap, loaded only in the sheet.

### 7.3 Networks

A web is read before it is explored. In a story's, entity's or topic's tile and sheet it is drawn as a **flow** (`geometry/flow.ts`), where every relation reads as a sentence without pointing at anything. The graph explorer keeps the **force layout** (`geometry/graph.ts`), where a web is explored by recentring (22 Oct: the force layout floated a story's two groups apart in an empty tile, hid every relation's name until pointed at, and in the sheet ran the names into each other).

- **Only joined faces:** a face no line touches is left out, and a web with no lines draws no tile (21 Oct: dry-3's topic web showed nine faces and one line, and a story cover five faces and none). The editor is held to the same rule when it writes an actors block.
- **The flow:**
  - Each relation runs from its subject on the left to its object on the right, so it reads as its sentence: _Majed Abdullah al-Nuzayli — holds office in → Yemeni Government Forces_.
  - Parties are placed in columns by a layered layout. A party that is both a subject and an object sits in a middle column. Each column is ordered by its neighbours, so lines rarely cross. A party appears once, and a hub gathers its lines.
  - Separate groups of relations are laid out apart. They sit side by side when the tile has room, and otherwise one above another.
  - A line that passes a column on its way keeps its path clear: the column's parties sit off its row. On 9 Dec "Saudi Arabia leads the coalition" ran from the first column to the third straight through Ansar Allah, its relation's name over his.
  - The drawing takes the size it needs and is centred: a web of two relations is not stretched across a wide tile.
- **Parties:**
  - A 24px face (initials without an image) beside the name, in `rd-label`, up to two lines.
  - A subject's name is set right-aligned with its face against its line; an object's face starts its line's end.
  - The centre of an entity's web has the accent ring.
- **Lines:**
  - 1.25px curves in `ink-3` at 55%, with a small arrowhead at the object.
  - A relation's name is written on every line, in `rd-footnote` and `ink-2`, and the line breaks around it so the tile shows through. It sits at the end of the line no other line shares: beside the subject when several subjects meet one object, beside the object when one subject reaches several. Names in one column therefore never collide.
  - Columns sit far enough apart for the relation names and a curve, and spread into spare width; rows spread into spare height, up to four fifths of the box.
  - Where several lines meet one object, they carry no arrowheads: the gathering shows the direction, and heads would pile up.
  - Disputed lines are dashed. Disputed and doubtful say so in their colour (§3); other standings show in the sheet's rows.
  - A tie from reference data rather than a claim (a Wikidata fact, or the source list's tie of a state's outlet or ministry to its state) is drawn dotted. Its rows, peek and panel say where it comes from ("From Wikidata", linked to the fact; "From our source list") in place of a standing, since no claim states it (owner, 8 Dec 2026: Hezbollah, in 11 events, had no tie at all). A reference tie of where something is ("Likud in Israel") belongs to the page of what is located, not of where: on 8 Dec Israel's relations listed the Knesset, Likud and The Times of Israel as "in Israel", and a state's page would grow a row for every party, paper and office the ledger meets.
  - A past tie, ended or last stated more than a year ago, is drawn at a third of a line's strength, and its rows give its span: "2015 to 2019", "until 2019", "last stated 2008". Nothing old reads as current (owner, 8 Dec 2026: Gadi Eisenkot "held office in" the IDF from 2008 with no end).
- **Pointing:**
  - Pointing at a party lights its lines in accent. The other lines step back to a quarter, and their relation names to `ink-3`, so every name stays readable.
  - A party's name peeks the party, and a relation's name peeks its claims.
- **Narrow tiles (a phone):**
  - The flow drops its faces and tightens, so a web with short relation names, such as a company's owners, still draws as a flow.
  - Where even that leaves no comfortable curve, the web becomes sentence rows, in the flow's groups. Each row gives the subject's name, then a hooked line to its relation names and the object's name. Relations between the same two parties share a row, and the centre's name is in accent. The rows read from the top of the tile; only a drawing is centred (9 Dec: four rows centred in a tall tile left an empty band above them).
- **More than fits:** the most important relations are drawn, and a footnote says how many more the sheet holds.
- **Sheet:** the flow at full width and its natural height, then a row per relation with its standing and dates.
- **Names in the force layout:** placed in order of importance (the centre, then the best connected), each face's name goes below it, else above, right or left, on the first side where it covers no other name or face. The centre is always named. A name with no free side is left off, and shows when its face, or a face it is tied to, is pointed at or focused; screen readers always hear it (8 Dec: around Russia, "Maxim Reshetnikov" lay across "Dinskaya oil depot" and "Kim Jong Un" across "Andrey Podelyshev", and neither could be read).

### 7.4 Timelines

- **Rail:** a hairline with 9px dots ringed in the surface colour. The newest step's dot is accent.
- **Steps:** the date above a semibold headline.
- **Content:** recent foreground events first; background events fill in only when there are fewer than three.

## 8. States

- **Loading:**
  - draw the shell and the layout at once;
  - tiles appear as flat `tile` blocks at their packed sizes, and text as `inset` bars at line height;
  - no shimmer and no spinners for anything under 300ms;
  - no layout shift when content arrives, which is why tile rows have fixed heights.
- **Empty:** one plain sentence saying what will appear and when ("No scheduled events yet."), with no illustration.
- **Error:** one sentence saying what failed, plus a retry pill. A failed peek says so inside the peek.
- **Stale or offline:** a quiet line under the page meta, "Showing the ledger as of 10:42", with a reload link.
- **Paused** (the owner's switch is off, so nothing new is being read): one line under Today's date, "The ledger is paused. Showing the record as of 20 Oct.", in `footnote` and `ink-2`. It gives the day the newest story last moved, with the year once that has passed, or the time if it was today. Home only: the date beside "Today" is the reader's, and without the line the newest story reads as today's news (`pausedNote` in the views package's `format.ts`).
- **Not written up** (a story before its first edition):
  - its page shows the working title, one line saying it is not written up yet, the coverage tile, and its events and claims as filed; there is no standfirst, no chosen blocks and no checks part;
  - it stays off home, its feed and Coming up until its first edition (owner, 21 Oct); it is reached by link, search, entity pages and its topic;
  - its claims show as not yet judged until the editor judges them (§3).
- **Not found:** a title, a sentence and a way back.
- **Hidden or deleted** (owner view): the record stays on the owner's story or entity page in its place, dimmed to 50%, with a neutral "Hidden" or "Deleted" chip and an Undo at full strength:
  - a hidden event stands among the others by its date; a hidden claim follows its event's claims; a hidden relation follows the entity's relations, its other party's initials where the face would be;
  - a hidden story or entity still opens for the owner: the chip and Undo sit in the header's label row, the title and standfirst dim, the "⋯" menu steps aside, and the page below reads as usual;
  - readers never receive these records: they come to the owner alone, from a call of their own (`owner.hidden`);
  - lists (home, the feed, search, the graph) leave hidden records out for the owner too; the console's corrections list each with its undo.

## 9. Phone and native

- **One design at two sizes.** Phone layouts are designed per screen (§5.2), not reflowed by accident:
  - the tile grid uses 2 columns;
  - reading parts stack with the label above;
  - home cards go one per row;
  - the graph panel sits along the bottom, at most `--rd-graph-sheet` tall, and the web keeps to the room above it (dragging it is still to build).
- **Touch replaces hover:**
  - a tap peeks, and the peek opens as a bottom sheet;
  - established sentences show their quiet dot when tapped;
  - press marks are always visible;
  - targets are at least 44pt.
- **Native (Expo with Uniwind)** uses the same views from `packages/views` and the same tokens. Token values move to one shared source, `packages/ui`, that both the CSS and the native theme read.
  - Native renderers mirror the web components one to one, named the same.
  - The native tab bar holds Today, Graph and Search.

## 10. Accessibility

- **Contrast:**
  - text is at least 4.5:1 on its surface, including hovered tiles;
  - glyphs and chart marks are at least 3:1, or relieved by labels;
  - checked with the contrast script that set the greys in §2.1, and the dataviz validator for series.
- **Colour-independent:** standing is a shape, and series are directly labelled.
- **Screen readers:**
  - glyphs carry hidden standing names, except beside a written standing;
  - tiles are buttons named "Open {caption}";
  - peeks are labelled complementary regions;
  - sheets are labelled dialogs.
- **Keyboard:** every action is reachable; focus is visible; Escape closes layers; the sheet traps focus.
- **Motion:** `prefers-reduced-motion` is honoured (§2.6).
- **Language:**
  - quotes carry their language (`lang`) when original;
  - `dir="auto"` covers right-to-left text;
  - dates are written in full in accessible names.
- **Zoom:** the layout holds at 200% text size. Clamped text has its full form one interaction away.

## 11. Engineering the UI

The preview proved the direction. The production build keeps its parts and holds them to these standards.

### 11.1 Layers

```
D1 records ──► packages/views (assembler, pure) ──► views (typed, platform-neutral)
                                                        │
                       apps/web/src/reading (React DOM) ◄┴► apps/native (React Native)
```

- **The assembler computes; renderers draw.**
  - Standings, packing, covers, feed grouping, upcoming items, coverage lines and graph neighbourhoods are all computed in `packages/views`, pure and unit-tested.
  - A renderer never derives a standing or decides a layout size.
- **Views are the API contract.** The server assembles views from D1 and serves them over oRPC: `home`, `story(id)`, `entity(id)`, `topic(id)`, `graph(center, depth, filters)`, `peek(ref)` and `search(q)`. The fixtures implement the same contract, so a screen can be built before its data is live.
- **Geometry stays pure** (`packages/views/src/geometry`). It can run on the server, which matters for large graphs, or on the client.

### 11.2 The widget module contract

Adding a tile kind means adding all of these:

1. **The block schema** in `contract.ts` (with `size`), its view in `views/blocks.ts` and its assembly in `assemble/blocks.ts` (or the page's assembler).
2. **Its tile entry** in `tiles.ts`: allowed sizes in order, how content changes the preferred size, and any splitting into several tiles.
3. **A renderer per allowed size** in `apps/web/src/reading/tiles/<kind>.tsx`, plus its native twin.
4. **Its sheet detail** in `apps/web/src/reading/sheets/<kind>.tsx`, built from rows.
5. **Fixtures** that exercise every size, and packer tests on both grids.
6. **QA plan entries** for each size, at rest, hovered and opened, in light and dark (§12).

### 11.3 Code rules

- **Files** stay under about 250 lines, with one family of components per file. When a switch over kinds outgrows that, it becomes one module per kind.
- **Types:** strict; no `any`; views typed from `packages/views`; components take views, not records.
- **Styling:**
  - tokens and `rd-*` utilities only;
  - arbitrary values only for the documented constants (tile row 15rem, sheet width, press-mark size);
  - inline styles only for computed geometry and grid placement;
  - `cn()` composes classes.
- **Shared parts first.** Before writing a row, label, meta line, quote or tile, use the one in §6.
- **Data access:**
  - one hook per view (`useStory(id)`) over TanStack Query and oRPC;
  - pages render on the server where the view is public to the session;
  - peeks prefetch on hover intent and are cached by reference;
  - cache keys carry the story's version.
- **Performance budgets:**
  - at most 200KB of gzipped JS per route, measured by `pnpm --filter @world-ledger/qa bundle` after a build (21 Oct: every route within it, a story page the heaviest at 196KB). Route definitions load with the entry on every page, so they validate search parameters with plain functions, not a schema library; charts and toasts load when first shown;
  - the world map data loads only with a map;
  - images are requested at the size drawn;
  - no layout shift;
  - layout work under 50ms for a 60-node graph; past that, positions come from the server. Measured 21 Oct: the force layout takes about 20ms for 20 entities, 95ms for 60 and 600ms for 250 on a desktop processor (a phone is slower), so the graph explorer's positions always come from the server with its view, and the page only fits them to its box (a filter refits the remaining entities where they settled, so nothing jumps). The network tiles in stories and sheets, a dozen entities or so, still settle in the browser;
  - signed-in pages are drawn on the server with the reader's own session and hydrate; each route preloads its view, which the server waits for and the browser does not, so a click within the reader still shows the skeleton at once;
  - views are drawn once per change of the ledger and shared between readers for at most five minutes (the owner's story and entity pages are drawn for them alone).
- **Lint:** Ultracite must be clean. A rule disabled inline gives its reason in the same comment.
- **Comments** say why, as in the rest of the repo.

## 12. Definition of done

A UI change is done when all of these hold. "Every element as polished as these" (owner, 20 Oct) is the standard.

1. **Built from §6's parts**, with tokens and type utilities only, on the grid's edges and with spacing from the scale.
2. **Pressable or not, at a glance** (§4.1). Hover, focus and press states exist and are quiet.
3. **Colour follows §2.1 and §3**; nothing else is coloured.
4. **Text fits its budget** ([writing.md](writing.md) §7) at every size it can appear in, and clamps gracefully.
5. **Light and dark, desktop and phone** have been looked at in screenshots, with hover and opened states.
6. **Keyboard and screen reader** paths work, and reduced motion is honoured.
7. **No console errors and no layout shift.** Lint, types and tests are clean.
8. **The QA plan covers the new state.** Plans live in `tools/qa/plans/`; screenshots are reviewed before calling it done (`pnpm --filter @world-ledger/qa shot`).
   - Headless Chrome reports no hover, so the tool lifts `(hover: hover)` rules out of their media query to check hover states.
9. **This file is updated** if the change adds a part, a token or a rule.

## 13. The console: a dashboard

The owner, 21 Oct: "Make the console like an actual dashboard and not like a apple support page." The reader is for reading, so it is airy, one column, prose first. The console is for running the ledger: seeing its state at a glance, spotting what needs a hand, and acting. It keeps the reader's tokens (Inter, the ink greys, the tile surface, the series hues) so it belongs to the product, in a denser register of its own.

### 13.1 Register

- **Dense.** Body and table cells 14px (`text-sm`), labels and column heads 12px at medium weight in `rd-ink-3`, sentence case. Rows 36px tall, with hairlines between them. Numbers in columns are tabular and right-aligned; standalone figures keep proportional digits (§2.2).
- **Wide.** Up to 96rem with 24px gutters (16px on phones), not the 70rem reading column; the site bar widens with it.
- **Panels, not parts.** Each block sits on a `rd-tile` panel with a 12px radius, a 13px title at the top left and its controls at the top right. No part labels in a side column and no section titles at 24px.
- **Status colour is reserved for state** (§2.1, §7.1): green for healthy, amber for a warning, red for failing, each with an icon and a word, never colour alone.

### 13.2 Frame

- **Header bar.** "Console" at 20px, then the system state as a row of chips, always in view:
  - processing: Off, or On with since when; it turns on from here, asking once more;
  - "Editors follow until 21:20" while a Read now or Edit again hold lasts;
  - budget: spent of the daily cap, with a meter that turns amber past 80% and red at the cap;
  - credit: what is left at the model provider, amber under $2 and red under $0.50;
  - Command Code: the plan's credit left and each window's use of its cap ("$34.39 left · 5 hours $2.28 of $14 · week $13.85 of $35"), amber past 80% of a window and red within a dollar of a cap, where readers wait (owner, 9 Dec 2026: no budget of our own, the plan's limits bind). OpenRouter's chip shows only when it holds a key.
  - capture: when the last run ended and how many sources failed in it, red when no run has ended in 15 minutes.
- **Tabs** under it, one job each, kept in the address (`/console?tab=sources`) so a view can be linked and reloaded: Overview, Read now, Sources, Models, Activity, Quality, Playground, Learning, Ledger. A tab shows a count where something waits for the owner (documents to read, proposals to decide).
- **Live.** The header, Overview and Activity refetch every 30 seconds while the tab is visible. A refetch keeps the frame: the previous data stays, at full opacity, until the new data replaces it, with no skeleton and no jump.

### 13.3 Tabs

- **Overview.**
  - Six stat tiles: spent today (of the cap, with 14 days as a sparkline), credit left, captured in the last 24 hours, read in the last 24 hours (with how many the reader turned away and how many reads failed; other agents' failures are in "Needs you"), waiting to be read, and cost per document read over 7 days.
  - Two column charts, 14 days: spend by agent (reader, story editor, entity editor, auditor, stacked, with the cap as a hairline) and what became of each day's captures (read, turned away, waiting, failed).
  - "Needs you": a short list of what waits for the owner, each line a link to where it is handled: proposals to decide, failing sources, sessions that failed in the last day and have not run again since (the six entity editors that stalled on 21 Oct and were redone kept it lit), the budget or credit running low, capture stopped. A failing source is a warning, as in the header; capture stopped, a failed session and a spent budget are critical. When nothing waits it says so in one line.
  - The ledger's size: stories, events, claims, entities and relations.
  - Recent activity: the last eight agent sessions.
- **Read now.** A table of captured documents waiting for a reader, newest first, 50 a page from the server, with a search on the title and filters by source and bloc. Each row has a checkbox, the title (opening the article in a new tab), the source, its bloc, its language and when it was published. Up to 20 can be picked across pages; a bar fixed to the bottom of the panel says how many are picked and what they will cost, and reads them after asking once more.
- **Sources.** One sortable table of every source: name, bloc, country, documents found today, in 24 hours and in 7 days, read in 7 days, the share read, when it was last checked, the last run's error and its state, with Pause or Resume on each row. The state says plainly whether the source is being ingested: "Ingesting", "Paused", "Failing", "Needs the browser" (the source renders its pages and browser rendering is off) or "Retired". A summary above the table counts each state ("26 ingesting · 52 paused"). Rows have checkboxes, so several can be paused or resumed at once with one reason (owner, 8 Dec 2026: "make sure I can easily disable sources and see which ones are being ingested"). It filters by bloc and by state and sorts on any column; failing sources sort first by default.
- **Activity.** Every agent session, newest first, 50 a page from the server, filtered by agent and by status: when, agent, subject (a link to the story or entity, or the document's title), how it ended, turns, cost, duration and model. A session still running with no turn after 30 minutes reads "Stalled", in amber: its Workflow is no longer running it (six entity editors stalled on 21 Oct while the first console held the database). A failed session whose agent has since run on the same subject and finished says so under its status, "Ran again since and finished", with a grey mark instead of a red one.
- **Quality.**
  - Audits: start one (since the last, or a sample), the last sample's agreement and the symmetry by bloc.
  - Proposals: the auditor's changes that wait, each with its diff (§6) and Approve and Reject.
  - Flagged for a look: a table of what the agents raised, most urgent first.
  - Corrections: a table, newest first and paged, with the diff where there is one and Undo on each standing correction.

### 13.4 Charts and tables

- **Charts** follow §7.1 and the dataviz rules: columns at most 24px wide with a 4px rounded top, a 2px gap between stacked segments, hairline gridlines, at most five round steps up the axis (1, 2, 2.5 or 5 times a power of ten) with compact ticks ($1, 1K), and a day's label only where it has room (every second or third day on a phone). A legend for two or more series; a tooltip on each column listing every series and the total, the value strong and the name after it; the same readout on keyboard focus; and a "Table" toggle that shows the numbers.
  - Agents take the reference categorical order: reader blue (`#2a78d6`, dark `#3987e5`), story editor orange (`#eb6834` / `#d95926`), entity editor aqua (`#1baf7a` / `#199e70`), auditor yellow (`#eda100` / `#c98500`). Validated 21 Oct: worst adjacent CVD ΔE 9.1 light and 8.4 dark; aqua and yellow fall under 3:1 on the light surface, so the legend, tooltip and table carry the values.
  - Outcomes of captures: read blue, turned away yellow, failed red (the status red, `#d03b3b`), waiting the neutral `--series-c`. Validated: worst adjacent CVD ΔE 19.8 light and 10.2 dark.
- **Tables** use TanStack Table: sortable heads (a button in the head with `aria-sort` on the cell), a sticky head, row hover, the first column sticky when the table scrolls sideways on a phone. A table that scrolls sideways is a named region the keyboard can reach (axe `scrollable-region-focusable`). Paged tables page on the server, keep the previous page visible while the next loads, and show "1–50 of 1,617".
- **Controls** are bordered, so a button reads the same on the page and on a panel: a hairline-strong border, 32px tall, 13px medium text; the one primary action in a bar is filled with ink.
- **Every query behind the console is bounded and backed by an index**, and is timed against production's data before it ships: the first console held production's database for 25 seconds with one subquery per capture run, and every page waited behind it (21 Oct).

### 13.5 Phone

Tabs scroll sideways; stat tiles go two across; charts take the full width; tables scroll sideways inside their panel with the first column fixed; the Read now bar stays at the bottom of the screen.

### 13.6 Models

The owner, 8 Dec 2026: "abstract model selection and make sure we can tweak and improve as we go and choose right model for each". A **Models** tab after Sources lists every job, one row each: the agent and phase ("Reader · read"), the model it runs on and its provider, the effort, whether it is the default or the owner's choice, and its last 7 days (turns, sessions, cost, and the models its turns ran on). "Change" on a row opens a sheet: a provider select listing only the providers this stage holds a key for, a model select of that provider's catalogue models, effort, the token guard, and the reason (§15). "Use default" puts the job back on its tier. A panel above the table lists the providers, each with "Key set" or "No key".

### 13.7 Ledgers

The owner, 8 Dec 2026: a fresh knowledge graph, "but make sure we have backups and they are within application so I can switch freely and later can change again". A **Ledger** tab, last, holds the snapshots: a table of every saved ledger (its name, when it was saved, its stories, claims, entities and documents, and its size), with the current ledger's counts in a panel above. Three actions, each asking once more and saying what it does: "Save snapshot" (a name), "Start fresh" (saves a snapshot first, then empties the ledger and its documents) and, on a row, "Restore" (saves the current ledger first, then replaces it with the snapshot). While one runs, the panel shows its progress and the other actions wait.

## 14. The playground

The owner, 21 Oct: "test and compare models in a rich way side by side collapsible so I can try agentic loops and how other models compare kind of like a playground within a mock pipeline run from picked source document and see what results it would generate visually". How it runs is in [playground.md](playground.md); this is the screen. It is a console tab in the console's register (§13.1).

### 14.1 Where

- A sixth tab, "Playground" (`/console?tab=playground`); a run opens at `?tab=playground&run=pg_…`, so a run can be linked and reloaded, and named to a development session.

### 14.2 Runs

- **The list**, newest first: what it ran on (the document's title, or the story's or entity's name), its columns' labels, its status (icon and word), its cost and when. "New run" sits at the top right.
- **A new run** opens in a panel above the list. It shows one step at a time and surfaces a setting only when it is needed (owner, 22 Oct: "only surfaced when needed… be smart and don't just display everything, should be clean and pleasant to use").
  - **What it runs on** comes first, and alone.
    - A choice of kind: a document, a story or an entity.
    - Then one search field. Nothing is listed until the field is focused. Focused and empty, it suggests the five newest documents waiting for a reader. Typing finds documents by title, and stories and entities by name, eight at most.
    - The results open under the field as a list the keyboard can walk: arrows to move, Enter to pick, Escape to close.
    - Once picked, the subject is one line with its source and "Change". A line under it says what will run: the whole chain for a document, or the editor alone for a story or an entity.
    - A document production has read is refused, and the panel says why: a document is filed once.
  - **Columns** appear only once there is a subject. There are one to four, side by side, each a card:
    - its label;
    - one line per agent the subject runs (all three for a document; the story editor alone for a story; the entity editor alone for an entity). Each line has a switch for whether it runs, and a summary such as "as shipped" or "Claude Haiku 5.5, medium · prompts: reader-11-terser";
    - "Change" on a line opens that agent's settings. A model is picked from a short list of the models we use, or "Another model…", which reveals the provider and the model ID. Effort shows only once a model is chosen. Prompts are as shipped or a saved version. "Done" folds the line back to its summary.

    "Add a column" copies the last one, so a comparison changes one thing.

  - **Start** comes last: an optional note, how many columns will run, and that they cost what the models charge, with no cap.

### 14.3 A run

- **Its header:** the subject, the run's ID (copyable), status, cost, when, and its note.
- **Columns side by side,** each at least 22rem wide; the row scrolls sideways when they do not fit.
  - A column's header: its label, status, cost, turns and time, its ID (copyable), and its configuration on one line (model by agent, prompt versions).
  - A fold button collapses a column to its header.
- **Inside a column,** three folds; "Written" starts open.
  - **Written:** the story's edition as the story page reads it (title, standfirst, blocks under their headings), and each entity's profile. Entity links read as names. A sentence the agent revised in its check is marked, with the text before the revision a click away.
  - **Filed:** the reader's record. Claims are grouped by occurrence, with modality, each assertion's party and stance, and the sentence it cites. Then entities (new or matched), and relations.
  - **Sessions:** one row per agent session: agent, subject, model, turns, cost, time and outcome.
    - A session opens to its turns: phase, model, tokens in and out, cost, time.
    - Then its messages in order. The system prompt and long messages fold to their first lines; tool calls show as name and arguments in monospace; rejections are amber.
- **Aligned:** opening a fold in one column opens it in every column, so the same part of each sits side by side.
- **Live:** while a column runs, the run refetches every 5 seconds. A running session's turns and cost climb in place.

### 14.4 Prompts and their history

Every agent's prompt is under version control ([learning.md](learning.md) §6.1, owner 22 Oct: "add a version control system for our prompting so we see this history"). The Prompts panel shows it.

- **An agent switch** (Reader, Story editor, Entity editor) above everything.
- **The live revision** comes first, as a card:
  - its number ("Reader r4");
  - its kind in words ("a lesson", "your edit", "from the code", "a rollback");
  - when it went live, and who made it live and why.
- **The history**, newest first, one row per revision:
  - number, kind, status in words ("live", "proposed", "draft", "retired", "rejected"), who made it, when, and the first line of why;
  - the parts it changed, and a count of the cases it rests on.

  A row opens to:
  - its why in full;
  - its difference from its parent, part by part, removed lines struck through and added ones underlined;
  - its cases, each a link;
  - its replay evidence, a link to the playground run with the verdicts;
  - "Make live" on a draft or a proposed revision, and "Roll back to this" on a retired one. Each takes a why (§15.1).

  Drafts the advisor tried and did not keep fold under one line.

- **Compare:** two revisions picked from the history show their difference, part by part.
- **The editor** starts from the live revision or any other. Each part is a text area beside its starting text, with the difference marked line by line. "Save as draft" takes a title and a why.
- A proposed revision that conflicts with the live text, after a rebase, says which edit no longer fits, in amber.

### 14.5 The advisor

The owner chose an advisor that "iterates on its own" ([playground.md](playground.md) §3.4). It sits on a run's page, between the header and the columns.

- **Starting:** "Tune a prompt" opens a form with these fields:
  - the column to start from (finished columns only);
  - the agent, from those that column ran;
  - the goal (required): what should change, in the owner's words;
  - the rounds: 1 to 8, 4 by default.

  A line under the form says it runs on tier 1 with no cap, and what a round costs so far when one has run.

- **Each advisor run** is a panel:
  - its header: the agent and the goal, its status (icon and word), the rounds run against the rounds allowed, and its cost as the advisor's own plus its columns' (the total first);
  - "Stop" while it runs, "Stopping…" once asked;
  - "Open its columns", which opens the advisor's own run, where its rounds' columns sit side by side.
- **Rounds** are listed in order, one row each: number, the version's name, the verdict (icon and word: better, same, worse), the score out of 10, and the round's cost. The best version so far is marked "Best" in words, not colour alone.
  - A round opens to what it tried and why: the diagnosis, then each edit with the found text struck through and its replacement underlined, as in the prompt editor. The diagnosis and the judgement fold to three lines, with "Show all".
  - Below that, the judge's reasons, then the advisor's two sessions ("Proposal" and "Judgement"), each opening to its messages.
  - A failed round says why instead of a verdict.
  - When the advisor finds the goal's premise false (the ledger or the outputs do not show what the goal assumes), the round says "Premise does not hold" with an amber mark, and its diagnosis says what the evidence shows.
- **Its end** is one line: why it stopped (its last round, the goal met, or the owner), and the best version, which is saved in Prompts like any other.
- **Live:** while it runs, the panel refetches every 5 seconds.

## 15. Learning from the owner

The owner, 22 Oct: every admin action carries the reasoning behind it, which informs later runs, with "a visual overview of this in console for supervision". How it works is in [learning.md](learning.md); these are its screens, in the console's register (§13.1).

### 15.1 The "Why" sheet

- **Every owner action opens it before it goes through:** hide, delete, undo, rename; a precise correction; approve or reject a proposal; confirm or dismiss a flag; pause or resume a source; Read now; Edit again; start an audit; the processing switch; make a prompt revision live or roll back. Top-ups and invites do not.
- **It is a small dialog, anchored to the action** (a popover on a phone a bottom sheet):
  - one line naming the action and its record ("Hide the claim 'Talks resumed…'");
  - **the reasoning:** a text area, required, focused, at least a few words, with "What was wrong, or why this call. Say it so the pipeline could learn it." as its label;
  - **what kind of fault:** a row of chips, one choice ([learning.md](learning.md) §3), required on corrections and flags, preset to "Operational" on operational actions;
  - **what it applies to:** "This record", "This source", "This kind", "Everywhere", preset to "This record";
  - **recent reasons:** up to three of the owner's last, a click to reuse;
  - the action's own button ("Hide", "Approve") and Cancel. Ctrl+Enter or Cmd+Enter submits.
- **It never loses what was typed:** a failed action leaves the sheet open with the error under the button.
- **On a phone** it is a bottom sheet over the page, the button at the bottom edge.

### 15.2 The Learning tab

- **A seventh tab, "Learning"** (`/console?tab=learning`), counting proposed revisions waiting for the owner.
- **Tiles:** cases this week; faults per 100 outputs (with a 12-week sparkline); lessons made live; proposed revisions waiting; recurrences; flag precision; the teacher's last run and cost.
- **Charts:**
  - cases by kind of fault, by week, stacked;
  - faults per 100 outputs by agent, one line each, with a mark on the day a revision of that agent went live.
- **Waiting for you:** proposed revisions, as cards, newest first. Each shows:
  - the agent and revision ("Reader r5, a lesson");
  - the teacher's reasoning in two lines, folded;
  - the difference from the live revision;
  - the cases it rests on, as links;
  - the replay's verdicts per case and per control (fixed, still wrong, worse, unchanged), with a link to its columns;
  - Approve and Reject, each through the "Why" sheet.

  A card whose change touches attribution, literalness, neutrality or place names carries that warning in amber.

- **Cases:** a table, newest first, 50 a page, filtered by kind of fault and by agent: when, action, record, agent, kind, the first line of the reasoning, precedent uses, and the revision it went into. A row opens to:
  - the reasoning in full;
  - the record before and after;
  - the session that produced it, with its transcript;
  - the sessions it was shown to as a precedent, and whether the fault recurred there.
- **Lessons made live:** a table of revisions that went live from cases. Each shows its faults of the same kind per 100 outputs before and since, and its recurrences. A revision with two recurrences is marked "Back with the teacher".
- **Flags:** precision by kind of flag, confirmed against dismissed, as bars. A kind under one in two after ten decisions is marked "Being tuned".
- **The teacher:** its runs, when, what each proposed, and the cost; and "Run the teacher" (it takes a why, like everything else).
