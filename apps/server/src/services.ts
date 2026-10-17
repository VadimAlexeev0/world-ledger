import { createAuth as createConfiguredAuth } from "@world-ledger/auth";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";

import { ENV } from "./env.server";

export const getDb = (): Database => createDb(ENV);
export const createAuth = async (database?: Database) =>
  createConfiguredAuth(ENV, database ?? (await getDb()));
