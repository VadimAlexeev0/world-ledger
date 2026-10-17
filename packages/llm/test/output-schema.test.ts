import { describe, expect, it } from "vitest";
import { z } from "zod";

import { outputSchema } from "../src/output-schema";

describe("outputSchema", () => {
  const schema = outputSchema(
    z.object({
      family: z.enum(["conflict", "economy"]),
      note: z.string().nullable(),
      items: z.array(z.object({ score: z.number().min(0) })),
    })
  );

  it("keeps enums as constraints", () => {
    expect(schema.properties).toMatchObject({
      family: { type: "string", enum: ["conflict", "economy"] },
    });
  });

  it("closes every object and drops $schema", () => {
    expect(schema.additionalProperties).toBe(false);
    expect(schema.$schema).toBeUndefined();
    const { items } = schema.properties as Record<
      string,
      { items: Record<string, unknown> }
    >;
    expect(items.items.additionalProperties).toBe(false);
  });

  it("moves unsupported keywords into the description", () => {
    const { items } = schema.properties as Record<
      string,
      {
        items: {
          properties: Record<
            string,
            { description?: string; minimum?: number }
          >;
        };
      }
    >;
    const { score } = items.items.properties;
    expect(score?.minimum).toBeUndefined();
    expect(score?.description).toContain("minimum: 0");
  });
});
