import { XMLParser } from "fast-xml-parser";
import { parseHTML } from "linkedom";

export interface FeedItem {
  url: string;
  title: string | null;
  publishedAt: Date | null;
  // Declared by news sitemaps; RSS and Atom items leave it to the source.
  language?: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
});

const asArray = <T>(value: T | T[] | undefined): T[] => {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
};

const text = (value: unknown): string | null => {
  if (typeof value === "string") {
    return value.trim() || null;
  }
  if (value && typeof value === "object" && "#text" in value) {
    return String(value["#text"]).trim() || null;
  }
  return null;
};

const date = (value: unknown): Date | null => {
  const raw = text(value);
  if (!raw) {
    return null;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

interface AtomLink {
  "@_href"?: string;
  "@_rel"?: string;
}

const atomLink = (value: unknown): string | null => {
  const links = asArray(value as AtomLink | AtomLink[] | string);
  for (const link of links) {
    if (typeof link === "string") {
      return link;
    }
    if (link["@_href"] && (!link["@_rel"] || link["@_rel"] === "alternate")) {
      return link["@_href"];
    }
  }
  return null;
};

interface NewsSitemapEntry {
  loc?: unknown;
  lastmod?: unknown;
  "news:news"?: {
    "news:title"?: unknown;
    "news:publication_date"?: unknown;
    "news:publication"?: { "news:language"?: unknown };
  };
}

// Google News sitemaps: outlets without RSS (Reuters) still list their latest articles here.
const sitemapItems = (urls: NewsSitemapEntry[]): FeedItem[] =>
  urls.flatMap((entry) => {
    const url = text(entry.loc);
    if (!url?.startsWith("http")) {
      return [];
    }
    const news = entry["news:news"];
    const language = text(news?.["news:publication"]?.["news:language"]);
    return [
      {
        url,
        title: text(news?.["news:title"]),
        publishedAt: date(news?.["news:publication_date"] ?? entry.lastmod),
        ...(language ? { language } : {}),
      },
    ];
  });

/** Parses RSS 2.0, RSS 1.0 (RDF), Atom feeds and news sitemaps into article links. */
export const parseFeed = (xml: string): FeedItem[] => {
  const doc = parser.parse(xml);
  if (doc.urlset) {
    return sitemapItems(asArray(doc.urlset.url as NewsSitemapEntry[]));
  }
  const rssItems = asArray(doc.rss?.channel?.item ?? doc["rdf:RDF"]?.item);
  if (rssItems.length > 0) {
    return rssItems.flatMap((item) => {
      const url = text(item.link) ?? text(item.guid);
      if (!url?.startsWith("http")) {
        return [];
      }
      return [
        {
          url,
          title: text(item.title),
          publishedAt: date(item.pubDate ?? item["dc:date"]),
        },
      ];
    });
  }
  return asArray(doc.feed?.entry).flatMap((entry) => {
    const url = atomLink(entry.link);
    if (!url) {
      return [];
    }
    return [
      {
        url,
        title: text(entry.title),
        publishedAt: date(entry.published ?? entry.updated),
      },
    ];
  });
};

// A latest-news page read for its links, for a site without a feed (listingPages).
export interface ListingPage {
  // Article links' path, with the query when the site puts the article there (MEA's "?dtl/…").
  articlePath: RegExp;
  // Where the page lists its articles, when navigation links share their pattern.
  links?: string;
  // The page builds its list with scripts, so it is read through the browser.
  render?: boolean;
}

const SPACES = /\s+/gu;

/**
 * Article links on a latest-news page, for outlets without a feed (WAFA). The page gives no dates;
 * discovery every few minutes stands in for them.
 */
export const parseListing = (
  html: string,
  pageUrl: string,
  { articlePath, links = "a[href]" }: ListingPage
): FeedItem[] => {
  const { document } = parseHTML(html);
  // Links to the site's other editions can share the pattern (Taiwan's president in Chinese).
  const { hostname } = new URL(pageUrl);
  const items = new Map<string, FeedItem>();
  for (const anchor of document.querySelectorAll(links)) {
    const href = anchor.getAttribute("href") ?? "";
    const url = URL.canParse(href, pageUrl) ? new URL(href, pageUrl) : null;
    // A page links one article from a headline and an image; keep the headline.
    const title = anchor.textContent?.replaceAll(SPACES, " ").trim() || null;
    if (
      url?.hostname === hostname &&
      articlePath.test(`${url.pathname}${url.search}`) &&
      !items.get(url.href)?.title
    ) {
      items.set(url.href, { url: url.href, title, publishedAt: null });
    }
  }
  return [...items.values()];
};
