import { FIT, wordCount } from "../fit";
import { slugify } from "../keys";
import { quotedRuns, quotesOnlyATerm } from "../quotation";
import { splitSentences } from "../sentences";
import type { StoryLinkType, SubjectKind } from "../vocabulary";
import { RELATIVE_TIME } from "./check-read";
import type { DraftBlock, Prose, WriteSubmission } from "./editor";
import { kindOfKey } from "./story";
import type {
  Edition,
  EditionBlock,
  EditionSentence,
  KeyKind,
  StoryKeys,
  StoryLinkEntry,
  StoryView,
} from "./story";

// Code's half of the write phase: every citation, link, block reference and size is checked, the
// writing.md §7 budgets are held, and the edition is built in the reader's contract with ledger IDs.
// What code can safely correct it corrects and says so; everything else goes back with the reason.

export interface WriteContext {
  view: StoryView;
  keys: StoryKeys;
  // Records the judge phase merged away: nothing may cite or show them.
  gone: ReadonlySet<string>;
  // Claims linked as rivals (contradicts or competes), stored or added by this edit's judge phase,
  // each pair keyed both ways round by rivalKey. Absent, disputes are not checked for links.
  rivals?: ReadonlySet<string>;
}

export const rivalKey = (a: string, b: string): string => `${a}|${b}`;

const DISPUTE_KINDS: ReadonlySet<string> = new Set(["contradicts", "competes"]);

/** Every rival pair of a story, both ways round, with the judge phase's new links. */
export const rivalPairs = (
  view: StoryView,
  added: readonly { claimId: string; otherId: string; kind: string }[] = []
): Set<string> => {
  const pairs = new Set<string>();
  const link = (a: string, b: string) => {
    pairs.add(rivalKey(a, b));
    pairs.add(rivalKey(b, a));
  };
  for (const c of view.claims) {
    for (const r of c.rivals) {
      if (DISPUTE_KINDS.has(r.kind)) {
        link(c.id, r.claimId);
      }
    }
  }
  for (const r of added) {
    if (DISPUTE_KINDS.has(r.kind)) {
      link(r.claimId, r.otherId);
    }
  }
  return pairs;
};

export type TopicChoice = { id: string } | { name: string; slug: string };

export interface EditMarker {
  subjectKind: SubjectKind;
  subjectId: string;
  reason: string;
  priority: number;
}

export interface TopicRename {
  id: string;
  name: string;
  why: string;
}

export interface WriteResult {
  edition: Edition;
  topics: TopicChoice[];
  // Ledger topics the editor renamed, as corrections (owner, 21 Oct 2026).
  topicRenames: TopicRename[];
  storyLinks: StoryLinkEntry[];
  topicSummaries: { topic: TopicChoice; summary: EditionSentence[] }[];
  markers: EditMarker[];
}

export type WriteVerdict =
  | { ok: true; result: WriteResult; draft: WriteSubmission; notes: string[] }
  | { ok: false; errors: string[] };

// Prose slots --------------------------------------------------------------------------------------

export interface ProseSlot {
  // p1, p2, … in reading order, as the self-check shows them.
  p: string;
  section: string;
  prose: Prose;
  // Where it lives in the draft.
  list: "standfirst" | "block" | "summary";
  index: number;
  at: number;
}

/** Every sentence of prose in the draft, in reading order, numbered for the self-check. */
export const proseSlots = (draft: WriteSubmission): ProseSlot[] => {
  const slots: Omit<ProseSlot, "p">[] = [];
  for (const [at, prose] of draft.standfirst.entries()) {
    slots.push({
      section: "standfirst",
      prose,
      list: "standfirst",
      index: 0,
      at,
    });
  }
  for (const [index, block] of draft.blocks.entries()) {
    if (block.kind === "facts" || block.kind === "analysis") {
      const section = block.kind === "facts" ? `"${block.title}"` : "analysis";
      for (const [at, prose] of block.sentences.entries()) {
        slots.push({ section, prose, list: "block", index, at });
      }
    }
  }
  for (const [index, summary] of (draft.topic_summaries ?? []).entries()) {
    for (const [at, prose] of summary.sentences.entries()) {
      slots.push({
        section: `summary of ${summary.topic}`,
        prose,
        list: "summary",
        index,
        at,
      });
    }
  }
  return slots.map((slot, i) => ({ ...slot, p: `p${i + 1}` }));
};

// Wording ------------------------------------------------------------------------------------------

