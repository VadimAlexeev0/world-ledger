/** Wikidata asked for a pause (HTTP 429 or 503): ask again only after `retryAfterMs`. */
export class WikidataBusyError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super(
      `Wikidata asked for a pause of ${Math.round(retryAfterMs / 1000)} seconds; try again later`
    );
    this.name = "WikidataBusyError";
    this.retryAfterMs = retryAfterMs;
  }
}
