import { z } from "zod";

// Whether the ledger is being added to. A reader told nothing would take a paused ledger's newest
// story for today's news; what they are told is format.ts's pausedNote.

export const ledgerStatusSchema = z.object({
  // Whether documents are read as they arrive. Off, the ledger grows only when the owner has
  // chosen documents read.
  live: z.boolean(),
  // When the newest story last moved, or null while the ledger holds none.
  asOf: z.number().nullable(),
});
export type LedgerStatus = z.infer<typeof ledgerStatusSchema>;