// A party's own term in single quotes, or a quotation in double quotes: words in them are theirs.
const QUOTED =
  /"[^"]*"|“[^”]*”|(?<=^|[\s(])'[^']+'(?=[\s.,;:!?)]|$)|(?<=^|[\s(])‘[^’]+’/gu;

const BANNED: { pattern: RegExp; why: string }[] = [
  {
    pattern:
      /\b(?:reportedly|allegedly|apparently|seemingly|purportedly|according to (?:media )?reports|(?:it )?remains unclear|multiple outlets|several outlets|various outlets)\b/iu,
    why: "the marks carry verification, so prose names who says it instead of hedging",
  },
  {
    pattern:
      /\b(?:unverified|unconfirmed|uncorroborated|corroborat\w*|independently verif\w*|not been verified|trust label|the ledger)\b/iu,
    why: "prose never gives a verdict on verification or writes about the ledger; the marks do",
  },
  {
    pattern:
      /\b(?:(?:is|are|was|were) (?:believed|thought|said|understood|rumou?red) to|it is (?:believed|thought|said|understood) that)\b/iu,
    why: 'a passive hedge hides who says it: name the party ("police say he belongs to…")',
  },
];
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b|\bweek of\b/iu;
// A placeholder instead of the story: GLM-5.3 Flash, rejected three times on its form, submitted
// "test" as a title, standfirst and sentences to get past the checks, and a story went out titled
// "test" (go-live trial, 8 Dec 2026).
const PLACEHOLDER =
  /^\W*(?:test|testing|placeholder|lorem ipsum|todo|tbd|x+|title|headline|standfirst|sentence)(?:\s+(?:test|text|title|standfirst|sentence|here|\d+))*\W*$/iu;
const MARKUP = /\[[^\]]+\]\([^)]+\)/u;
const INLINE_LINK = /\[(?<words>[^\][]+)\]\((?<ref>[a-z]{2}\d+)\)/gu;

/**
 * A sentence written with its links inline, "[Aram](en1) says", is the plain sentence with those
 * links: code adds the markup either way (AGENTS.md rule 1). On 8 Dec the story editor wrote 152
 * links inline and lost 85 writes to the refusal that asked it to move them.
 */
export const liftLinks = (prose: Prose): Prose => {
  const found = [...prose.text.matchAll(INLINE_LINK)];
  if (found.length === 0) {
    return prose;
  }
  const given = prose.links ?? [];
  const lifted = found
    .map((m) => ({ text: m.groups?.words ?? "", ref: m.groups?.ref ?? "" }))
    .filter((l) => !given.some((g) => g.ref === l.ref));
  return {
    ...prose,
    text: prose.text.replace(INLINE_LINK, "$<words>"),
    links: [...given, ...lifted],
  };
};
const REPORTING =
  /\b(?:reports?|reported|says|said|according to|cites?|cited)\b/iu;
const ISO_DAY = /^\d{4}-\d{2}(?:-\d{2})?$/u;

const unquoted = (text: string) => text.replaceAll(QUOTED, " ");

const escapeRegex = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&");

const namesIn = (text: string, names: string[]) =>
  names.filter((name) =>
    new RegExp(`(?:^|\\W)${escapeRegex(name)}(?:\\W|$)`, "iu").test(text)
  );

const LINKABLE: ReadonlySet<KeyKind> = new Set(["entity", "event", "story"]);
const BIG_SIZES = new Set(["L", "W", "XL"]);
const SHOWN = 8;

/**
 * A word limit's error that says how far over the text runs and where: on 9 Dec the story editor
 * sent the same 78-word topic summary twice against a limit of 77, told only the total.
 */
const overWords = (
  where: string,
  sentences: readonly Prose[],
  limit: number,
  scope = ""
): string => {
  const counts = sentences.map((p) => wordCount(p.text));
  const total = counts.reduce((n, c) => n + c, 0);
  return `${where}: ${total} words${scope}; at most about ${limit}, so cut at least ${total - limit} (its sentences run to ${counts.join(", ")})`;
};

class WriteChecker {
  readonly errors: string[] = [];
  readonly notes: string[] = [];
  readonly ctx: WriteContext;
  readonly claims: Map<string, StoryView["claims"][number]>;
  readonly entities: Map<string, StoryView["entities"][number]>;
  readonly events: Map<string, StoryView["events"][number]>;
  readonly assertions: Map<string, StoryView["assertions"][number]>;
  readonly sourceNames: string[];

