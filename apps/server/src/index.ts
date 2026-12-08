import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { ZodToJsonSchemaConverter } from "@orpc/zod/zod4";
import { appRouter } from "@world-ledger/api/routers/index";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { createContext } from "./context";
import { ENV } from "./env.server";
import { createAuth } from "./services";

const SERVICE_UNAVAILABLE = 503;

const app = new Hono();

app.use(logger());
app.use(
  "/*",
  cors({
    origin: ENV.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);

app.on(["POST", "GET"], "/api/auth/*", async (c) => {
  const auth = await createAuth();
  return auth.handler(c.req.raw);
});

export const apiHandler = new OpenAPIHandler(appRouter, {
  plugins: [
    new OpenAPIReferencePlugin({
      schemaConverters: [new ZodToJsonSchemaConverter()],
    }),
  ],
  interceptors: [
    // oxlint-disable-next-line promise/prefer-await-to-callbacks -- oRPC interceptor hook, not a Node-style callback
    onError((error) => {
      console.error(error);
    }),
  ],
});

export const rpcHandler = new RPCHandler(appRouter, {
  interceptors: [
    // oxlint-disable-next-line promise/prefer-await-to-callbacks -- oRPC interceptor hook, not a Node-style callback
    onError((error) => {
      console.error(error);
    }),
  ],
});

// Live ledger pings for signed-in readers, relayed to the pipeline's FeedHub. A reader with no
// account holds no socket: reading is open to anyone, a held connection is not.
app.get("/feed", async (c) => {
  const auth = await createAuth();
  // A failed session lookup is transient (D1 hiccup): 503 lets the client reconnect with backoff.
  const session = await auth.api
    .getSession({ headers: c.req.raw.headers })
    .catch((error: unknown) => {
      console.error("feed session lookup failed", error);
    });
  if (session === undefined) {
    return c.text("Unavailable", SERVICE_UNAVAILABLE);
  }
  if (!session) {
    return c.text("Unauthorized", 401);
  }
  return ENV.PIPELINE.fetch(new Request("https://pipeline/feed", c.req.raw));
});

app.use("/*", async (c, next) => {
  const context = await createContext({ context: c });

  const rpcResult = await rpcHandler.handle(c.req.raw, {
    prefix: "/rpc",
    context,
  });

  if (rpcResult.matched) {
    return c.newResponse(rpcResult.response.body, rpcResult.response);
  }

  const apiResult = await apiHandler.handle(c.req.raw, {
    prefix: "/api-reference",
    context,
  });

  if (apiResult.matched) {
    return c.newResponse(apiResult.response.body, apiResult.response);
  }

  return next();
});

app.get("/", (c) => c.text("OK"));

export default app;
