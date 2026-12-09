import { describe, expect, it } from "vitest";

import {
  checkProfile,
  confirmedEdition,
  revisedEdition,
} from "../src/contracts/check-profile";
import type {
  CitableClaim,
  ProfileContext,
} from "../src/contracts/check-profile";
import { checkUpkeep, relationTriple } from "../src/contracts/check-upkeep";
import type {
  UpkeepContext,
  UpkeepRelation,
} from "../src/contracts/check-upkeep";
import {
  entityEditionSchema,
  profileSchema,
  upkeepSchema,
} from "../src/contracts/entity-editor";
import type { WikidataFact } from "../src/wikidata";
import { factText } from "../src/wikidata";

const claim = (
  id: string,
  proposition: string,
  label: CitableClaim["label"] = null,
  time: string | null = "2026-10-18"
): CitableClaim => ({ id, proposition, label, time });

const claims = new Map(
  [
    claim("cl_ask", "Mara Venn asked parliament to authorise troops"),
    claim("cl_office", "Mara Venn has been president of Veloria since 2019"),
    claim("cl_toll", "Twelve people died in the strike", "contested"),
    claim("cl_met", "Mara Venn met the Kestrian envoy", "corroborated"),
  ].map((c) => [c.id, c])
);

const office: WikidataFact = {
  id: "Q1/P39",
  property: "P39",
  label: "position held",
  values: [
    { text: "President of Veloria", qid: "Q9", start: "2019-05-02", end: null },
  ],
};
const facts = new Map([[office.id, office]]);

const profileCtx: ProfileContext = {
  entityId: "ent_venn",
  claims,
  facts,
  linkable: new Set(["ent_veloria", "ent_parliament", "ev_ask"]),
};

const profile = (
  sentences: { text: string; cites: string[] }[],
  description?: string
) =>
  checkProfile(
    profileSchema.parse({ profile: sentences, description }),
    profileCtx
  );

const errorsOf = (result: { ok: boolean; errors?: string[] }) =>
  result.ok ? [] : (result.errors ?? []);

describe("checkProfile", () => {
  it("accepts sentences citing shown claims and facts, and tidies them", () => {
    const result = profile(
      [
        {
          text: "Mara Venn, president of [Veloria](ent_veloria) since 2019, asked [parliament](ent_parliament) to authorise troops",
          cites: ["cl_ask", "Q1/P39", "cl_ask"],
        },
      ],
      "President of Veloria."
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.profile[0]?.text.endsWith("troops.")).toBe(true);
      expect(result.profile.profile[0]?.cites).toEqual(["cl_ask", "Q1/P39"]);
      expect(result.profile.description).toBe("President of Veloria");
    }
  });

  it("names a citation that was not shown, and a sentence that rests only on Wikidata", () => {
    const errors = errorsOf(
      profile([
        { text: "Mara Venn leads Veloria.", cites: ["cl_other"] },
        { text: "She took office in 2019.", cites: ["Q1/P39"] },
        { text: "She heads its army.", cites: ["Q1/P241"] },
      ])
    );
    expect(errors).toContain(
      "profile[0]: cites cl_other, which was not shown to you"
    );
    expect(errors.some((e) => e.startsWith("profile[1]: cites no claim"))).toBe(
      true
    );
    expect(errors).toContain(
      "profile[2]: cites Q1/P241, which is not among the Wikidata facts shown"
    );
  });

  it("sends back a sentence that joins claims of different standings", () => {
    const errors = errorsOf(
      profile([
        {
          text: "Mara Venn met the Kestrian envoy after the strike that killed 12.",
          cites: ["cl_met", "cl_toll"],
        },
      ])
    );
    expect(errors[0]).toContain("joins claims of different standings");
    expect(errors[0]).toContain("cl_met established");
    expect(errors[0]).toContain("cl_toll disputed");
  });

  it("checks links: shown, not the entity itself, first mention only", () => {
    const errors = errorsOf(
      profile([
        {
          text: "[Mara Venn](ent_venn) asked [Veloria](ent_veloria)'s parliament for troops.",
          cites: ["cl_ask"],
        },
        {
          text: "[Veloria](ent_veloria) borders [Kestria](ent_kestria).",
          cites: ["cl_met"],
        },
      ])
    );
    expect(errors.some((e) => e.includes("links the entity to itself"))).toBe(
      true
    );
    expect(errors.some((e) => e.includes("already linked earlier"))).toBe(true);
    expect(
      errors.some((e) => e.includes("ent_kestria, which was not shown"))
    ).toBe(true);
  });

  it("refuses hedges, talk of verification, IDs in text and two sentences in one", () => {
    const errors = errorsOf(
      profile([
        { text: "Mara Venn reportedly asked for troops.", cites: ["cl_ask"] },
        {
          text: "The claim is unverified. She met the envoy.",
          cites: ["cl_met"],
        },
        {
          text: "She cited cl_0mvh9zehm249751c2f3 as proof.",
          cites: ["cl_met"],
        },
      ])
    );
    expect(errors.some((e) => e.includes('"reportedly"'))).toBe(true);
    expect(errors.some((e) => e.includes('"unverified"'))).toBe(true);
    expect(errors.some((e) => e.includes("more than one sentence"))).toBe(true);
    expect(errors.some((e) => e.includes("write names, not IDs"))).toBe(true);
  });

  it("refuses a passive that hides who says it", () => {
    const errors = errorsOf(
      profile([
        {
          text: "Mara Venn is believed to have asked for troops.",
          cites: ["cl_ask"],
        },
      ])
    );
    expect(errors.some((e) => e.includes('"is believed to"'))).toBe(true);
  });

  it("counts the budget: three sentences, about 70 words, a one-line description", () => {
    const long = Array.from({ length: 30 }, () => "word").join(" ");
    const errors = errorsOf(
      profile(
        [
          { text: `${long}.`, cites: ["cl_ask"] },
          { text: `${long}.`, cites: ["cl_ask"] },
          { text: `${long}.`, cites: ["cl_ask"] },
          { text: "Short.", cites: ["cl_ask"] },
        ],
        "x".repeat(90)
      )
    );
    expect(errors.some((e) => e.includes("4 sentences"))).toBe(true);
    expect(errors.some((e) => e.includes("91 words"))).toBe(true);
    expect(errors.some((e) => e.startsWith("description runs to 90"))).toBe(
      true
    );
  });
});

