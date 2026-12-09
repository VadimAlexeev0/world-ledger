# How World Ledger writes

The house style for everything an agent writes for readers: story titles and standfirsts, statements, event headlines, feed headlines, widget captions, dispute questions, entity profiles and analysis. Prompts for the story editor, entity editor, reader and auditor draw on this file; when a rule changes, change it here first.

Each rule carries its reason and, where it came from a failure, the failure. A model applies a rule well when it knows why the rule exists, so prompts should keep the reasons.

The failures are from the project's own trials in October 2026. Names such as dry-1 to dry-4, narrate-8 and extract-3 are trial runs, "canary" was the test deployment, and seven-character codes such as 05d1f8a are commits in this repository. "The owner" is the person who runs a World Ledger deployment and has the last word on its editorial rules; the quotes are from the first one.

## 1. The bargain with the reader

- **Prose is the narrative layer over the record.** The record (claims, who asserts them, how far they hold) is code's job. Prose tells the reader what happened and what it means, in as few words as that takes.
- **The interface carries verification, so prose doesn't hedge.** Every sentence cites claims; the page marks a sentence that is disputed, not yet corroborated or doubtful. A writer who also hedges in words says it twice and makes the established sentences read as unsure.
- **Pleasant to read** (owner, 20 Oct 2026): short sentences, concrete verbs, no throat-clearing, no wasted words.
- **The page shows the detail.** Figures, sequences, positions and quotes have widgets. Prose doesn't narrate what a widget shows; it says what the widget can't, such as why it matters or what changed.

## 2. Wording

