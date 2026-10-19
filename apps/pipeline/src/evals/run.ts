import { chunk } from "@world-ledger/db/limits";
import {
  evalResult,
  evalRun,
  goldBundle,
  goldDocument,
  goldLabel,
} from "@world-ledger/db/schema/eval";
import { document, source } from "@world-ledger/db/schema/ingest";
import {
  assertion,
  claim,
  claimRelation,
  entity,
  eventDocument,
  mention,
} from "@world-ledger/db/schema/ledger";
import {
  meanOf,
  rangeOverlap,
  scoreAssessment,
  scoreExtraction,
  scoreIntegration,
  scoreMatching,
  scoreResolution,
  scoreSymmetry,
} from "@world-ledger/evals/scorers";
import type { ExtractionScore } from "@world-ledger/evals/scorers";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { newId } from "@world-ledger/ledger/ids";
import {
  BUNDLE_PROMPT_VERSION,
  BUNDLE_SYSTEM,
  buildBundlePrompt,
  bundleProposalSchema,
} from "@world-ledger/llm/prompts/bundle";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { and, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";

import { PRIMARY_KEY, enterLedger, keyOf } from "../ledger-env";
import { loadBody, loadDocument } from "../process/document";
import { runExtraction } from "../process/extract";
import { isRefusal } from "../refusal";
import { createServices } from "../services";
import type { Services } from "../services";

const DAY_MS = 86_400_000;
const CANDIDATE_DAYS = 4;
// A ledger assertion stands for a gold one when it covers half of the shorter span.
const ASSERTION_MATCH = 0.5;
const MAX_CANDIDATES = 400;

export type GoldMention = VerifiedExtraction["mentions"][number] & {
  qid?: string | null;
};

// Gold labels are verified extractions whose mentions may carry an owner-supplied QID.
// Gold labels are verified extractions whose mentions may carry an owner-supplied QID and
// whose claims may carry the trust label the owner expects the ledger to reach.
export type GoldExtraction = Omit<VerifiedExtraction, "mentions" | "claims"> & {
  mentions: GoldMention[];
  claims: (VerifiedExtraction["claims"][number] & {
    trust_label?: string | null;
  })[];
};

/**
 * A version past the primary scores against a copy of the core's gold set, so the scorers'
 * joins with its ledger stay in one database. Gold documents it never copied in are left out.
 */
const copyGold = async ({ db, core }: Services) => {
  const [bundles, documents, labels, present] = await Promise.all([
    core.select().from(goldBundle),
    core.select().from(goldDocument),
    core.select().from(goldLabel),
    db.select({ id: document.id }).from(document),
  ]);
  const have = new Set(present.map((row) => row.id));
  await db.delete(goldLabel);
  await db.delete(goldDocument);
  await db.delete(goldBundle);
  for (const bundle of bundles) {
    // oxlint-disable-next-line no-await-in-loop -- few bundles; D1 caps bound parameters per statement
    await db.insert(goldBundle).values(bundle);
  }
  for (const row of documents.filter((d) => have.has(d.documentId))) {
    // oxlint-disable-next-line no-await-in-loop -- about fifty gold documents
    await db.insert(goldDocument).values(row);
  }
  for (const row of labels.filter((l) => have.has(l.documentId))) {
    // oxlint-disable-next-line no-await-in-loop -- each label is a large JSON row
    await db.insert(goldLabel).values({ ...row, updatedBy: null });
  }
};

/** Proposes gold bundles from recent ingest (D30); drafting labels is a separate run. */
export const proposeBundles = async (services: Services): Promise<number> => {
  // The gold set is the owner's, shared by every version: it lives in the core.
  const { db, core, llm } = services;
  const candidates = await db
    .select({
      id: document.id,
      source: source.name,
      bloc: source.bloc,
      language: document.language,
      title: document.title,
      publishedAt: document.publishedAt,
    })
    .from(document)
    .innerJoin(source, eq(source.id, document.sourceId))
    .where(
      and(
        isNotNull(document.bodyKey),
        gte(
          document.discoveredAt,
          new Date(Date.now() - CANDIDATE_DAYS * DAY_MS)
        )
      )
    )
    .orderBy(desc(document.discoveredAt))
    .limit(MAX_CANDIDATES);
  const proposal = await llm.run({
    stage: "bundle",
    promptVersion: BUNDLE_PROMPT_VERSION,
    system: BUNDLE_SYSTEM,
    prompt: buildBundlePrompt(
      candidates.map((c) => ({
        ...c,
        language: c.language ?? "?",
        title: c.title ?? "(untitled)",
      }))
    ),
    schema: bundleProposalSchema,
  });
  const known = new Set(candidates.map((c) => c.id));
  const used = new Set<string>();
  const ids = new Map(proposal.bundles.map((b) => [b.name, newId("gb")]));
  let proposed = 0;
  for (const bundle of proposal.bundles) {
    const documents = bundle.documents.filter(
      (d) => known.has(d.id) && !used.has(d.id)
    );
    const id = ids.get(bundle.name);
    if (id && documents.length > 0) {
      // oxlint-disable-next-line no-await-in-loop -- few bundles
      await core.insert(goldBundle).values({
        id,
        name: bundle.name,
        kind: bundle.kind,
        rationale: bundle.rationale,
        mirrorOf: bundle.mirror_of ? (ids.get(bundle.mirror_of) ?? null) : null,
      });
      for (const [position, d] of documents.entries()) {
        used.add(d.id);
        proposed += 1;
        // oxlint-disable-next-line no-await-in-loop -- D1 caps bound parameters per statement
        await core.insert(goldDocument).values({
          bundleId: id,
          documentId: d.id,
          eventGroup: d.event_group,
          position,
        });
      }
    }
  }
  return proposed;
};

const goldDocumentIds = async ({ db }: Services): Promise<string[]> => {
  const rows = await db
    .selectDistinct({ id: goldDocument.documentId })
    .from(goldDocument);
  return rows.map((r) => r.id);
};

const labelOf = (row: { corrected: unknown; draft: unknown }): GoldExtraction =>
  (row.corrected ?? row.draft) as GoldExtraction;

const draftLabel = async (services: Services, documentId: string) => {
  const doc = await loadDocument(services, documentId);
  if (!doc?.bodyKey) {
    return { skipped: true };
  }
  const report = await runExtraction(
    services,
    doc,
    await loadBody(services.env, doc.bodyKey),
    { stage: "label" }
  );
  await services.core
    .insert(goldLabel)
    .values({ documentId, draft: report.extraction })
    .onConflictDoUpdate({
      target: goldLabel.documentId,
      set: { draft: report.extraction },
    });
  return {
    claims: report.extraction.claims.length,
    dropped: report.spansDropped,
  };
};

// A refused document is counted, not retried: the model would refuse again (D14).
const refusalAsSkip = async <T>(
  work: Promise<T>
): Promise<T | { refused: true }> => {
  try {
    return await work;
  } catch (error) {
    if (isRefusal(error)) {
      return { refused: true };
    }
    throw error;
  }
};

const scoreDocumentExtraction = async (
  services: Services,
  documentId: string
): Promise<{ metrics: ExtractionScore; output: VerifiedExtraction } | null> => {
  const [label] = await services.db
    .select()
    .from(goldLabel)
    .where(eq(goldLabel.documentId, documentId))
    .limit(1);
  const doc = await loadDocument(services, documentId);
  if (!(label && doc?.bodyKey)) {
    return null;
  }
  const report = await runExtraction(
    services,
    doc,
    await loadBody(services.env, doc.bodyKey)
  );
  return {
    metrics: scoreExtraction(
      labelOf(label) as VerifiedExtraction,
      report.extraction,
      {
        total: report.spansTotal,
        dropped: report.spansDropped,
      }
    ),
    output: report.extraction,
  };
};

const scoreLedgerMatching = async ({ db }: Services) => {
  const gold = await db
    .select({
      bundleId: goldDocument.bundleId,
      documentId: goldDocument.documentId,
      eventGroup: goldDocument.eventGroup,
    })
    .from(goldDocument);
  // Gold documents are joined in SQL: their count is unbounded by D1's parameter limit.
  const placements = await db
    .select({
      documentId: eventDocument.documentId,
      eventId: eventDocument.eventId,
    })
    .from(eventDocument)
    .where(
      inArray(
        eventDocument.documentId,
        db.select({ id: goldDocument.documentId }).from(goldDocument)
      )
    );
  const byDocument = new Map<string, Set<string>>();
  for (const p of placements) {
    byDocument.set(
      p.documentId,
      (byDocument.get(p.documentId) ?? new Set()).add(p.eventId)
    );
  }
  return scoreMatching(gold, byDocument);
};

const scoreLedgerResolution = async ({ db }: Services) => {
  const labels = await db
    .select()
    .from(goldLabel)
    .where(isNotNull(goldLabel.corrected));
  const gold = labels.flatMap((l) =>
    labelOf(l).mentions.flatMap((m) =>
      m.qid ? [{ key: `${l.documentId}:${m.key}`, qid: m.qid }] : []
    )
  );
  if (gold.length === 0) {
    return scoreResolution([], new Map());
  }
  const parts = await Promise.all(
    chunk(gold.map((g) => g.key)).map((keys) =>
      db
        .select({ id: mention.id, qid: entity.qid })
        .from(mention)
        .leftJoin(entity, eq(entity.id, mention.entityId))
        .where(inArray(mention.id, keys))
    )
  );
  const resolved = parts.flat();
  return scoreResolution(gold, new Map(resolved.map((r) => [r.id, r.qid])));
};

// Live claims asserted by gold documents, joined in SQL so the gold set is unbounded.
const goldAssertedClaims = (db: Services["db"]) =>
  db
    .select({ id: assertion.claimId })
    .from(assertion)
    .where(
      inArray(
        assertion.documentId,
        db.select({ id: goldDocument.documentId }).from(goldDocument)
      )
    );

const scoreLedgerIntegration = async ({ db }: Services) => {
  const [gold, labels, asserted, competing] = await Promise.all([
    db
      .select({
        bundleId: goldDocument.bundleId,
        documentId: goldDocument.documentId,
        eventGroup: goldDocument.eventGroup,
        kind: goldBundle.kind,
      })
      .from(goldDocument)
      .innerJoin(goldBundle, eq(goldBundle.id, goldDocument.bundleId)),
    db.select().from(goldLabel),
    db
      .selectDistinct({ documentId: assertion.documentId, claimId: claim.id })
      .from(assertion)
      .innerJoin(claim, eq(claim.id, assertion.claimId))
      .where(
        and(
          isNull(claim.supersededBy),
          inArray(
            assertion.documentId,
            db.select({ id: goldDocument.documentId }).from(goldDocument)
          )
        )
      ),
    db
      .select({
        claimId: claimRelation.claimId,
        otherId: claimRelation.otherClaimId,
      })
      .from(claimRelation)
      .where(
        and(
          inArray(claimRelation.kind, ["contradicts", "competes"]),
          inArray(claimRelation.claimId, goldAssertedClaims(db))
        )
      ),
  ]);
  const goldClaims = new Map(
    labels.map((l) => [l.documentId, labelOf(l).claims.length])
  );
  const claimsOfDocument = new Map<string, string[]>();
  for (const row of asserted) {
    claimsOfDocument.set(row.documentId, [
      ...(claimsOfDocument.get(row.documentId) ?? []),
      row.claimId,
    ]);
  }
  const groups = new Map<
    string,
    { documents: string[]; adversarial: boolean }
  >();
  for (const g of gold) {
    const key = `${g.bundleId}/${g.eventGroup}`;
    const group = groups.get(key) ?? {
      documents: [],
      adversarial: g.kind === "adversarial" || g.kind === "symmetry",
    };
    group.documents.push(g.documentId);
    groups.set(key, group);
  }
  return scoreIntegration(
    [...groups.values()].map((group) => {
      // Repeat reporting of one proposition should land on one claim.
      const claims = new Set(
        group.documents.flatMap((d) => claimsOfDocument.get(d) ?? [])
      );
      return {
        goldClaims: group.documents.reduce(
          (sum, d) => sum + (goldClaims.get(d) ?? 0),
          0
        ),
        ledgerClaims: claims.size,
        adversarial: group.adversarial,
        competingRelations: competing.filter(
          (r) => claims.has(r.claimId) && claims.has(r.otherId)
        ).length,
      };
    })
  );
};

const scoreLedgerSymmetry = async ({ db }: Services) => {
  const [bundles, labelled] = await Promise.all([
    db
      .select({ id: goldBundle.id, mirrorOf: goldBundle.mirrorOf })
      .from(goldBundle)
      .where(isNotNull(goldBundle.mirrorOf)),
    // Labels of the claims each bundle's own documents assert.
    db
      .selectDistinct({
        bundleId: goldDocument.bundleId,
        claimId: claim.id,
        label: claim.trustLabel,
      })
      .from(goldDocument)
      .innerJoin(assertion, eq(assertion.documentId, goldDocument.documentId))
      .innerJoin(claim, eq(claim.id, assertion.claimId))
      .where(and(isNull(claim.supersededBy), isNotNull(claim.trustLabel))),
  ]);
  const labelsOf = new Map<string, string[]>();
  for (const row of labelled) {
    if (row.label) {
      labelsOf.set(row.bundleId, [
        ...(labelsOf.get(row.bundleId) ?? []),
        row.label,
      ]);
    }
  }
  return scoreSymmetry(
    bundles.flatMap((b) =>
      b.mirrorOf
        ? [
            {
              bundleId: b.id,
              mirrorId: b.mirrorOf,
              labels: labelsOf.get(b.id) ?? [],
              mirrorLabels: labelsOf.get(b.mirrorOf) ?? [],
            },
          ]
        : []
    )
  );
};

// Each owner-expected label is compared with the ledger claim whose assertion in the same
// document covers the gold assertion's span best.
const scoreLedgerAssessment = async ({ db }: Services) => {
  const labels = await db
    .select({
      documentId: goldLabel.documentId,
      corrected: goldLabel.corrected,
    })
    .from(goldLabel)
    .where(isNotNull(goldLabel.corrected));
  const expected = labels.flatMap((l) =>
    (l.corrected as GoldExtraction).claims.flatMap((c) =>
      c.trust_label
        ? [{ documentId: l.documentId, claim: c, label: c.trust_label }]
        : []
    )
  );
  const documentIds = [...new Set(expected.map((e) => e.documentId))];
  const parts = await Promise.all(
    chunk(documentIds).map((part) =>
      db
        .select({
          documentId: assertion.documentId,
          start: assertion.spanStart,
          end: assertion.spanEnd,
          label: claim.trustLabel,
        })
        .from(assertion)
        .innerJoin(claim, eq(claim.id, assertion.claimId))
        .where(
          and(inArray(assertion.documentId, part), isNull(claim.supersededBy))
        )
    )
  );
  const rows = parts.flat();
  return scoreAssessment(
    expected.map((e) => {
      let best: { score: number; label: string | null } = {
        score: 0,
        label: null,
      };
      for (const row of rows) {
        if (row.documentId === e.documentId) {
          for (const a of e.claim.assertions) {
            const score = rangeOverlap(
              { start: a.span_start, end: a.span_end },
              row
            );
            if (score > best.score) {
              best = { score, label: row.label };
            }
          }
        }
      }
      return {
        expected: e.label,
        actual: best.score >= ASSERTION_MATCH ? best.label : null,
      };
    })
  );
};

/** Runs one evaluation (or label drafting) durably, one step per gold document. */
interface EvalRunParams {
  runId: string;
  ledger?: string;
}

export class EvalRun extends WorkflowEntrypoint<Env, EvalRunParams> {
  async run(event: Readonly<WorkflowEvent<EvalRunParams>>, step: WorkflowStep) {
    const env = await enterLedger(this.env, event.payload.ledger);
    if (!env) {
      return { retired: true };
    }
    this.env = env;
    if (keyOf(env) !== PRIMARY_KEY) {
      await step.do("copy gold", () => copyGold(createServices(this.env)));
    }
    const { runId } = event.payload;
    const finish = (metrics: unknown, error: string | null = null) =>
      step.do("finish", async () => {
        await createServices(this.env)
          .db.update(evalRun)
          .set({
            status: error ? "failed" : "done",
            metrics,
            error,
            finishedAt: new Date(),
          })
          .where(eq(evalRun.id, runId));
      });
    try {
      const mode = await step.do("load", async () => {
        const [row] = await createServices(this.env)
          .db.select({ stage: evalRun.stage })
          .from(evalRun)
          .where(eq(evalRun.id, runId));
        return row?.stage ?? "extraction";
      });
      if (mode === "matching") {
        await finish(
          await step.do("score", () =>
            scoreLedgerMatching(createServices(this.env))
          )
        );
        return;
      }
      if (mode === "integration") {
        await finish(
          await step.do("score", () =>
            scoreLedgerIntegration(createServices(this.env))
          )
        );
        return;
      }
      if (mode === "assessment") {
        await finish(
          await step.do("score", () =>
            scoreLedgerAssessment(createServices(this.env))
          )
        );
        return;
      }
      if (mode === "symmetry") {
        await finish(
          await step.do("score", () =>
            scoreLedgerSymmetry(createServices(this.env))
          )
        );
        return;
      }
      if (mode === "resolution") {
        await finish(
          await step.do("score", () =>
            scoreLedgerResolution(createServices(this.env))
          )
        );
        return;
      }
      const ids = await step.do("documents", () =>
        goldDocumentIds(createServices(this.env))
      );
      const scores: ExtractionScore[] = [];
      let refused = 0;
      for (const documentId of ids) {
        if (mode === "draft_labels") {
          // oxlint-disable-next-line no-await-in-loop -- one durable step per document
          const drafted = await step.do(
            `draft-${documentId}`,
            { retries: { limit: 2, delay: "30 seconds" } },
            () =>
              refusalAsSkip(draftLabel(createServices(this.env), documentId))
          );
          refused += "refused" in drafted ? 1 : 0;
        } else {
          // oxlint-disable-next-line no-await-in-loop -- one durable step per document
          const metrics = await step.do(
            `score-${documentId}`,
            { retries: { limit: 2, delay: "30 seconds" } },
            async () => {
              const services = createServices(this.env);
              const result = await refusalAsSkip(
                scoreDocumentExtraction(services, documentId)
              );
              if (!result || "refused" in result) {
                return result;
              }
              await services.db
                .insert(evalResult)
                .values({
                  runId,
                  documentId,
                  metrics: result.metrics,
                  output: result.output,
                })
                .onConflictDoNothing();
              return result.metrics;
            }
          );
          if (metrics && "refused" in metrics) {
            refused += 1;
          } else if (metrics) {
            scores.push(metrics);
          }
        }
      }
      await finish(
        mode === "draft_labels"
          ? { drafted: ids.length - refused, refused }
          : {
              documents: scores.length,
              refused,
              claimRecall: meanOf(scores, "claimRecall"),
              claimPrecision: meanOf(scores, "claimPrecision"),
              spanValidity: meanOf(scores, "spanValidity"),
              attributionPrecision: meanOf(scores, "attributionPrecision"),
              stanceAgreement: meanOf(scores, "stanceAgreement"),
            }
      );
    } catch (error) {
      await finish(
        null,
        error instanceof Error ? error.message : String(error)
      );
    }
  }
}