describe("editions", () => {
  const before = [
    { text: "Mara Venn asked parliament for troops.", cites: ["cl_ask"] },
    { text: "She refused to vote.", cites: ["cl_ask"] },
  ];

  it("confirms every sentence the self-check kept", () => {
    const edition = confirmedEdition(before);
    expect(entityEditionSchema.parse(edition)).toEqual(edition);
    expect(edition.profile.every((s) => s.check.status === "confirmed")).toBe(
      true
    );
  });

  it("records the reason and the earlier wording of a revised sentence", () => {
    const after = [
      before[0] ?? { text: "", cites: [] },
      { text: "Parliament postponed the vote.", cites: ["cl_ask"] },
    ];
    const edition = revisedEdition(before, after, "postponed, not refused");
    expect(edition.profile[0]?.check).toEqual({ status: "confirmed" });
    expect(edition.profile[1]?.check).toEqual({
      status: "revised",
      reason: "postponed, not refused",
      before: "She refused to vote.",
    });
  });
});

const relation = (
  id: string,
  subjectId: string,
  type: string,
  objectId: string,
  backing: [string, "backs" | "disputes"][]
): UpkeepRelation => ({
  id,
  subjectId,
  type,
  objectId,
  from: null,
  to: null,
  backing: new Map(backing),
});

const upkeepCtx: UpkeepContext = {
  entity: { id: "ent_venn", name: "Mara Venn", qid: null },
  relations: new Map(
    [
      relation("rel_office", "ent_venn", "holds_office", "ent_veloria", [
        ["cl_office", "backs"],
      ]),
      relation("rel_ally", "ent_kestria", "allied_with", "ent_venn", [
        ["cl_met", "backs"],
      ]),
    ].map((r) => [r.id, r])
  ),
  claims,
  facts,
  entities: new Map([
    ["ent_veloria", { id: "ent_veloria", name: "Veloria" }],
    ["ent_kestria", { id: "ent_kestria", name: "Kestria" }],
    ["ent_parliament", { id: "ent_parliament", name: "Parliament" }],
  ]),
  qids: new Set(["Q1"]),
  records: new Set(["ev_ask"]),
};

const upkeep = (input: unknown) =>
  checkUpkeep(upkeepSchema.parse(input), upkeepCtx);

