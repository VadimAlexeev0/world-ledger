import { FIT } from "../fit";
import { nameKey } from "../keys";
import type { JudgedDimensions } from "../trust";
import { standingOfLabel } from "../vocabulary";
import type { Standing, TrustLabel } from "../vocabulary";
import { proseSlots } from "./check-write";
import type { ProseSlot } from "./check-write";
import type { WriteSubmission } from "./editor";
import type { StoryAssertion, StoryKeys, StoryView } from "./story";

// What code notices in an edition before the self-check (writing.md §5), only where it can be
// precise: a sentence joining claims of different standings, a party's claim told as fact, a verb
// no cited claim uses, an outlet named for a party's words, wording that echoes a disputed claim it
// does not cite, and central claims nothing uses. Each may be fine; the model decides.

type DraftBlock = WriteSubmission["blocks"][number];

/** The claims a non-prose block cites. */
const blockCites = (b: DraftBlock): string[] => {
  switch (b.kind) {
    case "key_figures": {
      return b.items.map((i) => i.claim);
    }
    case "figures_over_time": {
      return b.series.flatMap((s) => s.claims);
    }
    case "whats_next": {
      return b.items.flatMap((i) => i.cites);
    }
    case "rival_accounts": {
      return b.disputes.flatMap((d) => d.accounts.map((a) => a.claim));
    }
    default: {
      return [];
    }
  }
};

export interface NoticeWriteContext {
  view: StoryView;
  keys: StoryKeys;
  // Each claim's label after the judge phase, by ID.
  labels: ReadonlyMap<string, TrustLabel>;
  // This edit's judgements, by claim ID; a claim not judged now keeps its last one.
  judged?: ReadonlyMap<string, JudgedDimensions>;
}

const STANDING_WORDS: Record<Standing, string> = {
  established: "established",
  one_bloc: "within one bloc",
  disputed: "disputed",
  uncorroborated: "not yet corroborated",
  doubtful: "doubtful",
};

// Verbs whose strength a reader takes at its word, each with the forms a claim would use.
const STRONG_VERBS: { said: RegExp; claimed: RegExp }[] = [
  ["refus", "refus"],
  ["reject", "reject"],
  ["order", "order"],
  ["confirm", "confirm"],
  ["admit", "admi"],
  ["prove|proof", "prov|proof"],
  ["shows?|showed|shown", "show"],
  ["broke|break", "broke|break|breach"],
  ["violat", "violat|breach"],
  ["bann?", "ban"],
  ["vow", "vow|pledg"],
  ["den(?:y|ie)", "den(?:y|ie)"],
  ["block", "block"],
  ["seiz", "seiz"],
  ["threat", "threat|warn"],
  ["demand", "demand"],
  ["condemn", "condemn"],
  ["approv", "approv|authori|pass"],
  ["agree", "agree|accept"],
  ["kill", "kill|dead|death|died"],
].map(([said, claimed]) => ({
  said: new RegExp(`\\b(?:${said})\\w*`, "iu"),
  claimed: new RegExp(`\\b(?:${claimed})`, "iu"),
}));

const STOP = new Set(
  "about after against also among and are around been before being between both but by can could did does for from had has have her his into its may might more most not now officials only other over said say says some such than that the their them then there these they this those through under was were what when where which while who will with would year years".split(
    " "
  )
);
const MIN_WORD = 4;
const ECHO_SHARE = 0.6;
const ECHO_MIN_WORDS = 3;
const SHOWN = 12;
const RECENT_DAYS_MS = 3 * 86_400_000;
const QUOTE_CHARS = 90;

const contentWords = (text: string): string[] => [
  ...new Set(
    nameKey(text)
      .split(" ")
      .filter((w) => w.length >= MIN_WORD && !STOP.has(w))
  ),
];

