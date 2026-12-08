import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
import { and, eq } from "drizzle-orm";

import { extractArticle } from "./extract";
import type { ExtractedArticle } from "./extract";
import { FetchFailureError, fetchDirect, fetchJson } from "./fetch-page";
import { findSameSourceMatch } from "./near-duplicate";
import type { SameSourceMatch } from "./near-duplicate";
import { plausiblePublished } from "./published";
import { sourceTrims, sources } from "./sources";
import type { ArticleApi, SourceTrim } from "./sources";
import { sha256 } from "./url";

export type RenderPage = (url: string) => Promise<string>;

// What a page that only a browser can read fails with while browser rendering is off.
export const BROWSER_RENDERING_OFF = "browser_rendering_off";

export interface CaptureDeps {
  db: Database;
  bodies: R2Bucket;
  // Null while browser rendering is off (the default): nothing is then read through Browser Run.
  renderPage: RenderPage | null;
}

export type CaptureResult = "fetched" | "scrape_failed" | "skipped";

export const bodyKey = (documentId: string): string =>
  `documents/${documentId}.txt`;

// The article as the site's API serves it, set in a page for extraction.
const fetchFromApi = async (
  url: string,
  api: ArticleApi,
  trim: SourceTrim
): Promise<ExtractedArticle> => {
  const apiUrl = api.url(new URL(url));
  if (!apiUrl) {
    throw new FetchFailureError("api: no article reference in url", false);
  }
  const page = api.page(await fetchJson(apiUrl));
  const article = page ? extractArticle(page, trim) : null;
  if (!article) {
    throw new FetchFailureError("no_body", false);
  }
  return article;
};

export const fetchArticle = async (
  url: string,
  mode: "direct" | "browser",
  renderPage: RenderPage | null,
  trim: SourceTrim = {}
): Promise<ExtractedArticle> => {
  if (trim.articleApi) {
    return await fetchFromApi(url, trim.articleApi, trim);
  }
  let directFailure: unknown = null;
  if (mode === "direct") {
    try {
      const article = extractArticle(await fetchDirect(url), trim);
      if (article) {
        return article;
      }
    } catch (error) {
      directFailure = error;
    }
  }
  // With browser rendering off, a direct fetch's failure stands as it is, and a page only a
  // browser can read is not read.
  if (!renderPage) {
    throw (
      directFailure ??
      new FetchFailureError(
        mode === "direct" ? "no_body" : BROWSER_RENDERING_OFF,
        false
      )
    );
  }
  // Some origins refuse Worker subrequests (e.g. Cloudflare 52x) but serve a real browser.
  try {
    const article = extractArticle(await renderPage(url), trim);
    if (!article) {
      throw new FetchFailureError("no_body", false);
    }
    return article;
  } catch (error) {
    const retryDirect =
      directFailure instanceof FetchFailureError && directFailure.retryable;
    throw retryDirect ? directFailure : error;
  }
};

// Wires the ledger reads directly: another outlet's copy credited only to one adds nothing.
const directWires = new Set(
  sources.filter((s) => s.kind === "wire").map((s) => s.name.toLowerCase())
);

const BYLINE_PREFIX = /^by\s+/iu;

/** The directly read wire a byline credits alone ("Reuters", "By Reuters"), if any. */
export const soleWireCredit = (byline: string | null): string | null => {
  const credit = (byline ?? "").trim().replace(BYLINE_PREFIX, "").toLowerCase();
  return directWires.has(credit) ? credit : null;
};

const AGENCY =
  "afp|ap|pti|ani|ians|reuters|associated press|the associated press|agence france-presse|xinhua|dpa|efe|bloomberg";
const AGENCIES_ONLY = new RegExp(
  `^(?:${AGENCY})(?:\\s*(?:,|&|/|and)\\s*(?:${AGENCY}))*$`,
  "iu"
);

/** Whether a byline credits news agencies alone ("AFP", "By AP and Reuters"). */
export const isAgencyCopy = (byline: string | null): boolean =>
  AGENCIES_ONLY.test((byline ?? "").trim().replace(BYLINE_PREFIX, ""));

// Why a captured copy adds nothing to the ledger, if it does not.
const relayReason = (
  sourceId: string,
  sourceKind: string,
  byline: string | null,
  text: string
): string | null => {
  if (sourceKind === "wire") {
    return null;
  }
  const wire = soleWireCredit(byline);
  if (wire) {
    return `Copy credited to ${wire}, which is read directly`;
  }
  const trim = sourceTrims[sourceId];
  if (trim?.skipAgencyCopies && isAgencyCopy(byline)) {
    return `Agency copy (${byline}) relayed by this outlet`;
  }
  const credit = trim?.agencyCredit?.exec(text)?.[0];
  if (credit) {
    return `Agency copy (${credit}) relayed by this outlet`;
  }
  return null;
};

