import type { Session } from "@world-ledger/auth";
import type { Database } from "@world-ledger/db";

// Admin actions that run in the pipeline Worker, reached through the server's service binding.
export type PipelineCall = (path: string, body?: unknown) => Promise<unknown>;

export interface Context {
  session: Session | null;
  db: Database;
  pipeline: PipelineCall;
  readBody: (key: string) => Promise<string | null>;
}
