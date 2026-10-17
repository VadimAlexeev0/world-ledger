import { claim, event } from "@world-ledger/db/schema/ledger";
import { DurableObject } from "cloudflare:workers";
import { eq, sql } from "drizzle-orm";

import { addMarker } from "../markers";
import { createServices } from "../services";
import { integrateEvent } from "./integrate";
import type { EventIntegratorRpc, PendingItem } from "./rpc";

const SECOND_MS = 1000;
// Updates are batched per event (D17): high-impact and brand-new events flush sooner.
const URGENT_DELAY_MS = 30 * SECOND_MS;
const NEW_EVENT_DELAY_MS = 60 * SECOND_MS;
const DEBOUNCE_MS = 180 * SECOND_MS;
const NEXT_BATCH_DELAY_MS = 5 * SECOND_MS;
const MAX_BATCH = 8;
const MAX_FAILURES = 4;
const RETRY_BASE_MS = 60 * SECOND_MS;

const itemKey = (item: PendingItem) =>
  `${item.documentId}/${item.occurrenceKey}`;

/** One per event (D24): the single writer that integrates new reporting into its event. */
export class EventIntegrator
  extends DurableObject<Env>
  implements EventIntegratorRpc
{
  async enqueue(item: PendingItem): Promise<void> {
    const pending =
      (await this.ctx.storage.get<PendingItem[]>("pending")) ?? [];
    if (!pending.some((p) => itemKey(p) === itemKey(item))) {
      pending.push(item);
      await this.ctx.storage.put("pending", pending);
    }
    let delay = DEBOUNCE_MS;
    if (item.impact === "high" || item.impact === "critical") {
      delay = URGENT_DELAY_MS;
    } else {
      const { db } = createServices(this.env);
      const [existing] = await db
        .select({ id: claim.id })
        .from(claim)
        .where(eq(claim.eventId, item.eventId))
        .limit(1);
      if (!existing) {
        delay = NEW_EVENT_DELAY_MS;
      }
    }
    const target = Date.now() + delay;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || target < current) {
      await this.ctx.storage.setAlarm(target);
    }
  }

  async alarm(): Promise<void> {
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
      // A merged event's reporting belongs to the event it was merged into.
      const into = current.mergedInto;
      await services.db.run(
        sql`update or ignore event_document set event_id = ${into} where event_id = ${first.eventId}`
      );
      const target = this.env.INTEGRATOR.getByName(into);
      for (const item of pending) {
        // oxlint-disable-next-line no-await-in-loop -- keep forwarding order
        await target.enqueue({ ...item, eventId: into });
      }
      await this.ctx.storage.delete("pending");
      return;
    }
    try {
      await integrateEvent(services, first.eventId, batch);
      await this.ctx.storage.put("failures", 0);
    } catch (error) {
      const failures =
        ((await this.ctx.storage.get<number>("failures")) ?? 0) + 1;
      await this.ctx.storage.put("failures", failures);
      if (failures < MAX_FAILURES) {
        await this.ctx.storage.setAlarm(
          Date.now() + RETRY_BASE_MS * 2 ** failures
        );
        return;
      }
      // Never block the event on one bad batch: drop it from the queue and flag it.
      await addMarker(services.db, {
        kind: "stage_failure",
        targetType: "event",
        targetId: first.eventId,
        message:
          `Integration failed ${failures} times: ${error instanceof Error ? error.message : String(error)}`.slice(
            0,
            500
          ),
        detail: { documents: batch.map(itemKey) },
      });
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
}
