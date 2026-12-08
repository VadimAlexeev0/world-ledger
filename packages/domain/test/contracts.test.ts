import { describe, expect, it } from "vitest";

import { checkFile } from "../src/contracts/check-file";
import { checkRead } from "../src/contracts/check-read";
import type { ResolvedRead } from "../src/contracts/check-read";
import type { FileSubmission, ReadSubmission } from "../src/contracts/reader";
import { tidyFile } from "../src/contracts/tidy-file";
import { splitSentences } from "../src/sentences";

const body =
  "Kestrian drones struck a Velorian depot on Monday. Velorian officials said the fire was out by evening.";
const sentences = splitSentences(body);

const occurrence = (key: string, part_of: string | null = null) => ({
  key,
  headline: "Kestria strikes Velorian depot",
  type: "conflict.drone",
  when: { date: "2026-10-19", precision: "day" as const },
  part_of,
  participants: [{ entity: "e1", role: "actor" as const }],
  scheduled: false,
  background: false,
  impact: "medium" as const,
});

const claim = (key: string, occurrenceKey: string, n: number) => ({
  key,
  occurrence: occurrenceKey,
  proposition: "Kestrian drones struck a Velorian depot",
  modality: "fact" as const,
  central: true,
  self_attested: false,
  assertions: [
    {
      actor: null,
      actor_label: "the outlet",
      via: [],
      stance: "asserts" as const,
      cite: { sentences: [n] },
    },
  ],
});

const resolve = (): ResolvedRead => {
  const read: ReadSubmission = {
    entities: [
      {
        key: "e1",
        ref: null,
        surface: "Kestrian",
        name: "Kestria",
        type: "state",
      },
    ],
    occurrences: [occurrence("o1"), occurrence("o2", "o1")],
    claims: [claim("c1", "o1", 1), claim("c2", "o2", 2)],
    claim_links: [],
    relations: [],
  };
  const checked = checkRead(read, {
    final: true,
    body,
    sentences,
    roster: new Set(),
    publishedAt: new Date("2026-10-20T00:00:00Z"),
  });
  if (!checked.ok) {
    throw new Error(checked.errors.join("; "));
  }
  return checked.read;
};

const emptyFile: FileSubmission = {
  entities: [],
  occurrences: [],
  claims: [],
  relations: [],
  updates: [],
  markers: [],
};

const ctx = {
  seen: new Set<string>(),
  eventTimes: new Map(),
  eventClaims: new Map(),
};

describe("tidyFile", () => {
  const read = resolve();

  it("records which occurrences code merged", () => {
    expect(read.merged).toEqual({ o2: "o1" });
  });

  it("moves a decision on a merged occurrence to where it went, and says so", () => {
    const { file, notes } = tidyFile(
      {
        ...emptyFile,
        entities: [{ key: "e1", decision: "new", qid: null }],
        occurrences: [
          { key: "o2", decision: "new_story", story_title: "Strikes" },
        ],
      },
      read
    );
    expect(file.occurrences).toEqual([
      { key: "o1", decision: "new_story", story_title: "Strikes" },
    ]);
    expect(notes).toEqual([
      "moved the decision for o2 to o1, which it was merged into",
    ]);
    expect(checkFile(file, read, ctx).ok).toBe(true);
  });

  it("drops stray and repeated decisions but leaves conflicting ones to the checker", () => {
    const decision = {
      key: "o1",
      decision: "new_story" as const,
      story_title: "A",
    };
    const { file, notes } = tidyFile(
      {
        ...emptyFile,
        entities: [
          { key: "e1", decision: "new", qid: null },
          { key: "e9", decision: "new", qid: null },
        ],
        occurrences: [decision, decision, { ...decision, story_title: "B" }],
      },
      read
    );
    expect(file.entities).toHaveLength(1);
    expect(file.occurrences).toHaveLength(2);
    expect(notes).toHaveLength(2);
    const checked = checkFile(file, read, ctx);
    expect(!checked.ok && checked.errors).toEqual([
      "occurrences: o1 is decided 2 times; decide it once",
    ]);
  });

  it("keeps an update to its own claims", () => {
    const { file } = tidyFile(
      {
        ...emptyFile,
        updates: [
          { occurrence: "o2", headline: "Depot hit", claims: ["c1", "c9"] },
        ],
      },
      read
    );
    expect(file.updates).toEqual([
      { occurrence: "o1", headline: "Depot hit", claims: ["c1"] },
    ]);
  });
});

