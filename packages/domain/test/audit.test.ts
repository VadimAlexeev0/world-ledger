import { describe, expect, it } from "vitest";

import { resolveAudit } from "../src/contracts/audit";
import type { Finding } from "../src/contracts/audit";
import {
  blindView,
  sampleClaims,
  scoreSample,
  SEVERAL_BLOCS,
  symmetryOf,
  addTallies,
} from "../src/contracts/audit-sample";
import { settleJudgements } from "../src/contracts/settle-judge";
import { keyStory } from "../src/contracts/story";
import type { StoryView } from "../src/contracts/story";
import { storyView } from "./story-fixture";

// The auditor's findings, resolved and checked by code: prose fixes held to the editor's rules,
// and only edits that code checks and can undo exactly applied without the owner.

const OUTLET_LINE =
  "Reuters says Veloria's parliament postponed its vote on emergency powers.";

const audited = (): StoryView => ({
  ...storyView(),
  edition: {
    title: "Veloria says Kestrian strike near Aram killed two workers",
    template: "conflict",
    status: "developing",
    significance: 3,
    standfirst: [
      {
        text: "Kestrian forces struck a fuel depot near [Aram](ent_aram), Veloria's defence ministry says.",
        cites: ["cl_struck"],
        check: { status: "confirmed" },
      },
    ],
    blocks: [
      {
        kind: "facts",
        title: "What happened",
        sentences: [
          {
            text: OUTLET_LINE,
            cites: ["cl_postponed"],
            check: { status: "confirmed" },
          },
        ],
      },
    ],
    eventHeadlines: {},
  },
});

const resolve = (findings: Finding[]) => {
  const view = audited();
  return resolveAudit(
    { findings, summary: "Sound." },
    { view, keys: keyStory(view) }
  );
};

const proseFix = (text: string, before = OUTLET_LINE): Finding => ({
  check: "misattribution",
  about: ["cl6"],
  note: "Names the outlet for its own report.",
  fix: { kind: "prose", before, sentences: [{ text, cites: ["cl6"] }] },
});

describe("resolving an audit", () => {
  it("applies a checked prose fix to the sentence it quotes", () => {
    const verdict = resolve([
      proseFix(
        "Veloria's parliament postponed its vote on emergency powers.",
        "reuters says veloria’s parliament postponed its vote on emergency powers."
      ),
    ]);
    expect(verdict.ok ? [] : verdict.errors).toEqual([]);
    if (!verdict.ok) {
      return;
    }
    const [finding] = verdict.result.findings;
    expect(finding?.safe).toBe(true);
    expect(finding?.fix).toMatchObject({
      kind: "prose",
      at: { list: "block", block: 0, index: 0 },
      after: [{ cites: ["cl_postponed"] }],
    });
  });

  it("holds a prose fix to the editor's rules, and to the edition's words", () => {
    const named = resolve([proseFix(OUTLET_LINE)]);
    expect(named.ok ? [] : named.errors).toEqual([
      expect.stringContaining("names Reuters for its own report of cl6"),
    ]);
    const missing = resolve([
      proseFix("Parliament postponed the vote.", "Parliament voted."),
    ]);
    expect(missing.ok ? [] : missing.errors.join(" ")).toContain(
      'no sentence of the edition reads "Parliament voted."'
    );
  });

  it("applies retypes and added links, and proposes merges, moves and same_as", () => {
    const verdict = resolve([
      {
        check: "duplicate",
        about: ["ev3", "ev1"],
        note: "One strike filed twice.",
        fix: { kind: "merge", record: "event", from: "ev3", into: "ev1" },
      },
      {
        check: "incoherent_link",
        about: ["cl2", "cl3"],
        note: "Rival accounts of the target.",
        fix: {
          kind: "relink",
          claim: "cl2",
          other: "cl3",
          relation: "competes",
        },
      },
      {
        check: "duplicate",
        about: ["cl4", "cl3"],
        note: "Same strike.",
        fix: {
          kind: "relink",
          claim: "cl4",
          other: "cl3",
          relation: "same_as",
        },
      },
      {
        check: "broken_relation",
        about: ["en1"],
        note: "Aram is a port city.",
        fix: { kind: "retype", entity: "en1", type: "state" },
      },
    ]);
    expect(verdict.ok ? [] : verdict.errors).toEqual([]);
    if (verdict.ok) {
      expect(verdict.result.findings.map((f) => [f.fix?.kind, f.safe])).toEqual(
        [
          ["merge", false],
          ["relink", true],
          ["relink", false],
          ["retype", true],
        ]
      );
    }
  });

  it("names keys the story does not have", () => {
    const verdict = resolve([
      { check: "duplicate", about: ["ev99"], note: "x", fix: null },
    ]);
    expect(verdict.ok ? [] : verdict.errors).toEqual([
      "findings[0].about: ev99 is not a key of this story",
    ]);
  });
});

