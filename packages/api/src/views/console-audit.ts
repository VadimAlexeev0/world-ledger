import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  change,
  claim,
  entity,
  event,
  relation,
  story,
} from "@world-ledger/db/schema/ledger";
import {
  AUDIT_SAMPLE,
  AUDIT_SINCE,
  AUDIT_SYMMETRY,
  readSetting,
} from "@world-ledger/db/settings";
import { symmetryOf } from "@world-ledger/domain/contracts/audit-sample";
import { eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";

// The auditor's side of the console (UI milestone 7): what an applied audit edit changed and what
// a proposal would change, as diffs the console draws, with each record named; and the last
// sample's score, the samples' symmetry across blocs, and the "since" audit. Payloads are read as the store writes them
// (packages/store/src/audit/apply.ts); one that does not parse shows its note without a diff.

export const refSchema = z.object({
  kind: z.string(),
  id: z.string(),
  // The record's name, title, headline or proposition; null when it is gone.
  label: z.string().nullable(),
});
export type Ref = z.infer<typeof refSchema>;

export const diffSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prose"),
    before: z.string(),
    after: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("retype"),
    entity: refSchema,
    before: z.string(),
    after: z.string(),
  }),
  z.object({
    kind: z.literal("relink"),
    claim: refSchema,
    other: refSchema,
    relation: z.string(),
  }),
  z.object({
    kind: z.literal("merge"),
    from: refSchema,
    into: refSchema,
  }),
  z.object({ kind: z.literal("move"), claim: refSchema, event: refSchema }),
  // An event a story editor moved to another story (owner, 9 Dec 2026).
  z.object({
    kind: z.literal("regroup"),
    event: refSchema,
    from: refSchema,
    to: refSchema,
  }),
  z.object({ kind: z.literal("hide"), subject: refSchema }),
  // A topic renamed by the owner or a story editor.
  z.object({
    kind: z.literal("rename"),
    before: z.string(),
    after: z.string(),
  }),
]);
export type Diff = z.infer<typeof diffSchema>;

export const auditStatusSchema = z.object({
  // When the ledger stood where the last "since" audit reached; null before the first.
  sinceAt: z.number().nullable(),
  sample: z
    .object({
      at: z.number(),
      story: refSchema,
      claims: z.number(),
      agreed: z.number(),
      rate: z.number(),
      byDimension: z.record(z.string(), z.number()),
      disagreements: z.number(),
    })
    .nullable(),
  // Every sample added up by the bloc of the outlets backing each claim: how far the editor's
  // labels lean from the blind auditor's, bloc by bloc, and the widest gap between two blocs.
  symmetry: z
    .object({
      spread: z.number().nullable(),
      blocs: z.array(
        z.object({
          bloc: z.string(),
          claims: z.number(),
          rate: z.number(),
          lean: z.number(),
          measured: z.boolean(),
        })
      ),
    })
    .nullable(),
});
export type AuditStatus = z.infer<typeof auditStatusSchema>;

// As stored -------------------------------------------------------------------------------------

const sentence = z.object({ text: z.string() });
const recordKind = z.string();

const appliedSchema = z.discriminatedUnion("fix", [
  z.object({
    fix: z.literal("prose"),
    before: sentence,
    after: z.array(sentence),
  }),
  z.object({
    fix: z.literal("retype"),
    entityId: z.string(),
    before: z.string(),
    after: z.string(),
  }),
  z.object({
    fix: z.literal("describe"),
    entityId: z.string(),
    before: z.string().nullable(),
    after: z.string(),
  }),
  z.object({
    fix: z.literal("relink"),
    claimId: z.string(),
    otherId: z.string(),
    relation: z.string(),
  }),
  z.object({
    fix: z.literal("regroup"),
    eventId: z.string(),
    fromStoryId: z.string(),
    toStoryId: z.string(),
  }),
  z.object({
    fix: z.literal("story_merge"),
    fromStoryId: z.string(),
    intoStoryId: z.string(),
  }),
]);

const fixSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prose"),
    before: sentence,
    after: z.array(sentence),
  }),
  z.object({
    kind: z.literal("relink"),
    claimId: z.string(),
    otherId: z.string(),
    relation: z.string(),
  }),
  z.object({
    kind: z.literal("merge"),
    record: recordKind,
    fromId: z.string(),
    intoId: z.string(),
  }),
  z.object({
    kind: z.literal("move"),
    claimId: z.string(),
    eventId: z.string(),
  }),
  z.object({
    kind: z.literal("hide"),
    subject: z.object({ kind: recordKind, id: z.string() }),
  }),
  z.object({
    kind: z.literal("retype"),
    entityId: z.string(),
    before: z.string(),
    after: z.string(),
  }),
]);

const proposalSchema = z.object({
  check: z.string(),
  note: z.string(),
  fix: fixSchema.nullable(),
});

const tallySchema = z.object({
  tally: z.record(
    z.string(),
    z.object({
      claims: z.number(),
      agreed: z.number(),
      compared: z.number(),
      gap: z.number(),
    })
  ),
});

const sampleSchema = z.object({
  at: z.number(),
  storyId: z.string(),
  score: z.object({
    claims: z.number(),
    agreed: z.number(),
    rate: z.number(),
    byDimension: z.record(z.string(), z.number()),
    disagreements: z.array(z.unknown()),
  }),
});

// Edition prose links a name as [label](id); the console shows the words.
const LINK = /\[(?<label>[^\]]+)\]\([^)]+\)/gu;
const plain = (text: string) => text.replaceAll(LINK, "$<label>");

export const ref = (kind: string, id: string): Ref => ({
  kind,
  id,
  label: null,
});

/** What an applied audit edit changed, from its correction's payload. */
export const appliedDiff = (payload: unknown): Diff | null => {
  const parsed = appliedSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  const edit = parsed.data;
  switch (edit.fix) {
    case "prose": {
      return {
        kind: "prose",
        before: plain(edit.before.text),
        after: edit.after.map((s) => plain(s.text)),
      };
    }
    case "retype": {
      return {
        kind: "retype",
        entity: ref("entity", edit.entityId),
        before: edit.before,
        after: edit.after,
      };
    }
    // An entity's line reads as a rename does: what it was, what it is now.
    case "describe": {
      return {
        kind: "rename",
        before: edit.before ?? "(no line)",
        after: edit.after,
      };
    }
    case "regroup": {
      return {
        kind: "regroup",
        event: ref("event", edit.eventId),
        from: ref("story", edit.fromStoryId),
        to: ref("story", edit.toStoryId),
      };
    }
    case "story_merge": {
      return {
        kind: "merge",
        from: ref("story", edit.fromStoryId),
        into: ref("story", edit.intoStoryId),
      };
    }
    default: {
      return {
        kind: "relink",
        claim: ref("claim", edit.claimId),
        other: ref("claim", edit.otherId),
        relation: edit.relation,
      };
    }
  }
};

const fixDiff = (fix: z.infer<typeof fixSchema>): Diff => {
  switch (fix.kind) {
    case "prose": {
      return {
        kind: "prose",
        before: plain(fix.before.text),
        after: fix.after.map((s) => plain(s.text)),
      };
    }
    case "relink": {
      return {
        kind: "relink",
        claim: ref("claim", fix.claimId),
        other: ref("claim", fix.otherId),
        relation: fix.relation,
      };
    }
    case "merge": {
      return {
        kind: "merge",
        from: ref(fix.record, fix.fromId),
        into: ref(fix.record, fix.intoId),
      };
    }
    case "move": {
      return {
        kind: "move",
        claim: ref("claim", fix.claimId),
        event: ref("event", fix.eventId),
      };
    }
    case "hide": {
      return { kind: "hide", subject: ref(fix.subject.kind, fix.subject.id) };
    }
    default: {
      return {
        kind: "retype",
        entity: ref("entity", fix.entityId),
        before: fix.before,
        after: fix.after,
      };
    }
  }
};

/** A proposal's check, note and the change it would make; null when the payload is not one. */
export const proposalOf = (
  payload: unknown
): { check: string; note: string; diff: Diff | null } | null => {
  const parsed = proposalSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  const { check, note, fix } = parsed.data;
  return { check, note, diff: fix ? fixDiff(fix) : null };
};

/** Every record a diff names. */
export const refsOf = (diff: Diff | null): Ref[] => {
  switch (diff?.kind) {
    case "retype": {
      return [diff.entity];
    }
    case "relink": {
      return [diff.claim, diff.other];
    }
    case "merge": {
      return [diff.from, diff.into];
    }
    case "move": {
      return [diff.claim, diff.event];
    }
    case "hide": {
      return [diff.subject];
    }
    default: {
      return [];
    }
  }
};

