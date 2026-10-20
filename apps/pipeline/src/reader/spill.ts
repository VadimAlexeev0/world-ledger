import type { StepRunner } from "./run";

// A Workflow step's output is capped at 1 MiB. A turn of a long document can pass that: the
// model's reasoning, the candidates it was shown. Such an output goes to R2, and the step returns
// a pointer to it, which every replay follows.

export interface SpillStore {
  put: (key: string, text: string) => Promise<void>;
  get: (key: string) => Promise<string | null>;
}

// Well under the cap: what the engine stores around the text is not ours to measure.
export const SPILL_BYTES = 512 * 1024;
const POINTER = "spilled:";
const UNSAFE = /[^\w.-]+/gu;

const bytes = (text: string): number => new TextEncoder().encode(text).length;

/** Steps whose large outputs are kept in the store under `prefix`, one object per step. */
export const spilling =
  (
    step: StepRunner,
    store: SpillStore,
    prefix: string,
    limit: number = SPILL_BYTES
  ): StepRunner =>
  async (name, kind, work) => {
    const text = await step(name, kind, async () => {
      const output = await work();
      if (bytes(output) <= limit) {
        return output;
      }
      const key = `${prefix}/${name.replaceAll(UNSAFE, "-")}.json`;
      await store.put(key, output);
      return `${POINTER}${key}`;
    });
    if (!text.startsWith(POINTER)) {
      return text;
    }
    const kept = await store.get(text.slice(POINTER.length));
    if (kept === null) {
      throw new Error(`the output of step "${name}" is missing from R2`);
    }
    return kept;
  };

/** The documents bucket as a spill store. */
export const bucketStore = (bucket: R2Bucket): SpillStore => ({
  put: async (key, text) => {
    await bucket.put(key, text, {
      httpMetadata: { contentType: "application/json" },
    });
  },
  get: async (key) => {
    const object = await bucket.get(key);
    return object ? object.text() : null;
  },
});
