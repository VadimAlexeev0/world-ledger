import { ORPCError } from "@orpc/server";
import type { Database } from "@world-ledger/db";
import { chunk } from "@world-ledger/db/limits";
import {
  BASELINE_REASON,
  EXPIRED_REASON,
  TRIAGE_REASON_PREFIX,
} from "@world-ledger/db/reasons";
import { invite } from "@world-ledger/db/schema/app";
import {
  evalResult,
  evalRun,
  evalStages,
  goldBundle,
  goldDocument,
  goldLabel,
  labelStatuses,
} from "@world-ledger/db/schema/eval";
import {
  document,
  documentStatuses,
  source,
} from "@world-ledger/db/schema/ingest";
import {
  claim,
  correction,
  entity,
  event,
  eventDocument,
  extraction,
  llmCall,
  markerKinds,
  thesis,
  trustLabels,
  uncertaintyMarker,
} from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  notLike,
  or,
  sql,
} from "drizzle-orm";
import { z } from "zod";

import { adminProcedure } from "../index";
import { sourceStats } from "../source-stats";
import { callsRouter } from "./calls";
import { versionsRouter } from "./versions";

const DAY_MS = 86_400_000;
const PAGE = 50;
const COST_DAYS = 14;
const RECENT_RUNS = 20;

const since = (days: number) => new Date(Date.now() - days * DAY_MS);

// Why a document was skipped: the first read's baseline, a copy, triage's verdict, or expiry.
const skipKind = sql<SkipKind>`case
  when ${document.failureReason} = ${BASELINE_REASON} then 'baseline'
  when ${document.failureReason} like ${`${TRIAGE_REASON_PREFIX}%`} then 'triage'
  when ${document.failureReason} = ${EXPIRED_REASON} then 'expired'
  else 'copy' end`;

type SkipKind = "baseline" | "copy" | "triage" | "expired";

export interface PipelineStatus {
  live: boolean;
  key: boolean;
  // Whether the OpenRouter key is set; never its value.
  openrouter: boolean;
  backlog: {
    // Captured, not yet claimed; `expiring` of them would expire when live processing goes on.
    waiting: number;
    expiring: number;
    // In a triage or extraction batch.
    batching: number;
    // Extracted, waiting to be placed.
    ready: number;
  };
  // Spend over the last 24 hours against the daily budget; at the limit, processing pauses.
  budget: { limit: number | null; spent: number };
}

// Documents with a body bound for processing; skipped copies and scrape failures are not.
const CAPTURED_STATUSES = [
  "fetched",
  "queued",
  "processing",
  "processed",
  "failed",
] as const;
const RATE_DOCUMENTS = 200;
const TRIAL_CALL = "%+trial-%";

/**
 * What processing a captured document costs, measured: the spend since the oldest of the latest
 * triage calls, over the documents those calls judged (each document is triaged once, rejected
 * ones included). Event-level work that follows a document's own calls falls in the same span.
 * Trial calls are left out.
 */
const measureDocumentCost = async (db: Database) => {
  const triaged = await db
    .select({ at: llmCall.createdAt })
    .from(llmCall)
    .where(
      and(
        eq(llmCall.stage, "triage"),
        notLike(llmCall.promptVersion, TRIAL_CALL)
      )
    )
    .orderBy(desc(llmCall.createdAt))
    .limit(RATE_DOCUMENTS);
  const from = triaged.at(-1)?.at;
  if (!from) {
    return null;
  }
  const [spend] = await db
    .select({ usd: sql<number>`coalesce(sum(${llmCall.costUsd}), 0)` })
    .from(llmCall)
    .where(
      and(
        gte(llmCall.createdAt, from),
        notLike(llmCall.promptVersion, TRIAL_CALL)
      )
    );
  const usd = spend?.usd ?? 0;
  return {
    documents: triaged.length,
    usd,
    from,
    perDocument: usd / triaged.length,
  };
};

