import { createDb } from "@world-ledger/db";
import { evalRun, evalStages } from "@world-ledger/db/schema/eval";
import type { EvalStage } from "@world-ledger/db/schema/eval";
import { document, source } from "@world-ledger/db/schema/ingest";
import { newId } from "@world-ledger/ledger/ids";
import { and, eq, gte, lt, notInArray, sql } from "drizzle-orm";

import { applyCorrection, correctionRequestSchema } from "./corrections";
import { proposeBundles } from "./evals/run";
import { captureDocument, markScrapeFailed } from "./ingest/capture";
import { discoverSource } from "./ingest/discover";
import { MAX_FETCH_ATTEMPTS } from "./ingest/fetch-queue";
import type { FetchMessage } from "./ingest/fetch-queue";
import { createRenderPage } from "./ingest/render-page";
import { sources } from "./ingest/sources";
import { findStrandedDocuments } from "./ingest/sweep";
import { addMarker } from "./markers";
import { createServices, hasLlm } from "./services";
import { assessClaim } from "./tasks/assess";
import { OPTIONAL_BUDGET_SHARE, isOverBudget } from "./tasks/budget";
import { sendMarkerDigest } from "./tasks/digest";
import type { TaskMessage } from "./tasks/messages";
import { assessThesis, matchThesis } from "./tasks/thesis";

export { EvalRun } from "./evals/run";
export { CreationGate } from "./ledger/gate";
export { EventIntegrator } from "./ledger/integrator";
export { FeedHub } from "./ledger/feed-hub";
export { ProcessDocument } from "./process/workflow";

const SEND_BATCH_LIMIT = 100;
const DIGEST_CRON = "0 7 * * *";
const MINUTE_MS = 60_000;
const UNSTARTED_AFTER_MS = 10 * MINUTE_MS;
const START_LIMIT = 200;
const CATCH_UP_MS = 24 * 60 * MINUTE_MS;
const BUDGET_RETRY_SECONDS = 3600;

const syncSources = async (env: Env) => {
  const db = createDb(env);
  for (const definition of sources) {
    // oxlint-disable-next-line no-await-in-loop -- upsert sources one at a time; D1 serialises writes anyway
    await db
      .insert(source)
      .values(definition)
      .onConflictDoUpdate({
        target: source.id,
        set: {
          name: sql`excluded.name`,
          homepage: sql`excluded.homepage`,
          kind: sql`excluded.kind`,
          originGroup: sql`excluded.origin_group`,
          bloc: sql`excluded.bloc`,
          country: sql`excluded.country`,
          language: sql`excluded.language`,
          feeds: sql`excluded.feeds`,
          fetchMode: sql`excluded.fetch_mode`,
          active: sql`excluded.active`,
        },
      });
  }
  // Sources removed from the registry stay for their documents' history but stop being shown as live.
  await db
    .update(source)
    .set({ active: false })
    .where(
      notInArray(
        source.id,
        sources.map((definition) => definition.id)
      )
    );
};

const enqueueFetch = async (env: Env, documentIds: string[]) => {
  for (let i = 0; i < documentIds.length; i += SEND_BATCH_LIMIT) {
    // oxlint-disable-next-line no-await-in-loop -- sendBatch accepts at most 100 messages
    await env.FETCH_QUEUE.sendBatch(
      documentIds
        .slice(i, i + SEND_BATCH_LIMIT)
        .map((documentId) => ({ body: { documentId } }))
    );
  }
};

// Instance ID = document ID, so starting twice is a no-op (§6.2).
const startProcessing = async (env: Env, documentId: string) => {
  try {
    await env.PROCESS_DOCUMENT.create({
      id: documentId,
      params: { documentId },
    });
  } catch (error) {
    if (!String(error).toLowerCase().includes("already")) {
      throw error;
    }
  }
};

// Fetched documents whose workflow never started, e.g. while no model key was configured.
// Only recent news is worth catching up on; an older backlog would only spend budget.
const startUnprocessed = async (env: Env) => {
  if (!hasLlm(env) || (await isOverBudget(createServices(env)))) {
    return;
  }
  const db = createDb(env);
  const rows = await db
    .select({ id: document.id })
    .from(document)
    .where(
      and(
        eq(document.status, "fetched"),
        lt(document.updatedAt, new Date(Date.now() - UNSTARTED_AFTER_MS)),
        gte(document.discoveredAt, new Date(Date.now() - CATCH_UP_MS))
      )
    )
    .limit(START_LIMIT);
  await Promise.all(rows.map((row) => startProcessing(env, row.id)));
};

const runIngest = async (env: Env) => {
  await syncSources(env);
  const db = createDb(env);
  const active = sources.filter((definition) => definition.active !== false);
  const [discovered, stranded] = await Promise.all([
    Promise.all(active.map((definition) => discoverSource(db, definition))),
    findStrandedDocuments(db),
  ]);
  await enqueueFetch(env, [...discovered.flat(), ...stranded]);
  await startUnprocessed(env);
};