  constructor(ctx: WriteContext) {
    this.ctx = ctx;
    this.claims = new Map(ctx.view.claims.map((c) => [c.id, c]));
    this.entities = new Map(ctx.view.entities.map((e) => [e.id, e]));
    this.events = new Map(ctx.view.events.map((e) => [e.id, e]));
    this.assertions = new Map(ctx.view.assertions.map((a) => [a.id, a]));
    this.sourceNames = ctx.view.sources.map((s) => s.name);
  }

  keyOf(id: string) {
    return this.ctx.keys.key.get(id) ?? id;
  }

  /** The outlet's name when an assertion is the outlet's own reporting, else null. */
  outletVoice(a: StoryView["assertions"][number]): string | null {
    const name = this.ctx.view.sources.find((s) => s.id === a.sourceId)?.name;
    return name && a.actorLabel.trim().toLowerCase() === name.toLowerCase()
      ? name
      : null;
  }

  /** The ledger ID of a key of the given kind, or an error. */
  idOf(key: string, kind: KeyKind, where: string): string | null {
    const id = kindOfKey(key) === kind ? this.ctx.keys.id.get(key) : undefined;
    if (!id) {
      this.errors.push(`${where}: ${key} is not a ${kind} key shown to you`);
      return null;
    }
    if (this.ctx.gone.has(id)) {
      this.errors.push(
        `${where}: ${key} was merged away in the judge phase; use what it was merged into`
      );
      return null;
    }
    return id;
  }

  ids(keys: readonly string[], kind: KeyKind, where: string): string[] {
    return [
      ...new Set(
        keys.flatMap((k) => {
          const id = this.idOf(k, kind, where);
          return id ? [id] : [];
        })
      ),
    ];
  }

  fits(text: string, chars: number, what: string, where: string) {
    if (text.length > chars) {
      this.errors.push(
        `${where}: the ${what} runs to ${text.length} characters; at most ${chars} fit`
      );
    }
  }

  wording(text: string, where: string) {
    if (PLACEHOLDER.test(text)) {
      this.errors.push(
        `${where}: "${text.trim()}" is a placeholder; write the story's own words`
      );
      return;
    }
    const own = unquoted(text);
    for (const { pattern, why } of BANNED) {
      const found = pattern.exec(own);
      if (found) {
        this.errors.push(`${where}: "${found[0]}" — ${why}`);
      }
    }
    const date = ISO_DATE.exec(own);
    if (date) {
      this.errors.push(
        `${where}: "${date[0]}" — write dates as a news report would ("on 14 March")`
      );
    }
  }

  /** One sentence: plain text, one sentence long, its claims and links resolved. */
  sentence(
    written: Prose,
    where: string,
    linked: Set<string>
  ): EditionSentence | null {
    const prose = liftLinks(written);
    const text = prose.text.trim();
    if (MARKUP.test(text)) {
      this.errors.push(
        `${where}: write plain text and give names to link in links; code adds the markup`
      );
      return null;
    }
    if (splitSentences(text).length > 1) {
      this.errors.push(
        `${where}: this is more than one sentence; give each sentence as its own item`
      );
    }
    this.wording(text, where);
    const cites = this.ids(prose.cites, "claim", `${where} cites`);
    const spans: { start: number; end: number; id: string }[] = [];
    for (const link of prose.links ?? []) {
      const kind = kindOfKey(link.ref);
      if (!(kind && LINKABLE.has(kind))) {
        this.errors.push(
          `${where} links: ${link.ref} is not an entity, event or story key`
        );
        continue;
      }
      const id = this.idOf(link.ref, kind, `${where} links`);
      if (!id) {
        continue;
      }
      if (linked.has(id)) {
        this.notes.push(
          `dropped the repeated link to ${link.ref} at ${where}: a name links on its first mention in a section`
        );
        continue;
      }
      const start = text.indexOf(link.text);
      const found =
        start === -1
          ? text.toLowerCase().indexOf(link.text.toLowerCase())
          : start;
      if (found === -1 || /[[\]]/u.test(link.text)) {
        this.errors.push(
          `${where} links: "${link.text}" is not in the sentence; give the words exactly as the sentence writes them`
        );
        continue;
      }
      const end = found + link.text.length;
      if (spans.some((s) => s.start < end && found < s.end)) {
        this.notes.push(
          `dropped the link to ${link.ref} at ${where}: it overlaps another`
        );
        continue;
      }
      linked.add(id);
      spans.push({ start: found, end, id });
    }
    let marked = text;
    for (const span of spans.toSorted((a, b) => b.start - a.start)) {
      marked = `${marked.slice(0, span.start)}[${marked.slice(span.start, span.end)}](${span.id})${marked.slice(span.end)}`;
    }
    return cites.length > 0
      ? { text: marked, cites, check: { status: "confirmed" } }
      : null;
  }

