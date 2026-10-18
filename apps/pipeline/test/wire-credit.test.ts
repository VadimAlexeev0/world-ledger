import { describe, expect, it } from "vitest";

import { soleWireCredit } from "../src/ingest/capture";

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
