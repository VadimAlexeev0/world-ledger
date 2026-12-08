import { caseScopes, faultKinds } from "@world-ledger/domain/vocabulary";
import { z } from "zod";

// The owner's why (LEARNING-PLAN.md §3): required on every action, so no path skips it.

const MIN_REASON = 3;
const MAX_REASON = 4000;

export const whySchema = z.object({
  reason: z.string().trim().min(MIN_REASON).max(MAX_REASON),
  fault: z.enum(faultKinds),
  scope: z.enum(caseScopes),
});