  prose(
    list: readonly Prose[],
    where: string,
    budget: { words: number; what: string }
  ): EditionSentence[] {
    const linked = new Set<string>();
    return list.flatMap((prose, i) => {
      const at = `${where}[${i}]`;
      const words = wordCount(prose.text);
      if (words > budget.words) {
        this.errors.push(
          `${at}: the ${budget.what} runs to ${words} words; at most ${budget.words}`
        );
      }
      const sentence = this.sentence(prose, at, linked);
      return sentence ? [sentence] : [];
    });
  }

  title(title: string) {
    this.fits(title, FIT.title.chars, `title (${FIT.title.where})`, "title");
    this.wording(title, "title");
    const outlets = namesIn(title, this.sourceNames);
    if (outlets.length > 0 && REPORTING.test(title)) {
      this.errors.push(
        `title: it names ${outlets.join(" and ")} reporting; a title names the development and the party, never the outlet carrying it`
      );
    }
  }

  standfirst(list: readonly Prose[]): EditionSentence[] {
    const { sentences, words, firstWords, where } = FIT.standfirst;
    if (list.length > sentences) {
      this.errors.push(
        `standfirst: ${list.length} sentences; a standfirst is at most ${sentences}`
      );
    }
    const total = list.reduce((n, p) => n + wordCount(p.text), 0);
    if (total > words) {
      this.errors.push(overWords("standfirst", list, words, " in all"));
    }
    const first = wordCount(list[0]?.text ?? "");
    if (first > firstWords) {
      this.errors.push(
        `standfirst[0]: ${first} words; the first sentence must stand alone in about ${firstWords} for ${where}`
      );
    }
    return this.prose(list, "standfirst", { words, what: "sentence" });
  }

  caption(caption: string, where: string) {
    this.fits(
      caption,
      FIT.caption.chars,
      `caption (${FIT.caption.where})`,
      where
    );
  }

  quantityClaims(keys: readonly string[], where: string, dated: boolean) {
    const ids = this.ids(keys, "claim", where);
    const missing = ids.filter((id) => {
      const claim = this.claims.get(id);
      return !claim?.quantity || (dated && !claim.time);
    });
    if (missing.length > 0) {
      const usable = [...this.claims.values()]
        .filter((c) => c.quantity && (!dated || c.time))
        .map((c) => this.keyOf(c.id))
        .slice(0, SHOWN);
      this.errors.push(
        `${where}: ${missing.map((id) => this.keyOf(id)).join(", ")} ${dated ? "carry no figure with a date of their own, so the chart cannot place them" : "carry no figure"}; ${usable.length > 0 ? `claims that do: ${usable.join(", ")}` : "no claim of this story does, so leave this block out"}`
      );
    }
    return ids;
  }

  block(block: DraftBlock, i: number): EditionBlock | null {
    const where = `blocks[${i}] ${block.kind}`;
    switch (block.kind) {
      case "facts": {
        this.fits(block.title, FIT.caption.chars, "section title", where);
        if (block.sentences.length > FIT.statement.perBlock) {
          this.errors.push(
            `${where}: ${block.sentences.length} statements; at most ${FIT.statement.perBlock}, the most important first`
          );
        }
        return {
          kind: "facts",
          title: block.title,
          sentences: this.prose(block.sentences, where, {
            words: FIT.statement.words,
            what: "statement",
          }),
        };
      }
      case "analysis": {
        const { min, max, words } = FIT.analysis;
        const total = block.sentences.reduce(
          (n, p) => n + wordCount(p.text),
          0
        );
        if (block.sentences.length < min || block.sentences.length > max) {
          this.errors.push(
            `${where}: ${block.sentences.length} sentences; analysis is ${min} to ${max}, or left out`
          );
        }
        if (total > words) {
          this.errors.push(overWords(where, block.sentences, words));
        }
        return {
          kind: "analysis",
          sentences: this.prose(block.sentences, where, {
            words,
            what: "sentence",
          }),
        };
      }
      case "sources": {
        return { kind: "sources" };
      }
      default: {
        return this.visual(block, where);
      }
    }
  }

