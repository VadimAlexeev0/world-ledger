import { ORPCError } from "@orpc/server";
import type { Context as ApiContext } from "@world-ledger/api/context";
import type { Context as HonoContext } from "hono";

import { ENV } from "./env.server";
import { createAuth, getDb } from "./services";

export interface CreateContextOptions {
  context: HonoContext;
}

const CONFLICT = 409;
const SERVER_ERROR = 500;

// The pipeline Worker owns writes that touch the Ledger writer, Workflows and queues.
const pipeline = async (path: string, body?: unknown): Promise<unknown> => {
  const response = await ENV.PIPELINE.fetch(
    new Request(`https://pipeline${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    })
  );
  const result = (await response.json()) as { error?: string };
  if (!response.ok) {
    const message =
      result.error ?? `Pipeline ${path} failed with ${response.status}`;
    // A refused request reaches the client as such, and a failure keeps its reason: a plain
    // Error would reach the owner as "Internal server error".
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

const readObject = async (key: string): Promise<string | null> => {
  const object = await ENV.DOCUMENTS.get(key);
  return object ? object.text() : null;
};

export const createContext = async ({
  context,
}: CreateContextOptions): Promise<ApiContext> => {
  const db = getDb();
  const auth = await createAuth(db);
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  return { db, session, pipeline, readObject };
};
