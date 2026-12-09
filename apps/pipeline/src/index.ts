import type { Choice } from "@world-ledger/agents/jobs";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { source } from "@world-ledger/db/schema/ingest";
import type { DecisionRequest } from "@world-ledger/store/audit/decide";
import type { OwnerFixRequest } from "@world-ledger/store/audit/owner-fix";
import type { CorrectionRequest } from "@world-ledger/store/correct";
import type { NewRun } from "@world-ledger/store/playground/records";
import { syncPromptHistory } from "@world-ledger/store/prompts/history";
import { eq, notInArray, sql } from "drizzle-orm";

import { isPaced } from "./budget";
import { editAgain } from "./editor/again";
import { redo } from "./editor/redo";
import { captureDocument, markScrapeFailed } from "./ingest/capture";
import type { RenderPage } from "./ingest/capture";
import { discoverSource, pruneIngestRuns } from "./ingest/discover";
import { MAX_FETCH_ATTEMPTS } from "./ingest/fetch-queue";
import type { FetchMessage } from "./ingest/fetch-queue";
import { mirrorDocuments } from "./ingest/mirror";
import { pruneSketches } from "./ingest/near-duplicate";
import { createRenderPage } from "./ingest/render-page";
import {
  isActive,
  listingPages,
  needsBrowser,
  sources,
} from "./ingest/sources";
import type { SourceDefinition } from "./ingest/sources";
import {
  findStrandedDocuments,
  settleStuckCapture,
  settleStuckProcessing,
} from "./ingest/sweep";
import { isHeld } from "./ingest/versions";
import { learningTick, startTeacher } from "./learning/start";
import { ledgersView, startLedgerJob } from "./ledgers/view";
import { checkChoice, modelsView } from "./models";
import { runOwnerRequest } from "./owner-request";
import { EUROPE } from "./placement";
import { startReplay } from "./playground/replay";
import type { ReplayRequest } from "./playground/replay";
import { startAdvisor, startPlayground, stopAdvisor } from "./playground/start";
import type { NewAdvisor } from "./playground/start";
import { alertBudgetSpent, readingGate } from "./reader/gate";
import { readNow } from "./reader/read-now";
import { findUnreadDocuments, startReaders } from "./reader/start";
import type { AuditParams, LedgerJobParams } from "./rpc";
import { pipelineStatus } from "./status";
import { stoppedBy } from "./stopped";

export { Audit } from "./auditor/audit";
export { EditStory } from "./editor/edit-story";
export { EditEntity } from "./entity-editor/edit-entity";
export { FeedHub } from "./feed-hub";
export { Ledger } from "./ledger/ledger";
export { LedgerJob } from "./ledgers/job";
export { AdvisorRun } from "./playground/advisor";
export { TeacherRun } from "./learning/teacher";
export { PlaygroundColumn } from "./playground/column";
export { PlaygroundRun } from "./playground/run";
export { ScratchLedger } from "./playground/scratch-ledger";
export { ReadDocument } from "./reader/read-document";
export { WikidataGate } from "./wikidata/gate";

const SEND_BATCH_LIMIT = 100;
const FETCH_RETRY_SECONDS = 60;

// Browser Run bills for browser time, so nothing is read through it unless the stage sets
// BROWSER_RENDERING=on (owner, 8 Dec 2026). While it is off, a source that needs a rendered page
// is not read, and a direct fetch that fails is not tried again in the browser.
const browserRendering = (env: Env): RenderPage | null =>
  env.BROWSER_RENDERING === "on" ? createRenderPage(env.BROWSER) : null;

