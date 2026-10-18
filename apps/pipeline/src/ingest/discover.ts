import type { Database } from "@world-ledger/db";
import { document, ingestRun } from "@world-ledger/db/schema/ingest";

import { parseFeed, parseListing } from "./feed";
import type { FeedItem } from "./feed";
import { FetchFailureError, USER_AGENT } from "./fetch-page";
import { listingPages, sourceTrims } from "./sources";
import type { SourceDefinition } from "./sources";
import { canonicalizeUrl, isSkippedPage, sha256 } from "./url";

// The ledger starts at go-live: older feed items are history, not news.
const MAX_ITEM_AGE_MS = 48 * 60 * 60 * 1000;
// D1 allows 100 bound parameters per statement; a document insert binds 9 per row.
const INSERT_CHUNK = 10;

export const fetchFeed = async (url: string): Promise<string> => {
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

const canonicalOrNull = (url: string): string | null => {
  try {
    return canonicalizeUrl(url);
  } catch {
    return null;
  }
};

const isFresh = (publishedAt: Date | null, now: Date) =>
  !(publishedAt && now.getTime() - publishedAt.getTime() > MAX_ITEM_AGE_MS);

const isTrimmed = (item: FeedItem, url: string, src: SourceDefinition) => {
  const trim = sourceTrims[src.id];
  const { hostname, pathname } = new URL(url);
  return (
    trim?.skipPath?.test(pathname) === true ||
    trim?.skipTitle?.test(item.title ?? "") === true ||
    (trim?.ownSiteOnly === true && hostname !== new URL(src.homepage).hostname)
  );
};

const withHostFix = (url: string, src: SourceDefinition) => {
  const fix = sourceTrims[src.id]?.hostFix;
  if (!fix || !URL.canParse(url)) {
    return url;
  }
  const fixed = new URL(url);
  if (fixed.hostname === fix.from) {
    fixed.hostname = fix.to;
  }
  return fixed.toString();
};

// An item in another language than its source's is a translation desk's copy (Reuters /fr/).
const inSourceLanguage = (item: FeedItem, src: SourceDefinition) =>
  !item.language || item.language.startsWith(src.language);

// One feed's candidate rows; a malformed item is skipped, never fatal for the feed.
const readFeed = async (
  src: SourceDefinition,
  feedUrl: string,
  now: Date
): Promise<{ items: number; rows: (typeof document.$inferInsert)[] }> => {
  const body = await fetchFeed(feedUrl);
  const articlePath = listingPages[src.id];
  const items = articlePath
    ? parseListing(body, feedUrl, articlePath)
    : parseFeed(body);
  const fresh = items.flatMap((item) => {
    const url = canonicalOrNull(withHostFix(item.url, src));
    return url &&
      isFresh(item.publishedAt, now) &&
      inSourceLanguage(item, src) &&
      !isTrimmed(item, url, src) &&
      !isSkippedPage(url)
      ? [{ item, url }]
      : [];
  });
  const rows = await Promise.all(
    fresh.map(async ({ item, url }) => ({
      id: crypto.randomUUID(),
      sourceId: src.id,
      url,
      fingerprint: await sha256(url),
      title: item.title,
      language: src.language,
      publishedAt: item.publishedAt,
    }))
  );
  return { items: items.length, rows };
};

/** Reads a source's feeds and records unseen articles. Returns the IDs of new documents. */
export const discoverSource = async (
  db: Database,
  src: SourceDefinition
): Promise<string[]> => {
  const startedAt = new Date();
  const candidates = new Map<string, typeof document.$inferInsert>();
  let feedItems = 0;
  const failures: string[] = [];

  // A failing feed is recorded; the source's other feeds still count.
  for (const feedUrl of src.feeds) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- fetch a source's feeds one at a time to stay polite to its origin
      const { items, rows } = await readFeed(src, feedUrl, startedAt);
      feedItems += items;
      for (const row of rows) {
        candidates.set(row.fingerprint, row);
      }
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  // A feed that parses to nothing is usually a block page or a moved feed: surface it in source health.
  if (failures.length === 0 && feedItems === 0) {
    failures.push("feed returned no items");
  }
  const failure = failures.length > 0 ? failures.join("; ") : null;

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
