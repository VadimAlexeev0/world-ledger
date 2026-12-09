import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { correct } from "../src/correct";
import { editStory } from "../src/editing/edit";
import type { StoryEdit } from "../src/editing/types";
import { fileDocument } from "../src/filing/file";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";

// The story editor reorganises stories (architecture.md §6, owner 9 Dec 2026): an event moved out
// to a story opened for it, recorded as a correction the owner can undo.

let local: LocalD1;
let storyId = "";
let eventIds: string[] = [];

beforeEach(async () => {
  local = await localD1();
  const fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  receiptOf(await fileDocument(local.db, filingOf(fixture)));
  const busiest = await local.db.get<{ story: string }>(sql`
    select story_id as story from event group by story_id order by count(*) desc limit 1`);
  storyId = busiest?.story ?? "";
  const events = await local.db.all<{ id: string }>(sql`
    select id from event where story_id = ${storyId} order by id`);
  eventIds = events.map((e) => e.id);
});

afterEach(async () => {
  await local.dispose();
});

const NEW_TITLE = "Veloria detains Kestrian fishing crew";

const editOf = (moved: string, change: Partial<StoryEdit> = {}): StoryEdit => ({
  sessionId: "ses_test",
  storyId,
  revision: 1,
  clock: 0,
  assessments: [],
  relations: [],
  relinks: [],
  merges: [],
  moves: [],
  regroups: [
    { eventId: moved, storyId: null, title: NEW_TITLE, rationale: "test" },
  ],
  write: {
    edition: {
      title: "The story this one follows",
      template: "conflict",
      status: "developing",
      significance: 2,
      standfirst: [],
      blocks: [],
      eventHeadlines: Object.fromEntries(eventIds.map((id) => [id, "Short"])),
    },
    topics: [],
    topicRenames: [],
    storyLinks: [],
    topicSummaries: [],
    markers: [],
  },
  revised: null,
  ...change,
});

const storyOfEvent = async (id: string) => {
  const row = await local.db.get<{ story: string }>(
    sql`select story_id as story from event where id = ${id}`
  );
  return row?.story;
};

describe("regroup", () => {
  it("moves an event to a story opened for it, and an undo moves it back", async () => {
    expect(eventIds.length).toBeGreaterThan(1);
    const [moved = "", stays = ""] = eventIds;
    const outcome = await editStory(local.db, editOf(moved));
    expect("receipt" in outcome).toBe(true);
    const opened = await local.db.get<{ id: string; title: string }>(sql`
      select id, title from story where title = ${NEW_TITLE}`);
    expect(opened).toBeDefined();
    expect(await storyOfEvent(moved)).toBe(opened?.id);
    expect(await storyOfEvent(stays)).toBe(storyId);
    if ("receipt" in outcome) {
      expect(outcome.receipt.touched.story).toContain(opened?.id);
    }
    // The headline written for the event that left is not written over it.
    const headline = await local.db.get<{ h: string | null }>(sql`
      select headline as h from event where id = ${moved}`);
    expect(headline?.h).not.toBe("Short");

    const undone = await correct(local.db, {
      key: "undo-regroup",
      author: "owner",
      subject: { kind: "event", id: moved },
      action: "undo",
      reason: "test",
    });
    expect("receipt" in undone).toBe(true);
    expect(await storyOfEvent(moved)).toBe(storyId);
    const left = await local.db.get<{ v: string }>(sql`
      select visibility as v from story where id = ${opened?.id ?? ""}`);
    expect(left?.v).toBe("hidden");
    if ("receipt" in undone) {
      expect(undone.receipt.touched.story).toEqual(
        expect.arrayContaining([storyId, opened?.id])
      );
    }
  });

  it("merges a story into the one edited, and an undo stands it up again with its events", async () => {
    const [stays = ""] = eventIds;
    const [other] = await local.db.all<{ id: string }>(sql`
      select id from story where id != ${storyId} limit 1`);
    const otherId = other?.id ?? "";
    expect(otherId).not.toBe("");
    const rows = await local.db.all<{ id: string }>(
      sql`select id from event where story_id = ${otherId}`
    );
    const brought = rows.map((e) => e.id);
    const outcome = await editStory(
      local.db,
      editOf(stays, {
        regroups: [],
        merges: [
          { kind: "story", fromId: otherId, intoId: storyId, rationale: "t" },
        ],
      })
    );
    expect("receipt" in outcome).toBe(true);
    for (const id of brought) {
      // oxlint-disable-next-line no-await-in-loop -- a handful of events
      expect(await storyOfEvent(id)).toBe(storyId);
    }
    const undone = await correct(local.db, {
      key: "undo-merge",
      author: "owner",
      subject: { kind: "story", id: storyId },
      action: "undo",
      reason: "test",
    });
    expect("receipt" in undone).toBe(true);
    const merged = await local.db.get<{ m: string | null }>(sql`
      select merged_into as m from story where id = ${otherId}`);
    expect(merged?.m).toBeNull();
    for (const id of brought) {
      // oxlint-disable-next-line no-await-in-loop -- a handful of events
      expect(await storyOfEvent(id)).toBe(otherId);
    }
    expect(await storyOfEvent(stays)).toBe(storyId);
  });
});
