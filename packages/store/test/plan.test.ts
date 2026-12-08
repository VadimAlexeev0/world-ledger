import { identityKey } from "@world-ledger/domain/keys";
import { describe, expect, it } from "vitest";

import { planFiling } from "../src/filing/plan";
import type { LedgerView } from "../src/filing/view";
import { filingOf, loadFixture } from "./helpers";

// The planner alone: a filing and a view of the ledger in, rows out, with no database.

const emptyView = (): LedgerView => ({
  live: new Map(),
  byQid: new Map(),
  byKey: new Map(),
  storyOfEvent: new Map(),
  eventOfClaim: new Map(),
  relations: new Map(),
});

const counter = () => {
  let n = 0;
  return (prefix: string) => {
    n += 1;
    return `${prefix}_${n}`;
  };
};

describe("planning a filing", () => {
  it("teaches a QID to the entity a name matches, and keeps a namesake with another QID apart", () => {
    const fixture = loadFixture("anadolu-haiku");
    const { read, file } = fixture.result;
    for (const e of read.entities.filter((x) => ["e1", "e2"].includes(x.key))) {
      e.name = "Hesham Badawy";
      e.type = "person";
    }
    for (const [key, qid] of [
      ["e1", "Q1"],
      ["e2", "Q2"],
    ] as const) {
      const d = file.entities.find((x) => x.key === key);
      if (d?.decision === "new") {
        d.qid = qid;
      }
    }
    const view = emptyView();
    view.byKey = new Map([
      [
        identityKey("Hesham Badawy"),
        [{ id: "ent_old", type: "person", qid: null }],
      ],
    ]);
    const planned = planFiling(filingOf(fixture), view, counter());
    if (!planned.ok) {
      throw new Error(planned.errors.join("; "));
    }
    const { plan } = planned;
    expect(plan.ids["e1"]).toBe("ent_old");
    expect(plan.qids).toEqual([{ id: "ent_old", qid: "Q1" }]);
    expect(plan.ids["e2"]).not.toBe("ent_old");
    expect(
      plan.rows.entities.find((e) => e.id === plan.ids["e2"])
    ).toMatchObject({ name: "Hesham Badawy", qid: "Q2" });
  });

  it("refuses a decision whose ledger record is gone, naming it", () => {
    const fixture = loadFixture("anadolu-haiku");
    const [first] = fixture.result.file.occurrences;
    if (first) {
      fixture.result.file.occurrences[0] = {
        key: first.key,
        decision: "attach",
        event: "ev_gone",
      };
    }
    const view = emptyView();
    view.live = new Map([["ev_gone", null]]);
    const planned = planFiling(filingOf(fixture), view, counter());
    expect(planned).toEqual({
      ok: false,
      errors: expect.arrayContaining([
        "o1: ev_gone is no longer in the ledger",
      ]),
      gone: ["ev_gone"],
    });
  });
});
