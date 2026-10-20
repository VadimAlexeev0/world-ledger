import type { RouterClient } from "@orpc/server";

import { publicProcedure } from "../index";
import { ownerRouter } from "./owner";
import { readerRouter } from "./reader";

export const appRouter = {
  healthCheck: publicProcedure.handler(() => "OK"),
  reader: readerRouter,
  owner: ownerRouter,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
