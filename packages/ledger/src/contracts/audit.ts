import { z } from "zod";

import { entityTypes } from "../vocabulary";
import type { EntityType, SubjectKind, TrustLabel } from "../vocabulary";
import { checkProse } from "./check-write";
import {
  claimRef,
  entityRef,
  eventRef,
  proseSchema,
  relinkKinds,
} from "./editor";
import type { RelinkKind, WriteSubmission } from "./editor";
import { noticeWrite } from "./notice-write";
import { kindOfKey } from "./story";
import type { EditionSentence, StoryKeys, StoryView } from "./story";

// The auditor (ARCHITECTURE.md §6; AGENT-LOOP-PLAN.md §6.4), started by the owner on tier 1. It
// reads a whole story with its edition and reports what is wrong, each finding with the exact edit
// that would fix it. Code resolves the keys, checks every edit as the editor's are checked, and
// decides which edits are safe to apply at once: prose it can check, an entity's type, and claim
// links that add a relation. Everything that removes or joins records is proposed for the owner.

export const auditChecks = [
  "misattribution",
  "neutralized",
  "missed_central",
  "broken_relation",
  "duplicate",
  "misstated_standing",
  "incoherent_link",
  "new_relation_type",
] as const;
export type AuditCheck = (typeof auditChecks)[number];

const recordRef = z
  .string()
  .describe("A key from the story: cl…, ev…, en…, rel… or st…");

const fixSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prose"),
    before: z
      .string()
      .min(1)
      .describe("The edition's sentence, word for word, without link markup"),
    sentences: z
      .array(proseSchema)
      .describe(
        "What replaces it: one sentence, two to split it, none to drop it"
      ),
  }),
  z.object({
    kind: z.literal("relink"),
    claim: claimRef,
    other: claimRef,
    relation: z.enum(relinkKinds),
  }),
  z.object({
    kind: z.literal("merge"),
    record: z.enum(["claim", "event", "story", "entity"]),
    from: recordRef.describe("The duplicate, which would merge away"),
    into: recordRef.describe("The record it duplicates"),
  }),
  z.object({ kind: z.literal("move"), claim: claimRef, event: eventRef }),
  z.object({ kind: z.literal("hide"), record: recordRef }),
  z.object({
    kind: z.literal("retype"),
    entity: entityRef,
    type: z.enum(entityTypes),
  }),
]);
export type AuditFix = z.infer<typeof fixSchema>;

export const findingSchema = z.object({
  check: z.enum(auditChecks),
  about: z.array(recordRef).min(1).describe("The records it concerns"),
  note: z
    .string()
    .min(1)
    .describe("At most 30 words: what is wrong, concretely"),
  fix: fixSchema
    .nullish()
    .describe("The exact edit that fixes it, if one does"),
});
export type Finding = z.infer<typeof findingSchema>;

export const auditSchema = z.object({
  findings: z.array(findingSchema),
  summary: z
    .string()
    .min(1)
    .describe(
      "At most 60 words: how sound the story is, and its commonest fault"
    ),
});
export type AuditSubmission = z.infer<typeof auditSchema>;

export const auditReviewSchema = z.object({
  verdict: z.enum(["confirm", "fix"]),
  findings: z
    .array(findingSchema)
    .nullish()
    .describe("For a fix: the whole corrected list of findings"),
  summary: z.string().min(1).nullish(),
});
export type AuditReview = z.infer<typeof auditReviewSchema>;

// Resolved ---------------------------------------------------------------------------------------

export interface SentencePlace {
  list: "standfirst" | "block";
  // The block's index, for a block's sentence.
  block: number;
  index: number;
}

export type ResolvedFix =
  | {
      kind: "prose";
      at: SentencePlace;
      before: EditionSentence;
      after: EditionSentence[];
    }
  | { kind: "relink"; claimId: string; otherId: string; relation: RelinkKind }
  | {
      kind: "merge";
      record: "claim" | "event" | "story" | "entity";
      fromId: string;
      intoId: string;
    }
  | { kind: "move"; claimId: string; eventId: string }
  | { kind: "hide"; subject: { kind: SubjectKind; id: string } }
  | { kind: "retype"; entityId: string; before: EntityType; after: EntityType };

