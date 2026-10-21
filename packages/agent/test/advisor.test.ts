import { describe, expect, it } from "vitest";

import { advisorProposeSpec, applyEdits } from "../src/advisor/spec";
import type { AdvisorContext } from "../src/advisor/spec";
import { renderOutputs, renderTranscript } from "../src/advisor/view";

// The advisor's edits are exact find-and-replace pairs that code applies (PLAYGROUND-PLAN.md §3.4):
// each must find its text exactly once, and later edits see earlier ones.

const PARTS = {
  system: "You read news.\nAttribute every claim.\nBe brief.",
  read: "Read the document.",
};

describe("the advisor's edits", () => {
  it("applies edits in order, returning only the parts they change", () => {
    const applied = applyEdits(PARTS, [
      {
        part: "system",
        find: "Be brief.",
        replace: "Be brief. Name the source.",
      },
      { part: "system", find: "Name the source.", replace: "Name the outlet." },
    ]);
    expect(applied).toEqual({
      ok: true,
      parts: {
        system:
          "You read news.\nAttribute every claim.\nBe brief. Name the outlet.",
      },
    });
  });

  it("refuses text that is missing, repeated or in no part", () => {
    const applied = applyEdits({ system: "a claim, a claim" }, [
      { part: "system", find: "a claim", replace: "x" },
      { part: "system", find: "absent", replace: "x" },
      { part: "nowhere", find: "a", replace: "x" },
    ]);
    expect(applied.ok).toBe(false);
    expect(applied.ok ? [] : applied.errors).toHaveLength(3);
  });

  it("keeps a replacement's dollar signs as written", () => {
    const applied = applyEdits(PARTS, [
      { part: "read", find: "document.", replace: "document ($& costs $1)." },
    ]);
    expect(applied.ok && applied.parts.read).toBe(
      "Read the document ($& costs $1)."
    );
  });
});

const checkProposal = (input: Record<string, unknown>) => {
  const submit = advisorProposeSpec.phases[0]?.submit;
  if (!submit) {
    throw new Error("the propose phase has no submit tool");
  }
  return submit.check(
    { diagnosis: "d", name: "n", reason: "r", ...input },
    { parts: PARTS } as unknown as AdvisorContext,
    {},
    {}
  );
};

describe("the advisor's proposal", () => {
  it("may end the run with no edit when the goal's premise does not hold", async () => {
    expect(
      await checkProposal({ premiseHolds: false, edits: [] })
    ).toMatchObject({
      ok: true,
      result: { premiseHolds: false, parts: {} },
    });
  });

  it("needs an edit when the premise holds", async () => {
    expect(
      await checkProposal({ premiseHolds: true, edits: [] })
    ).toMatchObject({
      ok: false,
    });
  });
});

describe("what the advisor reads", () => {
  it("renders an edition's sentences with their citations and failed checks", () => {
    const text = renderOutputs(
      {
        stories: [
          {
            id: "sto_1",
            name: "Talks",
            edition: {
              revision: 2,
              body: {
                title: "Talks resume",
                standfirst: [{ text: "Talks resumed.", cites: ["clm_1"] }],
                blocks: [
                  {
                    kind: "latest",
                    title: "Latest",
                    sentences: [
                      {
                        text: "Both sides met.",
                        cites: ["clm_2"],
                        check: {
                          status: "fixed",
                          reason: "said more than the claim",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
      "storyEditor"
    );
    expect(text).toContain("# Talks resume");
    expect(text).toContain("Talks resumed. [clm_1]");
    expect(text).toContain("(check: fixed, said more than the claim)");
  });

  it("shows a range of a transcript and says how long it is", () => {
    const raw = {
      status: "done",
      outcome: "filed",
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "doc" },
        {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: "t",
              type: "function",
              function: { name: "submit", arguments: "{}" },
            },
          ],
        },
      ],
    };
    expect(renderTranscript(raw, 1, 9)).toContain("→ submit({})");
    expect(renderTranscript(raw, 5, 9)).toContain("3 messages");
  });
});
