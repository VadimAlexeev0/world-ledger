import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { correct } from "../src/correct";
import type { CorrectionOutcome, CorrectionRequest } from "../src/correct";
import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";

let local: LocalD1;
let filed: FilingReceipt;
let claimId = "";
let storyId = "";

beforeEach(async () => {
  local = await localD1();
  const fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  filed = receiptOf(await fileDocument(local.db, filingOf(fixture)));
  claimId = filed.ids["c1"] ?? "";
  storyId = filed.touched.story?.[0] ?? "";
});

afterEach(async () => {
  await local.dispose();
});

const request = (
  key: string,
  action: CorrectionRequest["action"]
): CorrectionRequest => ({
  key,
  author: "owner",
  subject: { kind: "claim", id: claimId },
  action,
  reason: "test",
});

const visibility = async () => {
  const row = await local.db.get<{ v: string }>(
    sql`select visibility as v from claim where id = ${claimId}`
  );
  return row?.v;
};

const receipt = (outcome: CorrectionOutcome) => {
  if (!("receipt" in outcome)) {
    throw new Error(outcome.invalid.join("; "));
  }
  return outcome.receipt;
};

describe("correct", () => {
  it("hides a claim, records the correction, and marks its story", async () => {
    const done = receipt(await correct(local.db, request("k1", "hide")));
    expect(await visibility()).toBe("hidden");
    expect(done.visibility).toBe("hidden");
    expect(done.touched).toEqual({ claim: [claimId], story: [storyId] });
    expect(done.seq).toBeGreaterThan(filed.seq);
  });

  it("writes nothing when the same key comes again", async () => {
    const first = receipt(await correct(local.db, request("k1", "hide")));
    const again = receipt(await correct(local.db, request("k1", "hide")));
    expect(again.replayed).toBe(true);
    expect(again.seq).toBe(first.seq);
    const rows = await local.db.get<{ n: number }>(
      sql`select count(*) as n from correction`
    );
    expect(rows?.n).toBe(1);
  });

  it("undoes the latest correction, back to what it was before", async () => {
    receipt(await correct(local.db, request("k1", "hide")));
    receipt(await correct(local.db, request("k2", "delete")));
    expect(await visibility()).toBe("deleted");
    receipt(await correct(local.db, request("k3", "undo")));
    expect(await visibility()).toBe("hidden");
    receipt(await correct(local.db, request("k4", "undo")));
    expect(await visibility()).toBe("visible");
    const none = await correct(local.db, request("k5", "undo"));
    expect("invalid" in none).toBe(true);
  });

  it("refuses to hide what is already hidden, or a record that does not exist", async () => {
    receipt(await correct(local.db, request("k1", "hide")));
    expect("invalid" in (await correct(local.db, request("k2", "hide")))).toBe(
      true
    );
    const missing = await correct(local.db, {
      ...request("k3", "hide"),
      subject: { kind: "event", id: "ev_missing" },
    });
    expect(missing).toEqual({ invalid: ["no event ev_missing"] });
  });
});
