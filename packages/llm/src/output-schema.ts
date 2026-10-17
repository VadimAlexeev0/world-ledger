import { z } from "zod";

type JsonSchema = Record<string, unknown>;

// Keywords structured outputs enforce while decoding. Others become description hints.
const KEPT = new Set([
  "type",
  "enum",
  "const",
  "description",
  "properties",
  "required",
  "items",
  "anyOf",
  "additionalProperties",
]);

const isSchema = (value: unknown): value is JsonSchema =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strict = (schema: JsonSchema): JsonSchema => {
  const out: JsonSchema = {};
  const hints: string[] = [];
  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && isSchema(value)) {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [
          name,
          isSchema(child) ? strict(child) : child,
        ])
      );
    } else if (key === "items" && isSchema(value)) {
      out.items = strict(value);
    } else if (key === "anyOf" && Array.isArray(value)) {
      out.anyOf = value.map((child) =>
        isSchema(child) ? strict(child) : child
      );
    } else if (KEPT.has(key)) {
      out[key] = value;
    } else if (key !== "$schema") {
      hints.push(`${key}: ${JSON.stringify(value)}`);
    }
  }
  if (out.type === "object") {
    out.additionalProperties = false;
  }
  if (hints.length > 0) {
    const base =
      typeof out.description === "string" ? `${out.description}\n\n` : "";
    out.description = `${base}{${hints.join(", ")}}`;
  }
  return out;
};

/**
 * JSON schema for `output_config.format`. Unlike the SDK's zod helper, enums stay
 * constraints, so the model cannot decode a value outside the taxonomy or label sets.
 */
export const outputSchema = (schema: z.ZodType): JsonSchema =>
  strict(z.toJSONSchema(schema, { io: "output" }) as JsonSchema);
