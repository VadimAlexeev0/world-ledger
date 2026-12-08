import { describe, expect, it } from "vitest";

import { sameHeadline } from "../src/format";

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
