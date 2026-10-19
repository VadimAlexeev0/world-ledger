import { createDb } from "@world-ledger/db";
import { evalRun, evalStages } from "@world-ledger/db/schema/eval";
import type { EvalStage } from "@world-ledger/db/schema/eval";
import { document, source } from "@world-ledger/db/schema/ingest";
import { eventDocument } from "@world-ledger/db/schema/ledger";
import { isLiveProcessing, setLiveProcessing } from "@world-ledger/db/settings";
import { newId } from "@world-ledger/ledger/ids";
import { PLAN_VERSION } from "@world-ledger/ledger/plan";
import { TRUST_RULES_VERSION } from "@world-ledger/ledger/trust";
import { llmConfigSnapshot } from "@world-ledger/llm/versions";
import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  notExists,
  notInArray,
  sql,
} from "drizzle-orm";

import { applyCorrection } from "./corrections";
import { proposeBundles } from "./evals/run";
import { captureDocument, markScrapeFailed } from "./ingest/capture";
import { discoverSource, pruneIngestRuns } from "./ingest/discover";
import { MAX_FETCH_ATTEMPTS } from "./ingest/fetch-queue";
import type { FetchMessage } from "./ingest/fetch-queue";
import { pruneSketches } from "./ingest/near-duplicate";
import { createRenderPage } from "./ingest/render-page";
import { listingPages, sources } from "./ingest/sources";
import type { SourceDefinition } from "./ingest/sources";
import { findStrandedDocuments, settleStuckDocuments } from "./ingest/sweep";
import { addMarker } from "./markers";
import { EUROPE } from "./placement";
import {
  backlogCounts,
  handOffBacklog,
  releaseStaleQueued,
  startBacklog,
} from "./process/backlog";
import { errorMessage, isFinalLlmError, isRefusal } from "./refusal";
import { autoProcessing, createServices, hasLlm } from "./services";
import { assessClaims } from "./tasks/assess";
import {
  OPTIONAL_BUDGET_SHARE,
  dailyBudget,
  isOverBudget,
  spentToday,
} from "./tasks/budget";
import { runDedupe } from "./tasks/dedupe";
import { sendMarkerDigest } from "./tasks/digest";
import { taskTarget } from "./tasks/messages";
import type { TaskMessage } from "./tasks/messages";
import { assessThesis, matchThesis } from "./tasks/thesis";
import { upsertVectors } from "./vectors";

export { EvalRun } from "./evals/run";
export { TrialRun } from "./evals/trial";
export { CreationGate } from "./ledger/gate";
export { EntityRegistry } from "./ledger/registry";
export { EventIntegrator } from "./ledger/integrator";
export { FeedHub } from "./ledger/feed-hub";
export { ProcessBacklog } from "./process/backlog";
export { ProcessDocument } from "./process/workflow";

const SEND_BATCH_LIMIT = 100;
const DIGEST_CRON = "0 7 * * *";
const DEDUPE_CRON = "45 * * * *";
const MINUTE_MS = 60_000;
const UNSTARTED_AFTER_MS = 10 * MINUTE_MS;
const START_LIMIT = 200;
const CATCH_UP_MS = 24 * 60 * MINUTE_MS;
const BUDGET_RETRY_SECONDS = 3600;
const TASK_RETRY_SECONDS = 60;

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
  const services = createServices(env);
  if (!(await autoProcessing(services)) || (await isOverBudget(services))) {
    return;
  }
  const rows = await services.db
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

const PROCESS_LIMIT = 100;