  visual(
    block: Exclude<DraftBlock, { kind: "facts" | "analysis" | "sources" }>,
    where: string
  ): EditionBlock | null {
    this.caption(block.caption, where);
    switch (block.kind) {
      case "key_figures": {
        // A claim carries one number: given twice, it shows the same number under two labels
        // (writing.md §3, key figures).
        const seen = new Set<string>();
        const items = block.items.flatMap((item, j) => {
          if (seen.has(item.claim)) {
            this.errors.push(
              `${where} items[${j}]: ${item.claim} is already a figure in this block; a claim carries one number, so give it once`
            );
            return [];
          }
          seen.add(item.claim);
          this.fits(
            item.label,
            FIT.figureLabel.chars,
            `figure label (${FIT.figureLabel.where})`,
            `${where} items[${j}]`
          );
          const [claimId] = this.quantityClaims(
            [item.claim],
            `${where} items[${j}]`,
            false
          );
          return claimId ? [{ claimId, label: item.label }] : [];
        });
        return { kind: block.kind, caption: block.caption, items };
      }
      case "figures_over_time": {
        return {
          kind: block.kind,
          caption: block.caption,
          ...(block.size ? { size: block.size } : {}),
          measure: block.measure,
          series: block.series.map((s, j) => ({
            name: s.name,
            partyId: s.party
              ? this.idOf(s.party, "entity", `${where} series[${j}]`)
              : null,
            claimIds: this.quantityClaims(
              s.claims,
              `${where} series[${j}]`,
              true
            ),
          })),
        };
      }
      case "timeline": {
        return {
          kind: block.kind,
          caption: block.caption,
          ...(block.size ? { size: block.size } : {}),
          eventIds: this.ids(block.events, "event", where),
        };
      }
      case "whats_next": {
        return {
          kind: block.kind,
          caption: block.caption,
          ...(block.size ? { size: block.size } : {}),
          items: block.items.map((item, j) => {
            const at = `${where} items[${j}]`;
            if (
              !(ISO_DAY.test(item.at) && Number.isFinite(Date.parse(item.at)))
            ) {
              this.errors.push(
                `${at}: at "${item.at}" is not an ISO date like 2026-10-27, or 2026-11 for a month`
              );
            }
            this.fits(
              item.label,
              FIT.whatsNextLabel.chars,
              `label (${FIT.whatsNextLabel.where})`,
              at
            );
            return {
              at: item.at,
              precision: item.precision,
              label: item.label,
              cites: this.ids(item.cites, "claim", at),
            };
          }),
        };
      }
      case "rival_accounts": {
        return {
          kind: block.kind,
          caption: block.caption,
          ...(block.size ? { size: block.size } : {}),
          disputes: block.disputes.map((d, j) => {
            const at = `${where} disputes[${j}]`;
            this.fits(
              d.question,
              FIT.disputeQuestion.chars,
              `question (${FIT.disputeQuestion.where})`,
              at
            );
            const accounts = d.accounts.flatMap((a) => {
              const claimId = this.idOf(a.claim, "claim", at);
              return claimId ? [{ claimId, party: a.party }] : [];
            });
            if (new Set(accounts.map((a) => a.claimId)).size < 2) {
              this.errors.push(
                `${at}: a dispute sets at least two different claims side by side`
              );
            }
            this.linkedSides(accounts, at);
            return { question: d.question, accounts };
          }),
        };
      }
      case "quotes": {
        return this.quotes(block, where);
      }
      case "map": {
        return this.places(block, where);
      }
      default: {
        return this.actors(block, where);
      }
    }
  }

  // writing.md §3 (9 Dec): a dispute's sides are claims the judge linked as rivals. 8 of 14 disputes
  // on prod paired unlinked claims, some no disagreement at all. The write phase cannot add links,
  // so the fix is to set linked claims side by side or to drop the dispute.
  linkedSides(accounts: { claimId: string }[], at: string): void {
    const { rivals } = this.ctx;
    if (!rivals) {
      return;
    }
    const ids = [...new Set(accounts.map((a) => a.claimId))];
    const unlinked = ids.filter(
      (id) =>
        !ids.some((other) => other !== id && rivals.has(rivalKey(id, other)))
    );
    if (ids.length >= 2 && unlinked.length > 0) {
      const keys = unlinked.map((id) => this.ctx.keys.key.get(id) ?? id);
      this.errors.push(
        `${at}: ${keys.join(", ")} ${keys.length === 1 ? "is" : "are"} not linked as a rival of another side; a dispute sets side by side only claims linked as contradicts or competes, so choose linked claims or drop this dispute`
      );
    }
  }

