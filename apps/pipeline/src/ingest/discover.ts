import type { Database } from "@world-ledger/db";
import { BASELINE_REASON } from "@world-ledger/db/reasons";
import { document, ingestRun } from "@world-ledger/db/schema/ingest";
import { eq, lt } from "drizzle-orm";

import { BROWSER_RENDERING_OFF } from "./capture";
import type { RenderPage } from "./capture";
import { parseFeed, parseListing } from "./feed";
import type { FeedItem } from "./feed";
import { FetchFailureError, USER_AGENT } from "./fetch-page";
import { plausiblePublished } from "./published";
import { listingPages, sourceTrims } from "./sources";
import type { SourceDefinition } from "./sources";
import { canonicalizeUrl, isSkippedPage, sha256 } from "./url";
import { skipSupersededVersions } from "./versions";

// The ledger starts at go-live: older feed items are history, not news.
const MAX_ITEM_AGE_MS = 48 * 60 * 60 * 1000;
// D1 allows 100 bound parameters per statement; a document insert binds 9 per row, 11 with a
// baseline's status and reason.
const INSERT_CHUNK = 8;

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

const PRE_BLOCK = /<pre[^>]*>(?<feed>[\s\S]*)<\/pre>/iu;
const ESCAPED_FEED = /^\s*&lt;(?:\?xml|rss|feed)\b/u;

/**
 * A feed as the browser shows it: Chrome prints XML inside a <pre> as escaped text. Returns the
 * feed itself, or the body unchanged when it is not such a page.
 */
export const unwrapRenderedFeed = (body: string): string => {
  const inner = PRE_BLOCK.exec(body)?.groups?.feed;
  if (!(inner && ESCAPED_FEED.test(inner))) {
    return body;
  }
  return inner
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
};

/**
 * A feed's body. A source read through the browser can refuse Cloudflare's servers its feed too
 * (Dawn, 403 on 8 Dec 2026) while the browser still gets it; then the browser fetches it once.
 */
const feedBody = async (
  src: SourceDefinition,
  feedUrl: string,
  renderPage: RenderPage | null
): Promise<string> => {
  try {
    return await fetchFeed(feedUrl);
  } catch (error) {
    if (src.fetchMode !== "browser" || !renderPage) {
      throw error;
    }
    return unwrapRenderedFeed(await renderPage(feedUrl));
  }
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

// The ledger starts at go-live, so what a source already lists when it is first read is recorded
// rather than captured: two days of every feed at once would spend a day's budget on old news,
// and a listing gives no dates, so its weeks-old links would look new. The source starts from
// the next item it lists.

// A source's health needs only its recent runs; the log grows by about 24,000 rows a day, and the
// console reads it whole for each source's last run, so three days (a weekend's failures) is kept.
const RUN_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;

export const pruneIngestRuns = async (db: Database) => {
  await db
    .delete(ingestRun)
    .where(lt(ingestRun.startedAt, new Date(Date.now() - RUN_RETENTION_MS)));
};

const isFirstRead = async (db: Database, sourceId: string) => {
  const [seen] = await db
    .select({ id: document.id })
    .from(document)
    .where(eq(document.sourceId, sourceId))
    .limit(1);
  return seen === undefined;
};

// One feed's candidate rows; a malformed item is skipped, never fatal for the feed.
const readFeed = async (
  src: SourceDefinition,
  feedUrl: string,
  now: Date,
  renderPage: RenderPage | null
): Promise<{ items: number; rows: (typeof document.$inferInsert)[] }> => {
  const listing = listingPages[src.id];
  if (listing?.render && !renderPage) {
    throw new FetchFailureError(BROWSER_RENDERING_OFF, false);
  }
  const body =
    listing?.render && renderPage
      ? await renderPage(feedUrl)
      : await feedBody(src, feedUrl, renderPage);
  const items = listing
    ? parseListing(body, feedUrl, listing)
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
      publishedAt: plausiblePublished(item.publishedAt, now),
    }))
  );
  return { items: items.length, rows };
};

/** Reads a source's feeds and records unseen articles. Returns the IDs of new documents. */
export const discoverSource = async (
  db: Database,
  renderPage: RenderPage | null,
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
      const { items, rows } = await readFeed(
        src,
        feedUrl,
        startedAt,
        renderPage
      );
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

  const baseline = candidates.size > 0 && (await isFirstRead(db, src.id));
  const rows = [...candidates.values()].map((row) =>
    baseline
      ? { ...row, status: "skipped" as const, failureReason: BASELINE_REASON }
      : row
  );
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

  // A later version of a re-issued story skips the earlier ones still unread (sources.md §6).
  const superseded =
    baseline || created.length === 0
      ? []
      : await skipSupersededVersions(db, src.id, startedAt);

  await db.insert(ingestRun).values({
    id: crypto.randomUUID(),
    sourceId: src.id,
    startedAt,
    finishedAt: new Date(),
    feedItems,
    discovered: baseline ? 0 : created.length,
    error: failure,
  });

  return baseline ? [] : created.filter((id) => !superseded.includes(id));
};
