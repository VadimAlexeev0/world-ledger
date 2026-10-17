import { describe, expect, it } from "vitest";

import { parseFeed } from "../src/ingest/feed";

describe("parseFeed", () => {
  it("reads RSS 2.0 items", () => {
    const xml = `<rss><channel>
      <item><title>A</title><link>https://a.example/1</link><pubDate>Fri, 17 Oct 2026 10:00:00 GMT</pubDate></item>
      <item><title><![CDATA[B]]></title><guid isPermaLink="true">https://a.example/2</guid></item>
    </channel></rss>`;
    expect(parseFeed(xml)).toEqual([
      {
        url: "https://a.example/1",
        title: "A",
        publishedAt: new Date("2026-10-17T10:00:00Z"),
      },
      { url: "https://a.example/2", title: "B", publishedAt: null },
    ]);
  });

  it("reads RSS 1.0 (RDF) items with dc:date", () => {
    const xml = `<rdf:RDF><item><title>C</title><link>https://b.example/c</link><dc:date>2026-10-17T09:00:00Z</dc:date></item></rdf:RDF>`;
    expect(parseFeed(xml)[0]).toEqual({
      url: "https://b.example/c",
      title: "C",
      publishedAt: new Date("2026-10-17T09:00:00Z"),
    });
  });

  it("reads Atom entries using the alternate link", () => {
    const xml = `<feed><entry><title>D</title><link rel="self" href="https://c.example/self"/><link rel="alternate" href="https://c.example/d"/><published>2026-10-17T08:00:00Z</published></entry></feed>`;
    expect(parseFeed(xml)).toEqual([
      {
        url: "https://c.example/d",
        title: "D",
        publishedAt: new Date("2026-10-17T08:00:00Z"),
      },
    ]);
  });

  it("skips items without an http link", () => {
    expect(
      parseFeed(`<rss><channel><item><title>E</title></item></channel></rss>`)
    ).toEqual([]);
  });
});