/** Whether the outlet withheld the body behind its premium notice. */
export const isPaywalled = (sourceId: string, text: string): boolean =>
  sourceTrims[sourceId]?.paywall?.test(text) === true;

const captureOutcome = (
  match: SameSourceMatch | null,
  relay: string | null,
  paywalled: boolean
): { status: CaptureResult; reason: string | null } => {
  if (paywalled) {
    return { status: "scrape_failed", reason: "paywall: premium teaser only" };
  }
  if (relay) {
    return { status: "skipped", reason: relay };
  }
  if (!match) {
    return { status: "fetched", reason: null };
  }
  if (match.kind === "copy") {
    return {
      status: "skipped",
      reason: `Same-source copy of ${match.documentId}`,
    };
  }
  return {
    status: "scrape_failed",
    reason: `boilerplate: body shared with ${match.documentId}`,
  };
};

/**
 * Captures a discovered document's source material into R2. Retryable failures throw so the queue
 * retries; final failures are recorded as scrape failures and never reach processing.
 */
export const captureDocument = async (
  { db, bodies, renderPage }: CaptureDeps,
  documentId: string
): Promise<CaptureResult> => {
  const [row] = await db
    .select({
      url: document.url,
      sourceId: document.sourceId,
      status: document.status,
      attempts: document.fetchAttempts,
      title: document.title,
      language: document.language,
      publishedAt: document.publishedAt,
      discoveredAt: document.discoveredAt,
      fetchMode: source.fetchMode,
      sourceKind: source.kind,
    })
    .from(document)
    .innerJoin(source, eq(source.id, document.sourceId))
    .where(eq(document.id, documentId))
    .limit(1);

  if (row?.status !== "discovered") {
    return "skipped";
  }

  await db
    .update(document)
    .set({ fetchAttempts: row.attempts + 1 })
    .where(eq(document.id, documentId));

  let article: ExtractedArticle;
  try {
    article = await fetchArticle(
      row.url,
      row.fetchMode,
      renderPage,
      sourceTrims[row.sourceId]
    );
  } catch (error) {
    if (error instanceof FetchFailureError && !error.retryable) {
      await db
        .update(document)
        .set({ status: "scrape_failed", failureReason: error.reason })
        .where(eq(document.id, documentId));
      return "scrape_failed";
    }
    throw error;
  }

  const key = bodyKey(documentId);
  await bodies.put(key, article.text, {
    httpMetadata: { contentType: "text/plain; charset=utf-8" },
  });
  const title = article.title ?? row.title;
  const match = await findSameSourceMatch(db, {
    documentId,
    sourceId: row.sourceId,
    title,
    text: article.text,
    loadBody: async (id) => {
      const object = await bodies.get(bodyKey(id));
      return object ? object.text() : null;
    },
  });
  // The body is kept either way, so an admin can still reprocess a document the check got wrong.
  const outcome = captureOutcome(
    match,
    relayReason(row.sourceId, row.sourceKind, article.byline, article.text),
    isPaywalled(row.sourceId, article.text)
  );
  await db
    .update(document)
    .set({
      status: outcome.status,
      failureReason: outcome.reason,
      title,
      byline: article.byline,
      language: article.language ?? row.language,
      // Listing pages carry no dates and their first read is a baseline, so a link found later
      // appeared within one read of being found: extraction still needs a date to read "on Sunday".
      publishedAt:
        plausiblePublished(
          row.publishedAt ?? article.publishedAt,
          row.discoveredAt
        ) ?? row.discoveredAt,
      bodyKey: key,
      bodyChars: article.text.length,
      bodyHash: await sha256(article.text),
      fetchedAt: new Date(),
    })
    .where(eq(document.id, documentId));
  // The first page to carry the furniture was taken for a story; it stays out of processing too.
  if (match?.kind === "boilerplate") {
    await db
      .update(document)
      .set({
        status: "scrape_failed",
        failureReason: `boilerplate: body shared with ${documentId}`,
      })
      .where(
        and(eq(document.id, match.documentId), eq(document.status, "fetched"))
      );
  }
  return outcome.status;
};

/** Records a final scrape failure for a document whose retries are exhausted. */
export const markScrapeFailed = async (
  db: Database,
  documentId: string,
  reason: string
) => {
  await db
    .update(document)
    .set({ status: "scrape_failed", failureReason: reason })
    .where(eq(document.id, documentId));
};
