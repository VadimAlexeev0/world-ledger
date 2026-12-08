import { ORPCError, os } from "@orpc/server";

import type { Context } from "./context";

export const o = os.$context<Context>();

// Answers anyone, signed in or not: the reader's views (routers/reader.ts).
export const publicProcedure = o;

const requireAuth = o.middleware(({ context, next }) => {
  if (!context.session?.user) {
    throw new ORPCError("UNAUTHORIZED");
  }
  return next({
    context: {
      session: context.session,
    },
  });
});

const protectedProcedure = publicProcedure.use(requireAuth);

// The owner signs in with the admin role (architecture.md §6).
export const isOwner = (session: Context["session"]): boolean =>
  session?.user.role === "admin";

const requireOwner = o.middleware(({ context, next }) => {
  if (context.session?.user.role !== "admin") {
    throw new ORPCError("FORBIDDEN");
  }
  return next({ context: { session: context.session } });
});

export const ownerProcedure = protectedProcedure.use(requireOwner);
