import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import { extraction } from "@world-ledger/db/schema/ledger";
import {
  extractionSchema,
  verifyExtraction,
} from "@world-ledger/ledger/extraction";
import { createSpanVerifier } from "@world-ledger/ledger/spans";
import { triageSchema } from "@world-ledger/ledger/stages";
import type {
  BatchItem,
  BatchOutcome,
  SubmittedBatch,
} from "@world-ledger/llm/client";
import { EXTRACT_PROMPT_VERSION } from "@world-ledger/llm/prompts/extract";
import { TRIAGE_PROMPT_VERSION } from "@world-ledger/llm/prompts/triage";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowSleepDuration,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import {
  and,
  asc,
  count,
  eq,
  exists,
  isNotNull,
  lt,
  not,
  sql,
} from "drizzle-orm";
import type { Column } from "drizzle-orm";

import { enterLedger } from "../ledger-env";
import { createServices, hasLlm } from "../services";
import type { Services } from "../services";
import { isOverBudget } from "../tasks/budget";
import { failDocument, loadBody, loadDocument } from "./document";
import { extractionRequest, storeExtraction } from "./extract";
import { isAdmitted, recordTriage, triageRequest } from "./triage";

// The backlog (§6.9): documents captured while live processing was off go through triage and
// extraction as Message Batches, at half the price, before the owner turns live processing on.
// A run takes a chunk; the cron then hands each extracted document to ProcessDocument, which
// places and integrates it live.

export interface ProcessBacklogParams {
  documentIds: string[];
  ledger?: string;
}

// Each run reads every body twice, so a chunk keeps a run well inside its subrequest allowance.
export const BACKLOG_CHUNK = 100;
// Extracted documents go on to placement a few at a time, oldest first, so the ledger is built in
// the order things happened and the creation gate keeps up.
const HANDOFF_LIMIT = 25;
const DAY_MS = 86_400_000;
// Beyond the longest a run can take (two budget waits and two batch windows).
const STALE_QUEUED_MS = 7 * DAY_MS;
// What live processing would expire at once (§6.8).
const EXPIRES_AFTER_MS = DAY_MS;

const STEP: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};

// Most batches end within the hour and every batch within a day; polling slows as one runs on.
const POLL_DELAYS: WorkflowSleepDuration[] = [
  "1 minute",
  "2 minutes",
  "5 minutes",
  "10 minutes",
];
const POLL_EVERY: WorkflowSleepDuration = "15 minutes";
const MAX_POLLS = 110;
const BUDGET_WAIT: WorkflowSleepDuration = "1 hour";
const MAX_BUDGET_WAITS = 24;

/** `column in (ids)` with one bound parameter, since D1 binds at most 100 per statement. */
export const inIds = (column: Column, ids: string[]) =>
  sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;

const hasExtraction = (db: Database) =>
  exists(
    db
      .select({ id: extraction.documentId })
      .from(extraction)
      .where(eq(extraction.documentId, document.id))
  );

const backlogOrder = sql`coalesce(${document.publishedAt}, ${document.discoveredAt})`;

/** Claims every captured document and starts a run per chunk; a second click finds none left. */
export const startBacklog = async (env: Env) => {
  if (!hasLlm(env)) {
    return { started: 0, runs: 0, reason: "No model key is configured" };
  }
  const { db } = createServices(env);
  const rows = await db
    .update(document)
    .set({ status: "queued" })
    .where(and(eq(document.status, "fetched"), isNotNull(document.bodyKey)))
    .returning({ id: document.id, order: backlogOrder });
  const ids = rows
    .toSorted((a, b) => Number(a.order) - Number(b.order))
    .map((row) => row.id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BACKLOG_CHUNK) {
    chunks.push(ids.slice(i, i + BACKLOG_CHUNK));
  }
  // An extraction left from an earlier attempt would read as this run's and be handed off early.
  for (const documentIds of chunks) {
    // oxlint-disable-next-line no-await-in-loop -- one statement per chunk keeps each small
    await db
      .delete(extraction)
      .where(inIds(extraction.documentId, documentIds));
  }
  const stamp = Date.now();
  const started = await Promise.allSettled(
    chunks.map((documentIds, i) =>
      env.PROCESS_BACKLOG.create({
        id: `backlog-${stamp}-${i}`,
        params: { documentIds },
      })
    )
  );
  // A chunk whose run did not start waits as captured again.
  const unstarted = chunks.filter((_, i) => started[i]?.status === "rejected");
  for (const documentIds of unstarted) {
    // oxlint-disable-next-line no-await-in-loop -- rare repair path
    await db
      .update(document)
      .set({ status: "fetched" })
      .where(
        and(inIds(document.id, documentIds), eq(document.status, "queued"))
      );
  }
  return {
    started: ids.length - unstarted.flat().length,
    runs: chunks.length - unstarted.length,
    reason:
      unstarted.length > 0 ? `${unstarted.length} runs did not start` : null,
  };
};

