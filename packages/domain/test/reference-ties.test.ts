import { describe, expect, it } from "vitest";

import { sourceTies, wikidataTies } from "../src/reference-ties";
import type { TieEntity } from "../src/reference-ties";

const entity = (
  id: string,
  type: string,
  qid: string | null,
  facts: TieEntity["facts"] = [],
  extra: Partial<TieEntity> = {}
): TieEntity => ({ id, type, name: id, qid, country: null, facts, ...extra });

const value = (
  qid: string,
  start: string | null = null,
  end: string | null = null
) => ({
  qid,
  start,
  end,
});

describe("wikidataTies", () => {
  it("draws a tie a fact states between two entities of the ledger", () => {
    const ties = wikidataTies([
      entity("nabiullina", "person", "Q1", []),
      entity("cbr", "organization", "Q2", [
        { property: "P488", values: [value("Q1", "2013-06-24")] },
      ]),
    ]);
    expect(ties).toEqual([
      {
        subjectId: "nabiullina",
        type: "leads",
        objectId: "cbr",
        validFrom: "2013-06-24",
        validTo: null,
        basis: "wikidata",
        factId: "Q2/P488",
      },
    ]);
  });

  it("keeps the current period of a tie held several times", () => {
    const ties = wikidataTies([
      entity("trump", "person", "Q22686", [
        {
          property: "P102",
          values: [
            value("Q29468", "1987-07", "1999-10"),
            value("Q29552", "2001-08", "2009-09"),
            value("Q29468", "2012-04"),
            value("Q29468", "2009-09", "2011-12"),
          ],
        },
      ]),
      entity("gop", "organization", "Q29468"),
      entity("dems", "organization", "Q29552"),
    ]);
    expect(ties.map((t) => [t.objectId, t.validFrom, t.validTo])).toEqual([
      ["gop", "2012-04", null],
      ["dems", "2001-08", "2009-09"],
    ]);
  });

  it("turns away a fact whose ends do not fit the tie", () => {
    const ties = wikidataTies([
      entity("apec", "organization", "Q1", [
        { property: "P463", values: [value("Q2")] },
      ]),
      entity("canada", "state", "Q2"),
    ]);
    expect(ties).toEqual([]);
  });

  it("hangs an organization from its country only when nothing else ties it", () => {
    const ties = wikidataTies([
      entity("state-dept", "organization", "Q1", [
        { property: "P17", values: [value("Q30")] },
      ]),
      entity("ofac", "organization", "Q2", [
        { property: "P17", values: [value("Q30")] },
        { property: "P749", values: [value("Q3")] },
      ]),
      entity("treasury", "organization", "Q3"),
      entity("us", "state", "Q30"),
    ]);
    expect(ties.map((t) => `${t.subjectId} ${t.type} ${t.objectId}`)).toEqual([
      "ofac part_of treasury",
      "state-dept located_in us",
    ]);
  });
});

describe("sourceTies", () => {
  it("ties state media and official bodies to their state", () => {
    const entities = [
      entity("rt", "organization", null, [], { name: "RT" }),
      entity("mfa", "organization", null, [], {
        name: "Russian Foreign Ministry",
      }),
      entity("russia", "state", "Q159", [], { country: "RU" }),
    ];
    const ties = sourceTies(
      [
        { name: "RT", kind: "state_media", country: "RU" },
        { name: "Russian Foreign Ministry", kind: "official", country: "RU" },
        { name: "Readovka", kind: "outlet", country: "RU" },
      ],
      entities
    );
    expect(
      ties.map((t) => `${t.subjectId} ${t.type} ${t.objectId} ${t.basis}`)
    ).toEqual(["russia owns rt sources", "mfa part_of russia sources"]);
  });
});

describe("wikidataTies over a person's past", () => {
  // The Israel Defense Forces' page drew five Israeli politicians, Yitzhak Rabin and his assassin
  // as its members, from where each once served (9 Dec 2026).
  it("draws no tie from a military branch Wikidata leaves open", () => {
    const ties = wikidataTies([
      entity("idf", "organization", "Q1"),
      entity("bennett", "person", "Q2", [
        { property: "P241", values: [value("Q1")] },
      ]),
    ]);
    expect(ties).toEqual([]);
  });

  it("ends a dead person's open ties at their death", () => {
    const ties = wikidataTies([
      entity("labour", "organization", "Q1"),
      entity(
        "rabin",
        "person",
        "Q2",
        [{ property: "P102", values: [value("Q1")] }],
        { died: "1995-11-04" }
      ),
    ]);
    expect(ties.map((t) => t.validTo)).toEqual(["1995-11-04"]);
  });

  // Owner, 9 Dec 2026: undated jobs and memberships read as current ("member of UFC", "employer
  // American Express"). A party membership stays: Netanyahu's Likud is undated in Wikidata.
  it("draws no tie from a person's undated job, membership or office, but keeps their party", () => {
    const ties = wikidataTies([
      entity("amex", "organization", "Q1"),
      entity("ufc", "organization", "Q2"),
      entity("knesset", "organization", "Q3"),
      entity("likud", "organization", "Q4"),
      entity("person", "person", "Q5", [
        { property: "P108", values: [value("Q1")] },
        { property: "P463", values: [value("Q2")] },
        { property: "P39", values: [value("Q3")] },
        { property: "P102", values: [value("Q4")] },
      ]),
    ]);
    expect(ties.map((t) => t.objectId)).toEqual(["likud"]);
    const dated = wikidataTies([
      entity("amex", "organization", "Q1"),
      entity("person", "person", "Q5", [
        { property: "P108", values: [value("Q1", "2019")] },
      ]),
    ]);
    expect(dated.map((t) => t.validFrom)).toEqual(["2019"]);
  });

  it("keeps a state's undated membership of a body", () => {
    const ties = wikidataTies([
      entity("un", "organization", "Q1"),
      entity("saudi", "state", "Q2", [
        { property: "P463", values: [value("Q1")] },
      ]),
    ]);
    expect(ties.map((t) => t.subjectId)).toEqual(["saudi"]);
  });
});

describe("wikidataTies over fixed-term seats", () => {
  // Rwanda's 2013 Security Council seat read as current (owner, 9 Dec 2026).
  it("ends an elected Security Council seat with its two-year term", () => {
    const ties = wikidataTies([
      entity("unsc", "organization", "Q37470"),
      entity("rwanda", "state", "Q1037", [
        { property: "P463", values: [value("Q37470", "2013-01-01")] },
      ]),
    ]);
    expect(ties.map((t) => t.validTo)).toEqual(["2014-12-31"]);
  });

  it("leaves a permanent member's seat open", () => {
    const ties = wikidataTies([
      entity("unsc", "organization", "Q37470"),
      entity("france", "state", "Q142", [
        { property: "P463", values: [value("Q37470", "1945-10-24")] },
      ]),
    ]);
    expect(ties.map((t) => t.validTo)).toEqual([null]);
  });
});
