import { loadQuality } from "@world-ledger/api/views/console";
import {
  consoleOverviewSchema,
  loadConsoleOverview,
  loadConsoleStatus,
} from "@world-ledger/api/views/console-status";
import {
  loadReadQueue,
  loadSessionRows,
  loadSourceTable,
} from "@world-ledger/api/views/console-tables";
import { loadHiddenOnPage } from "@world-ledger/api/views/hidden";
import { loadHomeView } from "@world-ledger/api/views/home";
import { loadStoryView } from "@world-ledger/api/views/story";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { ingestRun } from "@world-ledger/db/schema/ingest";
import {
  AUDIT_SAMPLE,
  AUDIT_SYMMETRY,
  AUDIT_SINCE,
  writeSetting,
} from "@world-ledger/db/settings";
import type { ResolvedFinding } from "@world-ledger/domain/contracts/audit";
import { applyAudit } from "@world-ledger/store/audit/apply";
import { decideProposal } from "@world-ledger/store/audit/decide";
import { correct } from "@world-ledger/store/correct";
import { sql } from "drizzle-orm";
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

const FIRST_PAGE = { page: 0, size: 50 };

/** The console's tabs as the owner would open them. */
const consoleOf = async () => {
  const [status, sources, quality] = await Promise.all([
    loadConsoleStatus(local.db, null, capturedAt),
    loadSourceTable(local.db, capturedAt),
    loadQuality(local.db, { markers: FIRST_PAGE, corrections: FIRST_PAGE }),
  ]);
  return {
    live: status.live,
    sources,
    corrections: quality.corrections.rows,
    proposals: quality.proposals,
    audit: quality.audit,
  };
};

