import { isYoung } from "@world-ledger/domain/contracts/check-judge";
import type { JudgeResult } from "@world-ledger/domain/contracts/check-judge";
import { proseSlots } from "@world-ledger/domain/contracts/check-write";
import type { WriteResult } from "@world-ledger/domain/contracts/check-write";
import type { WriteSubmission } from "@world-ledger/domain/contracts/editor";
import type { WriteNotices } from "@world-ledger/domain/contracts/notice-write";
import type {
  Edition,
  EditionSentence,
  StoryAssertion,
  StoryClaim,
  StoryEvent,
  StoryTime,
  StoryView,
} from "@world-ledger/domain/contracts/story";
import { reportingCounts } from "@world-ledger/domain/evidence";
import { standingOfLabel } from "@world-ledger/domain/vocabulary";
import type { Standing, TrustLabel } from "@world-ledger/domain/vocabulary";

import { escape } from "../reader/render-text";
import type { StoryContext } from "./ports";
import { REVIEW_QUESTIONS } from "./prompt";

// How the story is laid out for the editor. Records carry the keys code gave them; source text is
// escaped, so it cannot open or close the prompt's tags.

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** A time as a report would give it, at its precision. */
export const when = ({ start, precision }: StoryTime): string => {
  const d = new Date(start);
  const month = MONTHS[d.getUTCMonth()] ?? "";
  const year = d.getUTCFullYear();
  if (precision === "year") {
    return `${year}`;
  }
  if (precision === "month") {
    return `${month} ${year}`;
  }
  const day = `${d.getUTCDate()} ${month} ${year}`;
  return precision === "week" ? `around ${day}` : day;
};