const note = z.string().max(500).nullish();

type TargetType = "event" | "claim" | "thesis" | "entity" | "document";

const titleColumns = {
  event: { table: event, id: event.id, title: event.title },
  claim: { table: claim, id: claim.id, title: claim.proposition },
  thesis: { table: thesis, id: thesis.id, title: thesis.proposition },
  entity: { table: entity, id: entity.id, title: entity.name },
  document: { table: document, id: document.id, title: document.title },
} as const;

/** What each marker or correction target is called, so the queue reads as titles, not IDs. */
const targetTitles = async (
  db: Database,
  targets: { type: TargetType; id: string }[]
): Promise<Record<string, string>> => {
  const titles: Record<string, string> = {};
  const byType = Map.groupBy(targets, (t) => t.type);
  await Promise.all(
    [...byType].flatMap(([type, items]) => {
      const { table, id, title } = titleColumns[type];
      return chunk([...new Set(items.map((t) => t.id))]).map(async (ids) => {
        const rows = await db
          .select({ id, title })
          .from(table)
          .where(inArray(id, ids));
        for (const row of rows) {
          if (row.title) {
            titles[row.id] = row.title;
          }
        }
      });
    })
  );
  return titles;
};

// The event a marker's detail points to, besides its own target.
const otherEvents = (detail: unknown): string[] => {
  if (typeof detail !== "object" || detail === null) {
    return [];
  }
  const { otherEventId, alternativeEventId } = detail as Record<
    string,
    unknown
  >;
  return [otherEventId, alternativeEventId].filter(
    (id): id is string => typeof id === "string"
  );
};

const markersRouter = {
  list: adminProcedure
    .input(
      z.object({
        status: z.enum(["open", "resolved", "dismissed"]).default("open"),
        kind: z.enum(markerKinds).nullish(),
        cursor: z.string().nullish(),
      })
    )
    .handler(async ({ context: { db }, input }) => {
      const rows = await db
        .select()
        .from(uncertaintyMarker)
        .where(
          and(
            eq(uncertaintyMarker.status, input.status),
            input.kind ? eq(uncertaintyMarker.kind, input.kind) : undefined,
            input.cursor ? lt(uncertaintyMarker.id, input.cursor) : undefined
          )
        )
        .orderBy(desc(uncertaintyMarker.id))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE);
      const titles = await targetTitles(db, [
        ...page.map((m) => ({ type: m.targetType, id: m.targetId })),
        ...page.flatMap((m) =>
          otherEvents(m.detail).map((id) => ({ type: "event" as const, id }))
        ),
      ]);
      return {
        items: page,
        titles,
        nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
      };
    }),

  close: adminProcedure
    .input(
      z.object({
        id: z.string(),
        status: z.enum(["resolved", "dismissed"]),
        note,
      })
    )
    .handler(async ({ context: { db, session }, input }) => {
      const [marker] = await db
        .select()
        .from(uncertaintyMarker)
        .where(eq(uncertaintyMarker.id, input.id))
        .limit(1);
      if (!marker) {
        throw new ORPCError("NOT_FOUND");
      }
      const id = newId("cor");
      await db.batch([
        db.insert(correction).values({
          id,
          kind:
            input.status === "resolved" ? "resolve_marker" : "dismiss_marker",
          targetType: marker.targetType,
          targetId: marker.targetId,
          payload: { markerId: marker.id, markerKind: marker.kind },
          note: input.note ?? null,
          authorId: session.user.id,
        }),
        db
          .update(uncertaintyMarker)
          .set({
            status: input.status,
            correctionId: id,
            resolvedAt: new Date(),
          })
          .where(eq(uncertaintyMarker.id, marker.id)),
      ]);
      return { correctionId: id };
    }),
};