export interface ResolvedFinding {
  check: AuditCheck;
  about: { kind: SubjectKind; id: string }[];
  note: string;
  fix: ResolvedFix | null;
  // Applied at once when safe; proposed to the owner otherwise.
  safe: boolean;
}

export interface ResolvedAudit {
  findings: ResolvedFinding[];
  summary: string;
}

export interface AuditContext {
  view: StoryView;
  keys: StoryKeys;
}

export type AuditVerdict =
  | { ok: true; result: ResolvedAudit }
  | { ok: false; errors: string[] };

const SUBJECT_OF_KEY: Record<string, SubjectKind> = {
  claim: "claim",
  event: "event",
  entity: "entity",
  relation: "relation",
  story: "story",
};

/** Plain words of a sentence, for finding the one a fix quotes. */
const plain = (text: string) =>
  text
    .replaceAll(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, "$<label>")
    .replaceAll(/[‘’]/gu, "'")
    .replaceAll(/[“”]/gu, '"')
    .replaceAll(/\s+/gu, " ")
    .trim()
    .toLowerCase();

const placesOf = (view: StoryView) => {
  const { edition } = view;
  if (!edition) {
    return [];
  }
  return [
    ...edition.standfirst.map((sentence, index) => ({
      at: { list: "standfirst" as const, block: 0, index },
      sentence,
    })),
    ...edition.blocks.flatMap((block, b) =>
      block.kind === "facts" || block.kind === "analysis"
        ? block.sentences.map((sentence, index) => ({
            at: { list: "block" as const, block: b, index },
            sentence,
          }))
        : []
    ),
  ];
};

// Notices precise enough to refuse a prose fix that brings them in: the auditor's prose is held
// to the editor's rules (WRITING.md).
const REFUSED = [
  / names .+ for its own report of /u,
  / joins claims of different standing /u,
  / tells .+ as fact, but only /u,
];

const proseFaults = (
  sentences: z.infer<typeof proseSchema>[],
  ctx: AuditContext,
  where: string
): string[] => {
  if (sentences.length === 0) {
    return [];
  }
  const labels = new Map<string, TrustLabel>(
    ctx.view.claims.flatMap((c) => (c.label ? [[c.id, c.label]] : []))
  );
  const alone = {
    title: "",
    standfirst: [],
    template: "conflict",
    status: "developing",
    significance: 1,
    blocks: [{ kind: "facts", title: "fix", sentences }],
  } as unknown as WriteSubmission;
  return noticeWrite(alone, { view: ctx.view, keys: ctx.keys, labels })
    .notices.filter((n) => REFUSED.some((r) => r.test(n)))
    .map((n) => n.replace(/^p(?<n>\d+)/u, `${where}: its sentence $<n>`));
};

class AuditResolver {
  readonly errors: string[] = [];
  readonly ctx: AuditContext;
  readonly places: ReturnType<typeof placesOf>;
  readonly entities: Map<string, StoryView["entities"][number]>;

  constructor(ctx: AuditContext) {
    this.ctx = ctx;
    this.places = placesOf(ctx.view);
    this.entities = new Map(ctx.view.entities.map((e) => [e.id, e]));
  }

  subject(
    key: string,
    where: string
  ): { kind: SubjectKind; id: string } | null {
    const kind = kindOfKey(key);
    const id = this.ctx.keys.id.get(key);
    const subject = kind ? SUBJECT_OF_KEY[kind] : undefined;
    if (!(id && subject)) {
      this.errors.push(`${where}: ${key} is not a key of this story`);
      return null;
    }
    return { kind: subject, id };
  }

  idOf(key: string, kind: SubjectKind, where: string): string | null {
    const subject = this.subject(key, where);
    if (subject && subject.kind !== kind) {
      this.errors.push(`${where}: ${key} is not a ${kind}`);
      return null;
    }
    return subject?.id ?? null;
  }