const moment = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ""} ${d.toISOString().slice(11, 16)} UTC`;
};

export const STANDING_NAMES: Record<Standing, string> = {
  established: "established",
  one_bloc: "within one bloc",
  disputed: "disputed",
  uncorroborated: "not yet corroborated",
  doubtful: "doubtful",
};

export const standingName = (label: TrustLabel | null): string =>
  label ? STANDING_NAMES[standingOfLabel[label]] : "not yet judged";

/** A side's count of its enemy's losses is never its own word (product.md §5, trust rules 6). */
const whoseWord = (c: StoryClaim): string | null => {
  if (c.judged?.enemy_losses) {
    return "a side's count of its enemy's losses";
  }
  return c.selfAttested ? "self-attested" : null;
};

class StoryRenderer {
  readonly ctx: StoryContext;
  readonly sources: Map<string, StoryView["sources"][number]>;
  readonly entities: Map<string, StoryView["entities"][number]>;
  readonly assertionsOf = new Map<string, StoryAssertion[]>();
  readonly outside: Map<string, StoryView["outside"][number]>;

  constructor(ctx: StoryContext) {
    this.ctx = ctx;
    const { view } = ctx;
    this.sources = new Map(view.sources.map((s) => [s.id, s]));
    this.entities = new Map(view.entities.map((e) => [e.id, e]));
    this.outside = new Map(view.outside.map((c) => [c.id, c]));
    for (const a of view.assertions) {
      const list = this.assertionsOf.get(a.claimId) ?? [];
      list.push(a);
      this.assertionsOf.set(a.claimId, list);
    }
  }

  k(id: string) {
    return this.ctx.keys.key.get(id) ?? id;
  }

  young(createdAt: number, editedAt: number | null = this.ctx.view.editedAt) {
    return isYoung(createdAt, editedAt, this.ctx.view.loadedAt);
  }

  name(entityId: string | null) {
    return entityId ? (this.entities.get(entityId)?.name ?? entityId) : null;
  }

  header(): string[] {
    const { story, editedAt, topics, storyTopics } = this.ctx.view;
    const mine = topics.filter((t) => storyTopics.includes(t.id));
    return [
      `st1 "${escape(story.title)}" — ${story.status}, significance ${story.significance}, filed from ${moment(story.createdAt)}.`,
      editedAt === null
        ? "This is its first edition: every record is new."
        : `Its edition ${story.revision} was written ${moment(editedAt)}; records filed since are marked new.`,
      `Its topics: ${mine.length > 0 ? mine.map((t) => `${this.k(t.id)} ${escape(t.name)}`).join("; ") : "none yet"}.`,
    ];
  }

  entityLines(): string[] {
    return this.ctx.view.entities.map((e) => {
      const tags = [
        e.type,
        e.country,
        e.hasCoords ? "on the map" : null,
      ].filter(Boolean);
      return `${this.k(e.id)} ${escape(e.name)} [${tags.join(", ")}]${e.description ? ` — ${escape(e.description)}` : ""}`;
    });
  }

  relationLines(): string[] {
    return this.ctx.view.relations.map((r) => {
      const backs = r.claims
        .filter((c) => c.stance === "backs")
        .map((c) => this.claimRef(c.claimId));
      const disputes = r.claims
        .filter((c) => c.stance === "disputes")
        .map((c) => this.claimRef(c.claimId));
      const dates = [
        r.validFrom ? `from ${r.validFrom}` : null,
        r.validTo ? `to ${r.validTo}` : null,
      ]
        .filter(Boolean)
        .join(" ");
      return `${this.k(r.id)} ${this.k(r.subjectId)} ${r.type} ${this.k(r.objectId)}${dates ? ` (${dates})` : ""} [${standingName(r.label)}]${backs.length > 0 ? ` — backed by ${backs.join(", ")}` : ""}${disputes.length > 0 ? `; disputed by ${disputes.join(", ")}` : ""}`;
    });
  }

  claimRef(id: string) {
    const key = this.ctx.keys.key.get(id);
    if (key) {
      return key;
    }
    const other = this.outside.get(id);
    return other
      ? `a claim of another story ("${escape(other.proposition)}", ${standingName(other.label)})`
      : "a claim outside this story";
  }

  assertionLine(a: StoryAssertion): string {
    const source = this.sources.get(a.sourceId);
    const via =
      a.via.length > 0 ? `, via ${a.via.map(escape).join(" → ")}` : "";
    const outlet = source
      ? `${escape(source.name)} (${source.bloc}, ${source.originGroup})`
      : a.sourceId;
    const text = a.textEnglish
      ? `"${escape(a.textEnglish)}" (translated)`
      : `"${escape(a.text)}"`;
    return `      ${this.k(a.id)} ${a.stance} — ${escape(a.actorLabel)}${via}, in ${outlet}: ${text}`;
  }

  judgingNote(c: StoryClaim): string {
    if (this.ctx.due.has(c.id)) {
      return c.judgedKey === null
        ? "JUDGE: never judged"
        : `JUDGE: its evidence changed since it was judged ${standingName(c.label)}`;
    }
    return `judged ${standingName(c.label)}`;
  }

  claimLines(c: StoryClaim): string[] {
    const q = c.quantity;
    const tags = [
      c.modality,
      c.central ? "central" : null,
      whoseWord(c),
      c.highImpact ? `high impact: ${c.highImpact}` : null,
      q
        ? `${q.bound} ${q.value}${q.upper === null ? "" : `–${q.upper}`} ${escape(q.measure)}`
        : null,
      c.time ? `dated ${when(c.time)}` : null,
      this.young(c.createdAt) ? "new" : null,
    ].filter(Boolean);
    const assertions = this.assertionsOf.get(c.id) ?? [];
    const counts = reportingCounts(
      assertions.map((a) => {
        const s = this.sources.get(a.sourceId);
        return {
          ...a,
          source: {
            name: s?.name ?? a.sourceId,
            bloc: s?.bloc ?? "unknown",
            originGroup: s?.originGroup ?? a.sourceId,
          },
        };
      })
    );
    const rivals = c.rivals.map((r) => `${r.kind} ${this.claimRef(r.claimId)}`);
    return [
      `  ${this.k(c.id)} [${tags.join(", ")}] ${escape(c.proposition)}`,
      `      ${this.judgingNote(c)}; backing: ${counts.speakers} speakers, ${counts.reporters} reporters, ${counts.origins} origin groups, ${counts.blocs} blocs${rivals.length > 0 ? `; rivals: ${rivals.join(", ")}` : ""}`,
      ...assertions.map((a) => this.assertionLine(a)),
    ];
  }

  eventLines(e: StoryEvent): string[] {
    const tags = [
      when(e.time),
      e.type,
      e.placeLabel ? escape(e.placeLabel) : null,
      `impact ${e.impact}`,
      e.background ? "background" : null,
      e.scheduled ? "scheduled" : null,
      this.young(e.createdAt) ? "new" : null,
    ].filter(Boolean);
    const participants = e.participants
      .map((p) => `${this.k(p.entityId)} ${p.role}`)
      .join(", ");
    return [
      `${this.k(e.id)} "${escape(e.headline)}" — ${tags.join(" · ")}`,
      ...(participants ? [`  participants: ${participants}`] : []),
      ...this.ctx.view.claims
        .filter((c) => c.eventId === e.id)
        .toSorted(
          (a, b) =>
            Number(this.k(a.id).slice(2)) - Number(this.k(b.id).slice(2))
        )
        .flatMap((c) => this.claimLines(c)),
    ];
  }

  relatedLines(): string[] {
    return this.ctx.view.related.flatMap((s) => {
      const fresh = s.revision === 0 && this.young(s.createdAt, s.editedAt);
      const more = s.total - s.events.length;
      return [
        `${this.k(s.id)} "${escape(s.title)}" — ${s.status}, ${s.total} events${fresh ? ", new (no edition yet)" : ""}; shares ${s.shared.map(escape).join(", ")}`,
        ...s.events.map((e) => {
          const tags = [
            when(e.time),
            e.type,
            e.placeLabel ? escape(e.placeLabel) : null,
            e.background ? "background" : null,
            e.scheduled ? "scheduled" : null,
            this.young(e.createdAt, s.editedAt) ? "new" : null,
            `${e.claims} claims`,
          ].filter(Boolean);
          return `  ${this.k(e.id)} "${escape(e.headline)}" — ${tags.join(" · ")}`;
        }),
        ...(more > 0 ? [`  … ${more} earlier events`] : []),
      ];
    });
  }

  topicLines(): string[] {
    return this.ctx.view.topics.map(
      (t) => `${this.k(t.id)} ${escape(t.name)} (${t.stories} stories)`
    );
  }

  /** Prose as the model wrote it: links back to keys, as [words](key). */
  sentence(s: EditionSentence): string {
    const text = s.text.replaceAll(
      /\[(?<label>[^\]]+)\]\((?<id>[^)]+)\)/gu,
      (_m, label: string, id: string) => `[${label}](${this.k(id)})`
    );
    return `${escape(text)} {${s.cites.map((c) => this.k(c)).join(", ")}}`;
  }

  editionLines(edition: Edition): string[] {
    const lines = [
      `Title: ${escape(edition.title)}`,
      `Template ${edition.template}, ${edition.status}, significance ${edition.significance}`,
      "Standfirst:",
      ...edition.standfirst.map((s) => `  ${this.sentence(s)}`),
    ];
    for (const b of edition.blocks) {
      if (b.kind === "facts" || b.kind === "analysis") {
        lines.push(
          b.kind === "facts" ? `Facts "${escape(b.title)}":` : "Analysis:",
          ...b.sentences.map((s) => `  ${this.sentence(s)}`)
        );
      } else {
        lines.push(
          `Block ${b.kind}${"caption" in b ? ` "${escape(b.caption)}"` : ""}`
        );
      }
    }
    return lines;
  }
}

/** The opening: the whole story, its surroundings and its current edition. */
export const renderStory = (ctx: StoryContext): string => {
  const r = new StoryRenderer(ctx);
  const { view } = ctx;
  const events = view.events.toSorted(
    (a, b) => Number(r.k(a.id).slice(2)) - Number(r.k(b.id).slice(2))
  );
  const sections = [
    `<story>\n${r.header().join("\n")}`,
    `<entities>\n${r.entityLines().join("\n")}\n</entities>`,
    ...(view.relations.length > 0
      ? [`<relations>\n${r.relationLines().join("\n")}\n</relations>`]
      : []),
    `<events>\nOldest first. Each claim shows its tags, whether it needs your judgement, how far its backing reaches, and each assertion with its outlet's bloc and origin group.\n${events.flatMap((e) => r.eventLines(e)).join("\n")}\n</events>`,
    `<related_stories>\n${view.related.length > 0 ? r.relatedLines().join("\n") : "none"}\n</related_stories>`,
    `<topics>\n${view.topics.length > 0 ? r.topicLines().join("\n") : "The ledger has no topics yet."}\n</topics>`,
    ...(view.edition
      ? [
          `<current_edition>\n${r.editionLines(view.edition).join("\n")}\n</current_edition>`,
        ]
      : []),
    "</story>",
  ];
  return sections.join("\n\n");
};

