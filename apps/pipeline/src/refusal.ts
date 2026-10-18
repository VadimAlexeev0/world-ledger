import { LlmOutputError } from "@world-ledger/llm/client";
import { LlmRefusalError } from "@world-ledger/llm/refusal-error";

// Errors that cross an RPC or workflow-step boundary lose their class but keep their name.
export const isRefusal = (error: unknown): boolean =>
  error instanceof LlmRefusalError ||
  (error instanceof Error && error.name === "LlmRefusalError");

// The client already retried what a retry can fix; resending the same request would pay again
// for the same unusable answer.
export const isFinalLlmError = (error: unknown): boolean =>
  isRefusal(error) ||
  error instanceof LlmOutputError ||
  (error instanceof Error && error.name === "LlmOutputError");

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