  // design.md §5.2 and §1.6: a network is drawn only when relations join its faces, and its sheet
  // lists them. In the second dry run an actors block of four people no relation joined filled a
  // large tile with faces and nothing between them.
  actors(
    block: Extract<DraftBlock, { kind: "actors" }>,
    where: string
  ): EditionBlock {
    const entityIds = this.ids(block.entities, "entity", where);
    const relationIds = this.ids(block.relations ?? [], "relation", where);
    const members = new Set(entityIds);
    const joined =
      relationIds.length > 0 ||
      this.ctx.view.relations.some(
        (r) => members.has(r.subjectId) && members.has(r.objectId)
      );
    if (!joined && entityIds.length === block.entities.length) {
      this.errors.push(
        `${where}: an actors block draws the relations among its entities, and no relation in the story joins these; choose entities a relation joins, or another block`
      );
    }
    return {
      kind: block.kind,
      caption: block.caption,
      ...(block.size ? { size: block.size } : {}),
      entityIds,
      relationIds,
    };
  }

  quotes(
    block: Extract<DraftBlock, { kind: "quotes" }>,
    where: string
  ): EditionBlock {
    const assertionIds = this.ids(block.assertions, "assertion", where);
    let size = block.size ?? undefined;
    for (const id of assertionIds) {
      const a = this.assertions.get(id);
      // A quote is a party's own words: an outlet's own sentence is its reporting (writing.md §3,
      // quotes).
      const outlet = a ? this.outletVoice(a) : null;
      if (outlet) {
        this.errors.push(
          `${where}: ${this.keyOf(id)} is ${outlet}'s own reporting, not a party's words; a quote shows what a party said, so choose an assertion that party is the speaker of`
        );
      }
      const said = a?.textEnglish ?? a?.text ?? "";
      if (quotesOnlyATerm(said)) {
        this.errors.push(
          `${where}: ${this.keyOf(id)} quotes its speaker only by a term (${quotedRuns(
            said
          )
            .map((r) => `"${r}"`)
            .join(
              ", "
            )}); the rest of its sentence is the outlet's reporting, so choose an assertion that quotes the party at length or is the party's own statement`
        );
      }
      const { length } = said;
      if (length > FIT.quote.large) {
        this.errors.push(
          `${where}: ${this.keyOf(id)} runs to ${length} characters; a quote is never trimmed, so choose one of at most ${FIT.quote.large}`
        );
      } else if (length > FIT.quote.medium && !(size && BIG_SIZES.has(size))) {
        size = "L";
        this.notes.push(
          `drew ${where} large: ${this.keyOf(id)} runs to ${length} characters, past a medium tile's ${FIT.quote.medium}`
        );
      }
    }
    return {
      kind: "quotes",
      caption: block.caption,
      ...(size ? { size } : {}),
      assertionIds,
    };
  }

  places(
    block: Extract<DraftBlock, { kind: "map" }>,
    where: string
  ): EditionBlock {
    const places = block.places.flatMap((p, j) => {
      const at = `${where} places[${j}]`;
      const entityId = this.idOf(p.entity, "entity", at);
      if (!entityId) {
        return [];
      }
      if (!this.entities.get(entityId)?.hasCoords) {
        const placed = [...this.entities.values()]
          .filter((e) => e.hasCoords)
          .map((e) => this.keyOf(e.id))
          .slice(0, SHOWN);
        this.errors.push(
          `${at}: ${p.entity} has no coordinates, so a map cannot place it; ${placed.length > 0 ? `entities that have them: ${placed.join(", ")}` : "no entity of this story has them yet, so leave the map out"}`
        );
        return [];
      }
      return [
        {
          entityId,
          label: p.label,
          eventIds: this.ids(p.events, "event", at),
        },
      ];
    });
    return {
      kind: "map",
      caption: block.caption,
      ...(block.size ? { size: block.size } : {}),
      places,
    };
  }

