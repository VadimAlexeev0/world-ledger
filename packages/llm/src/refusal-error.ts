export class LlmRefusalError extends Error {
  readonly category: string | null;

  constructor(category: string | null) {
    super(`Model declined the request (${category ?? "uncategorized"})`);
    this.name = "LlmRefusalError";
    this.category = category;
  }
}
