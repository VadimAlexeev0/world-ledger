import { labelOverrideFor } from "@world-ledger/db/label-override";
import { source } from "@world-ledger/db/schema/ingest";
import {
  assessment,
  assertion,
  claim,
  claimRelation,
  entity,
  event,
  eventUpdate,
  thesisClaim,
} from "@world-ledger/db/schema/ledger";
import type { TrustLabel } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import { assessmentBatchSchema } from "@world-ledger/ledger/stages";
import type { AssessmentOutput } from "@world-ledger/ledger/stages";
import {
  TRUST_RULES_VERSION,
  clampCorroboration,
  deriveTrustLabel,
  reporterKey,
  speakerKey,
} from "@world-ledger/ledger/trust";
import type { Dimensions, JudgedDimensions } from "@world-ledger/ledger/trust";
import type { Effort } from "@world-ledger/llm/config";
import {
  ASSESS_PROMPT_VERSION,
  ASSESS_SYSTEM,
  buildAssessPrompt,
} from "@world-ledger/llm/prompts/assess";
import type { AssessClaimInput } from "@world-ledger/llm/prompts/assess";
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { sha256 } from "../ingest/url";
import { addMarker } from "../markers";
import { EUROPE } from "../placement";
import type { Services } from "../services";
import { THESIS_SETTLE_SECONDS, enqueueTasks } from "./messages";
import type { TaskMessage } from "./messages";

// Assessments written without the assessor carry this in place of a model.
const RULES_MODEL = "rules";

const DAY_MS = 86_400_000;
const FLAP_THRESHOLD = 2;
// Competing claims shown to the assessor; also keeps the lookup under D1's parameter limit.
const MAX_COMPETING = 20;
// Claims judged in one call: enough to share the event's context, few enough to keep each
// judgement focused and the answer well inside the output budget.
const ASSESS_BATCH = 8;

const provenanceHealth = (
  states: string[]
): Dimensions["provenance_health"] => {
  // Every() is true for no assertions: nothing traceable is broken provenance.
  if (states.every((s) => s === "broken")) {
    return "broken";
  }
  return states.every((s) => s === "complete") ? "complete" : "partial";
};

interface EvidenceBasis {
  claim: { proposition: string; modality: string; highImpact: string | null };
  assertions: {
    stance: string;
    speaker: string;
    provenance: string;
    bloc: string;
  }[];
  competing: { id: string; kind: string }[];
  override: string | null;
}

const sortedUnique = (values: string[]) => [...new Set(values)].toSorted();

/**
 * Everything the assessment depends on, reduced to what can change a judgement: who says what
 * with which stance, from which blocs, against which competing claims. Another outlet repeating
 * a speaker already counted leaves it unchanged, so repeat coverage costs no reassessment (D5).
 */
const evidenceKey = (basis: EvidenceBasis): Promise<string> =>
  sha256(
    JSON.stringify({
      claim: basis.claim,
      assertions: sortedUnique(
        basis.assertions.map((a) => `${a.stance}|${a.speaker}|${a.provenance}`)
      ),
      blocs: sortedUnique(
        basis.assertions
          .filter((a) => a.stance === "asserts" || a.stance === "supports")
          .map((a) => a.bloc)
      ),
      competing: sortedUnique(basis.competing.map((c) => `${c.id}|${c.kind}`)),
      override: basis.override,
      rules: TRUST_RULES_VERSION,
    })
  );

const loadCompeting = async ({ db }: Services, claimId: string) => {
  const relations = await db
    .select()
    .from(claimRelation)
    .where(
      or(
        eq(claimRelation.claimId, claimId),
        eq(claimRelation.otherClaimId, claimId)
      )
    );
  const otherIds = relations.map((r) =>
    r.claimId === claimId ? r.otherClaimId : r.claimId
  );
  if (otherIds.length === 0) {
    return [];
  }
  const others = await db
    .select({
      id: claim.id,
      proposition: claim.proposition,
      label: claim.trustLabel,
    })
    .from(claim)
    .where(inArray(claim.id, otherIds.slice(0, MAX_COMPETING)));
  return relations.flatMap((r) => {
    const other = others.find(
      (o) => o.id === (r.claimId === claimId ? r.otherClaimId : r.claimId)
    );
    return other
      ? [
          {
            id: other.id,
            proposition: other.proposition,
            kind: r.kind,
            label: other.label,
          },
        ]
      : [];
  });
};

