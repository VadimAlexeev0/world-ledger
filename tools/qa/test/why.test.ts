import { loadMethodView, loadWhy } from "@world-ledger/api/views/why";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { source } from "@world-ledger/db/schema/ingest";
import { assessment, claim } from "@world-ledger/db/schema/ledger";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedLedger } from "../src/seed-ledger.ts";

// "Why this label" and the method page read a claim's assessments and the ledger's standings.

let local: LocalD1;
let claimId = "";

beforeAll(async () => {
  local = await localD1();
  await seedLedger(local, 0);
  const [row] = await local.db.all<{ id: string }>(
    sql`select id from claim where visibility = 'visible' order by id limit 1`
  );
  claimId = row?.id ?? "";
  const judged = (label: "unverified" | "one_bloc", at: number) => ({
    id: `as_qa_${label}`,
    claimId,
    dimensions: {
      self_attested: false,
      independent_corroboration: label === "one_bloc" ? "single_bloc" : "none",
      evidence_proximity: "official",
      incentive_alignment: "neutral",
      contestation: "none",
      specificity: "high",
      plausibility: "high",
      contradicted_against_interest: false,
      enemy_losses: false,
      provenance_health: "complete",
    },
    incentives: [
      { party: "A ministry", gains: "nothing", alignment: "neutral" },
    ],
    rationale: `Judged ${label}`,
    label,
    rulesVersion: "rules-5",
    evidenceKey: label,
    createdAt: new Date(at),
  });
  await local.db
    .insert(assessment)
    .values([judged("unverified", 1000), judged("one_bloc", 2000)]);
  await local.db
    .update(claim)
    .set({ label: "one_bloc" })
    .where(eq(claim.id, claimId));
}, 60_000);

afterAll(async () => {
  await local.dispose();
});

describe("why this label", () => {
  it("gives the latest judgement, its rule, and the standing before it", async () => {
    const view = await loadWhy(local.db, claimId);
    expect(view).toMatchObject({
      standing: "one_bloc",
      judged: { rationale: "Judged one_bloc", rulesVersion: "rules-5" },
      earlier: [{ standing: "uncorroborated", at: 1000 }],
    });
    expect(view?.judged?.reason).toMatch(/one bloc/u);
    expect(view?.judged?.dimensions.map((d) => d.name)).toContain(
      "Independent support"
    );
  });

  it("finds no claim that is not there", async () => {
    expect(await loadWhy(local.db, "cl_missing")).toBeNull();
  });

  it("counts the standings with an example, and the active sources' blocs", async () => {
    // The fixture's sources are retired, so none is read; one is made active here.
    const [first] = await local.db
      .select({ id: source.id })
      .from(source)
      .limit(1);
    await local.db
      .update(source)
      .set({ active: true })
      .where(eq(source.id, first?.id ?? ""));
    const view = await loadMethodView(local.db);
    const oneBloc = view.standings.find((s) => s.standing === "one_bloc");
    expect(oneBloc?.claims).toBeGreaterThan(0);
    expect(oneBloc?.example).not.toBeNull();
    expect(view.blocs.length).toBeGreaterThan(0);
  });
});