// Admin-chosen documents go through the live pipeline whatever the switch says: that is how a
// stage with automatic processing off is tested against the real model. The budget still holds.
const processChosen = async (env: Env, ids: unknown[]) => {
  if (!hasLlm(env)) {
    return { started: 0, reason: "No model key is configured" };
  }
  if (await isOverBudget(createServices(env))) {
    return { started: 0, reason: "The daily budget is spent" };
  }
  const documentIds = ids
    .filter((id): id is string => typeof id === "string")
    .slice(0, PROCESS_LIMIT);
  if (documentIds.length === 0) {
    return { started: 0, reason: null };
  }
  // Claiming the rows first makes a double click start each document once. The instance ID
  // is fresh because a run the switch turned back already holds the plain document ID.
  const rows = await createDb(env)
    .update(document)
    .set({ status: "processing" })
    .where(
      and(inArray(document.id, documentIds), eq(document.status, "fetched"))
    )
    .returning({ id: document.id });
  await Promise.all(
    rows.map((row) =>
      env.PROCESS_DOCUMENT.create({
        id: `${row.id}-${Date.now()}`,
        params: { documentId: row.id, chosen: true },
      })
    )
  );
  return { started: rows.length, reason: null };
};

// A listing built in the browser costs a render each read, so the cron reads it twice an hour
// rather than every five minutes; a manual run reads every source.
const INGEST_MINUTES = 5;
const RENDERED_LISTING_MINUTES = 30;

const isDue = (definition: SourceDefinition, scheduledTime?: number) =>
  scheduledTime === undefined ||
  listingPages[definition.id]?.render !== true ||
  new Date(scheduledTime).getUTCMinutes() % RENDERED_LISTING_MINUTES <
    INGEST_MINUTES;

