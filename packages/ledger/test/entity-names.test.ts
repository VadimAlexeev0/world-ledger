import { describe, expect, it } from "vitest";

import {
  familyTypes,
  isProperSurface,
  sameFamily,
  splitName,
} from "../src/entity-names";
import { identityKey } from "../src/keys";

describe("splitName", () => {
  it("takes a parenthetical as another name", () => {
    expect(splitName("Aram Front (Free Aram)")).toEqual({
      name: "Aram Front",
      aka: "Free Aram",
    });
  });

  it("leaves a plain name whole", () => {
    expect(splitName(" Veloria ")).toEqual({ name: "Veloria", aka: null });
    expect(splitName("Front (A) (B)")).toEqual({
      name: "Front (A) (B)",
      aka: null,
    });
  });
});

describe("isProperSurface", () => {
  it("accepts names and rejects descriptions", () => {
    expect(isProperSurface("the Aram Front")).toBe(true);
    expect(isProperSurface("Moscow")).toBe(true);
    expect(isProperSurface("the government")).toBe(false);
    expect(isProperSurface("officials")).toBe(false);
  });

  it("counts scripts without letter case as names", () => {
    expect(isProperSurface("الحوثيون")).toBe(true);
  });
});

describe("families", () => {
  it("matches bodies across organization and armed group, nothing else", () => {
    expect(sameFamily("organization", "armed_group")).toBe(true);
    expect(sameFamily("state", "place")).toBe(false);
    expect(familyTypes("person")).toEqual(["person"]);
  });
});

describe("identityKey", () => {
  it("matches one body named in another word order or spelling", () => {
    expect(identityKey("Russian Defence Ministry")).toBe(
      identityKey("Russian Ministry of Defense")
    );
    expect(identityKey("Egypt's National Defence Council")).toBe(
      identityKey("National Defense Council of Egypt")
    );
  });

  it("keeps names that differ in a word apart", () => {
    expect(identityKey("Party for Freedom")).not.toBe(
      identityKey("Freedom Party")
    );
    expect(identityKey("U.S.")).toBe(identityKey("US"));
    expect(identityKey("The")).toBe("");
  });
});
