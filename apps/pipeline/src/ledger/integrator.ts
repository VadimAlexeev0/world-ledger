import { document } from "@world-ledger/db/schema/ingest";
import { event, impacts } from "@world-ledger/db/schema/ledger";
import { DurableObject } from "cloudflare:workers";
import { and, eq, inArray, sql } from "drizzle-orm";

import { applyEventCorrection } from "../corrections";
import { keyOfObjectName, ledgerEnv } from "../ledger-env";
import { addMarker } from "../markers";
import { EUROPE } from "../placement";
import { isRefusal } from "../refusal";
import { createServices } from "../services";
import type { Services } from "../services";
import { integrateEvent } from "./integrate";
import { narrateEvent } from "./narrate";
import type { EventIntegratorRpc, PendingItem } from "./rpc";
import { createSerializer } from "./serial";

const SECOND_MS = 1000;
// Updates are batched per event (D17): high-impact and brand-new events flush sooner.
const URGENT_DELAY_MS = 30 * SECOND_MS;
const NEW_EVENT_DELAY_MS = 60 * SECOND_MS;
const DEBOUNCE_MS = 180 * SECOND_MS;
const MINUTE_MS = 60 * SECOND_MS;
const BACKGROUND_DELAY_MS = 120 * MINUTE_MS;
const NEXT_BATCH_DELAY_MS = 5 * SECOND_MS;
const MAX_BATCH = 8;
const MAX_FAILURES = 4;
const RETRY_BASE_MS = 60 * SECOND_MS;
const MESSAGE_CHARS = 500;
// A material change is narrated once it settles, and a busy event at most once per interval (§6.6).
const NARRATE_SETTLE_MS = 30 * SECOND_MS;
const NARRATE_INTERVAL_MS = 10 * MINUTE_MS;
// New claims are narrated with their labels: the rewrite waits for assessment, or this long.
const AWAIT_LABELS_MS = 3 * MINUTE_MS;

const isUrgent = (impact: PendingItem["impact"]) =>
  impact === "high" || impact === "critical";

const itemKey = (item: PendingItem) =>
  `${item.documentId}/${item.occurrenceKey}`;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

// A batch that keeps failing is given up: its documents end failed and visible, never stuck (§6.8).
const giveUp = async (
  { db }: Services,
  batch: PendingItem[],
  error: unknown,
  failures: number
) => {
  const [first] = batch;
  if (!first) {
    return;
  }
  const message =
    `Integration failed ${failures} times: ${errorText(error)}`.slice(
      0,
      MESSAGE_CHARS
    );
  await addMarker(db, {
    kind: "stage_failure",
    targetType: "event",
    targetId: first.eventId,
    message,
    detail: { documents: batch.map(itemKey) },
  });
  const documentIds = [...new Set(batch.map((item) => item.documentId))];
  await db
    .update(document)
    .set({ status: "failed", failureReason: message })
    .where(
      and(inArray(document.id, documentIds), eq(document.status, "processing"))
    );
  for (const documentId of documentIds) {
    // oxlint-disable-next-line no-await-in-loop -- at most one batch of documents
    await addMarker(db, {
      kind: "stage_failure",
      targetType: "document",
      targetId: documentId,
      message,
    });
  }
};