const clip = (text: string) =>
  text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS)}…` : text;

const QUOTED = /"[^"]*"|“[^”]*”|(?<=^|[\s(])'[^']+'(?=[\s.,;:!?)]|$)/gu;

class Noticer {
  readonly ctx: NoticeWriteContext;
  readonly claims: Map<string, StoryView["claims"][number]>;
  readonly assertionsOf = new Map<string, StoryAssertion[]>();
  readonly sources: Map<string, StoryView["sources"][number]>;
  readonly entities: Map<string, StoryView["entities"][number]>;

  constructor(ctx: NoticeWriteContext) {
    this.ctx = ctx;
    this.claims = new Map(ctx.view.claims.map((c) => [c.id, c]));
    this.sources = new Map(ctx.view.sources.map((s) => [s.id, s]));
    this.entities = new Map(ctx.view.entities.map((e) => [e.id, e]));
    for (const a of ctx.view.assertions) {
      const list = this.assertionsOf.get(a.claimId) ?? [];
      list.push(a);
      this.assertionsOf.set(a.claimId, list);
    }
  }

  idOf(key: string) {
    return this.ctx.keys.id.get(key) ?? null;
  }

  keyOf(id: string) {
    return this.ctx.keys.key.get(id) ?? id;
  }

  standing(claimId: string): Standing {
    const label = this.ctx.labels.get(claimId);
    return label ? standingOfLabel[label] : "uncorroborated";
  }

  /** Whether the outlet speaks for itself: its own reporting, not a party's words it carries. */
  /** The outlet speaking for itself, whether or not the reader linked it to an entity record. */
  ownReporting(a: StoryAssertion): boolean {
    const outlet = nameKey(this.sources.get(a.sourceId)?.name ?? "");
    const entity = a.actorEntityId ? this.entities.get(a.actorEntityId) : null;
    return (
      a.via.length === 0 &&
      [a.actorLabel, entity?.name ?? ""].some((n) => n && nameKey(n) === outlet)
    );
  }

  backers(claimId: string) {
    return (this.assertionsOf.get(claimId) ?? []).filter(
      (a) => a.stance === "asserts" || a.stance === "supports"
    );
  }

  partyNames(a: StoryAssertion): string[] {
    const entity = a.actorEntityId ? this.entities.get(a.actorEntityId) : null;
    return [a.actorLabel, entity?.name ?? ""].filter(Boolean);
  }

  mixed(p: string, cited: string[], room: boolean): string | null {
    const standings = new Map<Standing, string[]>();
    for (const id of cited) {
      const s = this.standing(id);
      standings.set(s, [...(standings.get(s) ?? []), this.keyOf(id)]);
    }
    if (standings.size < 2) {
      return null;
    }
    const parts = [...standings].map(
      ([s, keys]) => `${keys.join(", ")} ${STANDING_WORDS[s]}`
    );
    // Told to split a standfirst already two sentences long, the editor was then refused for a
    // third (9 Dec, three times in half an hour): a full section can only lose words.
    const fix = room
      ? "split it or cite only what it says"
      : "its section holds no more sentences, so cite only what it says and drop the rest";
    return `${p} joins claims of different standing (${parts.join("; ")}): one standing per sentence, so ${fix}.`;
  }

  /**
   * A party's word about itself, told plainly as what it said or did. A side's count of its
   * enemy's losses never is, however the reader filed it (product.md §5, trust rules 6): the
   * go-live ledger told "On 8 November alone, Russia lost 2,980 troops" with no one named.
   */
  ownWord(id: string): boolean {
    const claim = this.claims.get(id);
    const judged = this.ctx.judged?.get(id) ?? claim?.judged;
    return Boolean(claim?.selfAttested) && !judged?.enemy_losses;
  }

  /** A claim only a party asserts, not yet established, in a sentence that names no one who says it. */
  toldAsFact(p: string, text: string, links: string[], cited: string[]) {
    const words = new Set(contentWords(text));
    const out: string[] = [];
    for (const id of cited) {
      const claim = this.claims.get(id);
      if (!claim || this.standing(id) === "established" || this.ownWord(id)) {
        continue;
      }
      const backers = this.backers(id);
      // An outlet's own report is told plainly, unless a party disputes it: then it is the
      // outlet's (writing.md §2; dry-4 told Premium Times' finding INEC denied as fact).
      const ownUndisputed =
        this.standing(id) !== "disputed" &&
        backers.some((a) => this.ownReporting(a));
      if (backers.length === 0 || ownUndisputed) {
        continue;
      }
      const named = backers.some(
        (a) =>
          (a.actorEntityId && links.includes(a.actorEntityId)) ||
          this.partyNames(a).some((n) =>
            contentWords(n).some((w) => words.has(w))
          )
      );
      if (!named) {
        const who = [...new Set(backers.map((a) => a.actorLabel))]
          .slice(0, 2)
          .join(" and ");
        out.push(
          `${p} tells ${this.keyOf(id)} as fact, but only ${who} asserts it (${STANDING_WORDS[this.standing(id)]}): name who says it.`
        );
      }
    }
    return out;
  }

  /**
   * An outlet's own evaluation, allegation or prediction told as fact: rule 15 names the outlet for
   * these. In the writing benchmark Muse stated Global Times' and Scroll.in's judgements plainly.
   */
  outletJudgementUnnamed(p: string, text: string, cited: string[]) {
    const own = text.replaceAll(QUOTED, " ").toLowerCase();
    return cited.flatMap((id) => {
      const claim = this.claims.get(id);
      const backers = this.backers(id);
      const judgement =
        claim &&
        ["evaluation", "allegation", "prediction"].includes(claim.modality);
      if (
        !judgement ||
        backers.length === 0 ||
        !backers.every((a) => this.ownReporting(a))
      ) {
        return [];
      }
      const outlets = [
        ...new Set(
          backers.map((a) => this.sources.get(a.sourceId)?.name ?? "")
        ),
      ].filter(Boolean);
      return outlets.some((o) => own.includes(o.toLowerCase()))
        ? []
        : [
            `${p} tells ${this.keyOf(id)}, ${outlets.slice(0, 2).join(" and ")}'s own ${claim.modality}, as fact: name the outlet, since the judgement is its own (rule 15).`,
          ];
    });
  }

  strongVerbs(p: string, text: string, cited: string[]) {
    const own = text.replaceAll(QUOTED, " ");
    const basis = cited
      .flatMap((id) => [
        this.claims.get(id)?.proposition ?? "",
        ...(this.assertionsOf.get(id) ?? []).map(
          (a) => a.textEnglish ?? a.text
        ),
      ])
      .join(" ");
    return STRONG_VERBS.flatMap(({ said, claimed }) => {
      const found = said.exec(own);
      if (!found || claimed.test(basis)) {
        return [];
      }
      const first = cited[0] ? this.claims.get(cited[0]) : undefined;
      return [
        `${p} says "${found[0]}", but no claim it cites says so${first ? ` (${this.keyOf(first.id)}: "${clip(first.proposition)}")` : ""}: match the verb to the claim.`,
      ];
    });
  }

  /** Whether a claim stands unchallenged: a fact no one denies, rivals or disputes. */
  plainFact(id: string) {
    const claim = this.claims.get(id);
    return (
      claim?.modality === "fact" &&
      claim.rivals.length === 0 &&
      !["disputed", "doubtful"].includes(this.standing(id)) &&
      !(this.assertionsOf.get(id) ?? []).some((a) => a.stance === "denies")
    );
  }

  outletNamed(p: string, text: string, cited: string[]) {
    const own = text.replaceAll(QUOTED, " ").toLowerCase();
    return this.ctx.view.sources.flatMap((source) => {
      if (!own.includes(source.name.toLowerCase())) {
        return [];
      }
      const itsOwn = cited.filter((id) =>
        (this.assertionsOf.get(id) ?? []).some(
          (a) => a.sourceId === source.id && this.ownReporting(a)
        )
      );
      if (itsOwn.length === 0) {
        return [
          `${p} names ${source.name}, but the claims it cites are not its own reporting: name the party whose words they are.`,
        ];
      }
      return itsOwn.every((id) => this.plainFact(id))
        ? [
            `${p} names ${source.name} for its own report of ${itsOwn.map((id) => this.keyOf(id)).join(", ")}, a fact no one disputes: the mark already shows how far it holds, so tell it plainly as what happened.`,
          ]
        : [];
    });
  }

  /** Wording close to a disputed claim the sentence does not cite: a presupposition the sources dispute. */
  echoes(p: string, text: string, cited: Set<string>) {
    const words = new Set(contentWords(text));
    return this.ctx.view.claims.flatMap((claim) => {
      if (cited.has(claim.id)) {
        return [];
      }
      const denied = (this.assertionsOf.get(claim.id) ?? []).filter(
        (a) => a.stance === "denies"
      );
      const disputed =
        denied.length > 0 ||
        ["disputed", "doubtful"].includes(this.standing(claim.id));
      const own = contentWords(claim.proposition);
      if (!disputed || own.length < ECHO_MIN_WORDS) {
        return [];
      }
      const share = own.filter((w) => words.has(w)).length / own.length;
      if (share < ECHO_SHARE) {
        return [];
      }
      const by = denied[0] ? `, denied by ${denied[0].actorLabel}` : "";
      return [
        `${p} echoes ${this.keyOf(claim.id)} ("${clip(claim.proposition)}"), which is ${STANDING_WORDS[this.standing(claim.id)]}${by}, without citing it: does it take for granted what the sources dispute?`,
      ];
    });
  }

  /** Central claims of the latest news that no sentence or block uses. */
  unused(draft: WriteSubmission): string[] {
    const used = new Set<string>();
    const note = (key: string) => {
      const id = this.idOf(key);
      if (id) {
        used.add(id);
      }
    };
    for (const slot of proseSlots(draft)) {
      for (const k of slot.prose.cites) {
        note(k);
      }
    }
    for (const b of draft.blocks) {
      for (const k of blockCites(b)) {
        note(k);
      }
    }
    const news = this.ctx.view.events.filter(
      (e) => !(e.background || e.scheduled)
    );
    const latest = Math.max(0, ...news.map((e) => e.time.start));
    const recent = new Set(
      news
        .filter((e) => latest - e.time.start <= RECENT_DAYS_MS)
        .map((e) => e.id)
    );
    const missed = this.ctx.view.claims.filter(
      (c) => c.central && recent.has(c.eventId) && !used.has(c.id)
    );
    if (missed.length === 0) {
      return [];
    }
    return [
      `Central claims of the latest news that nothing uses (${missed.length}); is a central development missing?`,
      ...missed
        .slice(0, SHOWN)
        .map(
          (c) =>
            `  ${this.keyOf(c.id)} (${this.keyOf(c.eventId)}) ${clip(c.proposition)}`
        ),
      ...(missed.length > SHOWN
        ? [`  … and ${missed.length - SHOWN} more`]
        : []),
    ];
  }
}

