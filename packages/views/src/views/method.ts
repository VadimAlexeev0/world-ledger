import { z } from "zod";

import { standingSchema } from "./base";

// The method page (UI milestone 6): how verification works, with the ledger's own numbers and a
// recent claim for each standing.

export const methodViewSchema = z.object({
  // Judged claims in each standing, and a recent one to open.
  standings: z.array(
    z.object({
      standing: standingSchema,
      claims: z.number(),
      example: z
        .object({
          claimId: z.string(),
          proposition: z.string(),
          storyId: z.string(),
          eventId: z.string(),
        })
        .nullable(),
    })
  ),
  // The blocs the sources fall in, with how many active sources each has.
  blocs: z.array(z.object({ bloc: z.string(), sources: z.number() })),
  rulesVersion: z.string(),
});
export type MethodView = z.infer<typeof methodViewSchema>;
