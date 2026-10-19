import { labelOverrideFor } from "@world-ledger/db/label-override";
import {
  assessment,
  claim,
  event,
  thesis,
  thesisClaim,
} from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import {
  thesisAssessmentSchema,
  thesisMatchSchema,
} from "@world-ledger/ledger/stages";
import {
  TRUST_RULES_VERSION,
  deriveThesisLabel,
} from "@world-ledger/ledger/trust";
import { stageConfig } from "@world-ledger/llm/config";
import {
  THESIS_ASSESS_SYSTEM,
  THESIS_PROMPT_VERSION,
  THESIS_SYSTEM,
  buildThesisAssessPrompt,
  buildThesisPrompt,
} from "@world-ledger/llm/prompts/thesis";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { EUROPE } from "../placement";
import type { Services } from "../services";
import { queryVectors, upsertVectors } from "../vectors";
import { THESIS_SETTLE_SECONDS, enqueueTasks } from "./messages";

const THESIS_CANDIDATES = 6;
// A near-identical proposition is the same thesis, created or not.
const SAME_THESIS_SCORE = 0.93;

const loadCandidates = async (
  services: Services,
  text: string,
  excludeIds: string[] = []
) => {
  const matches = await queryVectors(
    services.env.AI,
    services.env.CLAIM_INDEX,
    text,
    {
      topK: THESIS_CANDIDATES,
      filter: { kind: "thesis" },
    }
  );
  const ids = matches.map((m) => m.id).filter((id) => !excludeIds.includes(id));
  if (ids.length === 0) {
    return { candidates: [], matches };
  }
  const rows = await services.db
    .select({
      id: thesis.id,
      proposition: thesis.proposition,
      claimCount: thesis.claimCount,
    })
    .from(thesis)
    .where(inArray(thesis.id, ids));
  return { candidates: rows, matches };
};

const ENTITY_CANDIDATES = 4;

// Theses already evidenced by events sharing this event's participants (§6.7): a vector search
// alone misses a thesis phrased differently about the same actors.
const entityCandidates = async ({ db }: Services, eventId: string) => {
  const rows = await db.all<{
    id: string;
    proposition: string;
    claimCount: number;
  }>(sql`select t.id, t.proposition, t.claim_count as claimCount
    from thesis t
    join thesis_claim tc on tc.thesis_id = t.id
    join claim c on c.id = tc.claim_id
    join event_entity ee on ee.event_id = c.event_id
    where ee.entity_id in (select entity_id from event_entity where event_id = ${eventId})
    group by t.id
    order by count(distinct ee.entity_id) desc, t.last_evidence_at desc
    limit ${ENTITY_CANDIDATES}`);
  return rows;
};

export const createOrRedirectThesis = async (
  services: Services,
  request: { proposition: string; seenThesisIds: string[] }
): Promise<{ thesisId: string; created: boolean }> => {
  // The gate rechecks theses created since the caller retrieved candidates.
  const recent = await services.db
    .select({ id: thesis.id, proposition: thesis.proposition })
    .from(thesis)
    .orderBy(desc(thesis.createdAt))
    .limit(20);
  const normalized = request.proposition.trim().toLowerCase();
  const same = recent.find(
    (t) => t.proposition.trim().toLowerCase() === normalized
  );
  if (same) {
    return { thesisId: same.id, created: false };
  }
  const { matches } = await loadCandidates(
    services,
    request.proposition,
    request.seenThesisIds
  );
  const nearDuplicate = matches.find((m) => m.score >= SAME_THESIS_SCORE);
  if (nearDuplicate) {
    return { thesisId: nearDuplicate.id, created: false };
  }
  const id = newId("th");
  await services.db
    .insert(thesis)
    .values({ id, proposition: request.proposition });
  await upsertVectors(services.env.AI, services.env.CLAIM_INDEX, [
    { id, text: request.proposition, metadata: { kind: "thesis" } },
  ]);
  return { thesisId: id, created: true };
};

