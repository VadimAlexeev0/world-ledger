import { describe, expect, it } from "vitest";

import { resolveAudit } from "../src/contracts/audit";
import type { Finding } from "../src/contracts/audit";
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