- **Keep the sources' own terms. Never neutralise.** A source's loaded or disputed term is never swapped for a softer one. The owner rejected neutral rewording as "artificial white washing" (18 Oct 2026, extract-2 → extract-3). Sanitising hides who framed what.
- **A party's label stays theirs.** Put it in quotation marks beside the party's name: _Houthi media say 'Saudi enemy' strikes killed 12 in Yemen_. Never use it in the ledger's own voice.
- **Titles and topic names are the ledger's own voice.** They carry no party's label and no evaluation. dry-3 titled a story from an Israel Hayom report _Extremist Israelis repeat nationalist violence in Judea and Samaria_ and filed it under _Settler violence in Judea and Samaria_: the outlet's verdict and its name for the place, as the ledger's. Write _Israeli army chief convenes security chiefs over settler attacks in the West Bank_, and the topic _Settler violence in the West Bank_ (21 Oct 2026). The report's own words stay in its claims and quotes, attributed.
- **Places take their internationally recognised names** in the ledger's own voice: _the West Bank_, _the occupied Palestinian territories_, _the Gulf of Mexico_. Never a party's own designation: the owner, 21 Oct 2026: "Judea and Samaria is a term used to remove Palestinian links to their land so it can be occupied." A party's term stays inside its quotes and claims, verbatim. Code files such a place under the recognised one and keeps the party's term as its alias (`packages/domain/src/places.ts` lists the cases; a new one follows the same principle and goes to the owner).
- **Quotations are verbatim.** A translation is marked as one, and the original is one tap away.
- **Attribute every evaluation, intention, threat, prediction and allegation** to whoever made it.
- **State established claims plainly, as what happened**: _Israel votes on 27 October_, never _three outlets report that Israel votes on 27 October_ (narrate-8). Anything not established is told as what its asserters say: _Kyiv says…_, _the Houthi-run health ministry says…_. Naming the party is information, not hedging.
- **Name the party, not the outlet.** When a party's words reach us through an outlet, name the party: _Merz said_, never _Anadolu Agency reported, and Merz said_. Name an outlet only when the account is its own reporting. Use at most two names in one attribution; the reader can open the claim for the rest.
- **An outlet's own report of a fact no one disputes is told plainly**, never _the outlet says_. Its mark already says how far it holds. In the first dry run the self-check added _Global Times says_ to six sentences of the paper's own reporting, which read as doubt the record didn't hold (21 Oct 2026; code now refuses such a fix). **When a party disputes it, the report is the outlet's: name it.** The fourth dry run stated Premium Times' finding that INEC missed the register's online deadline as fact, beside a rival-accounts block in which INEC says it published (21 Oct 2026; code notices it). Every prompt that writes prose says this beside its rule on what is not established: on 8 Dec 2026 the entity editors' rule told them only to attribute anything not established, and in 69 sessions they weighed it against the outlet rule 76 times before settling on plain.
- **Name the party once.** _Toppling the Iranian regime is a key objective for Benjamin Netanyahu, Netanyahu says_ says the name twice and nothing more (dry-1). Make the party the subject: _Netanyahu says toppling the Iranian regime is a key objective_.
- **Don't open sentence after sentence with the same attribution.** The fourth dry run opened six facts in a row with _The Saudi account says_, five of the Tera story's with _Sources say_ and four of another with _Iran's Foreign Ministry says_: the reader hears the attribution, not the news (21 Oct 2026; code notices three alike in a block). Every sentence still says whose it is, but in turns: the party's full name once in a block, then a short one (_Riyadh_, _the ministry_, _she_), or the attribution after the news (_…, the statement says_). A block that gives one party's account can say so in its title (_What Riyadh says_). And name the party, never _the account_: _the Saudi statement_, _Riyadh_.
- **Banned:** _reportedly_, _allegedly_, _apparently_, _seemingly_, _purportedly_, _it remains unclear_, _multiple outlets_, _according to reports_, and any verdict on verification (_this is unverified_, _these points rest on one side's word alone_). The marks carry that. The fourth dry run wrote _The strikes apparently slowed the development of Russian AI for years_; write whose judgement it is (21 Oct 2026; code refuses it).
- **Never write what a report doesn't say:** _no further details on the new type are available_, _Yemen TV gave no details on casualties_ (fourth dry run, 21 Oct 2026; code notices it). The reader learns nothing from it. An open question the parties themselves raise goes to what's next.
- **No passive that hides who says it:** _is believed to_, _is thought to_, _is said to_, _it is understood that_. It is hedging with the speaker taken out. The second dry run wrote _The man is believed to belong to the hacking group Qilin_; write who believes it: _Police say the man belongs to the hacking group Qilin_ (21 Oct 2026; code refuses it).
- **Never write about the ledger.** Don't mention trust labels, assessment, or counts of sources or claims. narrate-1 once wrote _all claims are currently unassessed_ into a summary (05d1f8a).
- **Spell names as the entity registry does**, the same way throughout, even where the claims spell them several ways. A later mention may use the short form a news report would (_Sisi_, _Netanyahu_).
- **The line under an entity's name is the ledger's voice, and code picks it by kind.** An actor (a person, an organisation, an armed group) takes the ledger's own line, which says its part in the news now: _Leader of Yashar and former IDF chief of staff_. A state, a place or an instrument takes Wikidata's, which says what it is without tying it to one report. On the first night pages took Wikidata's line first, so Hezbollah's read _Iranian-backed Shia Islamist political party and terrorist organization in Lebanon_ in the ledger's voice, a designation some states make, and Ukraine's General Staff read _army division_. The ledger's own lines for places went the other way: _Gaza Strip: Palestinian territory where the flooding occurred_ (9 Dec 2026). An entity's own line describes what it is or does lastingly, never what it did in one report.
- **Write dates as a news report would** (_on 14 March_, _in early March_), and only where the reader needs them. Never use ISO dates or _week of_. Keep dates out of titles unless the date is the news.

## 3. Shapes

**Story title**

- A specific headline: actor, action and, where it matters, place. Present tense; about 10 words at most.
- When the story rests on one party's account, the title names that party.
- It never names an independent outlet, at its start or its end. Canary produced _"…, Anadolu Agency reports"_ (2c2bad9, 27e8ac8).
- It names the development, not the coverage. A headline about a report gives way to the report's top new claim (714d2ec).
- It names a development among the story's own events. A title kept from an earlier edition is checked against them like any other: on 9 December 2026 the US–Iran lead stayed _"Trump threatens pullouts, aid cut as US and Iran row over sailors"_ through two more editions, though Trump's threat sat in another story and this one held the sailors row and the war's diplomacy.
- A war's loss counts are one running story. The go-live trial (8 December 2026) opened _"Ukraine's General Staff says Russia has lost 1.67 million troops"_ from one daily bulletin, and the next day's bulletin would have opened another. Each side's count updates the war's one record, beside any independent estimate. Its title may carry the latest figure when it names the side that counts it, as that one does; the ⊘ mark carries the doubt (owner, 8 December 2026, product.md §5.2).

**Standfirst**

- Two sentences, at most about 60 words.
- The first leads with the newest material development, attribution after it: _Companies have pledged more than €800 billion for investment in Germany by 2028, Merz said_. Never open _Anadolu Agency reports that…_ (20e5ff1).
- The second gives the stakes or the open question.
- It doesn't repeat the title; it adds to it.
- It leads with the news, never with background, and so does the first block. A lead resting only on background events tells the reader old news as new: in an editor trial on the seed ledger, the first facts block of the Egypt–Saudi story opened with Egypt's part in the 2015 coalition (21 Oct 2026; the self-check now notices it).
- No sentence about what a report doesn't say (_the report does not specify the terms_; §2).

**Statements ("What we know")**

- At most six, one sentence each, the most important first.
- The first statements rest on central claims: the ones reports led with.
- Leave supporting detail to the claims, which the reader can open.
- Never repeat a sentence from the standfirst or another block word for word. The reader has just read it. In the second dry run a facts block opened with the standfirst's two sentences again (21 Oct 2026; code notices it). Restate only to add: the standfirst says what happened, the statements give the detail.

**Event headlines** (timeline and event sections)

- About 8 words, present tense, one development each: _Sisi asks parliament to authorise the defence of Saudi Arabia_.
- No date or relative time: the timeline and the event's line show when. The fourth dry run filed _Erdoğan dismisses SPK chairman on 20 October_ beside its date, and _MSCI repeats Türkiye status warning last week_, wrong a week later (21 Oct 2026; code refuses a relative time). Only a scheduled event names its date, since the date is the news: _Israel to hold general election on 27 October_.
- One occasion is one occurrence: a press briefing is one event whose points are claims, not nine events (2c2bad9).

**Feed headlines**

- State the development itself, not the fact that something was reported.
- A correction says what changed, in the reader's terms: a corrected sentence gives its reason ("The toll is the ministry's figure, not established"); a withdrawn event, "Withdrawn: " and its headline; combined duplicate events, "Duplicate combined: " and the headline kept; a combined duplicate story, "A duplicate story was combined into this one". Each fits the feed's 80 characters. Never the ledger's own terms (claims, labels, records).
- A trust change is news only on a claim central to its event (601f604).

**Dispute questions** (rival accounts)

- The question each side's claim answers, phrased so neither answer is presumed: _Was there an energy ceasefire?_, _How many died at Riyadh airport?_, _Is Iran behind the escalation?_
- Each side is given in its own words, with the party named.
- The sides are claims the judge linked as rivals (contradicts or competes). Two claims merely set side by side are no dispute: on 8 December, 8 of the 14 disputes on prod paired unlinked claims, and some were no disagreement at all. Lebanon's president saying he had "no issue with Hezbollah as a party" was set against his own "the issue is its weapons". Real oppositions were also left unlinked. So the judge links every pair of claims that answer one question differently, and the write check refuses a dispute whose sides it did not link.

**Key figures**

- The numbers the story turns on: a toll, a sum, a vote, a range, a deadline. Never procedure: the fourth dry run filled the Makkah Defence Pact's figures with the Secretary General's three-year term and the number of language texts, and since the first figure stands for the story on its card, home led the story with "3" (21 Oct 2026).
- A figure is the story's own news, not a detail of something it mentions: on 8 December 2026 a story about Lebanon's disarmament talks led with "~75 armed American personnel" from a plan it cited in passing, and a story on Eisenkot's new government with "47 votes" that its standfirst never gave. The first figure is the one the standfirst states; a story with no such number has no key figures, and another block leads.
- Each claim once: a claim carries one number, so giving it twice shows the same number under two labels. Code refuses it.

**Captions**

- A short label or the question the widget answers: _Where accounts differ_, _The toll, and who gives it_, _Where the strikes landed, 10–20 October_.
- A figure's label names the measure in a few words; code supplies the number, its bound and who gives it.
- A caption says what its block shows. On 8 December 2026 "How ties broke and healed" stood over a timeline of three dates still to come in Modi's visit to Canada: a timeline of what is scheduled is "What comes next", and a caption is written for the block's items, not borrowed from the template.

**Quotes**

- A quote is a party's own words. On 8 December 2026 a tile captioned "What Netanyahu said" showed _"We don't resign."_ filed as RT's own reporting, so its face and name were RT's. An outlet's own sentence is reporting, told in the facts; code refuses it in a quotes block.
- A quote shows only the words inside the source's quotation marks. The same night a tile showed _"The next Yigal Amir is out there… an entire group," Karadi warned, referring to Rabin's assassin."_: the cited sentence reported the quotation, and the reporter's attribution read as the speaker's words. The speaker is named beneath the quote; code draws the quoted words, verbatim, and keeps a sentence with no quotation marks whole, as a party's own statement.
- A sentence that quotes its speaker only by a term is reporting, not a quote. On 9 December 2026 a tile showed _"Younes Ouayouch, founder of Baseline Solving, described the difference between financing infrastructure and retaining decision-making power over it as an "Authority Gap"."_ as his words: its marks gave him two of them, and the rest was the outlet's. Code refuses such a sentence in a quotes block and draws no tile for it.

**Analysis**

- Its own labelled block, never mixed into factual prose. Two to four sentences of realist analysis of what the story means for the parties' power and security, or none when there is no strategic dimension.
- Titles, standfirsts and statements stay literal and attributed.
- **The judgement is the ledger's own; the premises keep their standing.** An analysis sentence weighs interests and capabilities, and that weighing needs no party to have said it. When it builds on a claim not established, name the party behind that claim inside the sentence and keep the judgement, in whatever form reads best: _Lavrov's offer to weigh economic deals, while ruling out political concessions, lets Moscow seek gains without giving up leverage_; _With Kyiv saying the strikes hit energy sites, the winter grid becomes the war's pressure point_.
- **Never turn it into a list of who says what.** _Washington says the outreach will pave the way for talks, Lavrov says Russia would consider economic initiatives, and two sources say the talks aim to end the war_ is three statements with the analysis taken out. The second dry run's self-check did exactly this to an analysis that had weighed what Washington and Moscow each gain (21 Oct 2026; code now refuses such a fix). Vary the form: when Muse was shown one pattern (_if, as Lavrov says, …_), it opened all three sentences with it.

**Entity profile**

- What the entity is and why it is in the news now, in two or three sentences.
- Wikidata supplies the facts that don't change. The profile adds the present.

## 4. Sentences and marks

- **One standing per sentence.** A sentence takes the weakest standing among the claims it cites, so joining an established fact to a disputed figure marks the whole sentence disputed. Split them: _The coalition lost two officers in Najran._ and _The Houthi-run health ministry says 536 people have been killed or injured._
- **One development per sentence.** Joining unrelated developments in one sentence makes the reader find the seam. The first dry run's standfirst joined three; an auditor's story audit found a sentence tying two unrelated developments together (21 Oct 2026).
- **Cite exactly what the sentence says.** Each sentence cites the claims it rests on and no others; a cited claim that only supports background makes the mark misleading.
- **Link a name on its first mention in a section,** not every mention. Repeated links clutter the page (UI review, 20 Oct 2026). Code validates every link.
- **Successive days are developments, not conflicts.** Say claims compete only when they are rival accounts of the same happening at the same time.

## 5. The self-check turn

Every content-writing agent ends with a review turn, after its submission passes validation. Each sentence comes back beside the claims it cites, with their standings and who asserts them. The writer keeps or revises each sentence, and a revision records the reason and the earlier wording, which readers can see.

The failures it exists to catch, all from writing the first fixture stories:

| Failure | Before | Why it was wrong |
| --- | --- | --- |
| A verb stronger than the claim | _…parliament refused to vote until it knew what the army would do._ | Mada Masr reports a postponed vote, not a refusal. |
| One party's figure stated as fact | _The escalation has killed or injured 536 people in Yemen…_ | The toll rests on the Houthi-run health ministry alone. |
| A presupposition the sources dispute | _A day later Ukraine broke Trump's energy ceasefire…_ | The sources say neither side agreed to a ceasefire, so there was none to break. |
| An outlet named for its own undisputed report (dry-1) | _China announced on 19 October adjustments to export controls on certain drone-related items taking effect on 18 November, Global Times says._ | It is the paper's own reporting and nothing disputes it; naming the outlet reads as doubt the record doesn't hold. |
| Analysis made a list of accounts (dry-2) | _Washington says …, Lavrov says …, and two sources say …_ | The fix kept the attributions and dropped the judgement; attribute the premise inside the sentence instead. |
| A fix that left the next sentence pointing at the wrong thing (go-live trial, 8 Dec 2026) | _Russian forces suffered 1,853 casualties over the past day, the General Staff says. That is 25% more than the previous record, set in October._ | The fix moved the past day's figure up to lead in place of November's 68,104, and "That" now points at the wrong number. A sentence that opens by referring back (that, this, it, of those) moves or changes with the one it refers to; code refuses a fix that changes what a sentence reports and leaves the next one referring back to it. |

Questions for the turn:

1. Does each verb match the cited claim's verb (postponed, not refused; asked, not ordered; says, not shows)?
2. Does any sentence presuppose something the claims dispute, such as a ceasefire, a cause or an intention?
3. Is a figure given by one party stated as fact?
4. Does any sentence join claims of different standings, or developments that are not one?
5. Is anything named as an outlet's that was a party's, or the reverse?
6. Is any loaded term used in the ledger's own voice?
7. Could a word go without losing meaning?
8. Does each analysis sentence still weigh what the claims mean for the parties' power and security, its unestablished premises named inside it?
9. Does a fix leave a sentence that refers back (that, this, it, of those) pointing at a different sentence than before?

## 6. Writing for small models

These apply when the writer is a smaller model, such as Muse Spark, the model the reader and editors ran on in these trials, at low effort:

- Give each rule with its reason and one good and one bad example. Small models copy examples closely, so the examples must be right in every detail.
- Prefer a positive instruction (_lead with what happened_) over a ban, and keep bans for the few words in the banned list.
- Put the record and the existing prose first, and the instructions and output schema last.
- Ask for sentences with citations as structured output. Code joins, links and marks them, so the model never formats markup it could get wrong.
- Keep the self-check turn. It catches most overstatements at the cost of one short turn.

## 7. Fit

Text is drawn in fixed spaces: tiles have fixed heights, cards clamp, and peeks are 360px wide ([design.md](design.md) §5). A line that overflows is cut with an ellipsis, so the reader loses its end, which is usually where the point is. **Write to fit the smallest place the text appears.** Don't count on the clamp.

The budgets come from the desktop tile widths at Inter's average character width:

- a small tile holds about 30 characters of label per line;
- a medium tile holds about 45 characters of title per line, or 64 of body text;
- a story card holds about 45 characters of title per line.

On phones, text wraps to more lines in the same height, so the budgets carry some slack for that.

| Text | Budget | Where it is tightest |
| --- | --- | --- |
| Story title | About 10 words, at most 70 characters | Story card: 2 lines of title |
| Standfirst | 2 sentences, at most about 60 words; the first can stand alone in 30 words | Card and peek show the first sentence only |
| Statement | One sentence, at most about 35 words | — |
| Event headline | About 8 words, at most 60 characters | Wide timeline tile: 3 short lines per step |
| Feed headline | At most 80 characters | Feed row: 2 lines |
| Claim proposition | One sentence, at most about 25 words | Dispute tile: 3 lines per side |
| Dispute question | At most 60 characters | Medium tile: 2 lines of title |
| Tile caption | 2–5 words, at most 30 characters | Small tile: one line of label |
| Figure label | At most 40 characters | Small tile: 2 lines under the number |
| What's next label | At most 50 characters | Small tile: the next date's label |
| Quote (choice of span) | Medium tile: about 200 characters; large: about 320 | Choose a sentence that stands alone; never trim the source's words to fit |
| Entity profile | 2–3 sentences, at most about 70 words | Peek: 2 lines of it |
| Topic arc summary | 2–3 sentences, at most about 70 words | — |
| Analysis | 2–4 sentences, at most about 100 words | — |
| Revision reason | At most 12 words | Peek footer |

- **Code checks the budgets the way it checks citations.** Text over budget goes back to the writer with the budget and the place it must fit. A quote is never shortened by code or model; the editor picks a shorter span or a larger tile. One budget gives instead: a timeline event whose filed headline is over budget, with no shorter one given, leaves the timeline and stays in the story's account. On 8 December 2026 the lead story's editor resent one submission four times without the headlines the check asked for, and the whole edition failed over a timeline's fit.
- **Front-load meaning.** Clamped or not, the first five words are read most. Put the actor and the action there.