/** Every cron run: the oldest extracted documents go on to placement, while the budget allows. */
export const handOffBacklog = async (env: Env) => {
  const services = createServices(env);
  if (!hasLlm(env) || (await isOverBudget(services))) {
    return;
  }
  const { db } = services;
  const ready = await db
    .select({ id: document.id })
    .from(document)
    .where(and(eq(document.status, "queued"), hasExtraction(db)))
    .orderBy(asc(backlogOrder))
    .limit(HANDOFF_LIMIT);
  if (ready.length === 0) {
    return;
  }
  const claimed = await db
    .update(document)
    .set({ status: "processing" })
    .where(
      and(
        inIds(
          document.id,
          ready.map((row) => row.id)
        ),
        eq(document.status, "queued")
      )
    )
    .returning({ id: document.id });
  const stamp = Date.now();
  const started = await Promise.allSettled(
    claimed.map((row) =>
      env.PROCESS_DOCUMENT.create({
        id: `${row.id}-backlog-${stamp}`,
        params: { documentId: row.id, chosen: true, extracted: true },
      })
    )
  );
  const unstarted = claimed.filter((_, i) => started[i]?.status === "rejected");
  if (unstarted.length > 0) {
    await db
      .update(document)
      .set({ status: "queued" })
      .where(
        inIds(
          document.id,
          unstarted.map((row) => row.id)
        )
      );
  }
};

/** A run that was stopped leaves its documents claimed; they wait as captured again (§6.8). */
export const releaseStaleQueued = async (db: Database) => {
  await db
    .update(document)
    .set({ status: "fetched" })
    .where(
      and(
        eq(document.status, "queued"),
        lt(document.updatedAt, new Date(Date.now() - STALE_QUEUED_MS))
      )
    );
};

export const backlogCounts = async (db: Database) => {
  const [row] = await db
    .select({
      waiting: count(sql`case when ${document.status} = 'fetched' then 1 end`),
      expiring: count(
        sql`case when ${document.status} = 'fetched' and ${document.discoveredAt} < ${Date.now() - EXPIRES_AFTER_MS} then 1 end`
      ),
      batching: count(
        sql`case when ${document.status} = 'queued' and not ${hasExtraction(db)} then 1 end`
      ),
      ready: count(
        sql`case when ${document.status} = 'queued' and ${hasExtraction(db)} then 1 end`
      ),
    })
    .from(document)
    .where(isNotNull(document.bodyKey));
  return {
    waiting: row?.waiting ?? 0,
    expiring: row?.expiring ?? 0,
    batching: row?.batching ?? 0,
    ready: row?.ready ?? 0,
  };
};

// Documents whose batch failed in a way a live attempt can still mend.
const sendLive = async (env: Env, db: Database, ids: string[]) => {
  if (ids.length === 0) {
    return;
  }
  const rows = await db
    .update(document)
    .set({ status: "processing" })
    .where(and(inIds(document.id, ids), eq(document.status, "queued")))
    .returning({ id: document.id });
  await Promise.all(
    rows.map((row) =>
      env.PROCESS_DOCUMENT.create({
        id: `${row.id}-live-${Date.now()}`,
        params: { documentId: row.id, chosen: true },
      })
    )
  );
};

const settle = async <T>(
  services: Services,
  outcomes: Map<string, BatchOutcome<T>>,
  rejected: string[],
  onResult: (id: string, data: T) => Promise<void>
): Promise<string[]> => {
  const live: string[] = [];
  for (const [id, outcome] of outcomes) {
    if (outcome.ok) {
      // oxlint-disable-next-line no-await-in-loop -- one chunk's writes, in order
      await onResult(id, outcome.data);
    } else if (outcome.final) {
      // oxlint-disable-next-line no-await-in-loop -- rare path
      await failDocument(services, id, outcome.error);
    } else {
      live.push(id);
    }
  }
  for (const id of rejected) {
    // oxlint-disable-next-line no-await-in-loop -- rare path
    await failDocument(services, id, "Prompt is too long");
  }
  return live;
};

export class ProcessBacklog extends WorkflowEntrypoint<
  Env,
  ProcessBacklogParams
