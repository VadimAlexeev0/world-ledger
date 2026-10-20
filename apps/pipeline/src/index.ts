import { createDb } from "@world-ledger/db";
import type { LedgerVersion } from "@world-ledger/db/ledgers";
import { ledgerVersion } from "@world-ledger/db/schema/app";
import { evalRun, evalStages } from "@world-ledger/db/schema/eval";
import type { EvalStage } from "@world-ledger/db/schema/eval";
import { document, source } from "@world-ledger/db/schema/ingest";
import { eventDocument } from "@world-ledger/db/schema/ledger";
import {
  isLiveProcessing,
  liveSince,
  setLiveProcessing,
  thesesPaused,
} from "@world-ledger/db/settings";
import { newId } from "@world-ledger/ledger/ids";
import { PLAN_VERSION } from "@world-ledger/ledger/plan";
import { TRUST_RULES_VERSION } from "@world-ledger/ledger/trust";
import { llmConfigSnapshot } from "@world-ledger/llm/versions";
import {
  and,
  desc,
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
import { gatewayLog } from "./gateway";
import { captureDocument, markScrapeFailed } from "./ingest/capture";
import { discoverSource, pruneIngestRuns } from "./ingest/discover";
import { MAX_FETCH_ATTEMPTS } from "./ingest/fetch-queue";
import type { FetchMessage } from "./ingest/fetch-queue";
import { pruneSketches } from "./ingest/near-duplicate";
import { createRenderPage } from "./ingest/render-page";
import {
  replicateDocument,
  replicateDocuments,
  replicateSources,
} from "./ingest/replicate";
import { listingPages, sources } from "./ingest/sources";
import type { SourceDefinition } from "./ingest/sources";
import {
  findStrandedDocuments,
  settleStuckCapture,
  settleStuckProcessing,
} from "./ingest/sweep";
import {
  PRIMARY_KEY,
  forgetVersions,
  isCurrentKey,
  isPrimary,
  ledgerEnv,
  versionEnvs,
} from "./ledger-env";
import { addMarker } from "./markers";
import { modelCatalog, probeModel } from "./models";
import { openRouterKey } from "./openrouter";
import { EUROPE } from "./placement";
import {
  backlogCounts,
  handOffBacklog,
  releaseStaleQueued,
  startBacklog,
} from "./process/backlog";
import { errorMessage, isFinalLlmError, isRefusal } from "./refusal";
import {
  autoProcessing,
  createServices,
  hasLlm,
  hasOpenRouter,
} from "./services";
import { assessClaims } from "./tasks/assess";
import {
  OPTIONAL_BUDGET_SHARE,
  dailyBudget,
  documentAllowance,
  isOverBudget,
  spentToday,
  startsOnCapture,
} from "./tasks/budget";
import { runDedupe } from "./tasks/dedupe";
import { sendMarkerDigest } from "./tasks/digest";
import { taskTarget } from "./tasks/messages";
import type { TaskMessage } from "./tasks/messages";
import { assessThesis, matchThesis } from "./tasks/thesis";
import { upsertVectors } from "./vectors";
import { handleVersion } from "./versions";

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

// Fetched documents not started on capture: all of them on a free model, the rest past the
// budget. Only what was captured since live processing was turned on: what came in while it was
// off waits for an admin to choose it, and an older backlog would only spend budget.
const startUnprocessed = async (env: Env) => {
  const services = createServices(env);
  const since = await liveSince(services.db);
  if (!(since && (await autoProcessing(services)))) {
    return;
  }
  const allowance = Math.min(START_LIMIT, await documentAllowance(services));
  if (allowance < 1) {
    return;
  }
  // Newest first: when the allowance is short, the latest news is the news worth having.
  const rows = await services.db
    .select({ id: document.id })
    .from(document)
    .where(
      and(
        eq(document.status, "fetched"),
        lt(document.updatedAt, new Date(Date.now() - UNSTARTED_AFTER_MS)),
        gte(
          document.discoveredAt,
          new Date(Math.max(Date.now() - CATCH_UP_MS, since.getTime()))
        )
      )
    )
    .orderBy(desc(document.discoveredAt))
    .limit(allowance);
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

// Each version catches up on what the core captured in pages, so a backfill copies in over a few runs.
const REPLICATE_PAGES = 5;
const REPLICATE_PAGE = 1000;

/**
 * A version's five-minute round: copy in what the core captured (versions past the primary keep
 * their own copy), then start, hand on and settle its own processing.
 */
const runVersion = async (env: Env, version: LedgerVersion) => {
  const services = createServices(env);
  const { db, core } = services;
  if (!isPrimary(version)) {
    await replicateSources(core, db);
    let current = version;
    for (let page = 0; page < REPLICATE_PAGES; page += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each page moves the watermark the next one reads
      const copied = await replicateDocuments(core, db, current);
      if (copied < REPLICATE_PAGE) {
        break;
      }
      // oxlint-disable-next-line no-await-in-loop -- the watermark just moved
      const [next] = await core
        .select()
        .from(ledgerVersion)
        .where(eq(ledgerVersion.slot, version.slot));
      if (!next) {
        break;
      }
      current = next;
    }
  }
  await startUnprocessed(env);
  await handOffBacklog(env);
  await releaseStaleQueued(db);
  const timedOut = await settleStuckProcessing(db, {
    canProcess: await autoProcessing(services),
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

// One version's failure leaves the others' rounds standing.
const forEachVersion = async (
  env: Env,
  run: (env: Env, version: LedgerVersion) => Promise<unknown>
) => {
  const versions = await versionEnvs(env);
  const results = await Promise.allSettled(
    versions.map(({ env: versionEnv, version }) => run(versionEnv, version))
  );
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error(
        "version round failed",
        versions[i]?.version.slot,
        result.reason
      );
    }
  }
};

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
  await settleStuckCapture(db);
  await forEachVersion(env, runVersion);
};

// A captured document reaches every version at once, and each live one on a paid model starts on
// it; on a free model, or past the spend budget, the version's sweep starts it when allowed.
const startCaptured = async (env: Env, documentId: string) => {
  const versions = await versionEnvs(env);
  await replicateDocument(
    createDb(env),
    versions.filter(({ version }) => !isPrimary(version)),
    documentId
  );
  await Promise.all(
    versions.map(async ({ env: versionEnv }) => {
      const services = createServices(versionEnv);
      if (
        (await autoProcessing(services)) &&
        (await startsOnCapture(services))
      ) {
        await startProcessing(versionEnv, documentId);
      }
    })
  );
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
    if (result === "fetched") {
      await startCaptured(env, documentId);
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

// Thesis work: it pauses first when the budget runs short, and whenever the owner pauses theses.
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

const handleTask = async (baseEnv: Env, message: Message<TaskMessage>) => {
  const task = message.body;
  const key = task.ledger ?? PRIMARY_KEY;
  // Work queued for a version since wiped or released belongs to no ledger.
  if (!(await isCurrentKey(baseEnv, key))) {
    message.ack();
    return;
  }
  const env = ledgerEnv(baseEnv, key);
  const services = createServices(env);
  if (OPTIONAL_TASKS.has(task.kind) && (await thesesPaused(services.db))) {
    // Dropped, not delayed: nothing piles up to spend the quota when theses resume.
    message.ack();
    return;
  }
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
  baseEnv: Env,
  message: Message<FetchMessage | TaskMessage>
) => {
  const { body } = message;
  const key = "kind" in body ? (body.ledger ?? PRIMARY_KEY) : PRIMARY_KEY;
  if (!(await isCurrentKey(baseEnv, key))) {
    message.ack();
    return;
  }
  const { db } = createServices(ledgerEnv(baseEnv, key));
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

const reprocess = async (env: Env, documentId: string) => {
  const db = createDb(env);
  // Only documents that never reached the ledger: rerunning a placed one would duplicate its claims.
  const reset = await db
    .update(document)
    .set({ status: "fetched", failureReason: null })
    .where(
      and(
        eq(document.id, documentId),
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
    id: `${documentId}-${Date.now()}`,
    params: { documentId, chosen: true },
  });
  return json({ ok: true });
};

// Internal routes: deployed stages reach this Worker only through the server's service binding.
// The server names the version an admin action is for: the one the site shows.
const LEDGER_HEADER = "x-ledger";

const pipelineStatus = async (env: Env) => {
  const services = createServices(env);
  const [live, backlog, spent] = await Promise.all([
    isLiveProcessing(services.db),
    backlogCounts(services.db),
    spentToday(services),
  ]);
  return {
    live,
    key: hasLlm(env),
    openrouter: hasOpenRouter(env),
    backlog,
    budget: { limit: dailyBudget(services), spent },
  };
};

// Admin routes that act on one version and need nothing from the request but its body.
const versionRoutes: Record<
  string,
  (env: Env, body: Record<string, unknown>) => Promise<unknown>
> = {
  "/internal/status": pipelineStatus,
  "/internal/openrouter": openRouterKey,
  "/internal/gateway-log": gatewayLog,
  "/internal/models": modelCatalog,
  "/internal/models/probe": probeModel,
  "/internal/backlog": startBacklog,
  "/internal/dedupe": (env) => runDedupe(createServices(env)),
  "/internal/corrections": applyCorrection,
  "/internal/evals/propose": async (env) => ({
    documents: await proposeBundles(createServices(env)),
  }),
};

const handleInternal = async (
  request: Request,
  baseEnv: Env
): Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (pathname === "/feed") {
    return baseEnv.FEED_HUB.getByName("global", EUROPE).fetch(request);
  }
  if (request.method !== "POST") {
    return json({ error: "Not found" }, 404);
  }
  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (pathname === "/internal/ingest") {
    await runIngest(baseEnv);
    return json({ ok: true });
  }
  if (pathname.startsWith("/internal/versions/")) {
    forgetVersions();
    return json(await handleVersion(baseEnv, pathname, body, runVersion));
  }
  const key = request.headers.get(LEDGER_HEADER) ?? PRIMARY_KEY;
  if (!(await isCurrentKey(baseEnv, key))) {
    return json({ error: "That ledger version is no longer current" }, 409);
  }
  const env = ledgerEnv(baseEnv, key);
  if (
    pathname === "/internal/reprocess" &&
    typeof body.documentId === "string"
  ) {
    return reprocess(env, body.documentId);
  }
  const route = versionRoutes[pathname];
  if (route) {
    return json(await route(env, body));
  }
  if (pathname === "/internal/live" && typeof body.on === "boolean") {
    await setLiveProcessing(createDb(env), body.on);
    return json({ live: body.on });
  }
  if (pathname === "/internal/process" && Array.isArray(body.documentIds)) {
    return json(await processChosen(env, body.documentIds));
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
      await forEachVersion(env, (versionEnv, version) =>
        sendMarkerDigest(createServices(versionEnv), version)
      );
      return;
    }
    // Pairs arise only from processing, so a quiet ledger makes no calls.
    if (controller.cron === DEDUPE_CRON) {
      if (hasLlm(env)) {
        await forEachVersion(env, (versionEnv) =>
          runDedupe(createServices(versionEnv))
        );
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
