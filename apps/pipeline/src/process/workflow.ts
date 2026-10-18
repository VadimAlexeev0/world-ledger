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

import { addMarker } from "../markers";
import { errorMessage, isFinalLlmError } from "../refusal";
import { autoProcessing, createServices } from "../services";
import { loadBody, loadDocument } from "./document";
import { extractDocument } from "./extract";
import { matchOccurrences, participantEntityIds } from "./match";
import type { OccurrenceDecision } from "./match";
import { resolveMentions } from "./resolve";
import { triageDocument } from "./triage";

export interface ProcessDocumentParams {
  documentId: string;
  // Started by an admin: runs while automatic processing is off.
  chosen?: boolean;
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

/** One durable run per document (D24): triage, extract, resolve, match, hand off. */
export class ProcessDocument extends WorkflowEntrypoint<
  Env,
  ProcessDocumentParams
> {
  async run(
    event: Readonly<WorkflowEvent<ProcessDocumentParams>>,
    step: WorkflowStep
  ) {
    const { documentId, chosen = false } = event.payload;
    try {
      return await this.process(documentId, chosen, step);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await step.do("fail", async () => {
        const { db } = createServices(this.env);
        await db
          .update(document)
          .set({ status: "failed", failureReason: message.slice(0, 500) })
          .where(eq(document.id, documentId));
        await addMarker(db, {
          kind: message.includes("declined") ? "refusal" : "stage_failure",
          targetType: "document",
          targetId: documentId,
          message: `Processing failed: ${message.slice(0, 200)}`,
        });
      });
      return { status: "failed" };
    }
  }

  private async process(
    documentId: string,
    chosen: boolean,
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
        if (!(chosen || autoProcessing(this.env))) {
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
        const text = await loadBody(this.env, doc.bodyKey);
        const result = await triageDocument(services, doc, text);
        return { newsworthy: result.newsworthy, impact: result.impact };
      })
    );
    if (!triage?.newsworthy) {
      return { status: "skipped" };
    }

    const extraction: VerifiedExtraction = await step.do(
      "extract",
      LLM_STEP,
      () =>
        guard(async () => {
          const services = createServices(this.env);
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

    const decisions: OccurrenceDecision[] = await step.do(
      "match",
      LLM_STEP,
      () =>
        guard(async () => {
          const services = createServices(this.env);
          const doc = await loadDocument(services, documentId);
          if (!doc) {
            throw new NonRetryableError("Document disappeared");
          }
          return matchOccurrences(services, doc, extraction, resolution);
        })
    );

    const placements: (OccurrenceDecision & { eventId: string })[] = [];
    for (const decision of decisions) {
      // A low-confidence attach may have lost a race with an event created moments ago, so it
      // goes through the gate as creations do.
      const settled =
        decision.action === "attach" && decision.confidence !== "low";
      if (settled && decision.eventId) {
        placements.push({ ...decision, eventId: decision.eventId });
      } else {
        // oxlint-disable-next-line no-await-in-loop -- each creation goes through the global gate in order
        const created = await step.do(
          `gate-${decision.occurrence}`,
          LLM_STEP,
          () =>
            guard(async () => {
              const services = createServices(this.env);
              const doc = await loadDocument(services, documentId);
              const occurrence = extraction.occurrences.find(
                (o) => o.key === decision.occurrence
              );
              const result = await this.env.CREATION_GATE.getByName(
                "global"
              ).createEvent({
                documentId,
                extraction,
                occurrenceKey: decision.occurrence,
                entityIds: participantEntityIds(
                  extraction,
                  decision.occurrence,
                  resolution
                ),
                roles: (occurrence?.participants ?? []).flatMap((p) => {
                  const entityId = resolution[p.mention];
                  return entityId ? [{ entityId, role: p.role }] : [];
                }),
                seenCandidateIds: decision.candidateIds,
                attachTo:
                  decision.action === "attach" ? decision.eventId : null,
                publishedAt: (doc?.publishedAt ?? new Date()).toISOString(),
                impact: triage.impact,
                confidence: decision.confidence,
              });
              return { eventId: result.eventId };
            })
        );
        placements.push({ ...decision, eventId: created.eventId });
      }
    }

    await step.do("handoff", async () => {
      const { db } = createServices(this.env);
      for (const placement of placements) {
        const occurrence = extraction.occurrences.find(
          (o) => o.key === placement.occurrence
        );
        // oxlint-disable-next-line no-await-in-loop -- few rows per document
        await db
          .insert(eventDocument)
          .values({
            eventId: placement.eventId,
            documentId,
            occurrenceKey: placement.occurrence,
            matchConfidence: placement.confidence,
          })
          .onConflictDoNothing();
        for (const participant of occurrence?.participants ?? []) {
          const entityId = resolution[participant.mention];
          if (entityId) {
            // oxlint-disable-next-line no-await-in-loop -- few rows per document
            await db
              .insert(eventEntity)
              .values({
                eventId: placement.eventId,
                entityId,
                role: participant.role,
              })
              .onConflictDoNothing();
          }
        }
        if (placement.action === "attach" && placement.confidence === "low") {
          // oxlint-disable-next-line no-await-in-loop -- rare path
          await addMarker(db, {
            kind: "ambiguous_event_match",
            targetType: "event",
            targetId: placement.eventId,
            message: `A report was attached with low confidence: ${placement.reason}`,
            detail: {
              documentId,
              alternativeEventId: placement.alternativeEventId,
            },
          });
        }
      }
      await Promise.all(
        placements.map((placement) =>
          this.env.INTEGRATOR.getByName(placement.eventId).enqueue({
            eventId: placement.eventId,
            documentId,
            occurrenceKey: placement.occurrence,
            impact: triage.impact,
            lowConfidence:
              placement.action === "attach" && placement.confidence === "low",
            background:
              extraction.occurrences.find(
                (o) => o.key === placement.occurrence
              )?.background === true,
          })
        )
      );
    });

    return { status: "integrating", events: placements.length };
  }
}
