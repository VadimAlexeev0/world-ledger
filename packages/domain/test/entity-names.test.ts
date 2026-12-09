import { describe, expect, it } from "vitest";

import {
  familyTypes,
  isProperSurface,
  sameFamily,
  splitName,
  textNames,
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

  // Owner, 9 Dec 2026: "Yashar party" and "Yashar" were kept as two entities.
  it("matches a party named with or without the word", () => {
    expect(identityKey("Yashar party")).toBe(identityKey("Yashar"));
    expect(identityKey("the Likud Party")).toBe(identityKey("Likud"));
  });

  it("keeps names that differ in a word apart", () => {
    expect(identityKey("Party for Freedom")).not.toBe(
      identityKey("Freedom Party")
    );
    expect(identityKey("U.S.")).toBe(identityKey("US"));
    expect(identityKey("The")).toBe("");
  });
});

describe("textNames", () => {
  it("finds an entity by a distinctive word of any of its names", () => {
    expect(
      textNames("The Aram Front shelled the port", [
        "the Front",
        "Aram Liberation Front",
      ])
    ).toBe(true);
    expect(
      textNames("Commander Sela's forces held the bridge", ["Ana Sela"])
    ).toBe(true);
  });

  it("finds a state in its demonym and a group in its singular", () => {
    expect(textNames("Velorian drones struck a depot", ["Veloria"])).toBe(true);
    expect(textNames("Houthi fighters retook the hill", ["Houthis"])).toBe(
      true
    );
  });

  it("needs every word of a name made only of common words", () => {
    expect(
      textNames("Government forces repelled the attack", ["government forces"])
    ).toBe(true);
    expect(
      textNames("The government said the attack failed", ["government forces"])
    ).toBe(false);
  });

  it("misses a claim about neither entity, but not one that names them in passing", () => {
    // Production's two faulty ties (findings.md §9): only the first is about neither entity.
    expect(
      textNames(
        "The operations involved fighter jets, drones, field artillery, rocket launchers and sniper units",
        ["Majed Abdullah al-Nuzayli", "Yemeni Government Forces"]
      )
    ).toBe(false);
    expect(
      textNames(
        "Yevhen Khmara and Mykhailo Drapatyi discussed the importance of stable arms deliveries and further cooperation with the Lockheed Martin delegation led by Orlando Sanchez Jr.",
        ["Orlando Sanchez Jr.", "Lockheed Martin"]
      )
    ).toBe(true);
  });
});