const handleFetch = async (env: Env, message: Message<FetchMessage>) => {
  const deps = {
    db: createDb(env),
    bodies: env.DOCUMENTS,
    renderPage: createRenderPage(env.BROWSER),
  };
  const { documentId } = message.body;
  try {
    const result = await captureDocument(deps, documentId);
    // Over budget, the sweep starts it once spend allows.
    if (
      result === "fetched" &&
      hasLlm(env) &&
      !(await isOverBudget(createServices(env)))
    ) {
      await startProcessing(env, documentId);
    }
    message.ack();
  } catch (error) {
    if (message.attempts >= MAX_FETCH_ATTEMPTS) {
      await markScrapeFailed(deps.db, documentId, (error as Error).message);
      message.ack();
    } else {
      message.retry({ delaySeconds: 60 * message.attempts });
    }
  }
};

const OPTIONAL_TASKS = new Set<TaskMessage["kind"]>([
  "match_thesis",
  "assess_thesis",
]);

const handleTask = async (env: Env, message: Message<TaskMessage>) => {
  const services = createServices(env);
  const task = message.body;
  if (
    OPTIONAL_TASKS.has(task.kind) &&
    (await isOverBudget(services, OPTIONAL_BUDGET_SHARE))
  ) {
    message.retry({ delaySeconds: BUDGET_RETRY_SECONDS });
    return;
  }
  try {
    if (task.kind === "assess_claim") {
      await assessClaim(services, task.claimId);
    } else if (task.kind === "match_thesis") {
      await matchThesis(services, task.claimId);
    } else {
      await assessThesis(services, task.thesisId);
    }
    message.ack();
  } catch {
    message.retry({ delaySeconds: 60 * message.attempts });
  }
};

// Dead-lettered work is never dropped silently: it becomes an uncertainty marker.
const handleDeadLetter = async (
  env: Env,
  message: Message<FetchMessage | TaskMessage>
) => {
  const { db } = createServices(env);
  const { body } = message;
  if ("kind" in body) {
    const targetId = "thesisId" in body ? body.thesisId : body.claimId;
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "thesisId" in body ? "thesis" : "claim",
      targetId,
      message: `Task ${body.kind} was dead-lettered after repeated failures`,
    });
  } else {
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "document",
      targetId: body.documentId,
      message: "Fetch was dead-lettered after repeated failures",
    });
  }
  message.ack();
};

const json = (body: unknown, status = 200) => Response.json(body, { status });

// Internal routes: deployed stages reach this Worker only through the server's service binding.
const handleInternal = async (
  request: Request,
  env: Env
): Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (pathname === "/feed") {
    return env.FEED_HUB.getByName("global").fetch(request);
  }
  if (request.method !== "POST") {
    return json({ error: "Not found" }, 404);
  }
  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (pathname === "/internal/ingest") {
    await runIngest(env);
    return json({ ok: true });
  }
  if (
    pathname === "/internal/reprocess" &&
    typeof body.documentId === "string"
  ) {
    const db = createDb(env);
    await db
      .update(document)
      .set({ status: "fetched", failureReason: null })
      .where(eq(document.id, body.documentId));
    await env.PROCESS_DOCUMENT.create({
      id: `${body.documentId}-${Date.now()}`,
      params: { documentId: body.documentId },
    });
    return json({ ok: true });
  }
  if (pathname === "/internal/corrections") {
    return json(
      await applyCorrection(
        createServices(env),
        correctionRequestSchema.parse(body)
      )
    );
  }
  if (pathname === "/internal/evals/propose") {
    return json({ documents: await proposeBundles(createServices(env)) });
  }
  if (
    pathname === "/internal/evals/run" &&
    evalStages.includes(body.stage as EvalStage)
  ) {
    const db = createDb(env);
    const id = newId("evr");
    await db
      .insert(evalRun)
      .values({ id, stage: body.stage as EvalStage, config: {} });
    await env.EVAL_RUN.create({ id, params: { runId: id } });
    return json({ id });
  }
  return json({ error: "Not found" }, 404);
};

export default {
  async fetch(request, env) {
    try {
      return await handleInternal(request, env);
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : String(error) },
        500
      );
    }
  },

  async scheduled(controller, env) {
    if (controller.cron === DIGEST_CRON) {
      await sendMarkerDigest(createServices(env));
      return;
    }
    await runIngest(env);
  },

  async queue(batch, env) {
    const deadLetter = batch.queue.includes("dlq");
    await Promise.all(
      batch.messages.map((message) => {
        if (deadLetter) {
          return handleDeadLetter(env, message);
        }
        return "kind" in message.body
          ? handleTask(env, message as Message<TaskMessage>)
          : handleFetch(env, message as Message<FetchMessage>);
      })
    );
  },
} satisfies ExportedHandler<Env, FetchMessage | TaskMessage>;