describe("checkRead", () => {
  it("files the document's own voice under the outlet's name", () => {
    const read: ReadSubmission = {
      entities: [
        {
          key: "e1",
          ref: null,
          surface: "Kestrian",
          name: "Kestria",
          type: "state",
        },
      ],
      occurrences: [occurrence("o1")],
      claims: [
        {
          ...claim("c1", "o1", 1),
          assertions: ["the author", "Velorian officials"].map((label) => ({
            actor: null,
            actor_label: label,
            via: [],
            stance: "asserts" as const,
            cite: { sentences: [1] },
          })),
        },
      ],
      claim_links: [],
      relations: [],
    };
    const checked = checkRead(read, {
      final: true,
      body,
      sentences,
      roster: new Set(),
      publishedAt: new Date("2026-10-20T00:00:00Z"),
      outlet: "Kestria Herald",
    });
    expect(checked.ok ? [] : checked.errors).toEqual([]);
    if (checked.ok) {
      expect(
        checked.read.claims[0]?.assertions.map((a) => a.actor_label)
      ).toEqual(["Kestria Herald", "Velorian officials"]);
    }
  });
});

describe("event headlines", () => {
  it("refuse a time relative to the day the document was written", () => {
    const read: ReadSubmission = {
      entities: [
        {
          key: "e1",
          ref: null,
          surface: "Kestrian",
          name: "Kestria",
          type: "state",
        },
      ],
      occurrences: [
        {
          ...occurrence("o1"),
          headline: "Kestria strikes Velorian depot last week",
        },
      ],
      claims: [claim("c1", "o1", 1)],
      claim_links: [],
      relations: [],
    };
    const checked = checkRead(read, {
      final: true,
      body,
      sentences,
      roster: new Set(),
      publishedAt: new Date("2026-10-20T00:00:00Z"),
    });
    expect(checked.ok ? [] : checked.errors.join(" ")).toContain(
      'o1.headline: "last week" is relative'
    );
  });
});

describe("a relation's claim", () => {
  const partyBody =
    "Ana Sela was elected leader of the National Union Party on Monday. The new NUP leader pledged to contest the election.";
  const partyRead: ReadSubmission = {
    entities: [
      {
        key: "e1",
        ref: "ent_nup",
        surface: "National Union Party",
        name: "National Union Party",
        type: "organization",
      },
      {
        key: "e2",
        ref: null,
        surface: "Ana Sela",
        name: "Ana Sela",
        type: "person",
      },
    ],
    occurrences: [
      {
        ...occurrence("o1"),
        headline: "National Union Party elects Ana Sela leader",
        type: "politics.leadership",
      },
    ],
    claims: [
      {
        ...claim("c1", "o1", 2),
        proposition: "The new NUP leader pledged to contest the election",
      },
    ],
    claim_links: [],
    relations: [
      {
        subject: "e2",
        type: "leads",
        object: "e1",
        claim: "c1",
        stance: "backs",
      },
    ],
  };
  const check = (rosterNames?: ReadonlyMap<string, readonly string[]>) =>
    checkRead(partyRead, {
      final: true,
      body: partyBody,
      sentences: splitSentences(partyBody),
      roster: new Set(["ent_nup"]),
      rosterNames,
      publishedAt: new Date("2026-10-20T00:00:00Z"),
    });

  it("must name both of the relation's entities", () => {
    expect(check().ok ? [] : check().errors).toEqual([
      "relations[0].claim: c1 does not name e2 or e1, so it cannot state that e2 leads e1; cite the claim that states it (record that claim first if the document states the tie, even in passing), or remove the relation",
    ]);
    const nup = new Map([["ent_nup", ["National Union Party", "NUP"]]]);
    const named = check(nup);
    expect(named.ok ? [] : named.errors).toEqual([
      "relations[0].claim: c1 does not name e2, so it cannot state that e2 leads e1; cite the claim that states it (record that claim first if the document states the tie, even in passing), or remove the relation",
    ]);
  });

  it("may name a roster entity as the ledger records it", () => {
    const checked = checkRead(
      {
        ...partyRead,
        claims: [
          {
            ...claim("c1", "o1", 1),
            proposition: "Ana Sela was elected leader of the NUP",
          },
        ],
      },
      {
        final: true,
        body: partyBody,
        sentences: splitSentences(partyBody),
        roster: new Set(["ent_nup"]),
        rosterNames: new Map([["ent_nup", ["National Union Party", "NUP"]]]),
        publishedAt: new Date("2026-10-20T00:00:00Z"),
      }
    );
    expect(checked.ok ? [] : checked.errors).toEqual([]);
  });
});

