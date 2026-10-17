import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { llmCall } from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/ledger/ids";
import { createLlm } from "@world-ledger/llm/client";
import type { Llm } from "@world-ledger/llm/client";

export interface Services {
  env: Env;
  db: Database;
  llm: Llm;
}

export const hasLlm = (env: Env): boolean => env.ANTHROPIC_API_KEY.length > 0;

export const createServices = (env: Env): Services => {
  const db = createDb(env);
  const llm = createLlm({
    apiKey: env.ANTHROPIC_API_KEY,
    baseURL: env.ANTHROPIC_BASE_URL,
    record: async (call) => {
      await db.insert(llmCall).values({ id: newId("llm"), ...call });
    },
  });
  return { env, db, llm };
};
