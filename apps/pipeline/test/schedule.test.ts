import type { FilingReceipt } from "@world-ledger/store/filing/types";
import { describe, expect, it } from "vitest";

import {
  ENTITY_QUIET_MS,
  STORY_QUIET_HIGH_MS,
  STORY_QUIET_MS,
  markDirty,
  marksOf,
  quietRows,
} from "../src/ledger/schedule";
import type { DirtyRow } from "../src/ledger/schedule";

const receipt: FilingReceipt = {
  seq: 7,
  ids: {},
  touched: {
    story: ["st_a", "st_b"],
    entity: ["ent_x"],
    event: ["ev_1"],
  },
  impact: { st_a: "critical" },
  replayed: false,
  notes: [],
};

describe("marking", () => {
  it("marks each story at its impact and each entity", () => {
    expect(marksOf(receipt)).toEqual([
      { kind: "story", id: "st_a", impact: "critical" },
      { kind: "story", id: "st_b", impact: "low" },
      { kind: "entity", id: "ent_x", impact: "low" },
    ]);
  });

  it("keeps when a subject first went dirty, and the higher impact", () => {
    const first = markDirty(
      undefined,
      { kind: "story", id: "st_a", impact: "high" },
      1000
    );
    const again = markDirty(
      first,
      { kind: "story", id: "st_a", impact: "low" },
      5000
    );
    expect(again).toEqual({
      kind: "story",
      id: "st_a",
      since: 1000,
      last: 5000,
      impact: "high",
    });
  });
});

const row = (
  kind: DirtyRow["kind"],
  impact: DirtyRow["impact"],
  last: number
): DirtyRow => ({ kind, id: `${kind}-${impact}`, since: 0, last, impact });

describe("quiet", () => {
  it("hands a story to its editor after three minutes, or thirty seconds at high impact", () => {
    const now = 1_000_000;
    const calm = row("story", "medium", now - STORY_QUIET_MS);
    const busy = row("story", "medium", now - STORY_QUIET_MS + 1);
    const urgent = row("story", "critical", now - STORY_QUIET_HIGH_MS);
    const entity = row("entity", "low", now - STORY_QUIET_MS);
    const { due, next } = quietRows([calm, busy, urgent, entity], now);
    expect(due).toEqual([calm, urgent]);
    expect(next).toBe(now + 1);
    expect(quietRows([entity], now).next).toBe(entity.last + ENTITY_QUIET_MS);
  });

  it("sets no alarm when nothing waits", () => {
    expect(quietRows([], 0)).toEqual({ due: [], next: null });
  });
});