  headlines(
    draft: WriteSubmission,
    blocks: EditionBlock[]
  ): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [i, h] of (draft.headlines ?? []).entries()) {
      const where = `headlines[${i}]`;
      const id = this.idOf(h.event, "event", where);
      if (!id) {
        continue;
      }
      this.fits(
        h.headline,
        FIT.eventHeadline.chars,
        `headline (${FIT.eventHeadline.where})`,
        where
      );
      this.wording(h.headline, where);
      const relative = RELATIVE_TIME.exec(h.headline)?.[0];
      if (relative) {
        this.errors.push(
          `${where}: "${relative}" is relative to the day it was written; the timeline shows when, so leave the time out`
        );
      }
      out[id] = h.headline.trim();
    }
    const shown = new Set(
      blocks.flatMap((b) => (b.kind === "timeline" ? b.eventIds : []))
    );
    const long = [...shown].filter((id) => {
      const filed = this.events.get(id)?.headline ?? "";
      return !out[id] && filed.length > FIT.eventHeadline.chars;
    });
    if (long.length > 0) {
      // A long filed headline costs a timeline its event, not the story its edition: on 8 Dec the
      // lead story's editor resent one submission four times without headlines and the edition
      // failed (writing.md §7). The events stay in the story's account.
      const left = new Set(long);
      for (const [i, b] of blocks.entries()) {
        if (b.kind === "timeline") {
          blocks[i] = {
            ...b,
            eventIds: b.eventIds.filter((id) => !left.has(id)),
          };
        }
      }
      this.notes.push(
        `left ${long.map((id) => this.keyOf(id)).join(", ")} out of the timeline: their filed headlines run past ${FIT.eventHeadline.chars} characters and none shorter was given in headlines`
      );
    }
    return out;
  }

  topic(ref: string, where: string): TopicChoice | null {
    if (kindOfKey(ref) === "topic") {
      const id = this.idOf(ref, "topic", where);
      return id ? { id } : null;
    }
    const name = ref.trim();
    const slug = slugify(name);
    if (!slug) {
      this.errors.push(`${where}: give a topic's key, or a new topic's name`);
      return null;
    }
    const existing = this.ctx.view.topics.find((t) => t.slug === slug);
    return existing ? { id: existing.id } : { name, slug };
  }

  topics(draft: WriteSubmission): TopicChoice[] {
    const chosen = draft.topics.flatMap((t, i) => {
      const ref = t.topic ?? t.name ?? "";
      const choice = this.topic(ref, `topics[${i}]`);
      return choice ? [choice] : [];
    });
    const seen = new Set<string>();
    return chosen.filter((c) => {
      const key = "id" in c ? c.id : c.slug;
      const fresh = !seen.has(key);
      seen.add(key);
      return fresh;
    });
  }

  renames(draft: WriteSubmission): TopicRename[] {
    return draft.topics.flatMap((t, i) => {
      const where = `topics[${i}].rename`;
      const name = t.rename?.trim().replaceAll(/\s+/gu, " ");
      if (!name) {
        return [];
      }
      const id =
        t.topic && kindOfKey(t.topic) === "topic"
          ? this.idOf(t.topic, "topic", where)
          : null;
      if (!id) {
        this.errors.push(
          `${where}: only a ledger topic (tp…) is renamed; a new topic takes its name as given`
        );
        return [];
      }
      const { min, max } = FIT.topicName;
      if (name.length < min || name.length > max) {
        this.errors.push(
          `${where}: ${name.length} characters; a topic's name runs ${min} to ${max}`
        );
      }
      const why = t.rename_why?.trim() ?? "";
      if (!why || wordCount(why) > FIT.revisionReason.words) {
        this.errors.push(
          `${where}: give rename_why, at most ${FIT.revisionReason.words} words, which the console shows`
        );
      }
      const other = this.ctx.view.topics.find(
        (v) => v.slug === slugify(name) && v.id !== id
      );
      if (other) {
        this.errors.push(
          `${where}: another topic is already named "${name}"; choose that topic instead`
        );
      }
      return [{ id, name, why }];
    });
  }

  summaries(
    draft: WriteSubmission,
    topics: readonly TopicChoice[]
  ): WriteResult["topicSummaries"] {
    const keyOfChoice = (c: TopicChoice) => ("id" in c ? c.id : c.slug);
    const chosen = new Set(topics.map(keyOfChoice));
    return (draft.topic_summaries ?? []).flatMap((s, i) => {
      const where = `topic_summaries[${i}]`;
      const topic = this.topic(s.topic, where);
      if (!topic) {
        return [];
      }
      if (!chosen.has(keyOfChoice(topic))) {
        this.errors.push(
          `${where}: ${s.topic} is not one of this story's topics`
        );
        return [];
      }
      const { min, max, words } = FIT.topicSummary;
      const total = s.sentences.reduce((n, p) => n + wordCount(p.text), 0);
      if (s.sentences.length < min || s.sentences.length > max) {
        this.errors.push(
          `${where}: ${s.sentences.length} sentences; an arc summary is ${min} to ${max}`
        );
      }
      if (total > words) {
        this.errors.push(overWords(where, s.sentences, words));
      }
      return [
        {
          topic,
          summary: this.prose(s.sentences, where, { words, what: "sentence" }),
        },
      ];
    });
  }

  storyLinks(draft: WriteSubmission): StoryLinkEntry[] {
    const out = new Map<string, StoryLinkEntry>();
    for (const [i, l] of (draft.story_links ?? []).entries()) {
      const id = this.idOf(l.story, "story", `story_links[${i}]`);
      if (!id) {
        continue;
      }
      if (id === this.ctx.view.story.id) {
        this.errors.push(`story_links[${i}]: st1 is this story`);
        continue;
      }
      out.set(`${id} ${l.type}`, {
        toStoryId: id,
        type: l.type as StoryLinkType,
        rationale: l.why,
      });
    }
    return [...out.values()];
  }

  markers(draft: WriteSubmission): EditMarker[] {
    return (draft.markers ?? []).flatMap((m, i) => {
      const kind = kindOfKey(m.subject);
      const id = kind ? this.idOf(m.subject, kind, `markers[${i}]`) : null;
      if (!(kind && id)) {
        if (!kind) {
          this.errors.push(
            `markers[${i}]: ${m.subject} is not a key shown to you`
          );
        }
        return [];
      }
      return [
        {
          subjectKind: kind as SubjectKind,
          subjectId: id,
          reason: m.reason,
          priority: m.priority,
        },
      ];
    });
  }
}

