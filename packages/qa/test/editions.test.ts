import { storyEditionOf } from "@world-ledger/api/views/load-editions";
import { fixtureEditorial } from "@world-ledger/reader/fixtures/reader";
import { afterEach, describe, expect, it, vi } from "vitest";

// An edition is read against the reader's contract. A block outside it is left out on its own; an
// edition whose title or standfirst is outside it is left out whole, and the story reads as not
// written up.

const story = fixtureEditorial.stories.find((s) =>
  s.blocks.some((b) => b.kind === "actors")
);
const { id = "", ...body } = story ?? {};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reading a story's edition", () => {
  it("keeps an edition that keeps to the contract whole", () => {
    expect(storyEditionOf(id, body)).toEqual(body);
  });

  it("leaves out a block outside the contract and keeps the rest", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => null);
    const blocks = body.blocks?.map((b) =>
      b.kind === "actors" ? { ...b, entityIds: ["one party only"] } : b
    );
    const read = storyEditionOf(id, { ...body, blocks });
    expect(read?.blocks.map((b) => b.kind)).toEqual(
      body.blocks?.filter((b) => b.kind !== "actors").map((b) => b.kind)
    );
    expect(read?.standfirst).toEqual(body.standfirst);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("leaves out an edition with no standfirst", () => {
    vi.spyOn(console, "error").mockImplementation(() => null);
    expect(storyEditionOf(id, { ...body, standfirst: [] })).toBeNull();
  });
});
