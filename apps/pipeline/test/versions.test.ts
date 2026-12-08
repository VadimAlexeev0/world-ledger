import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { SUPERSEDED_REASON } from "@world-ledger/db/reasons";
import { document, source } from "@world-ledger/db/schema/ingest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { sourceTrims } from "../src/ingest/sources";
import {
  VERSION_HOLD_MS,
  skipSupersededVersions,
  storyVersion,
  supersededIds,
} from "../src/ingest/versions";
import { findUnreadDocuments } from "../src/reader/start";

// A re-issued story's versions (sources.md §6): Yonhap's "(LEAD)" and "(2nd LD)" re-issues of one
// story, captured on 8 Dec 2026.

const PATTERN = sourceTrims.yonhap?.versions ?? /$^/u;
const view = (id: string) => `https://en.yna.co.kr/view/${id}`;
const FIRST = view("AEN20261208002800315");
const LEAD = view("AEN20261208002851315");
const SECOND = view("AEN20261208002852315");
const OTHER = view("AEN20261208002500315");

let local: LocalD1;

beforeEach(async () => {
  local = await localD1();
  for (const id of ["yonhap", "bbc"]) {
    // oxlint-disable-next-line no-await-in-loop -- two sources
    await local.db.insert(source).values({
      id,
      name: id,
      homepage: `https://${id}.example`,
      kind: "outlet",
      originGroup: id,
      bloc: "west",
      country: "GB",
      language: "en",
      feeds: [],
    });
  }
});

afterEach(async () => {
  await local.dispose();
});

const capture = (
  id: string,
  url: string,
  status: "discovered" | "fetched" | "processed",
  at: Date,
  sourceId = "yonhap"
) =>
  local.db.insert(document).values({
    id,
    sourceId,
    url,
    fingerprint: id,
    status,
    discoveredAt: at,
    fetchedAt: status === "discovered" ? null : at,
  });

describe("a re-issued story", () => {
  it("is named by Yonhap's address: the story, then its version", () => {
    expect(storyVersion(PATTERN, FIRST)).toEqual({
      story: "202612080028",
      version: 0,
    });
    expect(storyVersion(PATTERN, SECOND)).toEqual({
      story: "202612080028",
      version: 52,
    });
    expect(
      storyVersion(PATTERN, "https://en.yna.co.kr/news/latest")
    ).toBeNull();
  });

  it("supersedes every earlier version, and nothing of another story", () => {
    const rows = [
      { id: "first", url: FIRST },
      { id: "lead", url: LEAD },
      { id: "second", url: SECOND },
      { id: "other", url: OTHER },
    ];
    expect(supersededIds(PATTERN, rows).toSorted()).toEqual(["first", "lead"]);
  });

  it("skips the earlier versions still unread, and leaves one already read", async () => {
    const at = new Date("2026-12-08T10:00:00Z");
    await capture("read", FIRST, "processed", at);
    await capture("waiting", LEAD, "fetched", at);
    await capture("latest", SECOND, "discovered", at);
    await capture("other", OTHER, "fetched", at);
    expect(await skipSupersededVersions(local.db, "yonhap", at)).toEqual([
      "waiting",
    ]);
    const rows = await local.d1
      .prepare("select id, status, failure_reason from document order by id")
      .all();
    expect(rows.results).toEqual([
      { id: "latest", status: "discovered", failure_reason: null },
      { id: "other", status: "fetched", failure_reason: null },
      { id: "read", status: "processed", failure_reason: null },
      { id: "waiting", status: "skipped", failure_reason: SUPERSEDED_REASON },
    ]);
  });

  it("waits two hours before the sweep reads it; other sources do not wait", async () => {
    const now = new Date("2026-12-08T12:00:00Z");
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    await capture("yonhap-fresh", OTHER, "fetched", ago(30));
    await capture(
      "yonhap-due",
      FIRST,
      "fetched",
      ago(VERSION_HOLD_MS / 60_000 + 1)
    );
    await capture(
      "bbc-fresh",
      "https://bbc.example/1",
      "fetched",
      ago(30),
      "bbc"
    );
    const unread = await findUnreadDocuments(local.db, null, { now });
    expect(unread.toSorted()).toEqual(["bbc-fresh", "yonhap-due"]);
  });
});
