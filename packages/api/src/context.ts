import type { Session } from "@world-ledger/auth";
import type { Database } from "@world-ledger/db";
import type { LedgerSlot } from "@world-ledger/db/schema/app";

// Admin actions that run in the pipeline Worker, reached through the server's service binding.
export type PipelineCall = (path: string, body?: unknown) => Promise<unknown>;

/** The ledger version every page reads (AGENTIC-PLAN §2). */
export interface SiteVersion {
  slot: LedgerSlot;
  key: string;
  name: string;
}

export interface Context {
  session: Session | null;
  // Accounts, invites, sources, the gold set and the ledger versions.
  core: Database;
  // The site version's ledger; the core itself while that is the primary.
  db: Database;
  site: SiteVersion;
  // Calls the pipeline for the site version.
  pipeline: PipelineCall;
  // Any version's ledger and pipeline, for the Versions page.
  versionDb: (slot: LedgerSlot) => Database;
  versionPipeline: (key: string) => PipelineCall;
  // Drops this isolate's cached site version after the switch moves.
  forgetSite: () => void;
  readBody: (key: string) => Promise<string | null>;
}
