import { describe, expect, it } from "vitest";

import type { StepRunner } from "../src/reader/run";
import { spilling } from "../src/reader/spill";
import type { SpillStore } from "../src/reader/spill";

// Steps as the engine keeps them, and a bucket in memory.
const engine = () => {
  const cache = new Map<string, string>();
  const step: StepRunner = async (name, _kind, work) => {
    const kept = cache.get(name);
    if (kept !== undefined) {
      return kept;
    }
    const output = await work();
    cache.set(name, output);
    return output;
  };
  return { cache, step };
};

const bucket = (): SpillStore & { objects: Map<string, string> } => {
  const objects = new Map<string, string>();
  return {
    objects,
    put: (key, text) => {
      objects.set(key, text);
      return Promise.resolve();
    },
    get: (key) => Promise.resolve(objects.get(key) ?? null),
  };
};

const LIMIT = 100;

describe("spilling step output", () => {
  it("passes a small output through the engine", async () => {
    const { cache, step } = engine();
    const store = bucket();
    const run = spilling(step, store, "sessions/s1/steps", LIMIT);
    expect(await run("turn 1", "turn", () => Promise.resolve('{"a":1}'))).toBe(
      '{"a":1}'
    );
    expect(cache.get("turn 1")).toBe('{"a":1}');
    expect(store.objects.size).toBe(0);
  });

  it("keeps a large output in the store, and a replay reads it back without running the step", async () => {
    const { cache, step } = engine();
    const store = bucket();
    const big = JSON.stringify({ reasoning: "é".repeat(LIMIT) });
    const run = spilling(step, store, "sessions/s1/steps", LIMIT);
    expect(await run("turn 2", "turn", () => Promise.resolve(big))).toBe(big);
    expect(cache.get("turn 2")).toBe("spilled:sessions/s1/steps/turn-2.json");
    expect(store.objects.get("sessions/s1/steps/turn-2.json")).toBe(big);

    let ran = false;
    const replay = spilling(step, store, "sessions/s1/steps", LIMIT);
    const again = await replay("turn 2", "turn", () => {
      ran = true;
      return Promise.resolve("");
    });
    expect(again).toBe(big);
    expect(ran).toBe(false);
  });

  it("fails loudly when a spilled output has gone", async () => {
    const { step } = engine();
    const store = bucket();
    const run = spilling(step, store, "p", LIMIT);
    await run("turn 3", "turn", () => Promise.resolve("x".repeat(LIMIT + 1)));
    store.objects.clear();
    await expect(
      run("turn 3", "turn", () => Promise.resolve(""))
    ).rejects.toThrow('the output of step "turn 3" is missing from R2');
  });
});
