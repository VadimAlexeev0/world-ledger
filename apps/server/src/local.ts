// The server on this machine, for local development and visual QA (ARCHITECTURE.md §9): the same
// oRPC router and auth as the Worker, over the local D1 the seed fills. Node only, never deployed;
// it touches no remote resource.
//
// usage: pnpm --filter server dev:local   (after pnpm --filter @world-ledger/qa seed)
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { serve } from "@hono/node-server";
import { ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Context as ApiContext } from "@world-ledger/api/context";
import { appRouter } from "@world-ledger/api/routers/index";
import { createAuth } from "@world-ledger/auth";
import { LOCAL_D1_DIR, localD1 } from "@world-ledger/db/local";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { WebSocketServer } from "ws";

const PORT = 3000;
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

// Owner actions run in the pipeline Worker, which the local stack does not run.
const pipeline = (path: string): Promise<unknown> =>
  Promise.reject(
    new ORPCError("SERVICE_UNAVAILABLE", {
      message: `The pipeline is not running locally (${path})`,
    })
  );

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
    readObject: () => Promise.resolve(null),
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

const server = serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(
    `local server on http://localhost:${info.port}, D1 at ${LOCAL_D1_DIR}`
  );
});

// The reader holds a socket open for live pings (FeedHub on the Worker). Nothing changes the local
// ledger while it is open, so the socket only stays quiet.
const sockets = new WebSocketServer({ noServer: true });
server.on("upgrade", (request: IncomingMessage, socket: Duplex, head) => {
  if (request.url?.startsWith("/feed")) {
    sockets.handleUpgrade(request, socket, head, (ws) => {
      ws.on("message", () => {
        // Keep-alive pings need no answer.
      });
    });
    return;
  }
  socket.destroy();
});
