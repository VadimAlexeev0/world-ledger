import { describe, expect, it } from "vitest";

import {
  isAgencyCopy,
  isPaywalled,
  soleWireCredit,
} from "../src/ingest/capture";
import { sourceTrims } from "../src/ingest/sources";

describe("soleWireCredit", () => {
  it("names a directly read wire credited alone", () => {
    expect(soleWireCredit("Reuters")).toBe("reuters");
    expect(soleWireCredit("By Reuters ")).toBe("reuters");
  });

  it("keeps shared credits, other wires and staff bylines", () => {
    expect(soleWireCredit("Reuters, AFP")).toBeNull();
    expect(soleWireCredit("AFP")).toBeNull();
    expect(soleWireCredit("Fatos Bytyci")).toBeNull();
    expect(soleWireCredit(null)).toBeNull();
  });
});

describe("isAgencyCopy", () => {
  it("matches bylines crediting agencies alone", () => {
    expect(isAgencyCopy("AFP")).toBe(true);
    expect(isAgencyCopy("By AP and Reuters")).toBe(true);
    expect(isAgencyCopy("PTI")).toBe(true);
  });

  it("keeps staff and mixed bylines", () => {
    expect(isAgencyCopy("Stanly Johny")).toBe(false);
    expect(isAgencyCopy("The Hindu Bureau")).toBe(false);
    expect(isAgencyCopy("Meera Srinivasan, AFP")).toBe(false);
    expect(isAgencyCopy(null)).toBe(false);
  });
});

describe("The Hindu trim", () => {
  const skip = sourceTrims.thehindu?.skipPath;
  it("drops state and city desks but keeps national and world pages", () => {
    expect(
      skip?.test("/news/national/kerala/some-story/article70123.ece")
    ).toBe(true);
    expect(skip?.test("/news/cities/chennai/rains/article70124.ece")).toBe(
      true
    );
    expect(skip?.test("/news/national/ec-revises-rolls/article70125.ece")).toBe(
      false
    );
    expect(skip?.test("/news/international/iran-talks/article70126.ece")).toBe(
      false
    );
  });
});

describe("isPaywalled", () => {
  it("recognizes The Standard's premium teaser", () => {
    const teaser =
      "The scramble for the position of Deputy President is gaining momentum.\nPremium Article\nGet Full Access for Ksh299/Week.\nContinue Reading →";
    expect(isPaywalled("standard", teaser)).toBe(true);
    expect(isPaywalled("standard", "Kenya confirms third Ebola case.")).toBe(
      false
    );
    expect(isPaywalled("thehindu", teaser)).toBe(false);
  });
});
