import type { WikidataItems } from "@world-ledger/agents/wikidata/search";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import { describe, expect, it } from "vitest";

import { itemFor } from "../src/profile/dossier";
import type { EntityRow } from "../src/profile/dossier";

const NOW = Date.UTC(2026, 11, 8, 22);
const HOUR = 3_600_000;

const item = (country: string): WikidataItem => ({
  qid: "Q1",
  label: "Sergei Shoigu",
  description: null,
  aliases: [],
  country,
  coordinates: null,
  images: [],
  facts: [],
});

const row = (country: string): EntityRow => ({
  id: "ent_1",
  name: "Sergei Shoigu",
  type: "person",
  qid: "Q1",
  description: null,
  wikidataDescription: null,
  wikidata: JSON.stringify(item(country)),
  enrichedAt: NOW - HOUR,
  mergedInto: null,
  visibility: "visible",
});

const reading = (country: string): WikidataItems => ({
  item: (qid) => Promise.resolve({ ...item(country), qid }),
});

describe("itemFor", () => {
  // findings.md §10: an item stored before withdrawn codes were passed over kept "SU".
  it("reads an item again when its stored country no longer exists", async () => {
    const found = await itemFor(row("SU"), reading("RU"), NOW);
    expect(found?.country).toBe("RU");
  });

  it("keeps a fresh stored item otherwise", async () => {
    const found = await itemFor(row("RU"), reading("GB"), NOW);
    expect(found?.country).toBe("RU");
  });
});
