import { loadConsoleView } from "@world-ledger/api/views/console";
import { loadHomeView } from "@world-ledger/api/views/home";
import { loadStoryView } from "@world-ledger/api/views/story";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { correct } from "@world-ledger/store/correct";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { capturedAt, seedLedger } from "../src/seed-ledger.ts";

// The owner's console reads the fixture ledger, and a correction (the function the Ledger writer
// runs) takes a story out of every reader view until it is undone.

const STORY = "st_wainwright_fire";
let local: LocalD1;

beforeAll(async () => {
  local = await localD1();
  await seedLedger(local, 0);
}, 60_000);

afterAll(async () => {
  await local.dispose();
});

const request = (key: string, action: "hide" | "undo") => ({
  key,
  author: "owner",
  subject: { kind: "story" as const, id: STORY },
  action,
  reason: "QA",
});

describe("the owner's console", () => {
  it("lists the sources and starts with live processing off and nothing corrected", async () => {
    const view = await loadConsoleView(local.db, capturedAt);
    expect(view.live).toEqual({ on: false, since: null });
    expect(view.sources.length).toBeGreaterThan(0);
    expect(view.corrections).toEqual([]);
  });

  it("hides a story from the reader, lists the correction, and undoes it", async () => {
    const hidden = await correct(local.db, request("qa-hide", "hide"));
    expect("receipt" in hidden && hidden.receipt.visibility).toBe("hidden");
    expect(await loadStoryView(local.db, STORY, capturedAt)).toBeNull();
    const home = await loadHomeView(local.db, capturedAt);
    expect([...home.top, ...home.more].map((c) => c.id)).not.toContain(STORY);
    const view = await loadConsoleView(local.db, capturedAt);
    expect(view.corrections[0]).toMatchObject({
      kind: "story",
      subjectId: STORY,
      action: "hide",
    });

    await correct(local.db, request("qa-undo", "undo"));
    expect(await loadStoryView(local.db, STORY, capturedAt)).not.toBeNull();
  });
});
