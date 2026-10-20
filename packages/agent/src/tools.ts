import { z } from "zod";

import type { ToolSpec } from "./model";

// What a session remembers across steps (session.ts); tools may note what they showed the model.
type Memory = Record<string, unknown>;

// Tools an agent may call. A read tool answers with text and changes nothing. A submit tool ends
// a phase: code checks the submission and either accepts it or says exactly what to fix.

export interface ReadTool<Ctx> {
  name: string;
  description: string;
  schema: z.ZodType;
  run: (input: never, ctx: Ctx, memory: Memory) => Promise<string>;
}

export type Verdict =
  | {
      ok: true;
      // What the phase leaves for the next ones: the submission, resolved by code.
      result: unknown;
      // Ends the session here, e.g. a document out of scope.
      stop?: { status: "done" | "skipped"; outcome: string };
      // Told to the model with the acceptance, e.g. what code merged.
      note?: string;
      // A part of the phase's submission: kept, and the phase goes on for the rest.
      more?: boolean;
    }
  | { ok: false; errors: string[] };

export interface SubmitTool<Ctx> {
  name: string;
  description: string;
  schema: z.ZodType;
  // Code's safe corrections before the schema reads the input: synonyms mapped to the enum they
  // mean, so a slip of wording costs no turn. The schema the model sees is unchanged.
  prepare?: (value: unknown) => unknown;
  check: (
    input: never,
    ctx: Ctx,
    results: Record<string, unknown>,
    memory: Memory
  ) => Promise<Verdict>;
}

export const readTool = <Schema extends z.ZodType, Ctx>(tool: {
  name: string;
  description: string;
  schema: Schema;
  run: (input: z.infer<Schema>, ctx: Ctx, memory: Memory) => Promise<string>;
}): ReadTool<Ctx> => tool as ReadTool<Ctx>;

export const submitTool = <Schema extends z.ZodType, Ctx>(tool: {
  name: string;
  description: string;
  schema: Schema;
  prepare?: (value: unknown) => unknown;
  check: (
    input: z.infer<Schema>,
    ctx: Ctx,
    results: Record<string, unknown>,
    memory: Memory
  ) => Promise<Verdict>;
}): SubmitTool<Ctx> => tool as SubmitTool<Ctx>;

/** The tool as the model sees it: its name, what it is for, and its input's JSON schema. */
export const toolSpec = (tool: {
  name: string;
  description: string;
  schema: z.ZodType;
}): ToolSpec => {
  const { $schema: _dialect, ...parameters } = z.toJSONSchema(tool.schema, {
    io: "input",
  }) as Record<string, unknown>;
  return {
    type: "function",
    function: { name: tool.name, description: tool.description, parameters },
  };
};

const pathOf = (path: readonly PropertyKey[]): string =>
  path
    .map((part, i) =>
      typeof part === "number"
        ? `[${part}]`
        : `${i > 0 ? "." : ""}${String(part)}`
    )
    .join("");

/** Schema failures in words a model can act on: where, and what was expected. */
export const describeIssues = (error: z.ZodError): string[] =>
  error.issues.map((issue) => {
    const at = pathOf(issue.path);
    return at ? `${at}: ${issue.message}` : issue.message;
  });