export const refreshTrustSummary = async (
  { db }: Services,
  eventId: string
) => {
  const rows = await db
    .select({ label: claim.trustLabel, n: sql<number>`count(*)` })
    .from(claim)
    .where(and(eq(claim.eventId, eventId), isNull(claim.supersededBy)))
    .groupBy(claim.trustLabel);
  const summary: Partial<Record<TrustLabel, number>> = {};
  for (const row of rows) {
    if (row.label) {
      summary[row.label] = row.n;
    }
  }
  await db
    .update(event)
    .set({ trustSummary: summary })
    .where(eq(event.id, eventId));
};

const flagFlapping = async (services: Services, claimId: string) => {
  const recent = await services.db
    .select({ label: assessment.label })
    .from(assessment)
    .where(
      and(
        eq(assessment.targetType, "claim"),
        eq(assessment.targetId, claimId),
        gte(assessment.createdAt, new Date(Date.now() - DAY_MS))
      )
    )
    .orderBy(assessment.version);
  let flips = 0;
  for (let i = 1; i < recent.length; i += 1) {
    if (recent[i]?.label !== recent[i - 1]?.label) {
      flips += 1;
    }
  }
  if (flips >= FLAP_THRESHOLD) {
    await addMarker(services.db, {
      kind: "label_flapping",
      targetType: "claim",
      targetId: claimId,
      message: `Trust label changed ${flips} times in 24 hours`,
    });
  }
};

type AssertionRow = Awaited<ReturnType<typeof loadAssertions>>[number];

const loadAssertions = async ({ db }: Services, claimId: string) => {
  const rows = await db
    .select({
      stance: assertion.stance,
      actorEntityId: assertion.actorEntityId,
      actor: assertion.actorLabel,
      actorType: entity.type,
      actorCountry: entity.country,
      actorDescription: entity.description,
      relayChain: assertion.relayChain,
      outlet: source.name,
      originGroup: assertion.originGroup,
      bloc: assertion.bloc,
      span: assertion.span,
      spanEnglish: assertion.spanEnglish,
      provenance: assertion.provenance,
    })
    .from(assertion)
    .innerJoin(source, eq(source.id, assertion.sourceId))
    .leftJoin(entity, eq(entity.id, assertion.actorEntityId))
    .where(eq(assertion.claimId, claimId));
  return rows.map((a) => ({
    ...a,
    speaker: speakerKey(a),
    reporter: reporterKey(a),
  }));
};

/** What one claim's assessment rests on, loaded once for judging and for writing. */
export interface ClaimBasis {
  claim: typeof claim.$inferSelect;
  understanding: (typeof event.$inferSelect)["understanding"];
  latestVersion: number;
  assertions: AssertionRow[];
  competing: Awaited<ReturnType<typeof loadCompeting>>;
  override: TrustLabel | null;
  basisKey: string;
  // The assessor's latest judgement, which rules keep while the evidence needs no new one.
  judged: { dimensions: JudgedDimensions; incentives: unknown } | null;
}

/** The claim's basis, or null when it is superseded or its evidence was already judged. */
export const loadBasis = async (
  services: Services,
  claimId: string,
  { force = false } = {}
): Promise<ClaimBasis | null> => {
  const { db } = services;
  const [row] = await db
    .select({ claim, understanding: event.understanding })
    .from(claim)
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(eq(claim.id, claimId))
    .limit(1);
  if (!row || row.claim.supersededBy) {
    return null;
  }
  const [[latest], [judged], assertions, competing, override] =
    await Promise.all([
      db
        .select({ version: assessment.version, basisKey: assessment.basisKey })
        .from(assessment)
        .where(
          and(
            eq(assessment.targetType, "claim"),
            eq(assessment.targetId, claimId)
          )
        )
        .orderBy(desc(assessment.version))
        .limit(1),
      db
        .select({
          dimensions: assessment.dimensions,
          incentives: assessment.incentives,
        })
        .from(assessment)
        .where(
          and(
            eq(assessment.targetType, "claim"),
            eq(assessment.targetId, claimId),
            ne(assessment.model, RULES_MODEL)
          )
        )
        .orderBy(desc(assessment.version))
        .limit(1),
      loadAssertions(services, claimId),
      loadCompeting(services, claimId),
      labelOverrideFor(db, "claim", claimId),
    ]);
  const basisKey = await evidenceKey({
    claim: {
      proposition: row.claim.proposition,
      modality: row.claim.modality,
      highImpact: row.claim.highImpact,
    },
    assertions,
    competing,
    override,
  });
  // The latest assessment already judged this evidence: nothing it depends on has changed.
  if (!force && latest?.basisKey === basisKey) {
    return null;
  }
  return {
    claim: row.claim,
    understanding: row.understanding,
    latestVersion: latest?.version ?? 0,
    assertions,
    competing,
    override,
    basisKey,
    judged: judged
      ? {
          dimensions: judged.dimensions as JudgedDimensions,
          incentives: judged.incentives,
        }
      : null,
  };
};