const syncSources = async (env: Env) => {
  const db = createDb(env);
  const rendering = browserRendering(env) !== null;
  for (const definition of sources) {
    // oxlint-disable-next-line no-await-in-loop -- upsert sources one at a time; D1 serialises writes anyway
    await db
      .insert(source)
      .values({ ...definition, active: isActive(definition, rendering) })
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

// A listing built in the browser costs a render each read, so the cron reads it twice an hour
// rather than every quarter hour; a manual run reads every source.
const INGEST_MINUTES = 15;
const RENDERED_LISTING_MINUTES = 30;

const isDue = (definition: SourceDefinition, scheduledTime?: number) =>
  scheduledTime === undefined ||
  listingPages[definition.id]?.render !== true ||
  new Date(scheduledTime).getUTCMinutes() % RENDERED_LISTING_MINUTES <
    INGEST_MINUTES;

/**
 * Documents no reader can finish settle, and readers start on documents that capture missed or
 * that waited for the gate (architecture.md §4, §8). The backlog expires only while readers can
 * run, so documents waiting out a spent budget are read the next day, not skipped. A paced stage
 * reads the newest and never expires the rest: they wait as fetched for a later batch (owner,
 * 24 Oct).
 */
const sweepReaders = async (env: Env, db: Database) => {
  const gate = await readingGate(env, db);
  const paced = isPaced(env);
  await settleStuckProcessing(db, { expireBacklog: gate.open && !paced });
  if (gate.open) {
    await startReaders(
      env,
      await findUnreadDocuments(db, gate.since, { paced })
    );
  } else if (gate.budget && !gate.budget.paced) {
    await alertBudgetSpent(env, db, gate.budget);
  }
};

/**
 * A freshly captured document gets its reader at once, when the gate is open; one from a source
 * that re-issues stories waits for the sweep (sources.md §6).
 */
const startReader = async (env: Env, db: Database, documentId: string) => {
  const gate = await readingGate(env, db);
  if (gate.open && !(await isHeld(db, documentId))) {
    await startReaders(env, [documentId]);
  }
};

const runIngest = async (env: Env, scheduledTime?: number) => {
  await syncSources(env);
  const db = createDb(env);
  // A stage that reads production's captured documents captures nothing itself.
  if (env.MIRROR_OF) {
    await mirrorDocuments(db, env.DOCUMENTS, {
      db: createDb({ DB: env.MIRROR_DB }),
      bodies: env.MIRROR_DOCUMENTS,
    });
    await sweepReaders(env, db);
    return;
  }
  const renderPage = browserRendering(env);
  const pausedRows = await db
    .select({ id: source.id })
    .from(source)
    .where(eq(source.paused, true));
  const paused = new Set(pausedRows.map((row) => row.id));
  const due = sources.filter(
    (definition) =>
      isActive(definition, renderPage !== null) &&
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
  await sweepReaders(env, db);
};

const handleFetch = async (env: Env, message: Message<FetchMessage>) => {
  const deps = {
    db: createDb(env),
    bodies: env.DOCUMENTS,
    renderPage: browserRendering(env),
  };
  const { documentId } = message.body;
  try {
    const captured = await captureDocument(deps, documentId);
    message.ack();
    if (captured === "fetched") {
      // A reader that fails to start here is started by the cron sweep.
      await startReader(env, deps.db, documentId).catch(() => null);
    }
  } catch (error) {
    if (message.attempts >= MAX_FETCH_ATTEMPTS) {
      await markScrapeFailed(deps.db, documentId, (error as Error).message);
      message.ack();
    } else {
      message.retry({ delaySeconds: FETCH_RETRY_SECONDS * message.attempts });
    }
  }
};

const BAD_REQUEST = 400;
const CONFLICT = 409;

const json = (body: unknown, status = 200) => Response.json(body, { status });

// The owner's actions, reached through the server's service binding: each POST path and its handler.
const INTERNAL: Record<
  string,
  (request: Request, env: Env) => Promise<Response>
> = {
  "/internal/ingest": async (_request, env) => {
    await runIngest(env);
    return json({ ok: true });
  },
  // The owner's hide, delete and undo, checked by the API and written by the one Ledger writer.
  "/internal/correct": async (request, env) => {
    const body: CorrectionRequest = await request.json();
    const outcome = await env.LEDGER.getByName("global", EUROPE).correct(body);
    return "invalid" in outcome
      ? json({ error: outcome.invalid.join("; ") }, BAD_REQUEST)
      : json(outcome.receipt);
  },
  // The owner's approval or rejection of an auditor's proposal, written by the Ledger writer.
  "/internal/decide": async (request, env) => {
    const body: DecisionRequest = await request.json();
    const outcome = await env.LEDGER.getByName("global", EUROPE).decide(body);
    return "invalid" in outcome
      ? json({ error: outcome.invalid.join("; ") }, BAD_REQUEST)
      : json(outcome.receipt);
  },
  // The owner's precise correction, written by the Ledger writer.
  "/internal/fix": async (request, env) => {
    const body: OwnerFixRequest = await request.json();
    const outcome = await env.LEDGER.getByName("global", EUROPE).fix(body);
    return "invalid" in outcome
      ? json({ error: outcome.invalid.join("; ") }, BAD_REQUEST)
      : json(outcome.receipt);
  },
  // The console's Ledger tab: the saved ledgers, the current one's size, and the last job.
  "/internal/ledgers": async (_request, env) => json(await ledgersView(env)),
  // Save, start fresh or restore; refused while a job runs or processing is on.
  "/internal/ledgers/start": async (request, env) => {
    const body: Omit<LedgerJobParams, "jobId"> = await request.json();
    const outcome = await startLedgerJob(env, body);
    return "refused" in outcome
      ? json({ error: outcome.refused }, CONFLICT)
      : json(outcome);
  },
  // The console's Sources tab: which sources render their pages, and whether rendering is on.
  "/internal/sources": (_request, env) =>
    Promise.resolve(
      json({
        browserRendering: env.BROWSER_RENDERING === "on",
        needsBrowser: sources.filter(needsBrowser).map((d) => d.id),
      })
    ),
  // The console's Models page: every job and the model it runs on (models.ts).
  "/internal/models": async (_request, env) => json(await modelsView(env)),
  // A model the owner wants for a job, checked against the catalogue and this stage's keys.
  "/internal/models/check": async (request, env) => {
    const body: { key: string; choice: Choice } = await request.json();
    return json({ problem: checkChoice(env, body.key, body.choice) });
  },
  // The console's header: the daily cap and the model providers' balances.
  "/internal/status": async (_request, env) => json(await pipelineStatus(env)),
  // The owner's "Read now": readers on chosen documents while the switch is off.
  "/internal/read-now": async (request, env) => {
    const body: { documentIds: string[] } = await request.json();
    const outcome = await readNow(env, createDb(env), body.documentIds);
    return "refused" in outcome
      ? json({ error: outcome.refused }, CONFLICT)
      : json(outcome);
  },
  // The owner's "Redo with my note": a story's or an entity's editor, now, with the note.
  "/internal/redo": async (request, env) => {
    const body: { kind: "story" | "entity"; id: string } = await request.json();
    const outcome = await redo(env, createDb(env), body);
    return "refused" in outcome
      ? json({ error: outcome.refused }, CONFLICT)
      : json(outcome);
  },
  // The owner's "Edit again": stories' editors start now.
  "/internal/edit-again": async (request, env) => {
    const body: { storyIds: string[] } = await request.json();
    const outcome = await editAgain(env, createDb(env), body.storyIds);
    return "refused" in outcome
      ? json({ error: outcome.refused }, CONFLICT)
      : json(outcome);
  },
  // A playground run the owner starts from the console (playground.md): recorded, then run.
  "/internal/playground/start": async (request, env) => {
    const body: NewRun = await request.json();
    return json(await startPlayground(env, body));
  },
  // The teacher: lessons from the owner's new cases, replayed (learning.md §6.2).
  "/internal/learning/teach": async (request, env) => {
    const body: { startedBy: string; reason: string | null; trial?: boolean } =
      await request.json();
    const outcome = await startTeacher(env, body);
    return "refused" in outcome
      ? json({ error: outcome.refused }, CONFLICT)
      : json(outcome);
  },
  // A candidate prompt revision replayed beside the live one (learning.md §7).
  "/internal/playground/replay": async (request, env) => {
    const body: ReplayRequest = await request.json();
    const outcome = await startReplay(env, body);
    return "refused" in outcome
      ? json({ error: outcome.refused }, CONFLICT)
      : json(outcome);
  },
  // The advisor tuning one agent's prompt from a finished column, and the owner's stop.
  "/internal/playground/advise": async (request, env) => {
    const body: NewAdvisor = await request.json();
    return json(await startAdvisor(env, body));
  },
  "/internal/playground/advisor-stop": async (request, env) => {
    const body: { advisorId: string } = await request.json();
    return json(await stopAdvisor(env, body.advisorId));
  },
  // An audit the owner starts from the console or a story's menu, run as a Workflow on tier 1.
  "/internal/audit": async (request, env) => {
    const params: AuditParams = await request.json();
    const instance = await env.AUDIT.create({ params });
    return json({ id: instance.id });
  },
};

/**
 * The prompt history brought up to the code (learning.md §6.1): seeded once, and a new prompt
 * version from a deploy imported. A failure waits for the next tick; sessions fall back to the
 * live revision they find, or the code's prompts.
 */
const syncPrompts = async (env: Env) => {
  try {
    await syncPromptHistory(createDb(env));
  } catch (error) {
    console.error("prompt history sync failed", stoppedBy(error));
  }
};

const handleInternal = (request: Request, env: Env): Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (pathname === "/feed") {
    return env.FEED_HUB.getByName("global", EUROPE).fetch(request);
  }
  const handler =
    request.method === "POST" && Object.hasOwn(INTERNAL, pathname)
      ? INTERNAL[pathname]
      : undefined;
  return handler
    ? handler(request, env)
    : Promise.resolve(json({ error: "Not found" }, 404));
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
    // The deployed prompts first, so a request made just after a deploy runs them: on 9 Dec 2026
    // eighteen re-edits ran the previous editor prompt, synced a second after they started.
    try {
      await syncPrompts(env);
    } finally {
      // Then the owner's request: it is quick, and a failing source must not hold it back.
      try {
        await runOwnerRequest(env);
      } finally {
        // The learning loop does not wait on capture: a failing source must not hold it back.
        await Promise.all([
          runIngest(env, controller.scheduledTime),
          learningTick(env),
        ]);
      }
    }
  },

  async queue(batch, env) {
    const deadLetter = batch.queue.includes("dlq");
    await Promise.all(
      batch.messages.map(async (message) => {
        if (deadLetter) {
          await markScrapeFailed(
            createDb(env),
            message.body.documentId,
            "Fetch was dead-lettered after repeated failures"
          );
          message.ack();
          return;
        }
        await handleFetch(env, message);
      })
    );
  },
} satisfies ExportedHandler<Env, FetchMessage>;