const correctionsRouter = {
  list: adminProcedure.handler(async ({ context: { db } }) => {
    const items = await db
      .select()
      .from(correction)
      .orderBy(desc(correction.createdAt))
      .limit(PAGE * 2);
    return {
      items,
      titles: await targetTitles(
        db,
        items.map((c) => ({ type: c.targetType, id: c.targetId }))
      ),
    };
  }),

  mergeEvents: adminProcedure
    .input(z.object({ fromEventId: z.string(), intoEventId: z.string(), note }))
    .handler(({ context: { pipeline, session }, input }) =>
      pipeline("/internal/corrections", {
        kind: "merge_events",
        ...input,
        authorId: session.user.id,
      })
    ),

  // An ambiguous match attached a report to its best guess (§5.4). Moving it splits off the
  // claims only that report asserts, then merges them into the alternative event.
  moveReport: adminProcedure
    .input(z.object({ markerId: z.string(), note }))
    .handler(async ({ context: { db, pipeline, session }, input }) => {
      const [marker] = await db
        .select()
        .from(uncertaintyMarker)
        .where(eq(uncertaintyMarker.id, input.markerId))
        .limit(1);
      const detail = marker?.detail as
        | { documentId?: string; alternativeEventId?: string | null }
        | null
        | undefined;
      if (
        !(
          marker?.kind === "ambiguous_event_match" &&
          marker.status === "open" &&
          detail?.documentId &&
          detail.alternativeEventId
        )
      ) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Not an open ambiguous match with an alternative event",
        });
      }
      const fromEventId = marker.targetId;
      const intoEventId = detail.alternativeEventId;
      const [own, [total], [alternative]] = await Promise.all([
        db.all<{ id: string }>(sql`select c.id from claim c
          where c.event_id = ${fromEventId}
          and exists (select 1 from assertion a where a.claim_id = c.id and a.document_id = ${detail.documentId})
          and not exists (select 1 from assertion a where a.claim_id = c.id and a.document_id <> ${detail.documentId})`),
        db
          .select({ n: sql<number>`count(*)` })
          .from(claim)
          .where(eq(claim.eventId, fromEventId)),
        db
          .select({ title: event.title, summary: event.summary })
          .from(event)
          .where(eq(event.id, intoEventId))
          .limit(1),
      ]);
      if (!alternative) {
        throw new ORPCError("BAD_REQUEST", {
          message: "The alternative event no longer exists",
        });
      }
      if (own.length === 0) {
        throw new ORPCError("BAD_REQUEST", {
          message:
            "Every claim from this report is shared with other reports; split the event by hand",
        });
      }
      const authorId = session.user.id;
      // The whole event came from this report: merge it rather than split everything off.
      let movedEventId = fromEventId;
      if (own.length < (total?.n ?? 0)) {
        const split = (await pipeline("/internal/corrections", {
          kind: "split_event",
          eventId: fromEventId,
          claimIds: own.map((c) => c.id),
          title: alternative.title,
          summary: alternative.summary,
          note: input.note,
          authorId,
        })) as { eventId: string };
        movedEventId = split.eventId;
      }
      const merged = await pipeline("/internal/corrections", {
        kind: "merge_events",
        fromEventId: movedEventId,
        intoEventId,
        note: input.note,
        authorId,
      });
      await db
        .update(uncertaintyMarker)
        .set({ status: "resolved", resolvedAt: new Date() })
        .where(
          and(
            eq(uncertaintyMarker.id, marker.id),
            eq(uncertaintyMarker.status, "open")
          )
        );
      return merged;
    }),

  splitEvent: adminProcedure
    .input(
      z.object({
        eventId: z.string(),
        claimIds: z.array(z.string()).min(1),
        title: z.string().min(1),
        summary: z.string().min(1),
        note,
      })
    )
    .handler(({ context: { pipeline, session }, input }) =>
      pipeline("/internal/corrections", {
        kind: "split_event",
        ...input,
        authorId: session.user.id,
      })
    ),

  overrideLabel: adminProcedure
    .input(
      z.object({
        targetType: z.enum(["claim", "thesis"]),
        targetId: z.string(),
        label: z.enum(trustLabels).nullable(),
        note,
      })
    )
    .handler(({ context: { pipeline, session }, input }) =>
      pipeline("/internal/corrections", {
        kind: "label_override",
        ...input,
        authorId: session.user.id,
      })
    ),

  fixEntity: adminProcedure
    .input(
      z.object({
        entityId: z.string(),
        name: z.string().min(1).nullish(),
        description: z.string().nullish(),
        qid: z
          .string()
          .regex(/^Q\d+$/u)
          .nullish(),
        mergeIntoEntityId: z.string().nullish(),
        note,
      })
    )
    .handler(({ context: { pipeline, session }, input }) =>
      pipeline("/internal/corrections", {
        kind: "entity_fix",
        ...input,
        authorId: session.user.id,
      })
    ),
};

