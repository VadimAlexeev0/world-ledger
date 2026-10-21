import { createReader } from "../src/reader";
import { editorial } from "./editorial";
import { fromFixture } from "./legacy";
import { quantityPatches } from "./quantities";
import raw from "./records.json";

// A small ledger captured from canary, with editions written by hand to the editors' contract.
const fixture = fromFixture(raw, editorial, quantityPatches);

export const fixtureRecords = fixture.records;
export const fixtureEditorial = fixture.editorial;
export const fixtureReader = createReader(fixtureRecords, fixtureEditorial);