const STANDING_ORDER: Standing[] = [
  "established",
  "one_bloc",
  "disputed",
  "uncorroborated",
  "doubtful",
];

const byNumber = (a: string, b: string) =>
  Number(a.slice(2)) - Number(b.slice(2));

/** Every claim's standing once the judgements apply, grouped, for the writer. */
export const renderStandings = (
  ctx: StoryContext,
  labels: ReadonlyMap<string, TrustLabel>
): string => {
  const keyed = (id: string) => ctx.keys.key.get(id) ?? id;
  const grouped = new Map<Standing, string[]>();
  for (const [id, label] of labels) {
    const s = standingOfLabel[label];
    grouped.set(s, [...(grouped.get(s) ?? []), keyed(id)]);
  }
  return STANDING_ORDER.filter((s) => grouped.has(s))
    .map(
      (s) =>
        `${STANDING_NAMES[s]}: ${(grouped.get(s) ?? []).toSorted(byNumber).join(", ")}`
    )
    .join("\n");
};

/** What the judge phase changed, in words, for the writer. */
export const renderJudgeChanges = (
  ctx: StoryContext,
  judge: JudgeResult
): string[] => {
  const k = (id: string) => ctx.keys.key.get(id) ?? id;
  return [
    ...judge.relinks.map((r) =>
      r.kind === "same_as"
        ? `${k(r.claimId)} merged into ${k(r.otherId)}: cite ${k(r.otherId)}`
        : `${k(r.claimId)} ${r.kind} ${k(r.otherId)}`
    ),
    ...judge.merges.map(
      (m) => `${k(m.fromId)} merged into ${k(m.intoId)}: use ${k(m.intoId)}`
    ),
    ...judge.moves.map((m) => `${k(m.claimId)} moved to ${k(m.eventId)}`),
    ...judge.regroups.map(
      (r) =>
        `${k(r.eventId)} moved out to ${r.storyId ? k(r.storyId) : `a new story, "${r.title}"`}: leave it and its claims out of this edition`
    ),
  ];
};

