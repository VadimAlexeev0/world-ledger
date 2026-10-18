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
import { assessmentSchema } from "@world-ledger/ledger/stages";
import {
  TRUST_RULES_VERSION,
  clampCorroboration,
  deriveTrustLabel,
  speakerKey,
} from "@world-ledger/ledger/trust";
import type { Dimensions } from "@world-ledger/ledger/trust";
import { stageConfig } from "@world-ledger/llm/config";
import {
  ASSESS_PROMPT_VERSION,
  ASSESS_SYSTEM,
  buildAssessPrompt,
} from "@world-ledger/llm/prompts/assess";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";

import { sha256 } from "../ingest/url";
import { labelOverrideFor } from "../label-override";
import { addMarker } from "../markers";
import type { Services } from "../services";
import { THESIS_SETTLE_SECONDS, enqueueTasks } from "./messages";
import type { TaskMessage } from "./messages";

const DAY_MS = 86_400_000;
const FLAP_THRESHOLD = 2;
// Competing claims shown to the assessor; also keeps the lookup under D1's parameter limit.
const MAX_COMPETING = 20;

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

/** Assesses one claim: the model judges dimensions, rules derive the label (D8). */
export const assessClaim = async (
  services: Services,
  claimId: string
): Promise<void> => {
  const { db, llm, env } = services;
  const [row] = await db
    .select({
      claim,
      eventTitle: event.title,
      eventSummary: event.summary,
      understanding: event.understanding,
    })
    .from(claim)
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(eq(claim.id, claimId))
    .limit(1);
  if (!row || row.claim.supersededBy) {
    return;
  }
  const [latest] = await db
    .select({ version: assessment.version, basisKey: assessment.basisKey })
    .from(assessment)
    .where(
      and(eq(assessment.targetType, "claim"), eq(assessment.targetId, claimId))
    )
    .orderBy(desc(assessment.version))
    .limit(1);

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
  const assertions = rows.map((a) => ({ ...a, speaker: speakerKey(a) }));
  const [competing, override] = await Promise.all([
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
  if (latest?.basisKey === basisKey) {
    return;
  }

  const output = await llm.run({
    stage: "assess",
    promptVersion: ASSESS_PROMPT_VERSION,
    system: ASSESS_SYSTEM,
    prompt: buildAssessPrompt({
      claim: {
        id: claimId,
        proposition: row.claim.proposition,
        modality: row.claim.modality,
        highImpact: row.claim.highImpact,
      },
      event: { title: row.eventTitle, summary: row.eventSummary },
      assertions: assertions.map((a) => ({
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
      competing,
      counts: {
        speakers: new Set(assertions.map((a) => a.speaker)).size,
        originGroups: new Set(assertions.map((a) => a.originGroup)).size,
        blocs: new Set(assertions.map((a) => a.bloc)).size,
      },
    }),
    schema: assessmentSchema,
    refId: claimId,
  });

  const backing = assertions.filter(
    (a) => a.stance === "asserts" || a.stance === "supports"
  );
  const dimensions: Dimensions = {
    ...output.dimensions,
    independent_corroboration: clampCorroboration(
      output.dimensions.independent_corroboration,
      backing
    ),
    provenance_health: provenanceHealth(assertions.map((a) => a.provenance)),
  };
  const label = override ?? deriveTrustLabel(dimensions);
  const previous = row.claim.trustLabel;
  const now = new Date();
  await db.batch([
    db.insert(assessment).values({
      id: newId("asm"),
      targetType: "claim",
      targetId: claimId,
      version: (latest?.version ?? 0) + 1,
      dimensions,
      incentives: output.incentives,
      rationale: output.rationale,
      label,
      rulesVersion: TRUST_RULES_VERSION,
      model: stageConfig.assess.model,
      promptVersion: ASSESS_PROMPT_VERSION,
      basisUpdatedAt: row.claim.updatedAt,
      basisKey,
    }),
    // Raw SQL: the label is derived state and must not bump updated_at, which tracks evidence.
    db.run(sql`update claim set trust_label = ${label},
      label_changed_at = case when trust_label is ${label} then label_changed_at else ${now.getTime()} end
      where id = ${claimId}`),
  ]);
  await refreshTrustSummary(services, row.claim.eventId);

  // A trust change on an assessed claim is a material update (D5).
  if (previous && previous !== label) {
    await db.insert(eventUpdate).values({
      id: newId("up"),
      eventId: row.claim.eventId,
      kind: "assessment",
      material: true,
      headline: `Now ${label}: ${row.claim.proposition}`,
      detail: { claimId, from: previous, to: label },
      claimIds: [claimId],
      documentIds: [],
    });
    await db
      .update(event)
      .set({ lastMaterialAt: now })
      .where(eq(event.id, row.claim.eventId));
    await env.FEED_HUB.getByName("global").ping();
    await flagFlapping(services, claimId);
  }
  if (row.claim.highImpact && dimensions.independent_corroboration === "none") {
    await addMarker(db, {
      kind: "high_impact_single_origin",
      targetType: "claim",
      targetId: claimId,
      message: `High-impact claim (${row.claim.highImpact}) rests on a single origin`,
    });
  }
  // Only when the current understanding depends on a claim no identified speaker vouches for (§5.4).
  const cited = (row.understanding?.statements ?? []).some((st) =>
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
    return;
  }
  // A linked thesis's evidence changed with this label: mark it stale and reassess it.
  const theses = await db
    .select({ thesisId: thesisClaim.thesisId })
    .from(thesisClaim)
    .where(eq(thesisClaim.claimId, claimId));
  if (theses.length === 0) {
    return;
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
};
