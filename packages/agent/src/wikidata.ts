import type { WikidataHit } from "./reader/ports";
import { WikidataBusyError } from "./wikidata-busy-error";

// Wikidata entity search, for the ports that offer it to agents. Wikidata asks one client for
// requests in series with a descriptive user agent; calls are spaced, so concurrent callers queue.

export interface WikidataOptions {
  fetch: typeof fetch;
  userAgent: string;
  wait: (ms: number) => Promise<void>;
  spacingMs?: number;
  // Items per search.
  limit?: number;
}

export interface Wikidata {
  search: (query: string, language?: string) => Promise<WikidataHit[]>;
}

const API = "https://www.wikidata.org/w/api.php";
const DEFAULT_SPACING_MS = 1100;
const DEFAULT_LIMIT = 3;
const TOO_MANY_REQUESTS = 429;
const UNAVAILABLE = 503;
// Wikidata's rate limits (2026) are counted per minute: without a Retry-After, wait out the minute.
const DEFAULT_PAUSE_MS = 60_000;
const SECOND_MS = 1000;

/** How long a 429 or 503 asks us to wait, from its Retry-After (seconds or a date). */
const pauseOf = (retryAfter: string | null): number => {
  const seconds = Number(retryAfter);
  if (retryAfter && Number.isFinite(seconds)) {
    return Math.max(seconds * SECOND_MS, SECOND_MS);
  }
  const at = retryAfter ? Date.parse(retryAfter) : Number.NaN;
  return Number.isNaN(at)
    ? DEFAULT_PAUSE_MS
    : Math.max(at - Date.now(), SECOND_MS);
};

interface SearchResponse {
  search?: { id: string; label?: string; description?: string }[];
  error?: unknown;
}

// Items about a name rather than the thing named: news articles, pages, papers, episodes.
const NOT_A_THING =
  /\b(?:Wikinews article|Wikimedia (?:disambiguation page|category|list article|template)|scholarly article|episode)\b/iu;

const parse = (text: string): SearchResponse | null => {
  try {
    return JSON.parse(text) as SearchResponse;
  } catch {
    return null;
  }
};

export const createWikidata = (options: WikidataOptions): Wikidata => {
  const spacing = options.spacingMs ?? DEFAULT_SPACING_MS;
  const limit = options.limit ?? DEFAULT_LIMIT;
  let next = 0;

  const request = async (query: string, language: string) => {
    const at = Math.max(Date.now(), next);
    next = at + spacing;
    // The clock can move on between the two reads: never ask for a negative wait.
    await options.wait(Math.max(0, at - Date.now()));
    const params = new URLSearchParams({
      action: "wbsearchentities",
      format: "json",
      type: "item",
      language,
      uselang: "en",
      limit: String(limit),
      search: query,
    });
    const response = await options.fetch(`${API}?${params}`, {
      headers: { "user-agent": options.userAgent },
    });
    if (
      response.status === TOO_MANY_REQUESTS ||
      response.status === UNAVAILABLE
    ) {
      throw new WikidataBusyError(pauseOf(response.headers.get("retry-after")));
    }
    return parse(await response.text());
  };

  return {
    search: async (query, language = "en") => {
      let found = await request(query, language);
      // A language Wikidata does not search in: try English.
      if (found?.error && language !== "en") {
        found = await request(query, "en");
      }
      if (!found?.search) {
        throw new Error("Wikidata search failed; try again later");
      }
      return found.search
        .filter((h) => !NOT_A_THING.test(h.description ?? ""))
        .map((h) => ({
          qid: h.id,
          label: h.label ?? "",
          description: h.description ?? null,
        }));
    },
  };
};

/** The language subtag Wikidata searches by: "pt-BR" → "pt". */
export const searchLanguage = (language: string | null): string =>
  (language ?? "en").split("-")[0]?.toLowerCase() || "en";

const fold = (text: string) => text.normalize("NFKC").toLowerCase().trim();

/**
 * Matches for entities the ledger lacks, by name in English and by the document's own wording
 * in its language, so the model can choose an ID without searching.
 */
export const wikidataMatches = async (
  wikidata: Wikidata,
  entities: { key: string; name: string; surface: string }[],
  language: string | null
): Promise<Record<string, WikidataHit[]>> => {
  // The client spaces the requests itself, so they are all issued at once and queue there.
  const found = await Promise.all(
    entities.map(async (entity) => {
      const queries: [string, string][] = [[entity.name, "en"]];
      if (fold(entity.surface) !== fold(entity.name)) {
        queries.push([entity.surface, searchLanguage(language)]);
      }
      const results = await Promise.all(
        queries.map(([query, lang]) =>
          wikidata.search(query, lang).catch((): WikidataHit[] => [])
        )
      );
      const hits = results
        .flat()
        .filter((h, i, all) => all.findIndex((k) => k.qid === h.qid) === i);
      return [entity.key, hits] as const;
    })
  );
  return Object.fromEntries(found);
};

/** Hits as a tool answer. */
export const renderWikidataHits = (hits: WikidataHit[]): string =>
  hits.length > 0
    ? hits
        .map(
          (h) =>
            `${h.qid}: ${h.label}${h.description ? ` — ${h.description}` : ""}`
        )
        .join("\n")
    : "No Wikidata items found.";