/** The draft as code completes it: a coverage block when there is none. */
const completed = (
  draft: WriteSubmission,
  notes: string[]
): WriteSubmission => {
  if (draft.blocks.some((b) => b.kind === "sources")) {
    return draft;
  }
  notes.push("added the coverage block (sources) at the end");
  return { ...draft, blocks: [...draft.blocks, { kind: "sources" }] };
};

/** The write phase's submission, checked and built into an edition with ledger IDs. */
export const checkWrite = (
  submitted: WriteSubmission,
  ctx: WriteContext
): WriteVerdict => {
  const checker = new WriteChecker(ctx);
  const draft = completed(submitted, checker.notes);
  checker.title(draft.title);
  const standfirst = checker.standfirst(draft.standfirst);
  if (!draft.blocks.some((b) => b.kind === "facts")) {
    checker.errors.push(
      'blocks: no facts block; the story needs its statements ("What happened")'
    );
  }
  if (draft.blocks.filter((b) => b.kind === "analysis").length > 1) {
    checker.errors.push("blocks: one analysis block at most");
  }
  const blocks = draft.blocks.flatMap((b, i) => {
    const built = checker.block(b, i);
    return built ? [built] : [];
  });
  const eventHeadlines = checker.headlines(draft, blocks);
  // A timeline left without events by the step above has nothing to draw.
  const drawn = blocks.filter(
    (b) => b.kind !== "timeline" || b.eventIds.length > 0
  );
  const topics = checker.topics(draft);
  const topicRenames = checker.renames(draft);
  const topicSummaries = checker.summaries(draft, topics);
  const storyLinks = checker.storyLinks(draft);
  const markers = checker.markers(draft);
  if (checker.errors.length > 0) {
    return { ok: false, errors: checker.errors };
  }
  return {
    ok: true,
    draft,
    notes: checker.notes,
    result: {
      edition: {
        title: draft.title.trim(),
        template: draft.template,
        status: draft.status,
        significance: draft.significance,
        standfirst,
        blocks: drawn,
        eventHeadlines,
      },
      topics,
      topicRenames,
      storyLinks,
      topicSummaries,
      markers,
    },
  };
};

/**
 * Sentences written outside an edition's draft (the auditor's prose fixes), checked as the editor's
 * are: keys, links, wording and one sentence each.
 */
export const checkProse = (
  list: readonly Prose[],
  ctx: WriteContext,
  where: string
): { sentences: EditionSentence[]; errors: string[] } => {
  const checker = new WriteChecker(ctx);
  const linked = new Set<string>();
  const sentences = list.flatMap((prose, i) => {
    const sentence = checker.sentence(prose, `${where}[${i}]`, linked);
    return sentence ? [sentence] : [];
  });
  return { sentences, errors: checker.errors };
};
