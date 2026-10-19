import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { llmCall } from "@world-ledger/db/schema/ledger";
import { isLiveProcessing } from "@world-ledger/db/settings";
import { newId } from "@world-ledger/ledger/ids";
import { createLlm } from "@world-ledger/llm/client";
import type { Llm } from "@world-ledger/llm/client";

export interface Services {
  env: Env;
  // The version's own database, and the core one that holds sources, the gold set and settings
  // shared by every version (one and the same for the primary).
  db: Database;
  core: Database;
  llm: Llm;
}

export const hasLlm = (env: Env): boolean => env.ANTHROPIC_API_KEY.length > 0;
export const hasOpenRouter = (env: Env): boolean =>
  env.OPENROUTER_API_KEY.length > 0;

// The switch for unattended spend: when off, nothing starts processing a document on its own.
// Admin actions (processing chosen documents or the backlog, evaluation runs, corrections) still
// call the model.
export const autoProcessing = async ({ env, db }: Services): Promise<boolean> =>
  hasLlm(env) && (await isLiveProcessing(db));

export const createServices = (env: Env): Services => {
  const db = createDb(env);
  const core = env.CORE ? createDb({ DB: env.CORE }) : db;
  const llm = createLlm({
    apiKey: env.ANTHROPIC_API_KEY,
    baseURL: env.ANTHROPIC_BASE_URL,
    record: async (call) => {
      await db.insert(llmCall).values({ id: newId("llm"), ...call });
    },
  });
  return { env, db, core, llm };
};
