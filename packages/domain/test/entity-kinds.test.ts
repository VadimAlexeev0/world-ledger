import { describe, expect, it } from "vitest";

import {
  describedKind,
  entityLine,
  misdescribed,
  shownLine,
} from "../src/entity-kinds";

describe("describedKind", () => {
  it("reads the head noun before the rest of the phrase", () => {
    expect(describedKind("Chief of Police in Elko New Market, Minnesota")).toBe(
      "a person"
    );
    expect(describedKind("Major political party in the United States")).toBe(
      "a body"
    );
    expect(describedKind("Small suburban community in Minnesota")).toBe(
      "a place"
    );
    expect(describedKind("Ceasefire deal for Gaza")).toBe("an instrument");
  });

  it("cannot tell from a head noun it does not know", () => {
    expect(describedKind("United States of America")).toBeNull();
    expect(describedKind("Broadcaster who interviewed Waltz")).toBeNull();
  });
});

describe("misdescribed", () => {
  it("catches each of the go-live trial's slipped descriptions", () => {
    expect(misdescribed("person", "US political party")).toBe("a body");
    expect(misdescribed("organization", "Minnesota state senator")).toBe(
      "a person"
    );
    expect(misdescribed("state", "President of the United States")).toBe(
      "a person"
    );
    expect(
      misdescribed("place", "Chief of Police in Elko New Market, Minnesota")
    ).toBe("a person");
  });

  it("lets a body be described by a place or a body", () => {
    expect(
      misdescribed("organization", "Ministry of Finance of Kestria")
    ).toBeNull();
    expect(misdescribed("state", "Country in North America")).toBeNull();
    expect(misdescribed("person", null)).toBeNull();
    expect(
      misdescribed(
        "organization",
        "head of state of Russia (office established in 1991)"
      )
    ).toBeNull();
  });
});

describe("the line a page shows", () => {
  it("shows none that names another kind of thing, and keeps the rest", () => {
    expect(shownLine("person", "US political party")).toBeNull();
    expect(
      shownLine("place", "Chief of Police in Elko New Market, Minnesota")
    ).toBeNull();
    expect(shownLine("person", "Governor of Minnesota")).toBe(
      "Governor of Minnesota"
    );
    expect(shownLine("organization", null)).toBeNull();
  });
});

describe("entityLine", () => {
  it("gives an actor the ledger's line, which says its part in the news now", () => {
    expect(
      entityLine({
        type: "armed_group",
        description:
          "Lebanese Shia Islamist party and armed group backed by Iran",
        wikidataDescription:
          "Iranian-backed Shia Islamist political party and terrorist organization in Lebanon",
      })
    ).toBe("Lebanese Shia Islamist party and armed group backed by Iran");
  });

  it("gives a state or place Wikidata's line, not one report's", () => {
    expect(
      entityLine({
        type: "place",
        description: "Palestinian territory where the flooding occurred",
        wikidataDescription:
          "self-governing Palestinian territory next to Egypt and Israel",
      })
    ).toBe("self-governing Palestinian territory next to Egypt and Israel");
  });

  it("falls back on the other line, and on nothing", () => {
    expect(
      entityLine({
        type: "person",
        description: null,
        wikidataDescription: "Israeli politician (born 1949)",
      })
    ).toBe("Israeli politician (born 1949)");
    expect(
      entityLine({
        type: "state",
        description: "Country",
        wikidataDescription: null,
      })
    ).toBe("Country");
    expect(
      entityLine({
        type: "state",
        description: null,
        wikidataDescription: null,
      })
    ).toBeNull();
  });
});
