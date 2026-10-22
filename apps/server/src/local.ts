// The server on this machine, for local development and visual QA (ARCHITECTURE.md §9): the same
// oRPC router and auth as the Worker, over the local D1 the seed fills. Node only, never deployed;
// it touches no remote resource.
//
// usage: pnpm --filter server dev:local   (after pnpm --filter @world-ledger/qa seed)
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import nodePath from "node:path";
import type { Duplex } from "node:stream";

import { serve } from "@hono/node-server";
import { ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Context as ApiContext } from "@world-ledger/api/context";
import { appRouter } from "@world-ledger/api/routers/index";
import { createAuth } from "@world-ledger/auth";
import { LOCAL_D1_DIR, localD1 } from "@world-ledger/db/local";
import { change, event, feedEntry } from "@world-ledger/db/schema/ledger";
import { decideProposal } from "@world-ledger/store/audit/decide";
import { ownerFix } from "@world-ledger/store/audit/owner-fix";
import type { OwnerFixRequest } from "@world-ledger/store/audit/owner-fix";
import { correct, correctableKinds } from "@world-ledger/store/correct";
import { and, desc, eq, gt, max } from "drizzle-orm";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { WebSocketServer } from "ws";
import { z } from "zod";

const PORT = 3000;

// Objects the documents bucket would hold, as files under .local/r2 by key: transcripts and the
// playground's outputs, copied from a stage to read them in the local console. Missing ones read
// as absent, as R2's would.
const LOCAL_R2_DIR =
  process.env.LOCAL_R2_DIR ?? nodePath.join(LOCAL_D1_DIR, "..", "r2");

const readLocalObject = async (key: string): Promise<string | null> => {
  const file = nodePath.resolve(LOCAL_R2_DIR, key);
  if (!file.startsWith(nodePath.resolve(LOCAL_R2_DIR))) {
    return null;
  }
  try {
    return await readFile(file, "utf-8");
  } catch {
    return null;
  }
};
const WEB_ORIGIN = "http://localhost:3001";

const { db } = await localD1(LOCAL_D1_DIR);

// A fixed development secret: sessions it signs are only ever read by this process.
const auth = createAuth(
  {
    BETTER_AUTH_URL: `http://localhost:${PORT}`,
    BETTER_AUTH_SECRET: "world-ledger-local-development-only-secret",
    CORS_ORIGIN: WEB_ORIGIN,
    OWNER_EMAIL: "owner@worldledger.invalid",
    AUTH_COOKIE_PREFIX: "wl-local",
  },
  db,
  ({ to, subject }) => {
    console.log(`mail not sent (local): ${subject} → ${to}`);
    return Promise.resolve();
  }
);

const correctionRequestSchema = z.object({
  key: z.string(),
  author: z.string(),
  subject: z.object({ kind: z.enum(correctableKinds), id: z.string() }),
  action: z.enum(["hide", "delete", "undo"]),
  reason: z.string().nullable(),
});

const decisionRequestSchema = z.object({
  key: z.string(),
  author: z.string(),
  correctionId: z.string(),
  decision: z.enum(["approve", "reject"]),
});

// Owner actions run in the pipeline Worker, which the local stack does not run. A correction, a
// precise fix and a decision on a proposal are done here, with the functions the Ledger writer runs; the write log
// watch below pings open pages after them, as the Ledger does.
const pipeline = async (path: string, body?: unknown): Promise<unknown> => {
  if (path === "/internal/correct") {
    const outcome = await correct(db, correctionRequestSchema.parse(body));
    if ("invalid" in outcome) {
      throw new ORPCError("BAD_REQUEST", {
        message: outcome.invalid.join("; "),
      });
    }
    return outcome.receipt;
  }
  if (path === "/internal/decide") {
    const outcome = await decideProposal(db, decisionRequestSchema.parse(body));
    if ("invalid" in outcome) {
      throw new ORPCError("BAD_REQUEST", {
        message: outcome.invalid.join("; "),
      });
    }
    return outcome.receipt;
  }
  if (path === "/internal/fix") {
    // The API built and checked it; the store checks it again as it writes.
    const outcome = await ownerFix(db, body as OwnerFixRequest);
    if ("invalid" in outcome) {
      throw new ORPCError("BAD_REQUEST", {
        message: outcome.invalid.join("; "),
      });
    }
    return outcome.receipt;
  }
  throw new ORPCError("SERVICE_UNAVAILABLE", {
    message: `The pipeline is not running locally (${path})`,
  });
};

