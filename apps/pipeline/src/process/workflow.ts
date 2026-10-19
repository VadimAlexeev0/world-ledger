import { document } from "@world-ledger/db/schema/ingest";
import { eventDocument, eventEntity } from "@world-ledger/db/schema/ledger";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { eq } from "drizzle-orm";

import { enterLedger } from "../ledger-env";
import { addMarker } from "../markers";
import { EUROPE } from "../placement";
import { errorMessage, isFinalLlmError } from "../refusal";
import { autoProcessing, createServices } from "../services";
import { participantEntityIds } from "./candidates";
import { failDocument, loadBody, loadDocument } from "./document";
import { extractDocument, loadExtraction } from "./extract";
import { placeDocument } from "./place";
import type { PlacedOccurrence } from "./place";
import { resolveMentions } from "./resolve";
import { isAdmitted, triageDocument } from "./triage";

export interface ProcessDocumentParams {
  documentId: string;
  // Started by an admin: runs while automatic processing is off.
  chosen?: boolean;
  // A backlog batch already triaged and extracted it (§6.9): processing resumes at resolution.
  extracted?: boolean;
  // The ledger version it runs for; absent for the primary.
  ledger?: string;
}

const LLM_STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};

const PROCESSABLE = new Set(["fetched", "processing"]);

// Refusals and unusable output are final: retrying the step would pay for the same result.
const guard = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (isFinalLlmError(error)) {
      throw new NonRetryableError(errorMessage(error));
    }
    throw error;
  }
};

/** One durable run per document (D24): triage, extract, resolve, place, hand off. */
export class ProcessDocument extends WorkflowEntrypoint<
  Env,
  ProcessDocumentParams