const checkDescription = (description: string, ref: string | null = null) =>
  checkRead(
    {
      entities: [
        {
          key: "e1",
          ref,
          surface: "Kestrian",
          name: "Kestria",
          type: "state",
        },
        {
          key: "e2",
          ref: null,
          surface: "Orsk",
          name: "Tomas Orsk",
          type: "person",
          description,
        },
      ],
      occurrences: [occurrence("o1")],
      claims: [claim("c1", "o1", 1)],
      claim_links: [],
      relations: [],
    },
    {
      final: true,
      body,
      sentences,
      roster: new Set(ref ? [ref] : []),
      publishedAt: new Date("2026-10-20T00:00:00Z"),
    }
  );

describe("a new entity's description", () => {
  it("names the kind of thing its type is", () => {
    expect(checkDescription("Prime minister of Kestria").ok).toBe(true);
    expect(checkDescription("Kestrian politician (born 1964)").ok).toBe(true);
  });

  it("fails a list of descriptions slipped one place off", () => {
    const checked = checkDescription("Kestrian political party");
    expect(checked.ok).toBe(false);
    expect(checked.ok ? "" : checked.errors.join(" ")).toContain(
      'e2 "Tomas Orsk" [person] is described as "Kestrian political party", which names a body'
    );
  });
});

describe("a relation only parties can have", () => {
  it("is never with a place", () => {
    const warBody =
      "Kestria is at war with the Orsk Strip, its army said on Monday.";
    const checked = checkRead(
      {
        entities: [
          {
            key: "e1",
            ref: null,
            surface: "Kestria",
            name: "Kestria",
            type: "state",
          },
          {
            key: "e2",
            ref: null,
            surface: "Orsk Strip",
            name: "Orsk Strip",
            type: "place",
          },
        ],
        occurrences: [occurrence("o1")],
        claims: [
          {
            ...claim("c1", "o1", 1),
            proposition: "Kestria is at war with the Orsk Strip",
          },
        ],
        claim_links: [],
        relations: [
          {
            subject: "e1",
            type: "at_war_with",
            object: "e2",
            claim: "c1",
            stance: "backs",
          },
        ],
      },
      {
        final: true,
        body: warBody,
        sentences: splitSentences(warBody),
        roster: new Set(),
        publishedAt: new Date("2026-10-20T00:00:00Z"),
      }
    );
    expect(checked.ok ? [] : checked.errors).toEqual([
      "relations[0]: e2 is a place, and only a party can be at war with another; name the party (the state, government or armed group), or remove the relation",
    ]);
  });
});

const tieBody =
  "Kestria's defence minister Tomas Orsk served from 2015 to 2019, the ministry said on Monday.";

const datedTie = (since: string, until: string) =>
  checkRead(
    {
      entities: [
        {
          key: "e1",
          ref: null,
          surface: "Tomas Orsk",
          name: "Tomas Orsk",
          type: "person",
        },
        {
          key: "e2",
          ref: null,
          surface: "Kestria",
          name: "Kestria",
          type: "state",
        },
      ],
      occurrences: [occurrence("o1")],
      claims: [
        {
          ...claim("c1", "o1", 1),
          proposition:
            "Tomas Orsk served as Kestria's defence minister from 2015 to 2019",
        },
      ],
      claim_links: [],
      relations: [
        {
          subject: "e1",
          type: "holds_office",
          object: "e2",
          since,
          until,
          claim: "c1",
          stance: "backs",
        },
      ],
    },
    {
      final: true,
      body: tieBody,
      sentences: splitSentences(tieBody),
      roster: new Set(),
      publishedAt: new Date("2026-10-20T00:00:00Z"),
    }
  );

describe("a tie's dates", () => {
  it("are partial dates, the end no earlier than the start", () => {
    expect(datedTie("2015", "2019").ok).toBe(true);
    expect(datedTie("2015-03", "2015").ok).toBe(true);
    const words = datedTie("2015", "late 2019");
    expect(words.ok ? [] : words.errors).toEqual([
      'relations[0].until: "late 2019" is not a date; give YYYY, YYYY-MM or YYYY-MM-DD, or leave it out',
    ]);
    const reversed = datedTie("2019", "2015");
    expect(reversed.ok ? [] : reversed.errors).toEqual([
      "relations[0]: until 2015 is before since 2019; give the dates the document gives the tie's start and end",
    ]);
  });
});