/** One per event (D24): the single writer that integrates new reporting into its event. */
export class EventIntegrator
  extends DurableObject<Env>
  implements EventIntegratorRpc
{
  // Alarms and corrections both rewrite the event; they never interleave.
  private readonly serialize = createSerializer();

  // A version's objects are named under its key, so each one works on its own version's ledger.
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, ledgerEnv(env, keyOfObjectName(ctx.id.name)));
  }

  async enqueue(item: PendingItem): Promise<void> {
    const pending =
      (await this.ctx.storage.get<PendingItem[]>("pending")) ?? [];
    if (!pending.some((p) => itemKey(p) === itemKey(item))) {
      pending.push(item);
      await this.ctx.storage.put("pending", pending);
    }
    await this.due("flushAt", Date.now() + (await this.delayFor(item)));
  }

  correct(request: unknown): Promise<unknown> {
    return this.serialize(() =>
      applyEventCorrection(createServices(this.env), request)
    );
  }

  labelled(eventId: string, changed: boolean): Promise<void> {
    return this.serialize(async () => {
      const waiting = await this.ctx.storage.get<number>("narrateAt");
      if (changed || waiting !== undefined) {
        await this.scheduleNarration(eventId);
      }
    });
  }

  alarm(): Promise<void> {
    return this.serialize(async () => {
      const now = Date.now();
      const flushAt = await this.ctx.storage.get<number>("flushAt");
      if ((flushAt ?? 0) <= now) {
        await this.ctx.storage.delete("flushAt");
        await this.flush();
      }
      const narrateAt = await this.ctx.storage.get<number>("narrateAt");
      if (narrateAt !== undefined && narrateAt <= now) {
        await this.ctx.storage.delete("narrateAt");
        await this.narrate();
      }
      await this.arm();
    });
  }

  // One alarm serves both kinds of work: it is set for whichever is due first.
  private async due(key: "flushAt" | "narrateAt", at: number) {
    const current = await this.ctx.storage.get<number>(key);
    if (current === undefined || at < current) {
      await this.ctx.storage.put(key, at);
    }
    await this.arm();
  }

  private async arm() {
    const scheduled = await Promise.all([
      this.ctx.storage.get<number>("flushAt"),
      this.ctx.storage.get<number>("narrateAt"),
    ]);
    const times = scheduled.filter((t): t is number => t !== undefined);
    if (times.length === 0) {
      return;
    }
    const next = Math.min(...times);
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current !== next) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  // A pending rewrite only ever moves earlier, so labels arriving pull forward one awaiting them.
  private async scheduleNarration(
    eventId: string,
    settleMs = NARRATE_SETTLE_MS
  ) {
    await this.ctx.storage.put("eventId", eventId);
    const narratedAt = (await this.ctx.storage.get<number>("narratedAt")) ?? 0;
    await this.due(
      "narrateAt",
      Math.max(Date.now() + settleMs, narratedAt + NARRATE_INTERVAL_MS)
    );
  }

  // A failed narration leaves the previous account standing; the next material change retries.
  private async narrate() {
    const eventId = await this.ctx.storage.get<string>("eventId");
    if (!eventId) {
      return;
    }
    const services = createServices(this.env);
    try {
      await narrateEvent(services, eventId);
      await this.ctx.storage.put("narratedAt", Date.now());
    } catch (error) {
      console.error("narration failed", eventId, error);
      await addMarker(services.db, {
        kind: isRefusal(error) ? "refusal" : "stage_failure",
        targetType: "event",
        targetId: eventId,
        message: `Narration failed: ${errorText(error)}`.slice(
          0,
          MESSAGE_CHARS
        ),
      });
    }
  }

  // Speed matters for the first report of a happening and for an escalation, not for the
  // fortieth report on a busy event: those wait for the normal batch, which costs one plan.
  private async delayFor(item: PendingItem): Promise<number> {
    // Recaps of the same past event accumulate into one plan; news on the event flushes them sooner.
    if (item.background) {
      return BACKGROUND_DELAY_MS;
    }
    const { db } = createServices(this.env);
    const [current] = await db
      .select({ impact: event.impact, documents: event.documentCount })
      .from(event)
      .where(eq(event.id, item.eventId))
      .limit(1);
    // Document counts are written by integration, so zero means nothing has been integrated yet.
    if (!current || current.documents === 0) {
      return isUrgent(item.impact) ? URGENT_DELAY_MS : NEW_EVENT_DELAY_MS;
    }
    const escalates =
      impacts.indexOf(item.impact) > impacts.indexOf(current.impact);
    return escalates && isUrgent(item.impact) ? URGENT_DELAY_MS : DEBOUNCE_MS;
  }

  private async flush(): Promise<void> {
    const pending =
      (await this.ctx.storage.get<PendingItem[]>("pending")) ?? [];
    const batch = pending.slice(0, MAX_BATCH);
    const [first] = batch;
    if (!first) {
      return;
    }
    const services = createServices(this.env);
    const [current] = await services.db
      .select({ mergedInto: event.mergedInto })
      .from(event)
      .where(eq(event.id, first.eventId))
      .limit(1);
    if (current?.mergedInto) {
      await this.forward(services, first.eventId, current.mergedInto, pending);
      return;
    }
    try {
      const result = await integrateEvent(services, first.eventId, batch);
      await this.ctx.storage.put("failures", 0);
      if (result.narrate) {
        await this.scheduleNarration(
          first.eventId,
          result.assessing ? AWAIT_LABELS_MS : NARRATE_SETTLE_MS
        );
      }
    } catch (error) {
      console.error("integration failed", first.eventId, error);
      const failures =
        ((await this.ctx.storage.get<number>("failures")) ?? 0) + 1;
      await this.ctx.storage.put("failures", failures);
      if (failures < MAX_FAILURES) {
        await this.due("flushAt", Date.now() + RETRY_BASE_MS * 2 ** failures);
        return;
      }
      await giveUp(services, batch, error, failures);
      await this.ctx.storage.put("failures", 0);
    }
    // New items may have arrived while integrating.
    const done = new Set(batch.map(itemKey));
    const remaining = (
      (await this.ctx.storage.get<PendingItem[]>("pending")) ?? []
    ).filter((p) => !done.has(itemKey(p)));
    await this.ctx.storage.put("pending", remaining);
    if (remaining.length > 0) {
      await this.due("flushAt", Date.now() + NEXT_BATCH_DELAY_MS);
    }
  }

  // A merged event's reporting belongs to the event it was merged into.
  private async forward(
    services: Services,
    from: string,
    into: string,
    pending: PendingItem[]
  ) {
    await services.db.run(
      sql`update or ignore event_document set event_id = ${into} where event_id = ${from}`
    );
    const target = this.env.INTEGRATOR.getByName(into, EUROPE);
    for (const item of pending) {
      // Placement linked against the merged event: every claim is compared again there.
      // oxlint-disable-next-line no-await-in-loop -- keep forwarding order
      await target.enqueue({ ...item, eventId: into, links: null, seenAt: 0 });
    }
    await this.ctx.storage.delete(["pending", "flushAt", "narrateAt"]);
  }
}
