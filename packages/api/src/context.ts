import type { Session } from "@world-ledger/auth";
import type { Database } from "@world-ledger/db";

export type Context = {
  session: Session | null;
  db: Database;
};