const judgementOf = (claimId: string, contestation: "none" | "material") => ({
  claimId,
  dimensions: {
    self_attested: false,
    independent_corroboration: "none" as const,
    evidence_proximity: "official" as const,
    incentive_alignment: "self_serving" as const,
    contestation,
    specificity: "high" as const,
    plausibility: "medium" as const,
    contradicted_against_interest: false,
    enemy_losses: false,
  },
  incentives: [],
  rationale: "",
});

const judged = (contestation: "none" | "material") => ({
  judgements: ["cl_struck", "cl_toll"].map((id) =>
    judgementOf(id, contestation)
  ),
  relinks: [],
  merges: [],
  moves: [],
});
// The editor's record: labels settled from its judgements, as the edit wrote them.
const edited = (): StoryView => {
  const view = storyView();
  const editor = judged("none");
  const { labels } = settleJudgements(view, editor);
  return {
    ...view,
    claims: view.claims.map((c) => {
      const mine = editor.judgements.find((j) => j.claimId === c.id);
      return mine
        ? { ...c, label: labels.get(c.id) ?? null, judged: mine.dimensions }
        : c;
    }),
  };
};

describe("the blind sample", () => {
  it("hides every judgement, label and the edition from the auditor", () => {
    const blind = blindView(edited());
    expect(
      blind.claims.every((c) => c.label === null && c.judged === null)
    ).toBe(true);
    expect(blind.edition).toBeNull();
  });

  it("scores agreement on labels and on each dimension", () => {
    const view = edited();
    const sample = sampleClaims(view, 5, 7);
    expect(sample.toSorted()).toEqual(["cl_struck", "cl_toll"]);
    expect(scoreSample(view, sample, judged("none")).rate).toBe(1);
    const apart = scoreSample(view, sample, judged("material"));
    expect(apart.byDimension.contestation).toBe(0);
    expect(apart.byDimension.specificity).toBe(1);
    const tallied = Object.values(apart.byBloc);
    expect(tallied.reduce((n, t) => n + t.claims, 0)).toBe(2);
    expect(tallied.reduce((n, t) => n + t.agreed, 0)).toBe(apart.agreed);
  });

  it("samples first the claims whose label the editor's judgement decides", () => {
    const view = edited();
    const rivalled: StoryView = {
      ...view,
      claims: view.claims.map((c) =>
        c.id === "cl_toll"
          ? { ...c, rivals: [{ claimId: "cl_other", kind: "competes" }] }
          : c
      ),
    };
    for (const seed of [1, 2, 3, 4, 5]) {
      expect(sampleClaims(rivalled, 1, seed)).toEqual(["cl_toll"]);
    }
  });

  it("measures how differently the editor treats each bloc against the blind judge", () => {
    const sampled = addTallies(
      {
        west: { claims: 6, agreed: 5, compared: 6, gap: 0 },
        russia: { claims: 5, agreed: 2, compared: 5, gap: 4 },
      },
      {
        west: { claims: 4, agreed: 4, compared: 4, gap: 0 },
        russia: { claims: 3, agreed: 1, compared: 3, gap: 2 },
        [SEVERAL_BLOCS]: { claims: 9, agreed: 3, compared: 9, gap: 9 },
      }
    );
    const symmetry = symmetryOf(sampled);
    // Six steps harsher over eight Russian claims, none over ten Western ones.
    expect(symmetry.spread).toBeCloseTo(0.75);
    expect(symmetry.blocs.map((b) => b.bloc)).toEqual(["west", "russia"]);
    expect(
      symmetryOf({ west: { claims: 3, agreed: 3, compared: 3, gap: 0 } }).spread
    ).toBeNull();
  });
});
