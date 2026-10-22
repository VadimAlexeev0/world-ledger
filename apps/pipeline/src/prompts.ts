import type { Database } from "@world-ledger/db";
import { SHIPPED_PROMPTS } from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import { liveRevision } from "@world-ledger/store/prompts/history";

// The prompt an agent runs with (LEARNING-PLAN.md §6.1): its live revision, read at each session's
// start inside a step, so a replayed session runs the same text. Before the history is seeded, the
// code's prompts, with no revision.

export interface SessionPrompt {
  revision: string | null;
  parts: Record<string, string>;
}

export const livePrompt = async (
  db: Database,
  agent: PlaygroundAgent
): Promise<SessionPrompt> => {
  const live = await liveRevision(db, agent);
  return live
    ? { revision: live.id, parts: live.parts }
    : { revision: null, parts: { ...SHIPPED_PROMPTS[agent].parts } };
};
