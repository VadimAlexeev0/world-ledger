import {
  VIEW_TTL_MS,
  cachedView,
  forgetViews,
  ledgerClock,
} from "@world-ledger/api/views/cache";
import { loadStoryView } from "@world-ledger/api/views/story";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { correct } from "@world-ledger/store/correct";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { capturedAt, seedLedger } from "../src/seed-ledger.ts";

// Views are shared until the ledger changes (AGENT-LOOP-PLAN.md §11.2): a write moves the change
// clock, and the next request draws afresh.

const STORY = "st_wainwright_fire";
let local: LocalD1;

beforeAll(async () => {
  local = await localD1();
  await seedLedger(local, 0);
  forgetViews();
}, 60_000);

afterAll(async () => {
  await local.dispose();
});

const counted = () => {
  let draws = 0;
  return {
    draw: () => {
      draws += 1;
      return loadStoryView(local.db, STORY, { now: capturedAt });
    },
    draws: () => draws,
  };
};

describe("the view cache", () => {
  it("draws a view once while the ledger stands still, and again after a write", async () => {
    const story = counted();
    const first = await cachedView(local.db, `story:${STORY}`, story.draw);
    const again = await cachedView(local.db, `story:${STORY}`, story.draw);
    expect(story.draws()).toBe(1);
    expect(again).toBe(first);

    const before = await ledgerClock(local.db);
    await correct(local.db, {
      key: "cache-hide",
      author: "owner",
      subject: { kind: "story", id: STORY },
      action: "hide",
      reason: "QA",
    });
    expect(await ledgerClock(local.db)).toBeGreaterThan(before);
    expect(await cachedView(local.db, `story:${STORY}`, story.draw)).toBeNull();
    expect(story.draws()).toBe(2);

    await correct(local.db, {
      key: "cache-undo",
      author: "owner",
      subject: { kind: "story", id: STORY },
      action: "undo",
      reason: null,
    });
  });

  it("draws afresh once a view has stood five minutes, though nothing was written", async () => {
    const story = counted();
    const now = Date.now();
    await cachedView(local.db, "story:aged", story.draw, now);
    await cachedView(local.db, "story:aged", story.draw, now + VIEW_TTL_MS - 1);
    expect(story.draws()).toBe(1);
    await cachedView(local.db, "story:aged", story.draw, now + VIEW_TTL_MS);
    expect(story.draws()).toBe(2);
  });
});
