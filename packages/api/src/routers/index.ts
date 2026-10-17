import type { RouterClient } from "@orpc/server";

import { publicProcedure } from "../index";
import { adminRouter } from "./admin";
import { ledgerRouter } from "./ledger";

export const appRouter = {
  healthCheck: publicProcedure.handler(() => "OK"),
  ledger: ledgerRouter,
  admin: adminRouter,
};
export type AppRouter = typeof appRouter;
export type AppRouterClient = RouterClient<typeof appRouter>;
