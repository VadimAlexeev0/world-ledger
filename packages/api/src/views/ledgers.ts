import { z } from "zod";

// The console's Ledger tab (design.md §13.7), as the pipeline reports it.

const countsSchema = z.object({
  stories: z.number(),
  claims: z.number(),
  entities: z.number(),
  documents: z.number(),
});

export const ledgersPageSchema = z.object({
  current: countsSchema.nullable(),
  job: z
    .object({
      id: z.string(),
      kind: z.enum(["save", "fresh", "restore"]),
      name: z.string(),
      restoreId: z.string().optional(),
      stage: z.enum(["saving", "emptying", "restoring", "done", "failed"]),
      done: z.number(),
      total: z.number(),
      startedAt: z.number(),
      endedAt: z.number().optional(),
      savedId: z.string().optional(),
      error: z.string().optional(),
    })
    .nullable(),
  saved: z.array(
    countsSchema.extend({
      id: z.string(),
      name: z.string(),
      at: z.number(),
      bytes: z.number(),
    })
  ),
});

export type LedgersPage = z.infer<typeof ledgersPageSchema>;
