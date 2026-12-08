import { describe, expect, it } from "vitest";

import {
  fixtureEditorial,
  fixtureReader,
  fixtureRecords,
} from "../fixtures/reader";
import { validateEditorial } from "../src/validate";

describe("fixtures", () => {
  it("cite only records that exist", () => {
    expect(validateEditorial(fixtureRecords, fixtureEditorial)).toEqual([]);
  });

  it("give every story a cover", () => {
    for (const id of fixtureReader.storyIds()) {
      expect(fixtureReader.story(id)?.cover, id).not.toBeNull();
    }
  });

  it("fold a story's corroborations into its feed moments", () => {
    const { feed } = fixtureReader.home();
    expect(feed.length).toBeGreaterThan(0);
    for (const group of feed) {
      expect(group.items.length).toBeGreaterThan(0);
      expect(group.items.every((i) => i.storyId === group.storyId)).toBe(true);
    }
  });
});