// Newest discovered first; the cursor is the last row's discovery time and ID.
const after = (cursor: string | null | undefined) => {
  const [at, id] = cursor?.split(":") ?? [];
  if (!(at && id)) {
    return;
  }
  const time = new Date(Number(at));
  return or(
    lt(document.discoveredAt, time),
    and(eq(document.discoveredAt, time), lt(document.id, id))
  );
};

// Title search: SQLite's like is case-insensitive for ASCII; % and _ in the query match literally.
const LIKE_SPECIAL = /[%_\\]/gu;
const titleMatches = (q: string | null | undefined) =>
  q
    ? sql`${document.title} like ${`%${q.replaceAll(LIKE_SPECIAL, "\\$&")}%`} escape '\\'`
    : undefined;

// Chosen documents are processed whether or not live processing is on; a run takes at most this many.
const PROCESS_BATCH = 100;

const documentsRouter = {
  list: adminProcedure
    .input(
      z.object({
        status: z.enum(documentStatuses).nullish(),
        sourceId: z.string().nullish(),
        q: z.string().trim().max(200).nullish(),
        cursor: z.string().nullish(),
      })
    )
    .handler(async ({ context: { db }, input }) => {
      const rows = await db
        .select({
          id: document.id,
          url: document.url,
          title: document.title,
          language: document.language,
          status: document.status,
          failureReason: document.failureReason,
          publishedAt: document.publishedAt,
          discoveredAt: document.discoveredAt,
          sourceId: source.id,
          sourceName: source.name,
        })
        .from(document)
        .innerJoin(source, eq(source.id, document.sourceId))
        .where(
          and(
            input.status ? eq(document.status, input.status) : undefined,
            input.sourceId ? eq(document.sourceId, input.sourceId) : undefined,
            titleMatches(input.q),
            after(input.cursor)
          )
        )
        .orderBy(desc(document.discoveredAt), desc(document.id))
        .limit(PAGE + 1);
      const page = rows.slice(0, PAGE);
      const last = page.at(-1);
      return {
        items: page,
        nextCursor:
          rows.length > PAGE && last
            ? `${last.discoveredAt.getTime()}:${last.id}`
            : null,
      };
    }),

  get: adminProcedure
    .input(z.object({ id: z.string() }))
    .handler(async ({ context: { db, readBody }, input }) => {
      const [row] = await db
        .select({ document, sourceName: source.name })
        .from(document)
        .innerJoin(source, eq(source.id, document.sourceId))
        .where(eq(document.id, input.id))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const [[extracted], events, calls, body] = await Promise.all([
        db.select().from(extraction).where(eq(extraction.documentId, input.id)),
        db
          .select({
            id: event.id,
            title: event.title,
            occurrenceKey: eventDocument.occurrenceKey,
            matchConfidence: eventDocument.matchConfidence,
            integratedAt: eventDocument.integratedAt,
          })
          .from(eventDocument)
          .innerJoin(event, eq(event.id, eventDocument.eventId))
          .where(eq(eventDocument.documentId, input.id)),
        db
          .select()
          .from(llmCall)
          .where(eq(llmCall.refId, input.id))
          .orderBy(llmCall.createdAt),
        row.document.bodyKey
          ? readBody(row.document.bodyKey)
          : Promise.resolve(null),
      ]);
      return {
        document: row.document,
        sourceName: row.sourceName,
        extraction: extracted ?? null,
        events,
        calls,
        body,
      };
    }),

  reprocess: adminProcedure
    .input(z.object({ documentId: z.string() }))
    .handler(({ context: { pipeline }, input }) =>
      pipeline("/internal/reprocess", input)
    ),

  // What processing a document costs, measured over the latest processed ones, to price a choice.
  quote: adminProcedure.handler(async ({ context: { db, pipeline } }) => {
    const [cost, status] = await Promise.all([
      measureDocumentCost(db),
      (pipeline("/internal/status") as Promise<PipelineStatus>).catch(
        () => null
      ),
    ]);
    return {
      perDocument: cost?.perDocument ?? null,
      measuredOver: cost?.documents ?? 0,
      budget: status?.budget ?? null,
      live: status?.live ?? null,
    };
  }),

  // The newest captured documents under the list's filters, processed as if chosen one by one.
  processNewest: adminProcedure
    .input(
      z.object({
        count: z.number().int().min(1).max(PROCESS_BATCH),
        sourceId: z.string().nullish(),
        q: z.string().trim().max(200).nullish(),
      })
    )
    .handler(async ({ context: { db, pipeline }, input }) => {
      const rows = await db
        .select({ id: document.id })
        .from(document)
        .where(
          and(
            eq(document.status, "fetched"),
            isNotNull(document.bodyKey),
            input.sourceId ? eq(document.sourceId, input.sourceId) : undefined,
            titleMatches(input.q)
          )
        )
        .orderBy(desc(document.discoveredAt), desc(document.id))
        .limit(input.count);
      if (rows.length === 0) {
        return { started: 0, reason: "No captured documents match" };
      }
      return (await pipeline("/internal/process", {
        documentIds: rows.map((row) => row.id),
      })) as { started: number; reason: string | null };
    }),

  // Runs fetched documents through the live pipeline, also while automatic processing is off.
  process: adminProcedure
    .input(
      z.object({ documentIds: z.array(z.string()).min(1).max(PROCESS_BATCH) })
    )
    .handler(
      async ({ context: { pipeline }, input }) =>
        (await pipeline("/internal/process", input)) as {
          started: number;
          reason: string | null;
        }
    ),
};

