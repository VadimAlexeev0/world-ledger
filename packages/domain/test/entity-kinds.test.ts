import { describe, expect, it } from "vitest";

import { describedKind, misdescribed, shownLine } from "../src/entity-kinds";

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