  prose(
    fix: Extract<AuditFix, { kind: "prose" }>,
    where: string
  ): ResolvedFix | null {
    if (!this.ctx.view.edition) {
      this.errors.push(
        `${where}: the story has no edition, so it has no prose to fix`
      );
      return null;
    }
    const wanted = plain(fix.before);
    const found = this.places.find((p) => plain(p.sentence.text) === wanted);
    if (!found) {
      this.errors.push(
        `${where}.before: no sentence of the edition reads "${fix.before}"; quote one word for word`
      );
      return null;
    }
    const checked = checkProse(
      fix.sentences,
      { view: this.ctx.view, keys: this.ctx.keys, gone: new Set() },
      `${where}.sentences`
    );
    const faults = proseFaults(fix.sentences, this.ctx, `${where}.sentences`);
    if (checked.errors.length > 0 || faults.length > 0) {
      this.errors.push(...checked.errors, ...faults);
      return null;
    }
    return {
      kind: "prose",
      at: found.at,
      before: found.sentence,
      after: checked.sentences,
    };
  }

  merge(
    fix: Extract<AuditFix, { kind: "merge" }>,
    where: string
  ): ResolvedFix | null {
    const fromId = this.idOf(fix.from, fix.record, where);
    const intoId = this.idOf(fix.into, fix.record, where);
    if (fromId && fromId === intoId) {
      this.errors.push(`${where}: a record cannot merge into itself`);
      return null;
    }
    return fromId && intoId
      ? { kind: "merge", record: fix.record, fromId, intoId }
      : null;
  }

  retype(
    fix: Extract<AuditFix, { kind: "retype" }>,
    where: string
  ): ResolvedFix | null {
    const entityId = this.idOf(fix.entity, "entity", where);
    const before = entityId ? this.entities.get(entityId)?.type : undefined;
    if (!(entityId && before)) {
      return null;
    }
    if (before === fix.type) {
      this.errors.push(`${where}: ${fix.entity} is already a ${fix.type}`);
      return null;
    }
    return { kind: "retype", entityId, before, after: fix.type };
  }

  fix(fix: AuditFix, where: string): ResolvedFix | null {
    switch (fix.kind) {
      case "prose": {
        return this.prose(fix, where);
      }
      case "relink": {
        const claimId = this.idOf(fix.claim, "claim", where);
        const otherId = this.idOf(fix.other, "claim", where);
        return claimId && otherId
          ? { kind: "relink", claimId, otherId, relation: fix.relation }
          : null;
      }
      case "merge": {
        return this.merge(fix, where);
      }
      case "move": {
        const claimId = this.idOf(fix.claim, "claim", where);
        const eventId = this.idOf(fix.event, "event", where);
        return claimId && eventId ? { kind: "move", claimId, eventId } : null;
      }
      case "hide": {
        const subject = this.subject(fix.record, where);
        return subject ? { kind: "hide", subject } : null;
      }
      case "retype": {
        return this.retype(fix, where);
      }
      default: {
        return null;
      }
    }
  }
}

/** Safe edits are checked by code and undone exactly; the rest wait for the owner. */
export const isSafe = (fix: ResolvedFix | null): boolean =>
  fix !== null &&
  (fix.kind === "prose" ||
    fix.kind === "retype" ||
    (fix.kind === "relink" && fix.relation !== "same_as"));

export const resolveAudit = (
  submission: Pick<AuditSubmission, "findings" | "summary">,
  ctx: AuditContext
): AuditVerdict => {
  const r = new AuditResolver(ctx);
  const findings = submission.findings.flatMap((f, i): ResolvedFinding[] => {
    const where = `findings[${i}]`;
    const about = f.about.flatMap((key) => {
      const subject = r.subject(key, `${where}.about`);
      return subject ? [subject] : [];
    });
    const fix = f.fix ? r.fix(f.fix, `${where}.fix`) : null;
    return [
      { check: f.check, about, note: f.note.trim(), fix, safe: isSafe(fix) },
    ];
  });
  const fixed = findings.flatMap((f) =>
    f.fix?.kind === "prose"
      ? [`${f.fix.at.list} ${f.fix.at.block} ${f.fix.at.index}`]
      : []
  );
  if (new Set(fixed).size < fixed.length) {
    r.errors.push(
      "two findings fix the same sentence; give one fix per sentence, with everything it needs"
    );
  }
  return r.errors.length > 0
    ? { ok: false, errors: r.errors }
    : { ok: true, result: { findings, summary: submission.summary.trim() } };
};