/**
 * The standfirst and the first facts block lead with the newest development (writing.md; the
 * editor's rules 26 and 27). The second trial opened "What happened" with Egypt's part in the 2015
 * coalition: a lead resting only on background events is noticed.
 */
const backgroundLeads = (
  draft: WriteSubmission,
  ctx: NoticeWriteContext,
  idOf: (key: string) => string | null
): string[] => {
  const eventOf = new Map(ctx.view.claims.map((c) => [c.id, c.eventId]));
  const background = new Map(ctx.view.events.map((e) => [e.id, e.background]));
  const facts = draft.blocks.findIndex((b) => b.kind === "facts");
  const leads = proseSlots(draft).filter(
    (s) =>
      s.at === 0 &&
      (s.list === "standfirst" || (s.list === "block" && s.index === facts))
  );
  return leads.flatMap((slot) => {
    const events = slot.prose.cites.flatMap((k) => {
      const event = eventOf.get(idOf(k) ?? "");
      return event ? [event] : [];
    });
    const onlyBackground =
      events.length > 0 && events.every((e) => background.get(e) === true);
    const where =
      slot.list === "standfirst" ? "the standfirst" : "the first facts block";
    return onlyBackground
      ? [
          `${slot.p} opens ${where} with background only; lead with the newest development and give background after it`,
        ]
      : [];
  });
};

