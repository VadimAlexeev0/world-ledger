import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ownerFix } from "../src/audit/owner-fix";
import type { OwnerFix, OwnerFixOutcome } from "../src/audit/owner-fix";
import { correct } from "../src/correct";
import { fileDocument } from "../src/filing/file";
import type { FilingReceipt } from "../src/filing/types";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";

// The owner's precise corrections (LEARNING-PLAN.md §4): applied at once, beside a correction the
// owner's undo reverses, and a replay writes nothing.

let local: LocalD1;
let filed: FilingReceipt;

beforeEach(async () => {
  local = await localD1();
  const fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  filed = receiptOf(await fileDocument(local.db, filingOf(fixture)));
});

afterEach(async () => {
  await local.dispose();
});

let n = 0;
const fix = (body: OwnerFix, key = `k${(n += 1)}`) =>
  ownerFix(local.db, {
    key,
    author: "owner",
    fix: body,
    reason: "The ministry spoke, not the minister",
  });

const ok = (outcome: OwnerFixOutcome) => {
  if (!("receipt" in outcome)) {
    throw new Error(outcome.invalid.join("; "));
  }
  return outcome.receipt;
};

const undo = (kind: "entity" | "assertion" | "claim", id: string) =>
  correct(local.db, {
    key: `undo-${(n += 1)}`,
    author: "owner",
    subject: { kind, id },
    action: "undo",
    reason: "back",
  });

describe("the owner's precise corrections", () => {
  it("retypes an entity, once, and an undo puts its type back", async () => {
    const entityId = filed.ids["e1"] ?? "";
    const before = await local.db.get<{ type: string }>(
      sql`select type from entity where id = ${entityId}`
    );
    const after = before?.type === "person" ? "organization" : "person";
    const first = ok(await fix({ kind: "retype", entityId, after }, "same"));
    const again = ok(await fix({ kind: "retype", entityId, after }, "same"));
    expect(again).toEqual({ ...first, replayed: true });
    expect(
      await local.db.get(sql`select type from entity where id = ${entityId}`)
    ).toEqual({ type: after });
    expect("receipt" in (await undo("entity", entityId))).toBe(true);
    expect(
      await local.db.get(sql`select type from entity where id = ${entityId}`)
    ).toEqual(before);
  });

  it("fixes an assertion's speaker, and an undo restores it", async () => {
    const row = await local.db.get<{ id: string; label: string }>(
      sql`select id, actor_label as label from assertion limit 1`
    );
    const assertionId = row?.id ?? "";
    ok(
      await fix({
        kind: "attribution",
        assertionId,
        actorEntityId: null,
        actorLabel: "The foreign ministry",
      })
    );
    expect(
      await local.db.get(
        sql`select actor_label as label from assertion where id = ${assertionId}`
      )
    ).toEqual({ label: "The foreign ministry" });
    expect("receipt" in (await undo("assertion", assertionId))).toBe(true);
    expect(
      await local.db.get(
        sql`select actor_label as label from assertion where id = ${assertionId}`
      )
    ).toEqual({ label: row?.label });
  });

  it("re-judges a claim as the owner's own assessment, keyed to its evidence", async () => {
    const claimId = filed.ids["c1"] ?? "";
    ok(await fix({ kind: "rejudge", claimId, label: "disputed" }));
    const claim = await local.db.get<{ label: string; key: string | null }>(
      sql`select label, judged_key as key from claim where id = ${claimId}`
    );
    expect(claim?.label).toBe("disputed");
    expect(claim?.key).toMatch(/:/u);
    const assessed = await local.db.get<{ rules: string; key: string }>(
      sql`select rules_version as rules, evidence_key as key from assessment where claim_id = ${claimId}`
    );
    expect(assessed).toEqual({ rules: "owner", key: claim?.key });
    expect("receipt" in (await undo("claim", claimId))).toBe(true);
    expect(
      await local.db.get(
        sql`select count(*) as n from assessment where claim_id = ${claimId}`
      )
    ).toEqual({ n: 0 });
  });

  it("refuses a fix whose record is gone", async () => {
    const outcome = await fix({
      kind: "retype",
      entityId: "ent_missing",
      after: "person",
    });
    expect(outcome).toEqual({ invalid: ["entity ent_missing is gone"] });
  });
});
