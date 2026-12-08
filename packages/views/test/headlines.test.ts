import { describe, expect, it } from "vitest";

import { dayWorkLine, sameHeadline } from "../src/format";
import { roleWord } from "../src/vocabulary";

describe("sameHeadline", () => {
  it("matches a first moment that repeats its story's title", () => {
    expect(
      sameHeadline(
        "Macron names four sites for eight new French nuclear reactors",
        "Macron names four sites for eight new nuclear reactors"
      )
    ).toBe(true);
    expect(
      sameHeadline(
        "Lebanese judge opens cases against 32 detained protesters",
        "Lebanese judge opens proceedings against 32 detained protesters"
      )
    ).toBe(true);
  });

  it("keeps a later development apart from its story's title", () => {
    expect(
      sameHeadline(
        "Eisenkot tells Herzog he has formed a government ahead of Knesset vote",
        "Kan says Yashar gave bloc partners different terms than Haredi negotiators"
      )
    ).toBe(false);
    expect(
      sameHeadline(
        "Hezbollah calls nationwide shutdown over Lebanon explosives case",
        "Aoun says there is 'no going back' on referral of explosives case"
      )
    ).toBe(false);
  });
});

describe("dayWorkLine", () => {
  it("tells the day's reading and what it found in dispute", () => {
    expect(
      dayWorkLine({
        articles: 1212,
        outlets: 24,
        regions: 11,
        claims: 3204,
        disputed: 37,
      })
    ).toBe(
      "In the last day the ledger read 1,212 articles from 24 outlets in 11 regions and filed 3,204 claims, 37 of them disputed."
    );
    expect(
      dayWorkLine({
        articles: 1,
        outlets: 1,
        regions: 1,
        claims: 1,
        disputed: 0,
      })
    ).toBe(
      "In the last day the ledger read 1 article from 1 outlet in 1 region and filed 1 claim."
    );
  });

  it("says nothing on a quiet day or without records", () => {
    expect(
      dayWorkLine({
        articles: 0,
        outlets: 0,
        regions: 0,
        claims: 0,
        disputed: 0,
      })
    ).toBeNull();
    expect(dayWorkLine(null)).toBeNull();
  });
});

describe("roleWord", () => {
  it("says an entity's part in a story in plain words", () => {
    expect(roleWord("target")).toBe("Targeted");
    expect(roleWord("actor")).toBe("Acting");
    expect(roleWord("new_role")).toBe("new role");
  });
});
