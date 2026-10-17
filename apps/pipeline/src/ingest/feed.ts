import { XMLParser } from "fast-xml-parser";

export interface FeedItem {
  url: string;
  title: string | null;
  publishedAt: Date | null;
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

/** Parses RSS 2.0, RSS 1.0 (RDF) and Atom feeds into article links. */
export const parseFeed = (xml: string): FeedItem[] => {
  const doc = parser.parse(xml);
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
