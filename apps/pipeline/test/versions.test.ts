import { ledgerKey, parseLedgerKey } from "@world-ledger/db/ledgers";
import { EXPIRED_REASON, TRIAGE_REASON_PREFIX } from "@world-ledger/db/reasons";
import type { document } from "@world-ledger/db/schema/ingest";
import { describe, expect, it } from "vitest";

import { asCaptured } from "../src/ingest/replicate";
import { keyOfObjectName } from "../src/ledger-env";

type DocumentRow = typeof document.$inferSelect;

const row = (patch: Partial<DocumentRow>): DocumentRow => ({
  id: "doc_1",
  sourceId: "src_1",
  url: "https://example.com/a",
  fingerprint: "f",
  title: "A",
  byline: null,
  language: "en",
  publishedAt: null,
  discoveredAt: new Date(0),
  fetchedAt: new Date(0),
  fetchAttempts: 1,
  bodyKey: "docs/doc_1",
  bodyChars: 100,
  bodyHash: "h",
  status: "fetched",
  failureReason: null,
  triage: null,
  processedAt: null,
  updatedAt: new Date(0),
  ...patch,
});

describe("ledger keys", () => {
  it("keeps the primary's plain name and prefixes every other generation", () => {
    expect(ledgerKey({ slot: "a", generation: 0 })).toBe("a");
    expect(ledgerKey({ slot: "a", generation: 2 })).toBe("a2");
    expect(ledgerKey({ slot: "b", generation: 1 })).toBe("b1");
  });

  it("parses what it writes and refuses unknown slots", () => {
    expect(parseLedgerKey("a")).toEqual({ slot: "a", generation: 0 });
    expect(parseLedgerKey("c12")).toEqual({ slot: "c", generation: 12 });
    expect(parseLedgerKey("z1")).toBeNull();
    expect(parseLedgerKey("b1:x")).toBeNull();
  });

  it("finds a Durable Object's version from its name", () => {
    expect(keyOfObjectName("b1:ev_123")).toBe("b1");
    expect(keyOfObjectName("ev_123")).toBe("a");
    expect(keyOfObjectName("global")).toBe("a");
    // A Durable Object reached by id rather than by name has none.
    const unnamed: string | undefined = undefined;
    expect(keyOfObjectName(unnamed)).toBe("a");
  });
});

describe("asCaptured", () => {
  it("shows the primary's processing as captured", () => {
    for (const status of [
      "queued",
      "processing",
      "processed",
      "failed",
    ] as const) {
      const copy = asCaptured(
        row({ status, failureReason: "x", processedAt: new Date(1) })
      );
      expect(copy.status).toBe("fetched");
      expect(copy.failureReason).toBeNull();
      expect(copy.processedAt).toBeNull();
    }
  });

  it("undoes the primary's triage and expiry but keeps capture's skips", () => {
    expect(
      asCaptured(
        row({ status: "skipped", failureReason: `${TRIAGE_REASON_PREFIX}low` })
      ).status
    ).toBe("fetched");
    expect(
      asCaptured(row({ status: "skipped", failureReason: EXPIRED_REASON }))
        .status
    ).toBe("fetched");
    const copy = asCaptured(
      row({ status: "skipped", failureReason: "Copy of doc_0" })
    );
    expect(copy.status).toBe("skipped");
    expect(copy.failureReason).toBe("Copy of doc_0");
  });

  it("passes capture states through", () => {
    expect(asCaptured(row({ status: "discovered" })).status).toBe("discovered");
    expect(asCaptured(row({ status: "scrape_failed" })).status).toBe(
      "scrape_failed"
    );
  });
});