// The self-check ----------------------------------------------------------------------------------

const MAX_ACTORS = 3;

const who = (labels: string[]) => {
  const unique = [...new Set(labels)];
  return unique.length > MAX_ACTORS
    ? `${unique.slice(0, MAX_ACTORS).join(", ")} and ${unique.length - MAX_ACTORS} more`
    : unique.join(", ");
};

/** A cited claim beside its standing and who asserts and denies it. */
const citedLine = (
  ctx: StoryContext,
  labels: ReadonlyMap<string, TrustLabel>,
  key: string
): string => {
  const id = ctx.keys.id.get(key) ?? key;
  const claim = ctx.view.claims.find((c) => c.id === id);
  if (!claim) {
    return `     ${key}: not a claim of this story`;
  }
  const assertions = ctx.view.assertions.filter((a) => a.claimId === id);
  const by = (stances: string[]) =>
    who(
      assertions
        .filter((a) => stances.includes(a.stance))
        .map((a) => escape(a.actorLabel))
    );
  const asserted = by(["asserts", "supports"]);
  const denied = by(["denies"]);
  return `     ${key} ${standingName(labels.get(id) ?? null)} — ${escape(claim.proposition)} — asserted by ${asserted || "no one"}${denied ? `; denied by ${denied}` : ""}`;
};

