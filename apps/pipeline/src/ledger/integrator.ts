import { document } from "@world-ledger/db/schema/ingest";
import { event, impacts } from "@world-ledger/db/schema/ledger";
import { DurableObject } from "cloudflare:workers";
import { and, eq, inArray, sql } from "drizzle-orm";

import { applyEventCorrection } from "../corrections";
import { addMarker } from "../markers";
import { createServices } from "../services";
import type { Services } from "../services";
import { integrateEvent } from "./integrate";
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

  async enqueue(item: PendingItem): Promise<void> {
    const pending =
      (await this.ctx.storage.get<PendingItem[]>("pending")) ?? [];
    if (!pending.some((p) => itemKey(p) === itemKey(item))) {
      pending.push(item);
      await this.ctx.storage.put("pending", pending);
    }
    const target = Date.now() + (await this.delayFor(item));
    const current = await this.ctx.storage.getAlarm();
    if (current === null || target < current) {
      await this.ctx.storage.setAlarm(target);
    }
  }

  correct(request: unknown): Promise<unknown> {
    return this.serialize(() =>
      applyEventCorrection(createServices(this.env), request)
    );
  }

  alarm(): Promise<void> {
    return this.serialize(() => this.flush());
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
      await integrateEvent(services, first.eventId, batch);
      await this.ctx.storage.put("failures", 0);
    } catch (error) {
      console.error("integration failed", first.eventId, error);
      const failures =
        ((await this.ctx.storage.get<number>("failures")) ?? 0) + 1;
      await this.ctx.storage.put("failures", failures);
      if (failures < MAX_FAILURES) {
        await this.ctx.storage.setAlarm(
          Date.now() + RETRY_BASE_MS * 2 ** failures
        );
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
      await this.ctx.storage.setAlarm(Date.now() + NEXT_BATCH_DELAY_MS);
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
    const target = this.env.INTEGRATOR.getByName(into);
    for (const item of pending) {
      // oxlint-disable-next-line no-await-in-loop -- keep forwarding order
      await target.enqueue({ ...item, eventId: into });
    }
    await this.ctx.storage.delete("pending");
  }
}
