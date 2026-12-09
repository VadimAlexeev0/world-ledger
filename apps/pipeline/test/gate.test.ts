import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { agentSession, agentTurn } from "@world-ledger/db/schema/ledger";
import {
  READ_NOW_HOLD_MS,
  readNowUntil,
  setLiveProcessing,
} from "@world-ledger/db/settings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { settleStuckProcessing } from "../src/ingest/sweep";
import {
  alertBudgetSpent,
  editorsFollow,
  ownerReadGate,
  readingGate,
} from "../src/reader/gate";
import { forgetMeters } from "../src/reader/meters";
import { readNow } from "../src/reader/read-now";
import { findUnreadDocuments, readerInstanceId } from "../src/reader/start";

// Whether new reader sessions start: a model key, the owner's switch, and the day's budget.

let local: LocalD1;
let sent: { to: string; subject: string }[];
let failSend = false;

// Reading runs on Command Code by default (packages/agents/src/harness/tiers.ts).
const env = (budget = "1") =>
  ({
    COMMANDCODE_API_KEY: "key",
    COMMANDCODE_BASE_URL: "https://gateway.example/custom-commandcode",
    DAILY_BUDGET_USD: budget,
    OWNER_EMAIL: "owner@example.org",
    DIGEST_SENDER: "digest@example.org",
    EMAIL: {
      send: (message: { to: string; subject: string }) => {
        if (failSend) {
          return Promise.reject(new Error("mail is down"));
        }
        sent.push({ to: message.to, subject: message.subject });
        return Promise.resolve();
      },
    },
  }) as unknown as Env;

const FLASH = "deepseek/deepseek-v4.1-flash";

const spend = async (costUsd: number, at: Date, model = "m") => {
  await local.db
    .insert(agentSession)
    .values({
      id: "ses_1",
      agent: "reader",
      subjectKind: "document",
      subjectId: "doc",
    })
    .onConflictDoNothing();
  const n = Math.floor(at.getTime() / 1000);
  await local.db.insert(agentTurn).values({
    sessionId: "ses_1",
    n,
    phase: "read",
    model,
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costUsd,
    latencyMs: 0,
    outcome: "accepted",
    createdAt: at,
  });
};

// Command Code's meters, as its account endpoint reports them; room on both windows unless a test
// spends one.
const meters = (fiveHourUsed = 0.3, monthly = 43) => ({
  credits: { monthlyCredits: monthly, purchasedCredits: 0, freeCredits: 0 },
  windowLimits: {
    limited: true,
    exceeded: null,
    fiveHour: { used: fiveHourUsed, cap: 14, exceeded: false, resetAt: 1 },
    weekly: { used: 5, cap: 35, exceeded: false, resetAt: 2 },
  },
});
let reported: unknown = meters();

beforeEach(async () => {
  local = await localD1();
  sent = [];
  failSend = false;
  reported = meters();
  forgetMeters();
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      reported === null
        ? new Response("down", { status: 503 })
        : Response.json(reported)
    )
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await local.dispose();
});

const HOUR_MS = 3_600_000;

const capture = async (
  id: string,
  status: "fetched" | "processed" | "failed",
  discoveredAt = new Date()
) => {
  await local.db
    .insert(source)
    .values({
      id: "s",
      name: "s",
      homepage: "https://s.example",
      kind: "outlet",
      originGroup: "s",
      bloc: "west",
      country: "GB",
      language: "en",
      feeds: [],
    })
    .onConflictDoNothing();
  await local.db.insert(document).values({
    id,
    sourceId: "s",
    url: `https://s.example/${id}`,
    fingerprint: id,
    status,
    discoveredAt,
    fetchedAt: discoveredAt,
  });
};

