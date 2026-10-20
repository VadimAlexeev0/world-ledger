import type { Session } from "@world-ledger/auth";
import type { Database } from "@world-ledger/db";

// Owner actions that run in the pipeline Worker, reached through the server's service binding.
export type PipelineCall = (path: string, body?: unknown) => Promise<unknown>;

export interface Context {
  session: Session | null;
  db: Database;
  pipeline: PipelineCall;
  // An object from the documents bucket: bodies, transcripts and page projections.
  readObject: (key: string) => Promise<string | null>;
}