> {
  async run(
    event: Readonly<WorkflowEvent<ProcessBacklogParams>>,
    step: WorkflowStep
  ) {
    const env = await enterLedger(this.env, event.payload.ledger);
    if (!env) {
      return { retired: true };
    }
    this.env = env;
    // startBacklog claimed the chunk; a document taken back since is left alone.
    const claimed = await step.do("claim", STEP, async () => {
      const { db } = createServices(this.env);
      const rows = await db
        .select({ id: document.id })
        .from(document)
        .where(
          and(
            inIds(document.id, event.payload.documentIds),
            eq(document.status, "queued")
          )
        );
      return rows.map((row) => row.id);
    });
    if (claimed.length === 0) {
      return { claimed: 0 };
    }
    try {
      const admitted = await this.triage(step, claimed);
      const extracted = await this.extract(step, admitted);
      return { claimed: claimed.length, admitted: admitted.length, extracted };
    } catch (error) {
      // What the run could not finish waits for live processing or the next backlog run.
      await step.do("release", STEP, async () => {
        const { db } = createServices(this.env);
        await db
          .update(document)
          .set({ status: "fetched" })
          .where(
            and(
              inIds(document.id, claimed),
              eq(document.status, "queued"),
              not(hasExtraction(db))
            )
          );
      });
      throw error;
    }
  }

  private async triage(step: WorkflowStep, ids: string[]) {
    await this.awaitBudget(step, "triage");
    const submitted = await step.do("triage-submit", STEP, async () => {
      const services = createServices(this.env);
      const items = await Promise.all(
        ids.map(async (id): Promise<BatchItem<typeof triageSchema> | null> => {
          const doc = await loadDocument(services, id);
          if (!doc?.bodyKey) {
            return null;
          }
          const text = await loadBody(this.env, doc.bodyKey);
          return { ...triageRequest(doc, text), customId: id };
        })
      );
      return services.llm.submitBatch(items.filter((item) => item !== null));
    });
    await this.awaitBatch(step, "triage", submitted);
    return step.do("triage-collect", STEP, async () => {
      const services = createServices(this.env);
      const outcomes = await services.llm.collectBatch(
        {
          stage: "triage",
          promptVersion: TRIAGE_PROMPT_VERSION,
          schema: triageSchema,
        },
        submitted
      );
      const admitted: string[] = [];
      const live = await settle(
        services,
        outcomes,
        submitted.rejected,
        async (id, triage) => {
          await recordTriage(services, id, triage);
          if (isAdmitted(triage)) {
            admitted.push(id);
          }
        }
      );
      await sendLive(this.env, services.db, live);
      return admitted;
    });
  }

  private async extract(step: WorkflowStep, ids: string[]) {
    if (ids.length === 0) {
      return 0;
    }
    await this.awaitBudget(step, "extract");
    const submitted = await step.do("extract-submit", STEP, async () => {
      const services = createServices(this.env);
      const items = await Promise.all(
        ids.map(
          async (id): Promise<BatchItem<typeof extractionSchema> | null> => {
            const doc = await loadDocument(services, id);
            if (!doc?.bodyKey) {
              return null;
            }
            const text = await loadBody(this.env, doc.bodyKey);
            return {
              ...(await extractionRequest(services, doc, text)),
              customId: id,
            };
          }
        )
      );
      return services.llm.submitBatch(items.filter((item) => item !== null));
    });
    await this.awaitBatch(step, "extract", submitted);
    return step.do("extract-collect", STEP, async () => {
      const services = createServices(this.env);
      const outcomes = await services.llm.collectBatch(
        {
          stage: "extract",
          promptVersion: EXTRACT_PROMPT_VERSION,
          schema: extractionSchema,
        },
        submitted
      );
      let stored = 0;
      const live = await settle(
        services,
        outcomes,
        submitted.rejected,
        async (id, raw) => {
          const doc = await loadDocument(services, id);
          if (!doc?.bodyKey) {
            return;
          }
          const text = await loadBody(this.env, doc.bodyKey);
          await storeExtraction(
            services,
            id,
            verifyExtraction(raw, createSpanVerifier(text))
          );
          stored += 1;
        }
      );
      await sendLive(this.env, services.db, live);
      return stored;
    });
  }

  private async awaitBatch(
    step: WorkflowStep,
    name: string,
    submitted: SubmittedBatch
  ) {
    for (let i = 0; i < MAX_POLLS; i += 1) {
      // oxlint-disable-next-line no-await-in-loop -- polling waits on the batch by design
      await step.sleep(`${name}-wait-${i}`, POLL_DELAYS[i] ?? POLL_EVERY);
      // oxlint-disable-next-line no-await-in-loop -- polling waits on the batch by design
      const ended = await step.do(`${name}-poll-${i}`, STEP, () =>
        createServices(this.env).llm.batchEnded(submitted.batchId)
      );
      if (ended) {
        return;
      }
    }
    throw new Error(`The ${name} batch ${submitted.batchId} did not end`);
  }

  // A backlog spends from the same daily budget as everything else.
  private async awaitBudget(step: WorkflowStep, name: string) {
    for (let i = 0; i < MAX_BUDGET_WAITS; i += 1) {
      // oxlint-disable-next-line no-await-in-loop -- waits for spend to fall back under the budget
      const over = await step.do(`${name}-budget-${i}`, STEP, () =>
        isOverBudget(createServices(this.env))
      );
      if (!over) {
        return;
      }
      // oxlint-disable-next-line no-await-in-loop -- waits for spend to fall back under the budget
      await step.sleep(`${name}-budget-wait-${i}`, BUDGET_WAIT);
    }
    throw new Error("The daily budget stayed spent for a day");
  }
}