describe("the reading gate", () => {
  it("stays shut without a model key or the owner's switch", async () => {
    const keyless = { ...env(), COMMANDCODE_API_KEY: "" } as unknown as Env;
    expect(await readingGate(keyless, local.db)).toMatchObject({
      open: false,
      reason: "no model key",
    });
    expect(await readingGate(env(), local.db)).toMatchObject({
      open: false,
      reason: "live processing is off",
    });
    await setLiveProcessing(local.db, true);
    expect(await readingGate(env(), local.db)).toMatchObject({ open: true });
  });

  it("shuts when the day's turns reach the cap, and opens the next UTC day", async () => {
    await setLiveProcessing(local.db, true);
    const now = new Date("2026-10-20T15:00:00Z");
    await spend(0.6, new Date("2026-10-20T09:00:00Z"));
    expect(await readingGate(env(), local.db, now)).toMatchObject({
      open: true,
    });
    await spend(0.4, new Date("2026-10-20T14:00:00Z"));
    const shut = await readingGate(env(), local.db, now);
    expect(shut).toMatchObject({
      open: false,
      reason: "daily budget spent",
      budget: { spent: 1, cap: 1, day: "2026-10-20" },
    });
    expect(
      await readingGate(env(), local.db, new Date("2026-10-21T00:00:01Z"))
    ).toMatchObject({ open: true });
  });

  it("paces a Command Code stage over the day without telling the owner", async () => {
    await setLiveProcessing(local.db, true);
    const paced = {
      ...env("5"),
      COMMANDCODE_DAILY_USD: "2.4",
    } as unknown as Env;
    // By 05:00 the pace allows a quarter of the day's $2.40.
    const now = new Date("2026-10-20T05:00:00Z");
    await spend(0.5, new Date("2026-10-20T04:00:00Z"), FLASH);
    expect(await readingGate(paced, local.db, now)).toMatchObject({
      open: true,
    });
    await spend(0.2, new Date("2026-10-20T04:30:00Z"), FLASH);
    expect(await readingGate(paced, local.db, now)).toMatchObject({
      open: false,
      reason: "daily budget spent",
      budget: { cap: 0.6, paced: true },
    });
    // The hours ahead open it again.
    expect(
      await readingGate(paced, local.db, new Date("2026-10-20T08:00:00Z"))
    ).toMatchObject({ open: true });
  });

  it("lets the owner's own requests past the pace, never past the day's cap", async () => {
    // operations.md: on 9 Dec the pace refused six story edits for five hours.
    const paced = {
      ...env("5"),
      COMMANDCODE_DAILY_USD: "2.4",
    } as unknown as Env;
    const now = new Date("2026-10-20T05:00:00Z");
    await spend(0.7, new Date("2026-10-20T04:30:00Z"), FLASH);
    expect(await ownerReadGate(paced, local.db, now)).toEqual({ open: true });
    await spend(4.5, new Date("2026-10-20T04:40:00Z"), FLASH);
    expect(await ownerReadGate(paced, local.db, now)).toEqual({
      open: false,
      reason: "daily budget spent",
    });
  });

  it("holds readers and the owner's requests while Command Code's window is spent", async () => {
    // operations.md: past its window the plan refuses every call, so a reader started then fails.
    await setLiveProcessing(local.db, true);
    reported = meters(13.5);
    expect(await readingGate(env("5"), local.db)).toMatchObject({
      open: false,
      reason: "the model plan's limit is reached",
    });
    expect(await ownerReadGate(env("5"), local.db)).toEqual({
      open: false,
      reason: "the model plan's limit is reached",
    });
    // Unreadable meters hold nothing: the day's budget still binds.
    reported = null;
    forgetMeters();
    expect(await readingGate(env("5"), local.db)).toMatchObject({ open: true });
  });

  it("tells the owner once a day, and again if the first mail failed", async () => {
    const budget = { cap: 1, spent: 1.2, day: "2026-10-20", reached: true };
    failSend = true;
    await alertBudgetSpent(env(), local.db, budget);
    expect(sent).toEqual([]);
    failSend = false;
    await alertBudgetSpent(env(), local.db, budget);
    await alertBudgetSpent(env(), local.db, budget);
    expect(sent).toEqual([
      {
        to: "owner@example.org",
        subject: "Daily budget spent: $1.20 of $1.00",
      },
    ]);
  });
});

