import { modelProviders } from "@world-ledger/db/schema/app";
import { z } from "zod";

import { efforts, stages } from "./config";

const MAX_PRICE = 10_000;
const price = z.number().nonnegative().max(MAX_PRICE);

/** A model picked for a version, as the console sends it. */
export const modelChoiceSchema = z.object({
  provider: z.enum(modelProviders),
  model: z.string().trim().min(1).max(200),
  effort: z.enum(efforts).nullable().default(null),
  efforts: z.array(z.string().max(20)).max(10).optional(),
  output: z.enum(["schema", "json"]).optional(),
  tools: z.boolean().optional(),
  price: z
    .object({
      input: price,
      output: price,
      cacheRead: price,
      cacheWrite: price,
    })
    .nullable()
    .default(null),
});

export const modelProfileSchema = z.object({
  all: modelChoiceSchema.optional(),
  stages: z.partialRecord(z.enum(stages), modelChoiceSchema).optional(),
});
