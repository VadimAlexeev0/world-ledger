import { describe, expect, it } from "vitest";

import { balanceJson, parseLooseJson } from "../src/harness/loose-json";

describe("parseLooseJson", () => {
  it("drops a stray closer, as models write them in long arrays", () => {
    expect(
      parseLooseJson('[{"when": {"date": "2026-09"}}}, {"key": "c2"}]')
    ).toEqual([{ when: { date: "2026-09" } }, { key: "c2" }]);
  });

  it("closes what was left open", () => {
    expect(parseLooseJson('{"claims": [{"key": "c1"')).toEqual({
      claims: [{ key: "c1" }],
    });
  });

  it("leaves brackets inside strings alone", () => {
    expect(balanceJson('{"q": "a ] b }"}')).toBe('{"q": "a ] b }"}');
  });

  it("gives up on what is not JSON", () => {
    expect(parseLooseJson("not json")).toBeUndefined();
  });
});