const sameWords = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Repetition (rule 24): two sentences of one section citing the same claims, or a sentence that
 * repeats another word for word anywhere in the edition, as the dry runs' facts blocks often
 * repeated the standfirst.
 */
const repeatedInBlock = (draft: WriteSubmission): string[] => {
  const seen = new Map<string, string>();
  const words = new Map<string, string>();
  const out: string[] = [];
  for (const slot of proseSlots(draft)) {
    const same = words.get(sameWords(slot.prose.text));
    if (same) {
      out.push(
        `${slot.p} repeats ${same} word for word: say it once, or say what this place adds`
      );
      continue;
    }
    words.set(sameWords(slot.prose.text), slot.p);
    const cites = [...new Set(slot.prose.cites)].toSorted().join(",");
    const place = `${slot.list} ${slot.index} ${cites}`;
    const earlier = seen.get(place);
    if (earlier) {
      out.push(
        `${slot.p} cites the same claims as ${earlier} in the same section: say it once, or cite what each adds`
      );
    } else {
      seen.set(place, slot.p);
    }
  }
  return out;
};

// An attribution: a party's words up to a reporting verb, at a sentence's start or its end.
const REPORTING_VERB =
  "says|say|said|reports|report|reported|adds|added|argues|argued";
const OPENING_ATTRIBUTION = new RegExp(
  `^((?:[\\p{L}\\p{N}'’-]+\\s+){0,5}?(?:${REPORTING_VERB}))\\b`,
  "iu"
);
const CLOSING_ATTRIBUTION = new RegExp(
  `,\\s*((?:[\\p{L}\\p{N}'’-]+\\s+){0,5}?(?:${REPORTING_VERB}))\\.?$`,
  "iu"
);
// Three sentences of a section with one attribution read as a refrain.
const REFRAIN = 3;

