import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { agentSession, agentTurn } from "@world-ledger/db/schema/ledger";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_DAILY_BUDGET_USD,
  budgetToday,
  dailyCap,
  firstAlertOfDay,
} from "../src/budget";

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
  await local.db.insert(agentSession).values({
    id: "ses_1",
    agent: "reader",
    subjectKind: "document",
    subjectId: "doc",
  });
});

afterEach(async () => {
  await local.dispose();
});

const turn = (n: number, costUsd: number, at: string) =>
  local.db.insert(agentTurn).values({
    sessionId: "ses_1",
    n,
    phase: "read",
    model: "m",
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costUsd,
    latencyMs: 0,
    outcome: "accepted",
    createdAt: new Date(at),
  });

describe("the daily budget", () => {
  it("sums only the turns of the current UTC day", async () => {
    await turn(1, 7, "2026-10-19T23:59:59Z");
    await turn(2, 3, "2026-10-20T00:00:00Z");
    await turn(3, 2.5, "2026-10-20T18:30:00Z");
    const now = new Date("2026-10-20T19:00:00Z");
    expect(await budgetToday(local.db, 6, now)).toEqual({
      cap: 6,
      spent: 5.5,
      day: "2026-10-20",
      reached: false,
    });
    await turn(4, 0.5, "2026-10-20T18:45:00Z");
    const reached = await budgetToday(local.db, 6, now);
    expect(reached.reached).toBe(true);
    const tomorrow = await budgetToday(
      local.db,
      6,
      new Date("2026-10-21T00:01:00Z")
    );
    expect(tomorrow).toMatchObject({ spent: 0, reached: false });
  });

  it("reads the cap from its setting, falling back to the default", () => {
    expect(dailyCap("12.5")).toBe(12.5);
    expect(dailyCap()).toBe(DEFAULT_DAILY_BUDGET_USD);
    expect(dailyCap("none")).toBe(DEFAULT_DAILY_BUDGET_USD);
    expect(dailyCap("0")).toBe(DEFAULT_DAILY_BUDGET_USD);
  });

  it("alerts the owner once a day", async () => {
    expect(await firstAlertOfDay(local.db, "2026-10-20")).toBe(true);
    expect(await firstAlertOfDay(local.db, "2026-10-20")).toBe(false);
    expect(await firstAlertOfDay(local.db, "2026-10-21")).toBe(true);
  });
});
