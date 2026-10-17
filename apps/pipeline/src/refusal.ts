import { LlmRefusalError } from "@world-ledger/llm/refusal-error";

// Errors that cross an RPC or workflow-step boundary lose their class but keep their name.
export const isRefusal = (error: unknown): boolean =>
  error instanceof LlmRefusalError ||
  (error instanceof Error && error.name === "LlmRefusalError");

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
