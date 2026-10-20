import { createReader } from "../src/ledger";
import type { LedgerRecords } from "../src/records";
import { editorial } from "./editorial";
import { quantityPatches } from "./quantities";
import raw from "./records.json";

const records = raw as unknown as LedgerRecords;

export const fixtureRecords: LedgerRecords = {
  ...records,
  claims: records.claims.map((c) =>
    c.quantity ? c : { ...c, quantity: quantityPatches[c.id] ?? null }
  ),
};

export { editorial as fixtureEditorial } from "./editorial";

export const fixtureReader = createReader(fixtureRecords, editorial);