describe("the reader sweep", () => {
  it("starts documents left fetched, oldest first, captured since live processing began", async () => {
    await local.db.insert(source).values({
      id: "s",
      name: "s",
      homepage: "https://s.example",
      kind: "outlet",
      originGroup: "s",
      bloc: "west",
      country: "GB",
      language: "en",
      feeds: [],
    });
    const fetched = (
      id: string,
      at: string,
      status: "fetched" | "processing" = "fetched"
    ) =>
      local.db.insert(document).values({
        id,
        sourceId: "s",
        url: `https://s.example/${id}`,
        fingerprint: id,
        status,
        fetchedAt: new Date(at),
      });
    await fetched("before-live", "2026-10-19T08:00:00Z");
    await fetched("waited", "2026-10-20T09:00:00Z");
    await fetched("older", "2026-10-20T08:30:00Z");
    await fetched("reading", "2026-10-20T08:00:00Z", "processing");
    await fetched("just-captured", "2026-10-20T11:55:00Z");
    const now = new Date("2026-10-20T12:00:00Z");
    expect(
      await findUnreadDocuments(local.db, new Date("2026-10-20T00:00:00Z"), {
        now,
      })
    ).toEqual(["older", "waited"]);
    // A paced stage takes the newest, one at a time, so what it reads is today's news.
    await fetched("newer", "2026-10-20T10:00:00Z");
    await fetched("newest", "2026-10-20T11:00:00Z");
    const pacedSweep = () =>
      findUnreadDocuments(local.db, new Date("2026-10-20T00:00:00Z"), {
        now,
        paced: true,
      });
    expect(await pacedSweep()).toEqual(["newest"]);
    // While a reader runs, the next waits; one running for over an hour is stuck and holds none back.
    const reader = (id: string, startedAt: string) =>
      local.db.insert(agentSession).values({
        id,
        agent: "reader",
        subjectKind: "document",
        subjectId: "reading",
        startedAt: new Date(startedAt),
      });
    await reader("ses_stuck", "2026-10-20T10:30:00Z");
    expect(await pacedSweep()).toEqual(["newest"]);
    await reader("ses_reading", "2026-10-20T11:58:00Z");
    expect(await pacedSweep()).toEqual([]);
  });

  it("expires a day-old backlog only when told to, so a paced stage keeps it for later", async () => {
    await capture("day-old", "fetched", new Date(Date.now() - 25 * HOUR_MS));
    await capture("fresh", "fetched");
    await settleStuckProcessing(local.db, { expireBacklog: false });
    const kept = await local.db
      .select({ id: document.id, status: document.status })
      .from(document);
    expect(kept.every((d) => d.status === "fetched")).toBe(true);
    await settleStuckProcessing(local.db, { expireBacklog: true });
    const after = await local.db
      .select({ id: document.id, status: document.status })
      .from(document);
    expect(after.toSorted((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "day-old", status: "skipped" },
      { id: "fresh", status: "fetched" },
    ]);
  });
});

describe("the owner's Read now", () => {
  const started: string[][] = [];
  const reading = (budget = "1") =>
    ({
      ...env(budget),
      READ_DOCUMENT: {
        createBatch: ({ instances }: { instances: { id: string }[] }) => {
          started.push(instances.map((i) => i.id));
          return Promise.resolve([]);
        },
      },
    }) as unknown as Env;

  beforeEach(() => {
    started.length = 0;
  });

  it("starts readers on waiting documents with the switch off, and editors follow for a while", async () => {
    await capture("waiting", "fetched");
    await capture("read", "processed");
    const now = new Date();
    expect(await editorsFollow(local.db, now)).toBe(false);
    expect(
      await readNow(reading(), local.db, ["waiting", "read", "missing"])
    ).toEqual({ started: ["waiting"] });
    expect(started).toEqual([["waiting"]]);
    expect(await editorsFollow(local.db, now)).toBe(true);
    expect(
      await editorsFollow(
        local.db,
        new Date(now.getTime() + READ_NOW_HOLD_MS + 60_000)
      )
    ).toBe(false);
    // The switch stays off: the sweep still starts nothing by itself.
    expect(await readingGate(reading(), local.db)).toMatchObject({
      open: false,
      reason: "live processing is off",
    });
  });

  it("reads a failed document again, under a fresh Workflow instance", async () => {
    await capture("lost", "failed");
    expect(await readNow(reading(), local.db, ["lost"])).toEqual({
      started: ["lost"],
    });
    const [ids] = started;
    expect(ids?.[0]?.startsWith("lost-")).toBe(true);
    const row = await local.d1
      .prepare("select status, failure_reason from document where id = 'lost'")
      .first();
    expect(row).toEqual({ status: "fetched", failure_reason: null });
  });

  it("refuses when nothing chosen waits, or the day's budget is spent", async () => {
    await capture("read", "processed");
    expect(await readNow(reading(), local.db, ["read"])).toEqual({
      refused: "None of these documents is waiting to be read",
    });
    await capture("waiting", "fetched");
    await spend(1, new Date());
    expect(await readNow(reading(), local.db, ["waiting"])).toEqual({
      refused: "Not started: daily budget spent",
    });
    expect(started).toEqual([]);
    expect(await readNowUntil(local.db)).toBeNull();
  });
});

describe("a reader's Workflow instance", () => {
  it("is the document's ID, and a fresh one for a retry of a failed read", () => {
    const at = new Date("2026-12-08T18:30:00Z");
    expect(readerInstanceId("doc-1", false, at)).toBe("doc-1");
    const retry = readerInstanceId("doc-1", true, at);
    expect(retry).not.toBe("doc-1");
    expect(retry.startsWith("doc-1-")).toBe(true);
  });
});
