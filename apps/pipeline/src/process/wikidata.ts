import type { Database } from "@world-ledger/db";
import { wikidataCache } from "@world-ledger/db/schema/ledger";
import { eq } from "drizzle-orm";

import { USER_AGENT } from "../ingest/fetch-page";

export interface WikidataItem {
  id: string;
  label: string;
  description: string | null;
}

const SEARCH_LIMIT = 5;
const CACHE_DAYS = 30;
const DAY_MS = 86_400_000;

interface SearchResponse {
  search?: { id: string; label?: string; description?: string }[];
}

// wbsearchentities results are cached in D1 so repeated names cost no requests.
export const searchWikidata = async (
  db: Database,
  name: string,
  language = "en"
): Promise<WikidataItem[]> => {
  const query = `${language}:${name.toLowerCase()}`;
  const [cached] = await db
    .select()
    .from(wikidataCache)
    .where(eq(wikidataCache.query, query))
    .limit(1);
  if (cached && Date.now() - cached.fetchedAt.getTime() < CACHE_DAYS * DAY_MS) {
    return cached.response as WikidataItem[];
  }
  const url = new URL("https://www.wikidata.org/w/api.php");
  url.search = new URLSearchParams({
    action: "wbsearchentities",
    search: name,
    language,
    uselang: "en",
    type: "item",
    limit: String(SEARCH_LIMIT),
    format: "json",
  }).toString();
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT } });
  if (!response.ok) {
    // Resolution degrades to ledger candidates when Wikidata is unavailable.
    return [];
  }
  const body = (await response.json()) as SearchResponse;
  const items: WikidataItem[] = (body.search ?? []).map((item) => ({
    id: item.id,
    label: item.label ?? name,
    description: item.description ?? null,
  }));
  await db
    .insert(wikidataCache)
    .values({ query, response: items, fetchedAt: new Date() })
    .onConflictDoUpdate({
      target: wikidataCache.query,
      set: { response: items, fetchedAt: new Date() },
    });
  return items;
};
