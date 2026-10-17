import type { VectorRecord } from "../vectors";

export type TaskMessage =
  | { kind: "assess_claim"; claimId: string }
  | { kind: "match_thesis"; claimId: string }
  | { kind: "assess_thesis"; thesisId: string }
  // Vector writes are rate limited: they retry on the queue, off the integrator's path.
  | {
      kind: "index_vectors";
      index: "event" | "claim";
      records: VectorRecord[];
    };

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
  return { targetType: "claim", targetId: task.claimId };
};

const SEND_BATCH_LIMIT = 100;

export const enqueueTasks = async (
  queue: Queue<TaskMessage>,
  tasks: TaskMessage[]
): Promise<void> => {
  for (let i = 0; i < tasks.length; i += SEND_BATCH_LIMIT) {
    // oxlint-disable-next-line no-await-in-loop -- sendBatch accepts at most 100 messages
    await queue.sendBatch(
      tasks.slice(i, i + SEND_BATCH_LIMIT).map((body) => ({ body }))
    );
  }
};
