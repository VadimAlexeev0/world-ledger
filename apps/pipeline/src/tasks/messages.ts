export type TaskMessage =
  | { kind: "assess_claim"; claimId: string }
  | { kind: "match_thesis"; claimId: string }
  | { kind: "assess_thesis"; thesisId: string };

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
