import { describe, expect, it } from "vitest";

import { JOBS, choiceProblem, liveChoices, resolveJob } from "../src/jobs";

// Jobs are the agents' phases; each runs on its tier's default unless the owner chose otherwise.

const MUSE = {
  provider: "openrouter",
  model: "meta/muse-spark-1.3-contributor",
  effort: "high",
  maxTokens: 64_000,
} as const;

describe("jobs", () => {
  it("lists each agent's phases once", () => {
    const keys = JOBS.map((j) => j.key);
    expect(keys).toContain("reader.read");
    expect(keys).toContain("story_editor.write");
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("runs a job on its tier unless the owner chose another model", () => {
    expect(resolveJob("story_editor.write")).toMatchObject({
      provider: "commandcode",
      model: "z-ai/glm-5.3-flash",
    });
    expect(resolveJob("reader.read", { "reader.read": MUSE })).toMatchObject(
      MUSE
    );
  });

  it("refuses a model outside the catalogue, or an unknown job", () => {
    expect(
      choiceProblem("reader.read", { ...MUSE, model: "acme/unknown" })
    ).toContain("not in catalogue.ts");
    expect(choiceProblem("reader.nothing", MUSE)).toBe(
      "unknown job reader.nothing"
    );
    expect(choiceProblem("reader.read", MUSE)).toBeNull();
  });

  it("drops saved choices that no longer apply, so those jobs fall back", () => {
    expect(
      liveChoices({
        "reader.read": MUSE,
        "reader.gone": MUSE,
        "reader.scope": { ...MUSE, model: "acme/unknown" },
      })
    ).toEqual({ "reader.read": MUSE });
    expect(liveChoices("not json")).toEqual({});
  });
});