describe("the owner's console", () => {
  it("lists the sources and starts with live processing off and nothing corrected", async () => {
    const view = await consoleOf();
    expect(view.live).toEqual({ on: false, since: null });
    expect(view.sources.length).toBeGreaterThan(0);
    expect(view.corrections).toEqual([]);
  });

  it("draws the header and the overview from the ledger, each within its schema", async () => {
    const status = await loadConsoleStatus(
      local.db,
      { cap: 5, credit: { left: 3.5, total: 140 } },
      capturedAt
    );
    expect(status.budget.cap).toBe(5);
    expect(status.credit).toEqual({ left: 3.5, total: 140 });
    const overview = await loadConsoleOverview(local.db, capturedAt);
    expect(() => consoleOverviewSchema.parse(overview)).not.toThrow();
    expect(overview.days).toHaveLength(14);
    expect(overview.ledger.stories).toBeGreaterThan(0);
  });

  it("pages the documents waiting for a reader and the agents' sessions", async () => {
    const queue = await loadReadQueue(local.db, { page: 0, size: 2 });
    expect(queue.rows.length).toBeLessThanOrEqual(2);
    expect(queue.total).toBeGreaterThanOrEqual(queue.rows.length);
    const none = await loadReadQueue(local.db, { q: "no title says this" });
    expect(none).toMatchObject({ rows: [], total: 0 });
    const sessions = await loadSessionRows(local.db, { page: 0, size: 5 });
    expect(sessions.rows.length).toBeLessThanOrEqual(5);
  });

  it("shows each source's last run and that run's error", async () => {
    const before = await consoleOf();
    const [first] = before.sources;
    if (!first) {
      throw new Error("the fixture has a source");
    }
    const run = (id: string, at: number, error: string | null) => ({
      id,
      sourceId: first.id,
      startedAt: new Date(at - 1000),
      finishedAt: new Date(at),
      feedItems: 0,
      discovered: 0,
      error,
    });
    await local.db
      .insert(ingestRun)
      .values([
        run("run_old", capturedAt - 600_000, "feed returned 503"),
        run("run_new", capturedAt - 60_000, null),
        run("run_mid", capturedAt - 300_000, "timed out"),
      ]);
    const after = await consoleOf();
    const shown = after.sources.find((s) => s.id === first.id);
    expect(shown).toMatchObject({
      lastRun: capturedAt - 60_000,
      lastError: null,
    });
    await local.db
      .insert(ingestRun)
      .values(run("run_newest", capturedAt - 1000, "feed returned 404"));
    const latest = await consoleOf();
    const failing = latest.sources.find((s) => s.id === first.id);
    expect(failing?.lastError).toBe("feed returned 404");
  });

  it("hides a story from the reader, lists the correction, and undoes it", async () => {
    const hidden = await correct(local.db, request("qa-hide", "hide"));
    expect("receipt" in hidden && hidden.receipt.visibility).toBe("hidden");
    expect(
      await loadStoryView(local.db, STORY, { now: capturedAt })
    ).toBeNull();
    const home = await loadHomeView(local.db, capturedAt);
    expect([...home.top, ...home.more].map((c) => c.id)).not.toContain(STORY);
    const view = await consoleOf();
    expect(view.corrections[0]).toMatchObject({
      subject: { kind: "story", id: STORY },
      action: "hide",
      undoable: true,
    });
    expect(view.corrections[0]?.subject.label).toBeTruthy();

    await correct(local.db, request("qa-undo", "undo"));
    expect(
      await loadStoryView(local.db, STORY, { now: capturedAt })
    ).not.toBeNull();
  });

  it("keeps a hidden story and its hidden event on the owner's page, marked, until undone", async () => {
    const [event] = await local.db.all<{ id: string; headline: string }>(
      sql`select id, headline from event where story_id = ${STORY} order by id limit 1`
    );
    if (!event) {
      throw new Error("The fixture story has no event");
    }
    const hideEvent = {
      key: "qa-hide-event",
      author: "owner",
      subject: { kind: "event" as const, id: event.id },
      action: "hide" as const,
      reason: "QA",
    };
    await correct(local.db, request("qa-hide-2", "hide"));
    await correct(local.db, hideEvent);
    const page = { kind: "story" as const, id: STORY };
    const owners = await loadStoryView(local.db, STORY, {
      now: capturedAt,
      owner: true,
    });
    expect(owners?.id).toBe(STORY);
    expect(owners?.events.map((e) => e.id)).not.toContain(event.id);
    const hidden = await loadHiddenOnPage(local.db, page);
    expect(hidden.self).toBe("hidden");
    expect(hidden.events).toEqual([
      expect.objectContaining({
        id: event.id,
        headline: event.headline,
        visibility: "hidden",
      }),
    ]);

    await correct(local.db, request("qa-undo-2", "undo"));
    await correct(local.db, {
      ...hideEvent,
      key: "qa-undo-event",
      action: "undo",
    });
    expect(await loadHiddenOnPage(local.db, page)).toMatchObject({
      self: null,
      events: [],
    });
  });

  it("draws the auditor's applied edits as diffs to undo, its proposals, and its last sample", async () => {
    const [entity] = await local.db.all<{ id: string; type: string }>(
      sql`select id, type from entity order by id limit 1`
    );
    const claims = await local.db.all<{ id: string }>(sql`
      select c.id from claim c join event e on e.id = c.event_id
      where e.story_id = ${STORY} order by c.id limit 2`);
    const [claimA, claimB] = claims.map((c) => c.id);
    if (!(entity && claimA && claimB)) {
      throw new Error("The fixture lacks an entity or two claims");
    }
    const after = entity.type === "person" ? "organization" : "person";
    const findings: ResolvedFinding[] = [
      {
        check: "incoherent_link",
        about: [{ kind: "entity", id: entity.id }],
        note: "Typed wrongly",
        safe: true,
        fix: {
          kind: "retype",
          entityId: entity.id,
          before: entity.type as never,
          after,
        },
      },
      {
        check: "duplicate",
        about: [{ kind: "claim", id: claimB }],
        note: "Says the same as the other",
        safe: false,
        fix: { kind: "merge", record: "claim", fromId: claimB, intoId: claimA },
      },
    ];
    await applyAudit(local.db, {
      sessionId: "ses_qa_audit",
      storyId: STORY,
      findings,
    });
    await writeSetting(local.db, AUDIT_SINCE, "1");
    await writeSetting(
      local.db,
      AUDIT_SAMPLE,
      JSON.stringify({
        at: capturedAt,
        storyId: STORY,
        sessionId: "ses_qa_sample",
        score: {
          claims: 4,
          agreed: 3,
          rate: 0.75,
          byDimension: { specificity: 1 },
          disagreements: [{}],
        },
      })
    );

    await writeSetting(
      local.db,
      AUDIT_SYMMETRY,
      JSON.stringify({
        tally: {
          west: { claims: 10, agreed: 9, compared: 10, gap: 0 },
          russia: { claims: 8, agreed: 4, compared: 8, gap: 6 },
        },
        counted: ["ses_qa_sample"],
      })
    );

    const view = await consoleOf();
    const edit = view.corrections.find((c) => c.action === "audit_edit");
    expect(edit).toMatchObject({
      subject: { kind: "entity", id: entity.id },
      undoable: true,
      diff: { kind: "retype", before: entity.type, after },
    });
    expect(view.proposals).toHaveLength(1);
    expect(view.proposals[0]).toMatchObject({
      check: "duplicate",
      diff: { kind: "merge", from: { id: claimB }, into: { id: claimA } },
    });
    expect(view.proposals[0]?.diff).toMatchObject({
      from: { label: expect.any(String) },
    });
    expect(view.audit.sample).toMatchObject({
      claims: 4,
      agreed: 3,
      disagreements: 1,
    });
    expect(view.audit.sinceAt).toEqual(expect.any(Number));
    expect(view.audit.symmetry?.spread).toBeCloseTo(0.75);

    await correct(local.db, {
      key: "qa-undo-audit",
      author: "owner",
      subject: { kind: "entity", id: entity.id },
      action: "undo",
      reason: null,
    });
    const undone = await consoleOf();
    expect(undone.corrections.find((c) => c.id === edit?.id)).toMatchObject({
      undoable: false,
      undone: true,
    });

    // Approved, the merge leaves the proposals for the corrections, final: no undo is offered.
    const proposal = view.proposals[0]?.id ?? "";
    const decided = await decideProposal(local.db, {
      key: "qa-approve",
      author: "owner",
      correctionId: proposal,
      decision: "approve",
    });
    expect("receipt" in decided).toBe(true);
    const approved = await consoleOf();
    expect(approved.proposals).toEqual([]);
    expect(approved.corrections.find((c) => c.id === proposal)).toMatchObject({
      status: "applied",
      undoable: false,
      diff: { kind: "merge" },
    });
  });
});
