import type { VectorRecord } from "../vectors";

// `ledger` names the version the work belongs to; untagged work is the primary's.
export type TaskMessage =
  // An event's claims are judged together: one call shares the event's context (§6.9).
  (
    | { kind: "assess_claims"; eventId: string; claimIds: string[] }
    | { kind: "match_thesis"; claimId: string }
    | { kind: "assess_thesis"; thesisId: string }
    // Vector writes are rate limited: they retry on the queue, off the integrator's path.
    | {
        kind: "index_vectors";
        index: "event" | "claim";
        records: VectorRecord[];
      }
  ) & { ledger?: string };

/** The ledger record a task is about, for markers. */
export const taskTarget = (
  task: TaskMessage
): { targetType: "claim" | "thesis" | "event"; targetId: string } => {
  if (task.kind === "assess_thesis") {
    return { targetType: "thesis", targetId: task.thesisId };
  }
  if (task.kind === "index_vectors") {
    return { targetType: task.index, targetId: task.records[0]?.id ?? "" };
  }
  if (task.kind === "assess_claims") {
    return { targetType: "event", targetId: task.eventId };
  }
  return { targetType: "claim", targetId: task.claimId };
};

const SEND_BATCH_LIMIT = 100;

// Thesis reassessment waits for evidence to settle: a burst of links costs one assessment,
// because each queued run after the first finds its basis already current.
export const THESIS_SETTLE_SECONDS = 600;

// New claims are assessed at once; reassessing an existing claim waits this long for more reports.
export const ASSESS_SETTLE_SECONDS = 300;

export const enqueueTasks = async (
  queue: Queue<TaskMessage>,
  tasks: TaskMessage[],
  options?: QueueSendBatchOptions
): Promise<void> => {
  for (let i = 0; i < tasks.length; i += SEND_BATCH_LIMIT) {
    // oxlint-disable-next-line no-await-in-loop -- sendBatch accepts at most 100 messages
    await queue.sendBatch(
      tasks.slice(i, i + SEND_BATCH_LIMIT).map((body) => ({ body })),
      options
    );
  }
};
