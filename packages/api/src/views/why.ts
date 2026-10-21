import type { Database } from "@world-ledger/db";
import { source } from "@world-ledger/db/schema/ingest";
import {
  assessment,
  claim,
  event,
  story,
} from "@world-ledger/db/schema/ledger";
import {
  standingOf,
  standings,
  trustLabels,
} from "@world-ledger/reader/standing";
import type { Standing, TrustLabel } from "@world-ledger/reader/standing";
import type { MethodView } from "@world-ledger/reader/views/method";
import { whyView } from "@world-ledger/reader/views/why";
import type { WhyView } from "@world-ledger/reader/views/why";
import { TRUST_RULES_VERSION } from "@world-ledger/reader/why";
import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";

// "Why this label" and the method page (UI milestone 6): a claim's assessments, and the ledger's
// standings in numbers with a recent example of each.

// Earlier judgements shown under the latest.
const EARLIER = 5;

const visibleClaim = and(
  eq(claim.visibility, "visible"),
  isNull(claim.mergedInto)
);

export const loadWhy = async (
  db: Database,
  claimId: string
): Promise<WhyView | null> => {
  const [row] = await db
    .select({
      id: claim.id,
      proposition: claim.proposition,
      label: claim.label,
    })
    .from(claim)
    .where(and(eq(claim.id, claimId), visibleClaim))
    .limit(1);
  if (!row) {
    return null;
  }
  const rows = await db
    .select()
    .from(assessment)
    .where(eq(assessment.claimId, claimId))
    .orderBy(desc(assessment.createdAt), desc(assessment.id))
    .limit(EARLIER + 1);
  return whyView(
    row,
    rows.map((a) => ({
      label: a.label,
      dimensions: a.dimensions,
      incentives: a.incentives,
      rationale: a.rationale,
      rulesVersion: a.rulesVersion,
      at: a.createdAt.getTime(),
    }))
  );
};

/** The newest judged claim with a label, in a story readers can open. */
const exampleOf = async (db: Database, label: TrustLabel) => {
  const [row] = await db
    .select({
      claimId: claim.id,
      proposition: claim.proposition,
      storyId: event.storyId,
      eventId: event.id,
    })
    .from(claim)
    .innerJoin(event, eq(event.id, claim.eventId))
    .innerJoin(story, eq(story.id, event.storyId))
    .where(
      and(
        eq(claim.label, label),
        visibleClaim,
        eq(event.visibility, "visible"),
        isNull(event.mergedInto),
        eq(story.visibility, "visible"),
        isNull(story.mergedInto)
      )
    )
    .orderBy(desc(claim.createdAt))
    .limit(1);
  return row ?? null;
};

export const loadMethodView = async (db: Database): Promise<MethodView> => {
  const [byLabel, [unjudged], examples, blocs] = await Promise.all([
    db
      .select({ label: claim.label, claims: count() })
      .from(claim)
      .where(and(visibleClaim, isNotNull(claim.label)))
      .groupBy(claim.label),
    db
      .select({ claims: count() })
      .from(claim)
      .where(and(visibleClaim, isNull(claim.label))),
    Promise.all(trustLabels.map((l) => exampleOf(db, l))),
    db
      .select({ bloc: source.bloc, sources: count() })
      .from(source)
      .where(eq(source.active, true))
      .groupBy(source.bloc)
      .orderBy(desc(count()), source.bloc),
  ]);
  const claims = new Map<Standing, number>([
    ["unjudged", unjudged?.claims ?? 0],
  ]);
  for (const { label, claims: n } of byLabel) {
    if (label) {
      const s = standingOf(label);
      claims.set(s, (claims.get(s) ?? 0) + n);
    }
  }
  // The strongest label of a standing gives its example: confirmed before corroborated.
  const example = (s: Standing) =>
    trustLabels.flatMap((l, i) =>
      standingOf(l) === s && examples[i] ? [examples[i]] : []
    )[0] ?? null;
  return {
    standings: standings.map((s) => ({
      standing: s,
      claims: claims.get(s) ?? 0,
      example: example(s),
    })),
    blocs,
    rulesVersion: TRUST_RULES_VERSION,
  };
};
