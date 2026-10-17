export interface FetchMessage {
  documentId: string;
}

// Must match the fetch consumer's maxRetries + 1 in packages/infra/alchemy.run.ts.
export const MAX_FETCH_ATTEMPTS = 4;
