import { READ, READER_SYSTEM } from "@world-ledger/agent/reader/prompt";
import { describe, expect, it } from "vitest";

import { columnConfigSchema, compileColumn } from "../src/playground/config";

// A playground column's configuration (PLAYGROUND-PLAN.md §2): defaults run every agent as shipped;
// a model reaches every phase of its agent, a phase's own model wins, and prompt parts are checked.

const HAIKU = {
  provider: "anthropic",
  model: "claude-haiku-5-5",
  effort: "medium",
} as const;

describe("a playground column's configuration", () => {
  it("runs every agent as shipped by default", () => {
    const config = columnConfigSchema.parse({ label: "Shipped" });
    expect(config.reader.run).toBe(true);
    expect(config.entityEditor.run).toBe(true);
    const agents = compileColumn(config);
    expect(agents.reader.options).toEqual({});
    expect(agents.reader.spec.system).toBe(READER_SYSTEM);
  });

  it("gives a model to every phase of its agent, a phase's own first", () => {
    const config = columnConfigSchema.parse({
      label: "Haiku reads",
      reader: {
        model: HAIKU,
        phases: { scope: { effort: "low" } },
      },
    });
    const { reader, storyEditor } = compileColumn(config);
    expect(Object.keys(reader.options.tiers ?? {})).toEqual(
      reader.spec.phases.map((p) => p.name)
    );
    expect(reader.options.tiers?.read).toEqual(HAIKU);
    expect(reader.options.tiers?.scope).toEqual({ ...HAIKU, effort: "low" });
    expect(storyEditor.options).toEqual({});
  });

  it("puts prompt parts in place of the shipped ones", async () => {
    const config = columnConfigSchema.parse({
      label: "Terser reader",
      reader: { prompts: { system: "Read tersely." } },
    });
    const { spec } = compileColumn(config).reader;
    expect(spec.system).toBe("Read tersely.");
    const read = spec.phases.find((p) => p.name === "read");
    expect(await read?.enter({} as never, {}, {})).toBe(READ);
  });

  it("refuses a prompt part the agent does not have", () => {
    expect(() =>
      columnConfigSchema.parse({
        label: "Wrong",
        reader: { prompts: { judgeShape: "…" } },
      })
    ).toThrow(/Prompt parts are/u);
  });
});