const rpcHandler = new RPCHandler(appRouter, {
  interceptors: [
    // oxlint-disable-next-line promise/prefer-await-to-callbacks -- oRPC interceptor hook, not a Node-style callback
    onError((error) => {
      console.error(error);
    }),
  ],
});

const app = new Hono();

app.use(
  "/*",
  cors({
    origin: WEB_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.use("/rpc/*", async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  const context: ApiContext = {
    db,
    session,
    pipeline,
    readObject: readLocalObject,
  };
  const result = await rpcHandler.handle(c.req.raw, {
    prefix: "/rpc",
    context,
  });
  if (result.matched) {
    return c.newResponse(result.response.body, result.response);
  }
  return next();
});

app.get("/", (c) => c.text("OK"));

// Local only, for QA: files a copy of a story's newest update the feed shows (not background) as
// new, with its change row, so open pages see what a real filing would bring them.
app.post("/dev/update/:storyId", async (c) => {
  const storyId = c.req.param("storyId");
  const [found] = await db
    .select()
    .from(feedEntry)
    .innerJoin(event, eq(event.id, feedEntry.eventId))
    .where(and(eq(feedEntry.storyId, storyId), eq(event.background, false)))
    .orderBy(desc(feedEntry.createdAt))
    .limit(1);
  const latest = found?.feed_entry;
  if (!latest) {
    return c.text(`No updates to copy for ${storyId}`, 404);
  }
  const id = `up_dev_${randomUUID()}`;
  const now = new Date();
  await db.batch([
    db.insert(feedEntry).values({ ...latest, id, createdAt: now }),
    db.insert(change).values({
      kind: "dev_update",
      actor: "local",
      key: id,
      touched: { story: [storyId] },
      createdAt: now,
    }),
  ]);
  return c.json({ id });
});

const server = serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(
    `local server on http://localhost:${info.port}, D1 at ${LOCAL_D1_DIR}`
  );
});

// The reader holds a socket open for live pings (FeedHub on the Worker). Here the server watches the
// write log instead of being told: each new change row pings open pages with the stories it touched,
// as the Ledger DO does in production.
const sockets = new WebSocketServer({ noServer: true });
server.on("upgrade", (request: IncomingMessage, socket: Duplex, head) => {
  if (request.url?.startsWith("/feed")) {
    sockets.handleUpgrade(request, socket, head, (ws) => {
      ws.on("message", (data) => {
        if (String(data) === "ping") {
          ws.send("pong");
        }
      });
    });
    return;
  }
  socket.destroy();
});

const WATCH_MS = 2000;
const [newest] = await db.select({ seq: max(change.seq) }).from(change);
let lastSeq = newest?.seq ?? 0;
const announceChanges = async () => {
  const rows = await db
    .select({ seq: change.seq, touched: change.touched })
    .from(change)
    .where(gt(change.seq, lastSeq))
    .orderBy(change.seq);
  const last = rows.at(-1);
  if (!last) {
    return;
  }
  lastSeq = last.seq;
  const stories = [...new Set(rows.flatMap((r) => r.touched.story ?? []))];
  const message = JSON.stringify({ type: "changed", stories, at: Date.now() });
  for (const client of sockets.clients) {
    client.send(message);
  }
};
setInterval(async () => {
  try {
    await announceChanges();
  } catch (error) {
    // A failed look at the log is tried again on the next tick; it must not stop the server.
    console.error("write log watch failed", error);
  }
}, WATCH_MS);
