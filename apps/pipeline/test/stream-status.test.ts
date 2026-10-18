import { describe, expect, it } from "vitest";

import { streamStatus } from "../src/ledger/integrate";

const base = {
  wasBackground: false,
  isFirst: false,
  newsArrived: true,
  planned: false,
};

describe("streamStatus", () => {
  it("streams a new event from news reporting", () => {
    expect(streamStatus({ ...base, isFirst: true })).toEqual({
      background: false,
      material: true,
    });
  });

  it("keeps an event known only from recaps out of the stream", () => {
    expect(
      streamStatus({
        wasBackground: true,
        isFirst: true,
        newsArrived: false,
        planned: true,
      })
    ).toEqual({ background: true, material: false });
  });

  it("streams a background event once news reaches it", () => {
    expect(streamStatus({ ...base, wasBackground: true })).toEqual({
      background: false,
      material: true,
    });
  });

  it("streams recaps on a news event only when the plan finds them material", () => {
    const recap = { ...base, newsArrived: false };
    expect(streamStatus(recap).material).toBe(false);
    expect(streamStatus({ ...recap, planned: true }).material).toBe(true);
  });
});
