import type { z } from "zod";

import { outputSchema } from "./output-schema";

/** A function the model may call while it works on a request, answered by the caller's code. */
export interface LlmTool {
  name: string;
  description: string;
  // JSON schema of the input, as both providers take it.
  parameters: Record<string, unknown>;
  // The tool's answer as text; an input that fails the schema is answered with why.
  call: (input: unknown) => Promise<string>;
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResult {
  id: string;
  content: string;
}

export const defineTool = <Schema extends z.ZodType>(tool: {
  name: string;
  description: string;
  schema: Schema;
  run: (input: z.infer<Schema>) => Promise<string>;
}): LlmTool => ({
  name: tool.name,
  description: tool.description,
  parameters: outputSchema(tool.schema),
  call: async (input) => {
    const parsed = tool.schema.safeParse(input);
    if (!parsed.success) {
      return `Invalid input for ${tool.name}: ${parsed.error.message}`;
    }
    return await tool.run(parsed.data);
  },
});

/** Every call answered, in parallel; an unknown tool or a failing one is answered with the error. */
export const answerCalls = (
  tools: LlmTool[],
  calls: ToolCall[]
): Promise<ToolResult[]> =>
  Promise.all(
    calls.map(async (toolCall) => {
      const tool = tools.find((t) => t.name === toolCall.name);
      if (!tool) {
        return { id: toolCall.id, content: `No tool named ${toolCall.name}` };
      }
      try {
        return { id: toolCall.id, content: await tool.call(toolCall.input) };
      } catch (error) {
        return {
          id: toolCall.id,
          content: `${toolCall.name} failed: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    })
  );