const toAssessClaim = (key: string, basis: ClaimBasis): AssessClaimInput => ({
  key,
  proposition: basis.claim.proposition,
  modality: basis.claim.modality,
  highImpact: basis.claim.highImpact,
  assertions: basis.assertions.map((a) => ({
    stance: a.stance,
    actor: a.actor,
    // The actor's dossier: what kind of party it is and where it sits.
    actorDescription:
      [a.actorType?.replace("_", " "), a.actorCountry, a.actorDescription]
        .filter(Boolean)
        .join(", ") || null,
    // Intermediaries only: the actor and outlet are shown separately.
    relayChain: a.relayChain.slice(1, -1).map((hop) => hop.label),
    outlet: a.outlet,
    originGroup: a.originGroup,
    bloc: a.bloc,
    span: a.spanEnglish ?? a.span,
  })),
  competing: basis.competing,
  counts: {
    speakers: new Set(basis.assertions.map((a) => a.speaker)).size,
    reporters: new Set(basis.assertions.map((a) => a.reporter)).size,
    originGroups: new Set(basis.assertions.map((a) => a.originGroup)).size,
    blocs: new Set(basis.assertions.map((a) => a.bloc)).size,
  },
});

// The assessor's judgement stands until evidence needs a new one; whether the proposition is the
// party's own act is the assessor's call once made, else extraction's.
const isSelfAttested = (basis: ClaimBasis): boolean =>
  basis.judged?.dimensions.self_attested ?? basis.claim.selfAttested;

// The dimensions that need judgement: the assessor's last values, or neutral ones for a claim it
// never judged. Corroboration is clamped from the backing assertions afterwards, so new backing
// counts in full.
const ruleDimensions = (basis: ClaimBasis): AssessmentOutput["dimensions"] => ({
  self_attested: isSelfAttested(basis),
  evidence_proximity: "unknown",
  incentive_alignment: "neutral",
  contestation: "none",
  specificity: "medium",
  plausibility: "medium",
  contradicted_against_interest: false,
  ...basis.judged?.dimensions,
  independent_corroboration: "cross_bloc",
});

/**
 * Whether a claim needs the assessor's judgement, or its label follows from the evidence by
 * rules (owner's decision, 2026-10-18). Judgement changes a label when stakes are high, when a
 * claim is disputed or accuses someone, or when it could reach confirmed; trial as-sim found
 * rules alone matched the high-effort assessor on 90% of other claims and 98% overall.
 */
export const needsJudgement = (basis: ClaimBasis): boolean => {
  const { claim: row, assertions, competing } = basis;
  if (row.highImpact || row.modality === "allegation") {
    return true;
  }
  if (
    assertions.some((a) => a.stance === "denies") ||
    competing.some((c) => c.kind === "competes" || c.kind === "contradicts")
  ) {
    return true;
  }
  const backing = assertions.filter(
    (a) => a.stance === "asserts" || a.stance === "supports"
  );
  return (
    !isSelfAttested(basis) &&
    clampCorroboration("cross_bloc", backing, false) === "cross_bloc"
  );
};

const rulesRationale = (basis: ClaimBasis) =>
  basis.judged
    ? "Rederived by rules from the new evidence, keeping the assessor's last judgement of the claim; nothing in the new evidence needed a fresh one."
    : "Derived by rules from the evidence: who asserts it, from how many independent origins and blocs, and whether anyone disputes it. No assessor judgement was needed.";

export interface JudgeOptions {
  effort?: Effort;
  // Tags trial runs so their calls are told apart from live ones in cost records.
  promptTag?: string;
}

/**
 * One call judges up to a batch of one event's claims: the event context is read once and
 * the reasoning about its parties is shared. Returns each judged claim's output by claim ID.
 */
