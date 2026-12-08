import { ORPCError, call } from "@orpc/server";
import type { Context } from "@world-ledger/api/context";
import { appRouter } from "@world-ledger/api/routers/index";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedLedger } from "../src/seed-ledger.ts";

// Reading needs no account, and nothing else is open. The reader's views answer a caller with no
// session; every other procedure in the API refuses one, and refuses a signed-in reader who is not
// the owner. The second half walks the whole router, so a procedure added later is covered without
// being listed here.

const STORY = "st_egypt_saudi";
let local: LocalD1;

type Session = NonNullable<Context["session"]>;

const contextOf = (session: Context["session"]): Context => ({
  db: local.db,
  session,
  pipeline: () => Promise.reject(new Error("The pipeline was called")),
  readObject: () => Promise.reject(new Error("The bucket was read")),
});

const anyone = () => ({ context: contextOf(null) });

// A signed-in reader: any role but the owner's.
const reader = { user: { id: "u_reader", role: "reader" } } as Session;

interface Procedure {
  "~orpc": unknown;
}

const isProcedure = (node: unknown): node is Procedure =>
  typeof node === "object" && node !== null && "~orpc" in node;

/** Every procedure under a router, by its dotted path. */
const proceduresOf = (
  node: unknown,
  path: string[] = []
): [string, Procedure][] => {
  if (isProcedure(node)) {
    return [[path.join("."), node]];
  }
  if (typeof node !== "object" || node === null) {
    return [];
  }
  return Object.entries(node).flatMap(([key, child]) =>
    proceduresOf(child, [...path, key])
  );
};

const OPEN = (path: string) =>
  path === "healthCheck" || path.startsWith("reader.");

const closed = proceduresOf(appRouter).filter(([path]) => !OPEN(path));

const refusal = async (
  procedure: Procedure,
  session: Context["session"]
): Promise<string> => {
  try {
    await call(procedure as never, {} as never, {
      context: contextOf(session),
    });
  } catch (error) {
    return error instanceof ORPCError ? error.code : String(error);
  }
  return "answered";
};

beforeAll(async () => {
  local = await localD1();
  await seedLedger(local, 0);
}, 60_000);

afterAll(async () => {
  await local.dispose();
});

describe("a reader with no account", () => {
  it("reads home", async () => {
    const home = await call(appRouter.reader.home, undefined, anyone());
    expect(home.top.length).toBeGreaterThan(0);
  });

  it("reads a story", async () => {
    const view = await call(appRouter.reader.story, { id: STORY }, anyone());
    expect(view.id).toBe(STORY);
  });

  it("reads the method page, the graph and search", async () => {
    const [method, graph, search] = await Promise.all([
      call(appRouter.reader.method, undefined, anyone()),
      call(appRouter.reader.graph, {}, anyone()),
      call(appRouter.reader.search, { q: "Saudi" }, anyone()),
    ]);
    expect(method).toBeDefined();
    expect(graph.nodes.length).toBeGreaterThan(0);
    expect(search).toBeDefined();
  });

  it("is told the ledger is paused, and as of when", async () => {
    const status = await call(appRouter.reader.status, undefined, anyone());
    expect(status.live).toBe(false);
    expect(status.asOf).toBeGreaterThan(Date.UTC(2026, 9, 1));
  });
});

describe("everything but reading", () => {
  it("is more than a handful of procedures", () => {
    expect(closed.length).toBeGreaterThan(40);
  });

  it.each(closed)("%s refuses a caller with no session", async (_, proc) => {
    expect(await refusal(proc, null)).toBe("UNAUTHORIZED");
  });

  it.each(closed)(
    "%s refuses a reader who is not the owner",
    async (_, proc) => {
      expect(await refusal(proc, reader)).toBe("FORBIDDEN");
    }
  );
});