const evalsRouter = {
  bundles: adminProcedure.handler(async ({ context: { core } }) => {
    const [bundles, documents] = await Promise.all([
      core.select().from(goldBundle).orderBy(desc(goldBundle.createdAt)),
      core
        .select({
          bundleId: goldDocument.bundleId,
          documentId: goldDocument.documentId,
          eventGroup: goldDocument.eventGroup,
          position: goldDocument.position,
          title: document.title,
          language: document.language,
          sourceName: source.name,
          labelStatus: goldLabel.status,
        })
        .from(goldDocument)
        .innerJoin(document, eq(document.id, goldDocument.documentId))
        .innerJoin(source, eq(source.id, document.sourceId))
        .leftJoin(goldLabel, eq(goldLabel.documentId, goldDocument.documentId))
        .orderBy(goldDocument.position),
    ]);
    return bundles.map((bundle) => ({
      ...bundle,
      documents: documents.filter((d) => d.bundleId === bundle.id),
    }));
  }),

  deleteBundle: adminProcedure
    .input(z.object({ id: z.string() }))
    .handler(async ({ context: { core }, input }) => {
      await core.delete(goldBundle).where(eq(goldBundle.id, input.id));
      return { ok: true };
    }),

  label: adminProcedure
    .input(z.object({ documentId: z.string() }))
    .handler(async ({ context: { core, readBody }, input }) => {
      const [row] = await core
        .select({ document, sourceName: source.name })
        .from(document)
        .innerJoin(source, eq(source.id, document.sourceId))
        .where(eq(document.id, input.documentId))
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND");
      }
      const [[label], body] = await Promise.all([
        core
          .select()
          .from(goldLabel)
          .where(eq(goldLabel.documentId, input.documentId)),
        row.document.bodyKey
          ? readBody(row.document.bodyKey)
          : Promise.resolve(null),
      ]);
      return {
        document: row.document,
        sourceName: row.sourceName,
        label: label ?? null,
        body,
      };
    }),

  saveLabel: adminProcedure
    .input(
      z.object({
        documentId: z.string(),
        corrected: z.record(z.string(), z.unknown()),
        status: z.enum(labelStatuses),
      })
    )
    .handler(async ({ context: { core, session }, input }) => {
      const updated = await core
        .update(goldLabel)
        .set({
          corrected: input.corrected,
          status: input.status,
          updatedBy: session.user.id,
          updatedAt: new Date(),
        })
        .where(eq(goldLabel.documentId, input.documentId))
        .returning({ id: goldLabel.documentId });
      if (updated.length === 0) {
        throw new ORPCError("NOT_FOUND", {
          message: "Draft the label before correcting it",
        });
      }
      return { ok: true };
    }),

  propose: adminProcedure.handler(({ context: { pipeline } }) =>
    pipeline("/internal/evals/propose")
  ),

  run: adminProcedure
    .input(z.object({ stage: z.enum(evalStages) }))
    .handler(({ context: { pipeline }, input }) =>
      pipeline("/internal/evals/run", input)
    ),

  runs: adminProcedure.handler(({ context: { db } }) =>
    db.select().from(evalRun).orderBy(desc(evalRun.createdAt)).limit(PAGE)
  ),

  results: adminProcedure
    .input(z.object({ runId: z.string() }))
    .handler(({ context: { db }, input }) =>
      db
        .select({
          documentId: evalResult.documentId,
          metrics: evalResult.metrics,
          title: document.title,
        })
        .from(evalResult)
        .innerJoin(document, eq(document.id, evalResult.documentId))
        .where(eq(evalResult.runId, input.runId))
    ),
};