/** Links a durable claim to an existing thesis or creates one through the gate (§6.7). */
export const matchThesis = async (
  services: Services,
  claimId: string
): Promise<void> => {
  const { db, env, llm } = services;
  const [row] = await db
    .select({ claim, eventTitle: event.title })
    .from(claim)
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(eq(claim.id, claimId))
    .limit(1);
  if (!row) {
    return;
  }
  const [linked] = await db
    .select({ id: thesisClaim.thesisId })
    .from(thesisClaim)
    .where(eq(thesisClaim.claimId, claimId))
    .limit(1);
  if (linked) {
    return;
  }
  const [byVector, byEntity] = await Promise.all([
    loadCandidates(services, row.claim.proposition),
    entityCandidates(services, row.claim.eventId),
  ]);
  const candidates = [
    ...byVector.candidates,
    ...byEntity.filter((t) => !byVector.candidates.some((c) => c.id === t.id)),
  ];
  const decision = await llm.run({
    stage: "thesis",
    promptVersion: THESIS_PROMPT_VERSION,
    system: THESIS_SYSTEM,
    prompt: buildThesisPrompt({
      claim: {
        proposition: row.claim.proposition,
        modality: row.claim.modality,
        event: row.eventTitle,
      },
      candidates,
    }),
    schema: thesisMatchSchema,
    refId: claimId,
  });

  let thesisId: string | null = null;
  if (
    decision.action === "link" &&
    candidates.some((c) => c.id === decision.thesis_id)
  ) {
    thesisId = decision.thesis_id;
  } else if (decision.action === "create" && decision.proposition) {
    const { thesisId: createdId } = await env.CREATION_GATE.getByName(
      "global",
      EUROPE
    ).createThesis({
      proposition: decision.proposition,
      seenThesisIds: candidates.map((c) => c.id),
    });
    thesisId = createdId;
  }
  if (!thesisId) {
    return;
  }
  await db
    .insert(thesisClaim)
    .values({
      thesisId,
      claimId,
      relation: decision.relation,
      rationale: decision.rationale,
    })
    .onConflictDoNothing();
  await db.run(sql`update thesis set
    claim_count = (select count(*) from thesis_claim where thesis_id = ${thesisId}),
    last_evidence_at = ${Date.now()}, updated_at = ${Date.now()}
    where id = ${thesisId}`);
  await enqueueTasks(env.TASK_QUEUE, [{ kind: "assess_thesis", thesisId }], {
    delaySeconds: THESIS_SETTLE_SECONDS,
  });
};

/** Re-assesses a thesis from its linked claims; the label comes from rules. */
export const assessThesis = async (
  services: Services,
  thesisId: string
): Promise<void> => {
  const { db, llm } = services;
  const [current] = await db
    .select()
    .from(thesis)
    .where(eq(thesis.id, thesisId))
    .limit(1);
  if (!current) {
    return;
  }
  const [latest] = await db
    .select({ version: assessment.version, basis: assessment.basisUpdatedAt })
    .from(assessment)
    .where(
      and(
        eq(assessment.targetType, "thesis"),
        eq(assessment.targetId, thesisId)
      )
    )
    .orderBy(desc(assessment.version))
    .limit(1);
  // The latest assessment already saw this version of the thesis's evidence.
  if (latest && latest.basis >= current.updatedAt) {
    return;
  }
  const evidence = await db
    .select({
      relation: thesisClaim.relation,
      proposition: claim.proposition,
      label: claim.trustLabel,
      event: event.title,
      at: thesisClaim.createdAt,
    })
    .from(thesisClaim)
    .innerJoin(claim, eq(claim.id, thesisClaim.claimId))
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(eq(thesisClaim.thesisId, thesisId))
    .orderBy(thesisClaim.createdAt);
  const output = await llm.run({
    stage: "thesis",
    promptVersion: THESIS_PROMPT_VERSION,
    system: THESIS_ASSESS_SYSTEM,
    prompt: buildThesisAssessPrompt({
      proposition: current.proposition,
      evidence,
    }),
    schema: thesisAssessmentSchema,
    refId: thesisId,
  });
  const label =
    (await labelOverrideFor(db, "thesis", thesisId)) ??
    deriveThesisLabel(evidence);
  const now = new Date();
  await db.batch([
    db.insert(assessment).values({
      id: newId("asm"),
      targetType: "thesis",
      targetId: thesisId,
      version: (latest?.version ?? 0) + 1,
      dimensions: { evidence: evidence.length },
      incentives: output.incentives,
      rationale: output.rationale,
      label,
      rulesVersion: TRUST_RULES_VERSION,
      model: stageConfig.thesis.model,
      promptVersion: THESIS_PROMPT_VERSION,
      basisUpdatedAt: current.updatedAt,
    }),
    // Raw SQL: the label is derived state and must not bump updated_at, which tracks evidence.
    db.run(sql`update thesis set trust_label = ${label},
      label_changed_at = case when trust_label is ${label} then label_changed_at else ${now.getTime()} end
      where id = ${thesisId}`),
  ]);
};
