import { readFileSync } from "node:fs";
import path from "node:path";

import type { ReadSubmission } from "@world-ledger/domain/contracts/reader";
import { splitSentences } from "@world-ledger/domain/sentences";
import { describe, expect, it } from "vitest";

import { checkReadPart, declinedOf } from "../src/reader/checks";
import type {
  ReaderContext,
  ReaderDocument,
  RosterEntity,
} from "../src/reader/ports";

// A reader session from production: Anadolu's report of 21 Oct 2026 and the read the reader
// submitted for it, which tied al-Nuzayli to the government forces on a claim listing weapons.
interface Fixture {
  doc: Omit<ReaderDocument, "publishedAt" | "body"> & { publishedAt: number };
  body: string;
  roster: RosterEntity[];
  read: ReadSubmission;
}

const fixture = JSON.parse(
  readFileSync(
    path.join(import.meta.dirname, "fixtures", "al-nuzayli.json"),
    "utf-8"
  )
) as Fixture;

// Two of the recorded claims said "the government" where the reader's rule 15 asks for the name;
// a relation's claim must now name both its ends (findings.md §10), so they are restated.
const RESTATED: Record<string, string> = {
  c24: "The Yemeni government's offensive has support from the Saudi-led coalition",
  c7: "In Taiz, Yemeni government forces supported by local fighters repelled attempts by Houthis to retake positions",
};
fixture.read.claims = fixture.read.claims.map((c) =>
  RESTATED[c.key] ? { ...c, proposition: RESTATED[c.key] ?? c.proposition } : c
);

const unused = () =>
  Promise.reject(new Error("the read check looks nothing up"));

const ctx: ReaderContext = {
  doc: {
    ...fixture.doc,
    publishedAt: new Date(fixture.doc.publishedAt),
    body: fixture.body,
  },
  sentences: splitSentences(fixture.body),
  ports: {
    roster: unused,
    candidates: unused,
    searchLedger: unused,
    readRecord: unused,
    searchWikidata: unused,
  },
};

const submit = (read: ReadSubmission) =>
  checkReadPart({ ...read, done: true }, ctx, { roster: fixture.roster });

describe("submit_read", () => {
  it("returns a relation whose claim leaves out its entities", () => {
    const [first] = fixture.read.relations;
    expect(first).toMatchObject({ subject: "e3", object: "e1", claim: "c3" });
    const verdict = submit(fixture.read);
    // The read's other three relations cite claims that name their entities, and pass.
    expect(verdict.ok ? [] : verdict.errors).toEqual([
      "relations[0].claim: c3 does not name e3 or e1, so it cannot state that e3 holds_office e1; cite the claim that states it (record that claim first if the document states the tie, even in passing), or remove the relation",
    ]);
  });

  it("accepts the relation once it cites the claim that states the tie", () => {
    const title = {
      key: "c28",
      occurrence: "o1",
      proposition:
        "Majed Abdullah al-Nuzayli is a spokesman for the Yemeni government forces",
      modality: "fact" as const,
      central: false,
      self_attested: false,
      assertions: [
        {
          actor: null,
          actor_label: "Anadolu Agency",
          via: [],
          stance: "asserts" as const,
          cite: {
            sentences: [4],
            quote: "Army spokesman Majed Abdullah al-Nuzayli",
          },
        },
      ],
    };
    const verdict = submit({
      ...fixture.read,
      claims: [...fixture.read.claims, title],
      relations: fixture.read.relations.map((r, i) =>
        i === 0 ? { ...r, claim: "c28" } : r
      ),
    });
    expect(verdict.ok ? [] : verdict.errors).toEqual([]);
  });

  it("accepts the read without the relation", () => {
    const verdict = submit({
      ...fixture.read,
      relations: fixture.read.relations.slice(1),
    });
    expect(verdict.ok ? [] : verdict.errors).toEqual([]);
  });
});

// A ledger entity the roster search showed for a mention.
const shown = (id: string, name: string) => ({
  id,
  name,
  type: "organization" as const,
  description: null,
  matched: [name],
});

describe("declinedOf", () => {
  it("records the ledger entities shown for an entity filed as new, and nothing else", () => {
    const memory = {
      candidates: {
        events: {},
        stories: [],
        relations: [],
        newEntities: {
          e1: {
            ledger: [shown("ent_us_party", "Democratic Party")],
            wikidata: [],
          },
          e2: { ledger: [shown("ent_likud", "Likud")], wikidata: [] },
          e3: { ledger: [], wikidata: [] },
        },
        clock: 1,
      },
    };
    const declined = declinedOf(
      {
        entities: [
          { key: "e1", decision: "new", qid: null },
          { key: "e2", decision: "existing", ref: "ent_likud" },
          { key: "e3", decision: "new", qid: null },
        ],
        occurrences: [],
        claims: [],
        relations: [],
      },
      memory
    );
    expect(declined).toEqual({ e1: ["ent_us_party"] });
  });
});
