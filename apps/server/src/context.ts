import { ORPCError } from "@orpc/server";
import type {
  Context as ApiContext,
  SiteVersion,
} from "@world-ledger/api/context";
import { createDb } from "@world-ledger/db";
import { ledgerKey, siteVersion } from "@world-ledger/db/ledgers";
import type { LedgerSlot } from "@world-ledger/db/schema/app";
import type { Context as HonoContext } from "hono";

import { ENV } from "./env.server";
import { createAuth, getDb } from "./services";

export interface CreateContextOptions {
  context: HonoContext;
}

const CONFLICT = 409;
const SERVER_ERROR = 500;
// Tells the pipeline which ledger version an admin action is for.
const LEDGER_HEADER = "x-ledger";

// The pipeline Worker owns writes that touch queues, vectors and Durable Objects.
const pipelineCall =
  (ledger: string) =>
  async (path: string, body?: unknown): Promise<unknown> => {
    const response = await ENV.PIPELINE.fetch(
      new Request(`https://pipeline${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [LEDGER_HEADER]: ledger,
        },
        body: JSON.stringify(body ?? {}),
      })
    );
    const result = (await response.json()) as { error?: string };
    if (!response.ok) {
      const message =
        result.error ?? `Pipeline ${path} failed with ${response.status}`;
      // A refused request (e.g. reprocessing a placed document) reaches the client as such, and a
      // failure keeps its reason: a plain Error would reach the admin as "Internal server error".
      if (response.status >= SERVER_ERROR) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", { message });
      }
      throw new ORPCError(
        response.status === CONFLICT ? "CONFLICT" : "BAD_REQUEST",
        { message }
      );
    }
    return result;
  };

const readBody = async (key: string): Promise<string | null> => {
  const object = await ENV.DOCUMENTS.get(key);
  return object ? object.text() : null;
};

const ledgerDatabase = (slot: LedgerSlot): D1Database => {
  if (slot === "b") {
    return ENV.LEDGER_B;
  }
  if (slot === "c") {
    return ENV.LEDGER_C;
  }
  return ENV.DB;
};

const versionDb = (slot: LedgerSlot) => createDb({ DB: ledgerDatabase(slot) });

// The site's version changes rarely; an isolate rereads it at most every 30 seconds, and at once
// after this isolate switches it.
const SITE_TTL_MS = 30_000;
let cached: { at: number; site: SiteVersion } | null = null;

const forgetSite = () => {
  cached = null;
};

const readSite = async (): Promise<SiteVersion> => {
  if (cached && Date.now() - cached.at < SITE_TTL_MS) {
    return cached.site;
  }
  const version = await siteVersion(getDb());
  const site = {
    slot: version.slot,
    key: ledgerKey(version),
    name: version.name,
  };
  cached = { at: Date.now(), site };
  return site;
};

export const createContext = async ({
  context,
}: CreateContextOptions): Promise<ApiContext> => {
  // Accounts, invites, sources and the gold set live in the core; the ledger the site reads is
  // the chosen version's, the admin's pages included.
  const core = getDb();
  const [auth, site] = await Promise.all([createAuth(core), readSite()]);
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  return {
    core,
    db: site.slot === "a" ? core : versionDb(site.slot),
    site,
    session,
    pipeline: pipelineCall(site.key),
    versionDb,
    versionPipeline: pipelineCall,
    forgetSite,
    readBody,
  };
};
