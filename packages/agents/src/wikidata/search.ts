import type { WikidataItem } from "@world-ledger/domain/wikidata";

import type { WikidataHit } from "../reader/ports";
import { WikidataBusyError } from "./busy-error";
import {
  WITHDRAWN_CODES,
  countryItems,
  isoCode,
  readItem,
  referencedItems,
} from "./item";
import type { EntityJson } from "./item";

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

/** An item's facts, as the entity editor reads them; null for an item Wikidata no longer has. */
export interface WikidataItems {
  item: (qid: string) => Promise<WikidataItem | null>;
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

const parse = <T>(text: string): T | null => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
};

interface EntitiesResponse {
  entities?: Record<string, EntityJson>;
  error?: unknown;
}

// wbgetentities names at most 50 items per request.
const LABELS_PER_REQUEST = 50;

export const createWikidata = (
  options: WikidataOptions
): Wikidata & WikidataItems => {
  const spacing = options.spacingMs ?? DEFAULT_SPACING_MS;
  const limit = options.limit ?? DEFAULT_LIMIT;
  let next = 0;
  // ISO codes of countries, which do not change: asked once per client.
  const isoCodes = new Map<string, string | null>();

  /** One request to the Action API, spaced from the last; a 429 or 503 says how long to wait. */
  const get = async <T>(params: Record<string, string>): Promise<T | null> => {
    const at = Math.max(Date.now(), next);
    next = at + spacing;
    // The clock can move on between the two reads: never ask for a negative wait.
    await options.wait(Math.max(0, at - Date.now()));
    const query = new URLSearchParams({ format: "json", ...params });
    const response = await options.fetch(`${API}?${query}`, {
      headers: { "user-agent": options.userAgent },
    });
    if (
      response.status === TOO_MANY_REQUESTS ||
      response.status === UNAVAILABLE
    ) {
      throw new WikidataBusyError(pauseOf(response.headers.get("retry-after")));
    }
    return parse<T>(await response.text());
  };

  const request = (query: string, language: string) =>
    get<SearchResponse>({
      action: "wbsearchentities",
      type: "item",
      language,
      uselang: "en",
      limit: String(limit),
      search: query,
    });

  const entities = async (
    ids: string[],
    props: string
  ): Promise<Record<string, EntityJson>> => {
    const found = await get<EntitiesResponse>({
      action: "wbgetentities",
      ids: ids.join("|"),
      props,
      languages: "en",
    });
    if (!found?.entities) {
      throw new Error("Wikidata wbgetentities failed; try again later");
    }
    return found.entities;
  };

  const labelsOf = async (ids: string[]): Promise<Map<string, string>> => {
    const labels = new Map<string, string>();
    for (let i = 0; i < ids.length; i += LABELS_PER_REQUEST) {
      // oxlint-disable-next-line no-await-in-loop -- one request at a time, as Wikidata asks
      const found = await entities(
        ids.slice(i, i + LABELS_PER_REQUEST),
        "labels"
      );
      for (const [id, entity] of Object.entries(found)) {
        const label = entity.labels?.en?.value;
        if (label) {
          labels.set(id, label);
        }
      }
    }
    return labels;
  };

  const isoOf = async (country: string): Promise<string | null> => {
    if (isoCodes.has(country)) {
      return isoCodes.get(country) ?? null;
    }
    const found = await get<{ claims?: EntityJson["claims"] }>({
      action: "wbgetclaims",
      entity: country,
      property: "P297",
    });
    const code = isoCode({ claims: found?.claims ?? {} });
    isoCodes.set(country, code);
    return code;
  };

  /** The first of the entity's current countries that still exists, as an ISO code. */
  const countryCode = async (entity: EntityJson): Promise<string | null> => {
    for (const country of countryItems(entity)) {
      // oxlint-disable-next-line no-await-in-loop -- a later country is asked about only when an earlier one has no current code
      const code = await isoOf(country);
      if (code && !WITHDRAWN_CODES.has(code)) {
        return code;
      }
    }
    return null;
  };

  /**
   * The item, the labels of the items its facts name, and its country's ISO code: two requests,
   * and one more for each country this client has not asked about before.
   */
  const item = async (qid: string): Promise<WikidataItem | null> => {
    const found = await entities([qid], "labels|descriptions|aliases|claims");
    const entity = found[qid];
    if (!entity || entity.missing !== undefined) {
      return null;
    }
    const labels = await labelsOf(referencedItems(entity));
    const country = isoCode(entity) ? null : await countryCode(entity);
    return readItem(qid, entity, labels, country);
  };

  return {
    item,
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
