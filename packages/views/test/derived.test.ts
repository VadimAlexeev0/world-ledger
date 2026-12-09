import { describe, expect, it } from "vitest";

import {
  fixtureEditorial,
  fixtureReader,
  fixtureRecords,
} from "../fixtures/reader";

// design.md §6: what the record can draw that the editor did not choose.

const chosenKinds = (id: string) =>
  new Set(
    fixtureEditorial.stories.find((s) => s.id === id)?.blocks.map((b) => b.kind)
  );
const typeOf = (id: string) =>
  fixtureRecords.entities.find((e) => e.id === id)?.type;

describe("a story's derived visuals", () => {
  it("add a map and a web only where the editor drew none", () => {
    for (const id of fixtureReader.storyIds()) {
      const kinds = fixtureReader.story(id)?.blocks.map((b) => b.kind) ?? [];
      expect(kinds.filter((k) => k === "map").length).toBeLessThanOrEqual(1);
      expect(kinds.filter((k) => k === "actors").length).toBeLessThanOrEqual(1);
    }
  });

  it("map only places, never a country's middle", () => {
    const derived = fixtureReader
      .storyIds()
      .filter((id) => !chosenKinds(id).has("map"))
      .flatMap((id) => fixtureReader.story(id)?.blocks ?? [])
      .flatMap((b) => (b.kind === "map" ? b.places : []));
    expect(derived.length).toBeGreaterThan(0);
    for (const place of derived) {
      expect(typeOf(place.entityId)).toBe("place");
    }
  });

  it("come before who is reporting", () => {
    const story = fixtureReader.story("st_france_protests");
    const kinds = story?.blocks.map((b) => b.kind) ?? [];
    expect(kinds.indexOf("map")).toBeGreaterThan(-1);
    expect(kinds.indexOf("map")).toBeLessThan(kinds.indexOf("sources"));
  });

  it("leave a card to the editor's own picture", () => {
    // The Kyiv story's editor drew a timeline; the web code adds does not take its card.
    const story = fixtureReader.story("st_kyiv_washington");
    expect(story?.blocks.some((b) => b.kind === "actors")).toBe(true);
    expect(story?.cover?.content.kind).toBe("timeline");
  });

  it("give a card a picture where the editor chose only text", () => {
    // The France story's editor chose figures and prose; its card is its lead figure still, and
    // its page gains a map.
    const story = fixtureReader.story("st_france_protests");
    expect(story?.cover?.content.kind).toBe("figure");
    expect(story?.glance.some((t) => t.content.kind === "map")).toBe(true);
  });
});
