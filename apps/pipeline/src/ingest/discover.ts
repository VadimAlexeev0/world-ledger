import type { Database } from "@world-ledger/db";
import { document, ingestRun } from "@world-ledger/db/schema/ingest";

import { parseFeed } from "./feed";
import { FetchFailureError, USER_AGENT } from "./fetch-page";
import type { SourceDefinition } from "./sources";
import { canonicalizeUrl, isMediaPage, sha256 } from "./url";

// The ledger starts at go-live: older feed items are history, not news.
const MAX_ITEM_AGE_MS = 48 * 60 * 60 * 1000;
// D1 allows 100 bound parameters per statement; a document insert binds 9 per row.
const INSERT_CHUNK = 10;

const fetchFeed = async (url: string): Promise<string> => {
  const response = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/rss+xml,application/xml,*/*",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new FetchFailureError(`feed http_${response.status}`, true);
  }
  return await response.text();
};

/** Reads a source's feeds and records unseen articles. Returns the IDs of new documents. */
export const discoverSource = async (
  db: Database,
  src: SourceDefinition
): Promise<string[]> => {
  const startedAt = new Date();
  const candidates = new Map<string, typeof document.$inferInsert>();
  let feedItems = 0;
  let failure: string | null = null;

  try {
    for (const feedUrl of src.feeds) {
      // oxlint-disable-next-line no-await-in-loop -- fetch a source's feeds one at a time to stay polite to its origin
      const items = parseFeed(await fetchFeed(feedUrl));
      feedItems += items.length;
      const fresh = items
        .filter(
          (item) =>
            !(
              item.publishedAt &&
              startedAt.getTime() - item.publishedAt.getTime() > MAX_ITEM_AGE_MS
            )
        )
        .map((item) => ({ item, url: canonicalizeUrl(item.url) }))
        .filter(({ url }) => !isMediaPage(url));
      // oxlint-disable-next-line no-await-in-loop -- part of the sequential per-feed loop above
      const hashed = await Promise.all(
        fresh.map(async ({ item, url }) => ({
          item,
          url,
          fingerprint: await sha256(url),
        }))
      );
      for (const { item, url, fingerprint } of hashed) {
        candidates.set(fingerprint, {
          id: crypto.randomUUID(),
          sourceId: src.id,
          url,
          fingerprint,
          title: item.title,
          language: src.language,
          publishedAt: item.publishedAt,
        });
      }
    }
  } catch (error) {
    failure = (error as Error).message;
  }
  // A feed that parses to nothing is usually a block page or a moved feed: surface it in source health.
  if (!failure && feedItems === 0) {
    failure = "feed returned no items";
  }

  const rows = [...candidates.values()];
  const created: string[] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    // oxlint-disable-next-line no-await-in-loop -- sequential chunked inserts keep each D1 statement under the bound-parameter limit
    const inserted = await db
      .insert(document)
      .values(rows.slice(i, i + INSERT_CHUNK))
      .onConflictDoNothing({ target: document.fingerprint })
      .returning({ id: document.id });
    created.push(...inserted.map((row) => row.id));
  }

  await db.insert(ingestRun).values({
    id: crypto.randomUUID(),
    sourceId: src.id,
    startedAt,
    finishedAt: new Date(),
    feedItems,
    discovered: created.length,
    error: failure,
  });

  return created;
};
