import { describe, expect, it } from "vitest";

import { streamStatus } from "../src/ledger/integrate";

const base = {
  wasBackground: false,
  wasScheduled: false,
  isFirst: false,
  newsArrived: true,
  planned: false,
};

describe("streamStatus", () => {
  it("streams a new event from news reporting", () => {
    expect(streamStatus({ ...base, isFirst: true })).toEqual({
      background: false,
      scheduled: false,
      material: true,
    });
  });

  it("keeps an event known only from recaps out of the stream", () => {
    expect(
      streamStatus({
        ...base,
        wasBackground: true,
        isFirst: true,
        newsArrived: false,
        planned: true,
      })
    ).toEqual({ background: true, scheduled: false, material: false });
  });

  it("streams a background event once news reaches it", () => {
    expect(streamStatus({ ...base, wasBackground: true })).toEqual({
      background: false,
      scheduled: false,
      material: true,
    });
  });

  it("holds an event known only from previews in Coming up until news reaches it", () => {
    const preview = { ...base, wasScheduled: true, newsArrived: false };
    expect(streamStatus({ ...preview, isFirst: true, planned: true })).toEqual({
      background: false,
      scheduled: true,
      material: false,
    });
    expect(streamStatus({ ...preview, newsArrived: true })).toEqual({
      background: false,
      scheduled: false,
      material: true,
    });
  });

  it("streams recaps on a news event only when the plan finds them material", () => {
    const recap = { ...base, newsArrived: false };
    expect(streamStatus(recap).material).toBe(false);
    expect(streamStatus({ ...recap, planned: true }).material).toBe(true);
  });
});