describe("checkUpkeep", () => {
  it("dates a relation by the evidence it cites", () => {
    const result = upkeep({
      relations: [
        { relation: "rel_office", from: "2019-05-02", dated_by: ["Q1/P39"] },
      ],
    });
    expect(result.ok && result.upkeep.relations).toEqual([
      {
        relation: "rel_office",
        from: "2019-05-02",
        to: null,
        datedBy: ["Q1/P39"],
        add: [],
        drop: [],
      },
    ]);
  });

  it("sends back a date its evidence does not give, or one with no evidence", () => {
    const errors = errorsOf(
      upkeep({
        relations: [
          { relation: "rel_office", from: "2014", dated_by: ["cl_office"] },
          { relation: "rel_ally", to: "2026-02-30" },
        ],
      })
    );
    expect(errors.some((e) => e.includes("from 2014 is not in"))).toBe(true);
    expect(errors.some((e) => e.includes("a date needs dated_by"))).toBe(true);
    expect(errors.some((e) => e.includes('"2026-02-30" is not a date'))).toBe(
      true
    );
  });

  it("keeps a relation backed, and names relations that are not the entity's", () => {
    const errors = errorsOf(
      upkeep({
        relations: [
          { relation: "rel_office", drop_backing: ["cl_office"] },
          { relation: "rel_other", add_backing: [] },
        ],
      })
    );
    expect(errors.some((e) => e.includes("would have no claim backing"))).toBe(
      true
    );
    expect(errors.some((e) => e.includes("rel_other is not one of"))).toBe(
      true
    );
  });

  it("takes a new relation it already has as an update, either way round when symmetric", () => {
    const result = upkeep({
      new_relations: [
        {
          subject: "ent_venn",
          type: "allied_with",
          object: "ent_kestria",
          backing: [{ claim: "cl_ask", stance: "backs" }],
        },
        {
          subject: "ent_venn",
          type: "leads",
          object: "ent_parliament",
          backing: [{ claim: "cl_ask", stance: "backs" }],
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.upkeep.relations).toEqual([
        {
          relation: "rel_ally",
          from: null,
          to: null,
          datedBy: [],
          add: [{ claim: "cl_ask", stance: "backs" }],
          drop: [],
        },
      ]);
      expect(result.upkeep.newRelations.map((r) => r.type)).toEqual(["leads"]);
      expect(result.notes[0]).toContain("as an update of rel_ally");
    }
    expect(relationTriple("b", "allied_with", "a")).toBe(
      relationTriple("a", "allied_with", "b")
    );
  });

  it("refuses a new relation without the entity at one end, or without backing", () => {
    const errors = errorsOf(
      upkeep({
        new_relations: [
          {
            subject: "ent_veloria",
            type: "backs",
            object: "ent_kestria",
            backing: [{ claim: "cl_met", stance: "backs" }],
          },
          {
            subject: "ent_venn",
            type: "rivals",
            object: "ent_kestria",
            backing: [{ claim: "cl_met", stance: "disputes" }],
          },
        ],
      })
    );
    expect(errors.some((e) => e.includes("at one end"))).toBe(true);
    expect(errors.some((e) => e.includes("rivals is not a listed type"))).toBe(
      true
    );
    expect(
      errors.some((e) => e.includes("at least one claim that states"))
    ).toBe(true);
  });

  it("takes a Wikidata ID only from what was shown, and duplicates only among shown entities", () => {
    expect(upkeep({ qid: "Q1" }).ok).toBe(true);
    const errors = errorsOf(
      upkeep({
        qid: "Q2",
        duplicates: [
          { entity: "ent_venn", reason: "same" },
          { entity: "ent_ghost", reason: "same" },
        ],
        markers: [{ subject: "rel_unknown", reason: "wrong" }],
      })
    );
    expect(errors).toContain(
      "qid: Q2 was not shown to you; search_wikidata for the entity first"
    );
    expect(errors).toContain("duplicates[0]: that is the entity itself");
    expect(errors).toContain(
      "duplicates[1]: ent_ghost is not an entity shown to you"
    );
    expect(errors).toContain(
      "markers[0]: rel_unknown is not a ledger ID shown to you"
    );
  });
});

describe("facts", () => {
  it("reads as a line a model and a reader can check", () => {
    expect(factText(office)).toBe(
      "position held: President of Veloria (from 2019-05-02)"
    );
  });
});

describe("a line that names another kind of thing", () => {
  // "US political party" stood under Tim Walz from the first night live (findings.md §10).
  const wrongLine: ProfileContext = {
    ...profileCtx,
    current: { type: "person", description: "Velorian political party" },
  };
  const sentences = [
    {
      text: "Mara Venn asked [parliament](ent_parliament) to authorise troops.",
      cites: ["cl_ask"],
    },
  ];

  it("is refused when the profile keeps it", () => {
    const kept = checkProfile(
      profileSchema.parse({ profile: sentences }),
      wrongLine
    );
    expect(errorsOf(kept).join(" ")).toContain(
      'the current line "Velorian political party" names a'
    );
  });

  it("is replaced when the profile gives a line", () => {
    const replaced = checkProfile(
      profileSchema.parse({
        profile: sentences,
        description: "President of Veloria",
      }),
      wrongLine
    );
    expect(replaced.ok).toBe(true);
  });
});
