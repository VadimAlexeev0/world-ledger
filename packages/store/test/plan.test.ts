import { identityKey } from "@world-ledger/domain/keys";
import { describe, expect, it } from "vitest";

import { planFiling } from "../src/filing/plan";
import { relationKey } from "../src/filing/view";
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

  it("keeps apart a ledger entity the reader was shown and passed over, however the names match", () => {
    // The first night live: Israel's The Democrats met the US party's alias "Democrats".
    const fixture = loadFixture("anadolu-haiku");
    const { read, file } = fixture.result;
    const party = read.entities.find((x) => x.key === "e1");
    const decision = file.entities.find((x) => x.key === "e1");
    if (!(party && decision?.decision === "new")) {
      throw new Error("expected e1 filed as a new entity");
    }
    party.name = "The Democrats";
    party.type = "organization";
    decision.qid = null;
    const view = emptyView();
    view.byKey = new Map([
      [
        identityKey("The Democrats"),
        [{ id: "ent_us_party", type: "organization", qid: "Q29552" }],
      ],
    ]);
    const filed = (declined?: Record<string, string[]>) => {
      const planned = planFiling(
        filingOf({ ...fixture, result: { ...fixture.result, declined } }),
        view,
        counter()
      );
      if (!planned.ok) {
        throw new Error(planned.errors.join("; "));
      }
      return planned.plan;
    };
    // Not shown to the reader: the exact match is reused, as before.
    expect(filed().ids["e1"]).toBe("ent_us_party");
    // Shown and passed over: a new entity of its own.
    const apart = filed({ e1: ["ent_us_party"] });
    expect(apart.ids["e1"]).not.toBe("ent_us_party");
    expect(
      apart.rows.entities.find((e) => e.id === apart.ids["e1"])
    ).toMatchObject({ name: "The Democrats", qid: null });
  });

  it("finds a two-way tie whichever way round the ledger holds it", () => {
    // 9 Dec: "Ansar Allah at war with the Saudi-led coalition" was filed beside the ledger's
    // "Saudi-led coalition at war with Ansar Allah", one war drawn twice.
    const fixture = loadFixture("anadolu-haiku");
    const { read, file } = fixture.result;
    const [first] = read.relations;
    if (!first) {
      throw new Error("expected the fixture to state a relation");
    }
    read.relations = [
      { ...first, subject: "e5", type: "at_war_with", object: "e6" },
    ];
    for (const d of file.entities) {
      if (d.decision === "new" && ["e5", "e6"].includes(d.key)) {
        d.qid = null;
      }
    }
    const view = emptyView();
    view.byKey = new Map([
      [
        identityKey("United States"),
        [{ id: "ent_us", type: "state", qid: null }],
      ],
      [identityKey("Iran"), [{ id: "ent_iran", type: "state", qid: null }]],
    ]);
    view.relations = new Map([
      [relationKey("ent_iran", "at_war_with", "ent_us"), "rel_war"],
    ]);
    const planned = planFiling(filingOf(fixture), view, counter());
    if (!planned.ok) {
      throw new Error(planned.errors.join("; "));
    }
    expect(planned.plan.ids["r0"]).toBe("rel_war");
    expect(planned.plan.rows.relations).toEqual([]);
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