const invitesRouter = {
  list: adminProcedure.handler(({ context: { core } }) =>
    core.select().from(invite).orderBy(desc(invite.createdAt))
  ),

  create: adminProcedure
    .input(z.object({ email: z.email(), role: z.enum(["reader", "admin"]) }))
    .handler(async ({ context: { core, session }, input }) => {
      await core
        .insert(invite)
        .values({
          email: input.email.trim().toLowerCase(),
          role: input.role,
          invitedBy: session.user.id,
        })
        .onConflictDoUpdate({
          target: invite.email,
          set: { role: input.role },
        });
      return { ok: true };
    }),

  remove: adminProcedure
    .input(z.object({ email: z.string() }))
    .handler(async ({ context: { core }, input }) => {
      await core.delete(invite).where(eq(invite.email, input.email));
      return { ok: true };
    }),
};

export const adminRouter = {
  overview: adminProcedure.handler(async ({ context: { db, pipeline } }) => {
    const day = since(1);
    const [
      documents,
      skipped,
      [ledger],
      [markers],
      [spend],
      failures,
      probe,
      status,
    ] = await Promise.all([
      db
        .select({ status: document.status, n: sql<number>`count(*)` })
        .from(document)
        .where(gte(document.discoveredAt, day))
        .groupBy(document.status),
      db
        .select({ kind: skipKind, n: sql<number>`count(*)` })
        .from(document)
        .where(
          and(eq(document.status, "skipped"), gte(document.discoveredAt, day))
        )
        .groupBy(skipKind),
      db
        .select({
          events: sql<number>`(select count(*) from event where merged_into is null)`,
          claims: sql<number>`(select count(*) from claim where superseded_by is null)`,
          entities: sql<number>`(select count(*) from entity)`,
          theses: sql<number>`(select count(*) from thesis)`,
          eventsToday: sql<number>`(select count(*) from event where created_at >= ${day.getTime()})`,
        })
        .from(sql`(select 1)`),
      db
        .select({ open: sql<number>`count(*)` })
        .from(uncertaintyMarker)
        .where(eq(uncertaintyMarker.status, "open")),
      db
        .select({
          usd: sql<number>`coalesce(sum(${llmCall.costUsd}), 0)`,
          calls: sql<number>`count(*)`,
        })
        .from(llmCall)
        .where(gte(llmCall.createdAt, day)),
      db
        .select({ stage: llmCall.stage, n: sql<number>`count(*)` })
        .from(llmCall)
        .where(
          and(gte(llmCall.createdAt, day), sql`${llmCall.error} is not null`)
        )
        .groupBy(llmCall.stage),
      // D1 reports the database size with every result: the 6 GB archive threshold (§7.2).
      db.run(sql`select 1`),
      // The rest of the overview stands when the pipeline does not answer.
      (pipeline("/internal/status") as Promise<PipelineStatus>).catch(
        () => null
      ),
    ]);
    return {
      documents,
      skipped,
      ledger,
      openMarkers: markers?.open ?? 0,
      spend: spend ?? { usd: 0, calls: 0 },
      failures,
      databaseBytes: probe.meta.size_after,
      processing: status,
    };
  }),

  sources: {
    list: adminProcedure.handler(({ context: { core, db } }) =>
      sourceStats(core, db)
    ),

    // Every source by name, removed ones included, for filters.
    options: adminProcedure.handler(({ context: { core } }) =>
      core
        .select({ id: source.id, name: source.name })
        .from(source)
        .orderBy(source.name)
    ),

    // The admin's switch for a source: paused, it is not read until resumed; what it already found
    // is still fetched and processed.
    setPaused: adminProcedure
      .input(z.object({ sourceId: z.string(), paused: z.boolean() }))
      .handler(async ({ context: { core }, input }) => {
        const [row] = await core
          .update(source)
          .set({ paused: input.paused })
          .where(eq(source.id, input.sourceId))
          .returning({ name: source.name, paused: source.paused });
        if (!row) {
          throw new ORPCError("NOT_FOUND", { message: "No such source" });
        }
        return row;
      }),
  },

  // Inflow per source over a window, priced at the measured cost of processing a document: the
  // owner's sizing of the budget before processing is switched on (2026-10-18). Documents count
  // by publication time, so a new source's first read of its feed backlog does not inflate a day.
  // Removed sources are left out: their last documents would count toward a rate they no longer add.
  intake: adminProcedure
    .input(z.object({ days: z.number().int().min(1).max(COST_DAYS) }))
    .handler(async ({ context: { db }, input: { days } }) => {
      // Triage's rejections were captured and paid for; copies and expired ones were not processed.
      const captured = sql`(${inArray(document.status, [...CAPTURED_STATUSES])} or (${document.status} = 'skipped' and ${skipKind} = 'triage'))`;
      const [rows, cost] = await Promise.all([
        db
          .select({
            sourceId: source.id,
            name: source.name,
            bloc: source.bloc,
            documents: sql<number>`count(*)`,
            captured: sql<number>`sum(case when ${captured} then 1 else 0 end)`,
            skipped: sql<number>`sum(case when ${document.status} = 'skipped' and ${skipKind} = 'copy' then 1 else 0 end)`,
            failed: sql<number>`sum(case when ${document.status} = 'scrape_failed' then 1 else 0 end)`,
            capturedChars: sql<number>`coalesce(sum(case when ${captured} then ${document.bodyChars} end), 0)`,
          })
          .from(document)
          .innerJoin(source, eq(source.id, document.sourceId))
          .where(
            and(
              eq(source.active, true),
              // A first read's listing is the source's past, not its inflow.
              sql`coalesce(${document.failureReason}, '') != ${BASELINE_REASON}`,
              sql`coalesce(${document.publishedAt}, ${document.discoveredAt}) >= ${since(days).getTime()}`
            )
          )
          .groupBy(source.id),
        measureDocumentCost(db),
      ]);
      const total = (key: "documents" | "captured" | "skipped" | "failed") =>
        rows.reduce((sum, row) => sum + row[key], 0);
      const capturedPerDay = total("captured") / days;
      return {
        days,
        sources: rows.toSorted((a, b) => b.captured - a.captured),
        totals: {
          documents: total("documents"),
          captured: total("captured"),
          skipped: total("skipped"),
          failed: total("failed"),
          capturedPerDay,
        },
        cost,
        projectedUsdPerDay: cost ? capturedPerDay * cost.perDocument : null,
      };
    }),

  cost: adminProcedure.handler(async ({ context: { db } }) => {
    const [daily, recentErrors] = await Promise.all([
      db
        .select({
          day: sql<string>`date(${llmCall.createdAt} / 1000, 'unixepoch')`,
          stage: llmCall.stage,
          model: llmCall.model,
          effort: llmCall.effort,
          calls: sql<number>`count(*)`,
          usd: sql<number>`sum(${llmCall.costUsd})`,
          inputTokens: sql<number>`sum(${llmCall.inputTokens})`,
          outputTokens: sql<number>`sum(${llmCall.outputTokens})`,
          cacheReadTokens: sql<number>`sum(${llmCall.cacheReadTokens})`,
          cacheWriteTokens: sql<number>`sum(${llmCall.cacheWriteTokens})`,
          outputChars: sql<number>`sum(${llmCall.outputChars})`,
          latencyMs: sql<number>`avg(${llmCall.latencyMs})`,
        })
        .from(llmCall)
        .where(gte(llmCall.createdAt, since(COST_DAYS)))
        .groupBy(sql`1`, llmCall.stage, llmCall.model, llmCall.effort)
        .orderBy(desc(sql`1`)),
      db
        .select()
        .from(llmCall)
        .where(sql`${llmCall.error} is not null`)
        .orderBy(desc(llmCall.createdAt))
        .limit(RECENT_RUNS),
    ]);
    return { daily, recentErrors };
  }),

  ingest: adminProcedure.handler(({ context: { pipeline } }) =>
    pipeline("/internal/ingest")
  ),

  // Judges pairs of entities that may be one thing; it also runs hourly.
  dedupe: adminProcedure.handler(({ context: { pipeline } }) =>
    pipeline("/internal/dedupe")
  ),

  // The switch for unattended spend (§6.9): on, the pipeline processes what it captures, and
  // captured documents older than a day expire.
  setLive: adminProcedure
    .input(z.object({ on: z.boolean() }))
    .handler(
      async ({ context: { pipeline }, input }) =>
        (await pipeline("/internal/live", input)) as { live: boolean }
    ),

  // Every captured document is triaged and extracted through Message Batches at half the price,
  // then placed live, oldest first.
  processBacklog: adminProcedure.handler(
    async ({ context: { pipeline } }) =>
      (await pipeline("/internal/backlog")) as {
        started: number;
        runs: number;
        reason: string | null;
      }
  ),

  // The ledger version the site shows, named in the console.
  site: adminProcedure.handler(({ context: { site } }) => site),

  calls: callsRouter,
  markers: markersRouter,
  corrections: correctionsRouter,
  documents: documentsRouter,
  evals: evalsRouter,
  invites: invitesRouter,
  versions: versionsRouter,
};