const attributionOf = (text: string): string | null => {
  const plain = text
    .replaceAll(/\[(?<name>[^\]]+)\]\([^)]+\)/gu, "$<name>")
    .trim();
  const found =
    OPENING_ATTRIBUTION.exec(plain)?.[1] ??
    CLOSING_ATTRIBUTION.exec(plain)?.[1];
  return found ? sameWords(found) : null;
};

/**
 * The same attribution three times in one section (writing.md §2): dry-4 opened six facts in a row
 * with "The Saudi account says" and five with "Sources say".
 */
const refrains = (draft: WriteSubmission): string[] => {
  const bySection = new Map<string, Map<string, string[]>>();
  for (const slot of proseSlots(draft)) {
    const attribution = attributionOf(slot.prose.text);
    if (!attribution) {
      continue;
    }
    const section = `${slot.list} ${slot.index}`;
    const counts = bySection.get(section) ?? new Map<string, string[]>();
    counts.set(attribution, [...(counts.get(attribution) ?? []), slot.p]);
    bySection.set(section, counts);
  }
  return [...bySection.values()].flatMap((counts) =>
    [...counts].flatMap(([attribution, ps]) =>
      ps.length >= REFRAIN
        ? [
            `${ps.join(", ")} all carry "${attribution}": name the party in full once in the section, then by a short name, or after the news, or in the section's title`,
          ]
        : []
    )
  );
};

// What a report doesn't say, which tells the reader nothing (writing.md §2).
const NOT_SAID =
  /\b(?:no (?:further |more |other )?(?:details?|information) (?:on|about|of|was|were|is|are|has|have)|gave no (?:details?|information)|(?:did|does) not (?:give|provide|specify|disclose|say) (?:any )?(?:details?|how|what|when|where|why|who|whether)|(?:was|were|is|are) not (?:specified|disclosed))\b/iu;

const notSaid = (draft: WriteSubmission): string[] =>
  proseSlots(draft).flatMap((slot) =>
    NOT_SAID.test(slot.prose.text.replaceAll(QUOTED, " "))
      ? [
          `${slot.p} says what a report doesn't say: drop it, or give an open question the parties raise in what's next`,
        ]
      : []
  );

export interface WriteNotices {
  // One line per thing noticed, by sentence number.
  notices: string[];
  // Central claims of the latest news that nothing uses: a heading, then one line each.
  unused: string[];
}

/** Whether a sentence's section can take one more, as a split would need (fit.ts). */
const hasRoom = (draft: WriteSubmission, slot: ProseSlot): boolean => {
  if (slot.list === "standfirst") {
    return draft.standfirst.length < FIT.standfirst.sentences;
  }
  if (slot.list === "summary") {
    const summary = draft.topic_summaries?.[slot.index];
    return (summary?.sentences.length ?? 0) < FIT.topicSummary.max;
  }
  const block = draft.blocks[slot.index];
  if (block?.kind === "facts") {
    return block.sentences.length < FIT.statement.perBlock;
  }
  if (block?.kind === "analysis") {
    return block.sentences.length < FIT.analysis.max;
  }
  return true;
};

/** What code notices in a draft, each line ready to show the model. */
export const noticeWrite = (
  draft: WriteSubmission,
  ctx: NoticeWriteContext
): WriteNotices => {
  const n = new Noticer(ctx);
  const notices: string[] = [];
  for (const slot of proseSlots(draft)) {
    const cited = slot.prose.cites.flatMap((k) => {
      const id = n.idOf(k);
      return id ? [id] : [];
    });
    const links = (slot.prose.links ?? []).flatMap((l) => {
      const id = n.idOf(l.ref);
      return id ? [id] : [];
    });
    const { text } = slot.prose;
    const mixed = n.mixed(slot.p, cited, hasRoom(draft, slot));
    notices.push(
      ...(mixed ? [mixed] : []),
      ...n.toldAsFact(slot.p, text, links, cited),
      ...n.strongVerbs(slot.p, text, cited),
      ...n.outletNamed(slot.p, text, cited),
      ...n.outletJudgementUnnamed(slot.p, text, cited),
      ...n.echoes(slot.p, text, new Set(cited))
    );
  }
  notices.push(
    ...backgroundLeads(draft, ctx, (k) => n.idOf(k)),
    ...repeatedInBlock(draft),
    ...refrains(draft),
    ...notSaid(draft)
  );
  return { notices, unused: n.unused(draft) };
};