const linkedText = (prose: WriteSubmission["standfirst"][number]) => {
  const links = (prose.links ?? []).map((l) => `${l.text}→${l.ref}`);
  return `"${escape(prose.text)}"${links.length > 0 ? ` (links: ${links.join(", ")})` : ""}`;
};

const blockLine = (
  ctx: StoryContext,
  labels: ReadonlyMap<string, TrustLabel>,
  block: WriteSubmission["blocks"][number]
): string[] => {
  const standing = (key: string) =>
    standingName(labels.get(ctx.keys.id.get(key) ?? key) ?? null);
  switch (block.kind) {
    case "key_figures": {
      return [
        `key_figures "${block.caption}": ${block.items.map((i) => `${i.claim} "${i.label}" (${standing(i.claim)})`).join("; ")}`,
      ];
    }
    case "rival_accounts": {
      return [
        `rival_accounts "${block.caption}":`,
        ...block.disputes.map(
          (d) =>
            `  "${d.question}" ${d.accounts.map((a) => `${a.party}: ${a.claim} (${standing(a.claim)})`).join(" / ")}`
        ),
      ];
    }
    case "whats_next": {
      return [
        `whats_next "${block.caption}": ${block.items.map((i) => `${i.at} "${i.label}"`).join("; ")}`,
      ];
    }
    case "timeline": {
      return [`timeline "${block.caption}": ${block.events.join(", ")}`];
    }
    case "facts":
    case "analysis":
    case "sources": {
      return [];
    }
    default: {
      return [`${block.kind} "${block.caption}"`];
    }
  }
};

/** The self-check: each sentence beside the claims it cites, the blocks, and what code noticed. */
export const renderReview = (
  ctx: StoryContext,
  labels: ReadonlyMap<string, TrustLabel>,
  draft: WriteSubmission,
  result: WriteResult,
  noticed: WriteNotices,
  questions: string = REVIEW_QUESTIONS
): string => {
  const lines: string[] = [
    "Phase 3 of 3: check. Here is your edition, each sentence beside the claims it cites, with their standing as the page marks it and who asserts and denies them.",
    "",
    `Title: "${escape(draft.title)}"`,
  ];
  let section = "";
  for (const slot of proseSlots(draft)) {
    if (slot.section !== section) {
      ({ section } = slot);
      lines.push("", `${section}:`);
    }
    lines.push(
      `  ${slot.p} ${linkedText(slot.prose)}`,
      ...slot.prose.cites.map((key) => citedLine(ctx, labels, key))
    );
  }
  const headlines = Object.entries(result.edition.eventHeadlines).map(
    ([id, h]) => `  ${ctx.keys.key.get(id) ?? id} "${escape(h)}"`
  );
  lines.push(
    "",
    "Blocks, in order:",
    ...draft.blocks
      .flatMap((b) => blockLine(ctx, labels, b))
      .map((l) => `  ${l}`),
    ...(headlines.length > 0 ? ["", "Event headlines:", ...headlines] : [])
  );
  if (noticed.notices.length > 0) {
    lines.push(
      "",
      "Code noticed these; each may be fine. Change only what is wrong:",
      ...noticed.notices.map((n) => `- ${n}`)
    );
  }
  if (noticed.unused.length > 0) {
    lines.push("", ...noticed.unused);
  }
  lines.push("", questions);
  return lines.join("\n");
};