const runIngest = async (env: Env, scheduledTime?: number) => {
  await syncSources(env);
  const db = createDb(env);
  const renderPage = createRenderPage(env.BROWSER);
  const pausedRows = await db
    .select({ id: source.id })
    .from(source)
    .where(eq(source.paused, true));
  const paused = new Set(pausedRows.map((row) => row.id));
  const due = sources.filter(
    (definition) =>
      definition.active !== false &&
      !paused.has(definition.id) &&
      isDue(definition, scheduledTime)
  );
  const [discovered, stranded] = await Promise.all([
    Promise.all(
      due.map((definition) => discoverSource(db, renderPage, definition))
    ),
    findStrandedDocuments(db),
    pruneSketches(db),
    pruneIngestRuns(db),
  ]);
  await enqueueFetch(env, [...discovered.flat(), ...stranded]);
  await startUnprocessed(env);
  await handOffBacklog(env);
  await releaseStaleQueued(db);
  const timedOut = await settleStuckDocuments(db, {
    canProcess: await autoProcessing(createServices(env)),
  });
  for (const documentId of timedOut) {
    // oxlint-disable-next-line no-await-in-loop -- rare repair path
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "document",
      targetId: documentId,
      message: "Processing did not finish within 12 hours",
    });
  }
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
    const services = createServices(env);
    if (
      result === "fetched" &&
      (await autoProcessing(services)) &&
      !(await isOverBudget(services))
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

const runTask = (
  services: ReturnType<typeof createServices>,
  task: TaskMessage
) => {
  if (task.kind === "assess_claims") {
    return assessClaims(services, task.eventId, task.claimIds);
  }
  if (task.kind === "match_thesis") {
    return matchThesis(services, task.claimId);
  }
  if (task.kind === "index_vectors") {
    const { env } = services;
    return upsertVectors(
      env.AI,
      task.index === "event" ? env.EVENT_INDEX : env.CLAIM_INDEX,
      task.records
    );
  }
  return assessThesis(services, task.thesisId);
};

const handleTask = async (env: Env, message: Message<TaskMessage>) => {
  const services = createServices(env);
  const task = message.body;
  if (
    OPTIONAL_TASKS.has(task.kind) &&
    (await isOverBudget(services, OPTIONAL_BUDGET_SHARE))
  ) {
    // A budget pause is not a failure: requeue without spending a retry attempt.
    await env.TASK_QUEUE.send(task, { delaySeconds: BUDGET_RETRY_SECONDS });
    message.ack();
    return;
  }
  try {
    await runTask(services, task);
    message.ack();
  } catch (error) {
    console.error("task failed", task, error);
    if (isFinalLlmError(error)) {
      // A resend would fail the same way and pay again; record it once instead of retrying.
      await addMarker(services.db, {
        kind: isRefusal(error) ? "refusal" : "stage_failure",
        ...taskTarget(task),
        message: isRefusal(error)
          ? `Task ${task.kind} was declined by the model`
          : `Task ${task.kind} failed: ${errorMessage(error).slice(0, 200)}`,
      });
      message.ack();
      return;
    }
    message.retry({ delaySeconds: TASK_RETRY_SECONDS * message.attempts });
  }
};

// Dead-lettered work is never dropped silently: it becomes an uncertainty marker.
const handleDeadLetter = async (
  env: Env,
  message: Message<FetchMessage | TaskMessage>
) => {
  const { db } = createServices(env);
  const { body } = message;
  await addMarker(db, {
    kind: "stage_failure",
    ...("kind" in body
      ? taskTarget(body)
      : { targetType: "document" as const, targetId: body.documentId }),
    message:
      "kind" in body
        ? `Task ${body.kind} was dead-lettered after repeated failures`
        : "Fetch was dead-lettered after repeated failures",
  });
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
    return env.FEED_HUB.getByName("global", EUROPE).fetch(request);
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
    // Only documents that never reached the ledger: rerunning a placed one would duplicate its claims.
    const reset = await db
      .update(document)
      .set({ status: "fetched", failureReason: null })
      .where(
        and(
          eq(document.id, body.documentId),
          inArray(document.status, ["failed", "skipped"]),
          // A link recorded on a listing's first read was never captured.
          isNotNull(document.bodyKey),
          notExists(
            db
              .select({ id: eventDocument.eventId })
              .from(eventDocument)
              .where(eq(eventDocument.documentId, document.id))
          )
        )
      )
      .returning({ id: document.id });
    if (reset.length === 0) {
      return json({ error: "Document is not reprocessable" }, 409);
    }
    await env.PROCESS_DOCUMENT.create({
      id: `${body.documentId}-${Date.now()}`,
      params: { documentId: body.documentId, chosen: true },
    });
    return json({ ok: true });
  }
  if (pathname === "/internal/status") {
    const services = createServices(env);
    const [live, backlog, spent] = await Promise.all([
      isLiveProcessing(services.db),
      backlogCounts(services.db),
      spentToday(services),
    ]);
    return json({
      live,
      key: hasLlm(env),
      backlog,
      budget: { limit: dailyBudget(services), spent },
    });
  }
  if (pathname === "/internal/live" && typeof body.on === "boolean") {
    await setLiveProcessing(createDb(env), body.on);
    return json({ live: body.on });
  }
  if (pathname === "/internal/backlog") {
    return json(await startBacklog(env));
  }
  if (pathname === "/internal/process" && Array.isArray(body.documentIds)) {
    return json(await processChosen(env, body.documentIds));
  }
  if (pathname === "/internal/dedupe") {
    return json(await runDedupe(createServices(env)));
  }
  if (pathname === "/internal/corrections") {
    return json(await applyCorrection(env, body));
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
    await db.insert(evalRun).values({
      id,
      stage: body.stage as EvalStage,
      config: {
        ...llmConfigSnapshot(),
        plan: PLAN_VERSION,
        rules: TRUST_RULES_VERSION,
      },
    });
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
    // Pairs arise only from processing, so a quiet ledger makes no calls.
    if (controller.cron === DEDUPE_CRON) {
      if (hasLlm(env)) {
        await runDedupe(createServices(env));
      }
      return;
    }
    await runIngest(env, controller.scheduledTime);
  },

  async queue(batch, env) {
    const deadLetter = batch.queue.includes("dlq");
    // Identical messages in one batch (e.g. a thesis reassessment queued per new link) run once.
    const seen = new Set<string>();
    const unique = batch.messages.filter((message) => {
      const key = JSON.stringify(message.body);
      if (seen.has(key)) {
        message.ack();
        return false;
      }
      seen.add(key);
      return true;
    });
    await Promise.all(
      unique.map((message) => {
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