export const judgeClaims = async (
  { llm }: Services,
  context: { eventId: string; title: string; summary: string },
  bases: ClaimBasis[],
  options: JudgeOptions = {}
): Promise<Map<string, AssessmentOutput>> => {
  const keyed = bases.map((basis, i) => ({ key: `k${i + 1}`, basis }));
  const [first, ...rest] = keyed.map(({ key }) => key);
  if (!first) {
    return new Map();
  }
  const output = await llm.run({
    stage: "assess",
    promptVersion: options.promptTag
      ? `${ASSESS_PROMPT_VERSION}+${options.promptTag}`
      : ASSESS_PROMPT_VERSION,
    system: ASSESS_SYSTEM,
    prompt: buildAssessPrompt({
      event: { title: context.title, summary: context.summary },
      claims: keyed.map(({ key, basis }) => toAssessClaim(key, basis)),
    }),
    schema: assessmentBatchSchema([first, ...rest]),
    refId: context.eventId,
    effort: options.effort,
  });
  const byKey = new Map(output.assessments.map((a) => [a.key, a]));
  const judged = new Map<string, AssessmentOutput>();
  for (const { key, basis } of keyed) {
    const item = byKey.get(key);
    if (item) {
      judged.set(basis.claim.id, item);
    }
  }
  return judged;
};

const judgeAll = async (
  services: Services,
  context: { eventId: string; title: string; summary: string },
  bases: ClaimBasis[]
) => {
  const judged = new Map<string, AssessmentOutput>();
  for (let i = 0; i < bases.length; i += ASSESS_BATCH) {
    // oxlint-disable-next-line no-await-in-loop -- batches of one event run in turn, each one call
    const batch = await judgeClaims(
      services,
      context,
      bases.slice(i, i + ASSESS_BATCH)
    );
    for (const [id, out] of batch) {
      judged.set(id, out);
    }
  }
  // A claim the model skipped gets one call of its own; a second miss is left to a marker.
  const missed = bases.filter((b) => !judged.has(b.claim.id));
  if (missed.length > 0) {
    const retry = await judgeClaims(services, context, missed);
    for (const [id, out] of retry) {
      judged.set(id, out);
    }
  }
  return judged;
};

// Whether an assessment changed a claim's label, or gave its first.
type Relabel = "changed" | "first" | null;

const applyAssessment = async (
  services: Services,
  basis: ClaimBasis,
  output: AssessmentOutput,
  judgedBy: { model: string; promptVersion: string }
): Promise<Relabel> => {
  const { db, env } = services;
  const { claim: row, assertions, override, basisKey } = basis;
  const claimId = row.id;
  const backing = assertions.filter(
    (a) => a.stance === "asserts" || a.stance === "supports"
  );
  const dimensions: Dimensions = {
    ...output.dimensions,
    independent_corroboration: clampCorroboration(
      output.dimensions.independent_corroboration,
      backing,
      output.dimensions.self_attested
    ),
    provenance_health: provenanceHealth(assertions.map((a) => a.provenance)),
  };
  const label = override ?? deriveTrustLabel(dimensions);
  const previous = row.trustLabel;
  const now = new Date();
  await db.batch([
    db.insert(assessment).values({
      id: newId("asm"),
      targetType: "claim",
      targetId: claimId,
      version: basis.latestVersion + 1,
      dimensions,
      incentives: output.incentives,
      rationale: output.rationale,
      label,
      rulesVersion: TRUST_RULES_VERSION,
      model: judgedBy.model,
      promptVersion: judgedBy.promptVersion,
      basisUpdatedAt: row.updatedAt,
      basisKey,
    }),
    // Raw SQL: the label is derived state and must not bump updated_at, which tracks evidence.
    db.run(sql`update claim set trust_label = ${label},
      label_changed_at = case when trust_label is ${label} then label_changed_at else ${now.getTime()} end
      where id = ${claimId}`),
  ]);

  // A trust change on an assessed claim is kept in the event's history, and is material (D5) only
  // on a claim central to the event: supporting detail turning corroborated changes nothing a
  // reader follows.
  if (previous && previous !== label) {
    await db.insert(eventUpdate).values({
      id: newId("up"),
      eventId: row.eventId,
      kind: "assessment",
      material: row.central,
      headline: `Now ${label}: ${row.proposition}`,
      detail: { claimId, from: previous, to: label },
      claimIds: [claimId],
      documentIds: [],
    });
    if (row.central) {
      await db
        .update(event)
        .set({ lastMaterialAt: now })
        .where(eq(event.id, row.eventId));
      await env.FEED_HUB.getByName("global", EUROPE).ping();
    }
    await flagFlapping(services, claimId);
  }
  if (row.highImpact && dimensions.independent_corroboration === "none") {
    await addMarker(db, {
      kind: "high_impact_single_origin",
      targetType: "claim",
      targetId: claimId,
      message: `High-impact claim (${row.highImpact}) rests on a single origin`,
    });
  }
  // Only when the current understanding depends on a claim no identified speaker vouches for (§5.4).
  const cited = (basis.understanding?.statements ?? []).some((st) =>
    st.claimIds.includes(claimId)
  );
  if (cited && !assertions.some((a) => a.provenance === "complete")) {
    await addMarker(db, {
      kind: "broken_provenance",
      targetType: "claim",
      targetId: claimId,
      message: `Provenance is ${dimensions.provenance_health}: some assertions lack an identified speaker`,
    });
  }

  if (previous === label) {
    return null;
  }
  const relabel: Relabel = previous ? "changed" : "first";
  // A linked thesis's evidence changed with this label: mark it stale and reassess it.
  const theses = await db
    .select({ thesisId: thesisClaim.thesisId })
    .from(thesisClaim)
    .where(eq(thesisClaim.claimId, claimId));
  if (theses.length === 0) {
    return relabel;
  }
  await db.run(sql`update thesis set updated_at = ${now.getTime()}
    where id in (select thesis_id from thesis_claim where claim_id = ${claimId})`);
  const followUps: TaskMessage[] = theses.map((t) => ({
    kind: "assess_thesis",
    thesisId: t.thesisId,
  }));
  await enqueueTasks(env.TASK_QUEUE, followUps, {
    delaySeconds: THESIS_SETTLE_SECONDS,
  });
  return relabel;
};

