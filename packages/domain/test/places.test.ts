import { describe, expect, it } from "vitest";

import { recognisedName } from "../src/places";

describe("recognised place names", () => {
  it("files a party's name for a place under the recognised one, keeping it in brackets", () => {
    expect(recognisedName("Judea and Samaria", "Q513200")).toEqual({
      name: "West Bank (Judea and Samaria)",
      qid: "Q36678",
    });
    expect(recognisedName("Gulf of America", null)).toEqual({
      name: "Gulf of Mexico (Gulf of America)",
      qid: "Q12630",
    });
  });

  it("gives the recognised place its Wikidata ID and its name as the ledger writes it", () => {
    expect(recognisedName("the West Bank", null)).toEqual({
      name: "West Bank",
      qid: "Q36678",
    });
    expect(recognisedName("Palestinian territories", null)).toEqual({
      name: "Occupied Palestinian territories (Palestinian territories)",
      qid: "Q407199",
    });
  });

  it("leaves other names alone, an army unit's included", () => {
    expect(recognisedName("Judea and Samaria Division", null)).toEqual({
      name: "Judea and Samaria Division",
      qid: null,
    });
    expect(recognisedName("Gaza", "Q39760")).toEqual({
      name: "Gaza",
      qid: "Q39760",
    });
  });
});