// D1 binds at most 100 parameters to a statement.
const CHUNK = 90;
export const chunked = (ids: string[]): string[][] =>
  Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) =>
    ids.slice(i * CHUNK, (i + 1) * CHUNK)
  );

const labelRows = (
  db: Database,
  kind: string,
  ids: string[]
): Promise<{ id: string; label: string }[]> => {
  switch (kind) {
    case "story": {
      return db
        .select({ id: story.id, label: story.title })
        .from(story)
        .where(inArray(story.id, ids));
    }
    case "entity": {
      return db
        .select({ id: entity.id, label: entity.name })
        .from(entity)
        .where(inArray(entity.id, ids));
    }
    case "event": {
      return db
        .select({ id: event.id, label: event.headline })
        .from(event)
        .where(inArray(event.id, ids));
    }
    case "claim": {
      return db
        .select({ id: claim.id, label: claim.proposition })
        .from(claim)
        .where(inArray(claim.id, ids));
    }
    case "relation": {
      // "Lockheed Martin — led by — Orlando Sanchez Jr.": both ends by name.
      const from = alias(entity, "relation_from");
      const to = alias(entity, "relation_to");
      return db
        .select({
          id: relation.id,
          label: sql<string>`${from.name} || ' — ' || replace(${relation.type}, '_', ' ') || ' — ' || ${to.name}`,
        })
        .from(relation)
        .innerJoin(from, eq(from.id, relation.subjectId))
        .innerJoin(to, eq(to.id, relation.objectId))
        .where(inArray(relation.id, ids));
    }
    case "assertion": {
      return db
        .select({
          id: assertion.id,
          label: sql<string>`${assertion.actorLabel} || ': ' || ${assertion.text}`,
        })
        .from(assertion)
        .where(inArray(assertion.id, ids));
    }
    case "document": {
      return db
        .select({
          id: document.id,
          label: sql<string>`coalesce(${document.title}, ${document.url})`,
        })
        .from(document)
        .where(inArray(document.id, ids));
    }
    default: {
      return Promise.resolve([]);
    }
  }
};

/** Names each record in place: a story's title, an entity's name, an event's headline, a claim. */
export const nameRefs = async (db: Database, refs: Ref[]): Promise<void> => {
  const kinds = [...new Set(refs.map((r) => r.kind))];
  const batches = kinds.flatMap((kind) => {
    const ids = [
      ...new Set(refs.flatMap((r) => (r.kind === kind ? [r.id] : []))),
    ];
    return chunked(ids).map((part) => labelRows(db, kind, part));
  });
  const parts = await Promise.all(batches);
  const labels = new Map(parts.flat().map((r) => [r.id, r.label]));
  for (const r of refs) {
    r.label = labels.get(r.id) ?? null;
  }
};

const parseJson = (text: string | null): unknown => {
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The last sample's score and how far the last "since" audit reached. */
export const loadAuditStatus = async (db: Database): Promise<AuditStatus> => {
  const [since, sampleText, symmetryText] = await Promise.all([
    readSetting(db, AUDIT_SINCE),
    readSetting(db, AUDIT_SAMPLE),
    readSetting(db, AUDIT_SYMMETRY),
  ]);
  const tally = tallySchema.safeParse(parseJson(symmetryText));
  const symmetry = tally.success ? symmetryOf(tally.data.tally) : null;
  const clock = Number(since ?? 0);
  const [mark] =
    clock > 0
      ? await db
          .select({ at: change.createdAt })
          .from(change)
          .where(eq(change.seq, clock))
      : [];
  const parsed = sampleSchema.safeParse(parseJson(sampleText));
  if (!parsed.success) {
    return { sinceAt: mark?.at.getTime() ?? null, sample: null, symmetry };
  }
  const { at, storyId, score } = parsed.data;
  const storyRef = ref("story", storyId);
  await nameRefs(db, [storyRef]);
  return {
    sinceAt: mark?.at.getTime() ?? null,
    sample: {
      at,
      story: storyRef,
      claims: score.claims,
      agreed: score.agreed,
      rate: score.rate,
      byDimension: score.byDimension,
      disagreements: score.disagreements.length,
    },
    symmetry,
  };
};