/** Assesses an event's claims: the model judges dimensions, rules derive each label (D8). */
export const assessClaims = async (
  services: Services,
  eventId: string,
  claimIds: string[]
): Promise<void> => {
  const { db } = services;
  const [current] = await db
    .select({
      title: event.title,
      summary: event.summary,
      background: event.background,
      scheduled: event.scheduled,
    })
    .from(event)
    .where(eq(event.id, eventId))
    .limit(1);
  if (!current) {
    return;
  }
  const loaded = await Promise.all(
    [...new Set(claimIds)].map((id) => loadBasis(services, id))
  );
  const bases = loaded.filter((b): b is ClaimBasis => b !== null);
  if (bases.length === 0) {
    return;
  }
  const toJudge = bases.filter(needsJudgement);
  const judged = await judgeAll(services, { eventId, ...current }, toJudge);
  const relabels = new Set<Relabel>();
  const judgedBy = await services.llm.modelOf("assess");
  for (const basis of bases) {
    const byRules = !toJudge.includes(basis);
    const output = byRules
      ? {
          incentives: (basis.judged?.incentives ??
            []) as AssessmentOutput["incentives"],
          dimensions: ruleDimensions(basis),
          rationale: rulesRationale(basis),
        }
      : judged.get(basis.claim.id);
    if (output) {
      // oxlint-disable-next-line no-await-in-loop -- each write is a small batch with per-claim follow-ups
      const changed = await applyAssessment(
        services,
        basis,
        output,
        byRules
          ? { model: RULES_MODEL, promptVersion: TRUST_RULES_VERSION }
          : {
              model: judgedBy,
              promptVersion: ASSESS_PROMPT_VERSION,
            }
      );
      relabels.add(changed);
    } else {
      // oxlint-disable-next-line no-await-in-loop -- rare path
      await addMarker(db, {
        kind: "stage_failure",
        targetType: "claim",
        targetId: basis.claim.id,
        message: "The assessor returned no judgement for this claim",
      });
    }
  }
  await refreshTrustSummary(services, eventId);
  // The account presents claims by how established they are, so a changed label rewrites it, and
  // first labels release a rewrite waiting for them. Events known only from recaps or previews
  // have no account.
  const labelled = relabels.has("changed") || relabels.has("first");
  if (labelled && !(current.background || current.scheduled)) {
    await services.env.INTEGRATOR.getByName(eventId, EUROPE).labelled(
      eventId,
      relabels.has("changed")
    );
  }
};