> {
  async run(
    event: Readonly<WorkflowEvent<ProcessDocumentParams>>,
    step: WorkflowStep
  ) {
    const env = await enterLedger(this.env, event.payload.ledger);
    if (!env) {
      return { retired: true };
    }
    this.env = env;
    const { documentId, chosen = false, extracted = false } = event.payload;
    try {
      return await this.process(documentId, { chosen, extracted }, step);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await step.do("fail", () =>
        failDocument(createServices(this.env), documentId, message)
      );
      return { status: "failed" };
    }
  }

  private async process(
    documentId: string,
    { chosen, extracted }: { chosen: boolean; extracted: boolean },
    step: WorkflowStep
  ) {
    const triage = await step.do("triage", LLM_STEP, () =>
      guard(async () => {
        const services = createServices(this.env);
        const doc = await loadDocument(services, documentId);
        if (!(doc?.bodyKey && PROCESSABLE.has(doc.status))) {
          return null;
        }
        // The switch also holds runs started before it was turned off: back to waiting, unpaid.
        if (!(chosen || (await autoProcessing(services)))) {
          await services.db
            .update(document)
            .set({ status: "fetched" })
            .where(eq(document.id, documentId));
          return null;
        }
        await services.db
          .update(document)
          .set({ status: "processing" })
          .where(eq(document.id, documentId));
        if (extracted) {
          return { newsworthy: true };
        }
        const text = await loadBody(this.env, doc.bodyKey);
        const result = await triageDocument(services, doc, text);
        return { newsworthy: isAdmitted(result) };
      })
    );
    if (!triage?.newsworthy) {
      return { status: "skipped" };
    }

    const extraction: VerifiedExtraction = await step.do(
      extracted ? "stored-extraction" : "extract",
      LLM_STEP,
      () =>
        guard(async () => {
          const services = createServices(this.env);
          if (extracted) {
            const stored = await loadExtraction(services, documentId);
            if (!stored) {
              throw new NonRetryableError("Backlog extraction is missing");
            }
            return stored;
          }
          const doc = await loadDocument(services, documentId);
          if (!doc?.bodyKey) {
            throw new NonRetryableError("Document has no body");
          }
          const report = await extractDocument(
            services,
            doc,
            await loadBody(this.env, doc.bodyKey)
          );
          return report.extraction;
        })
    );

    if (extraction.claims.length === 0) {
      await step.do("finish-empty", async () => {
        const { db } = createServices(this.env);
        await db
          .update(document)
          .set({ status: "processed", processedAt: new Date() })
          .where(eq(document.id, documentId));
      });
      return { status: "processed", events: 0 };
    }

    const resolution = await step.do("resolve", LLM_STEP, () =>
      guard(async () => {
        const services = createServices(this.env);
        const doc = await loadDocument(services, documentId);
        if (!doc) {
          throw new NonRetryableError("Document disappeared");
        }
        return resolveMentions(services, doc, extraction);
      })
    );

    const placement = await step.do("place", LLM_STEP, () =>
      guard(async () => {
        const services = createServices(this.env);
        const doc = await loadDocument(services, documentId);
        if (!doc) {
          throw new NonRetryableError("Document disappeared");
        }
        const { occurrences, placed, seenAt } = await placeDocument(
          services,
          doc,
          extraction,
          resolution
        );
        return {
          seenAt,
          placed: placed.map((p, i) => ({
            ...p,
            candidateIds: occurrences[i]?.candidates.map((c) => c.id) ?? [],
          })),
        };
      })
    );

    const placements: (PlacedOccurrence & {
      eventId: string;
      linked: boolean;
    })[] = [];
    for (const decision of placement.placed) {
      // A low-confidence attach may have lost a race with an event created moments ago, so it
      // goes through the gate as creations do.
      const settled =
        decision.action === "attach" && decision.confidence !== "low";
      if (settled && decision.event_id) {
        placements.push({
          ...decision,
          eventId: decision.event_id,
          linked: true,
        });
      } else {
        // oxlint-disable-next-line no-await-in-loop -- each creation goes through the global gate in order
        const created = await step.do(`gate-${decision.key}`, LLM_STEP, () =>
          guard(async () => {
            const services = createServices(this.env);
            const doc = await loadDocument(services, documentId);
            const occurrence = extraction.occurrences.find(
              (o) => o.key === decision.key
            );
            const result = await this.env.CREATION_GATE.getByName(
              "global",
              EUROPE
            ).createEvent({
              documentId,
              extraction,
              occurrenceKey: decision.key,
              entityIds: participantEntityIds(
                extraction,
                decision.key,
                resolution
              ),
              roles: (occurrence?.participants ?? []).flatMap((p) => {
                const entityId = resolution[p.mention];
                return entityId ? [{ entityId, role: p.role }] : [];
              }),
              seenCandidateIds: decision.candidateIds,
              seenAt: placement.seenAt,
              attachTo: decision.action === "attach" ? decision.event_id : null,
              publishedAt: (doc?.publishedAt ?? new Date()).toISOString(),
              impact: decision.impact,
              confidence: decision.confidence,
            });
            return { eventId: result.eventId };
          })
        );
        placements.push({
          ...decision,
          eventId: created.eventId,
          // Placement's links hold only on the event it chose.
          linked:
            decision.action === "attach" &&
            created.eventId === decision.event_id,
        });
      }
    }

    await step.do("handoff", async () => {
      const { db } = createServices(this.env);
      for (const placed of placements) {
        const occurrence = extraction.occurrences.find(
          (o) => o.key === placed.key
        );
        // oxlint-disable-next-line no-await-in-loop -- few rows per document
        await db
          .insert(eventDocument)
          .values({
            eventId: placed.eventId,
            documentId,
            occurrenceKey: placed.key,
            matchConfidence: placed.confidence,
          })
          .onConflictDoNothing();
        for (const participant of occurrence?.participants ?? []) {
          const entityId = resolution[participant.mention];
          if (entityId) {
            // oxlint-disable-next-line no-await-in-loop -- few rows per document
            await db
              .insert(eventEntity)
              .values({
                eventId: placed.eventId,
                entityId,
                role: participant.role,
              })
              .onConflictDoNothing();
          }
        }
        if (placed.action === "attach" && placed.confidence === "low") {
          // oxlint-disable-next-line no-await-in-loop -- rare path
          await addMarker(db, {
            kind: "ambiguous_event_match",
            targetType: "event",
            targetId: placed.eventId,
            message: `A report was attached with low confidence: ${placed.reason}`,
            detail: {
              documentId,
              alternativeEventId: placed.alternative_event_id,
            },
          });
        }
      }
      await Promise.all(
        placements.map((placed) =>
          this.env.INTEGRATOR.getByName(placed.eventId, EUROPE).enqueue({
            eventId: placed.eventId,
            documentId,
            occurrenceKey: placed.key,
            impact: placed.impact,
            lowConfidence:
              placed.action === "attach" && placed.confidence === "low",
            background:
              extraction.occurrences.find((o) => o.key === placed.key)
                ?.background === true,
            links: placed.linked
              ? placed.claims.map((c) => ({
                  key: c.key,
                  sameAs: c.same_as,
                  relation: c.relation
                    ? { kind: c.relation.kind, claimId: c.relation.claim_id }
                    : null,
                }))
              : null,
            seenAt: placement.seenAt,
            material: placed.linked && placed.material,
            headline: placed.linked ? placed.headline : null,
          })
        )
      );
    });

    return { status: "integrating", events: placements.length };
  }
}
