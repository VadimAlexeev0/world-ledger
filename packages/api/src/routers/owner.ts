import { invite } from "@world-ledger/db/schema/app";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { ownerProcedure } from "../index";
import { hiddenOnPageSchema, loadHiddenOnPage } from "../views/hidden";
import { consoleRouter } from "./console";
import { learningRouter } from "./learning";
import { playgroundRouter } from "./playground";
import { promptsRouter } from "./prompts";

const invites = {
  list: ownerProcedure.handler(({ context: { db } }) =>
    db.select().from(invite).orderBy(desc(invite.createdAt))
  ),

  create: ownerProcedure
    .input(z.object({ email: z.email(), role: z.enum(["reader", "admin"]) }))
    .handler(async ({ context: { db, session }, input }) => {
      await db
        .insert(invite)
        .values({
          email: input.email.trim().toLowerCase(),
          role: input.role,
          invitedBy: session.user.id,
        })
        .onConflictDoUpdate({
          target: invite.email,
          set: { role: input.role },
        });
      return { ok: true };
    }),

  remove: ownerProcedure
    .input(z.object({ email: z.string() }))
    .handler(async ({ context: { db }, input }) => {
      await db.delete(invite).where(eq(invite.email, input.email));
      return { ok: true };
    }),
};

export const ownerRouter = {
  invites,
  console: consoleRouter,
  playground: playgroundRouter,
  prompts: promptsRouter,
  learning: learningRouter,
  // What the owner's story or entity page keeps that readers no longer see, to show dimmed.
  hidden: ownerProcedure
    .input(
      z.object({
        kind: z.enum(["story", "entity"]),
        id: z.string().min(1).max(64),
      })
    )
    .output(hiddenOnPageSchema)
    .handler(({ context, input }) => loadHiddenOnPage(context.db, input)),
};
