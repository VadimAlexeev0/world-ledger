import { describe, expect, it } from "vitest";

import { unwrapRenderedFeed } from "../src/ingest/discover";
import { parseFeed, parseListing } from "../src/ingest/feed";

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

  it("reads Google News sitemaps", () => {
    const xml = `<?xml version="1.0"?><urlset xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"><url><loc>https://www.reuters.com/world/a-2026-10-18/</loc><lastmod>2026-10-18T11:38:30Z</lastmod><news:news><news:publication><news:name>Reuters</news:name><news:language>fr</news:language></news:publication><news:publication_date>2026-10-18T09:49:32Z</news:publication_date><news:title>France counts cost</news:title></news:news></url></urlset>`;
    expect(parseFeed(xml)).toEqual([
      {
        url: "https://www.reuters.com/world/a-2026-10-18/",
        title: "France counts cost",
        publishedAt: new Date("2026-10-18T09:49:32Z"),
        language: "fr",
      },
    ]);
  });

  it("skips items without an http link", () => {
    expect(
      parseFeed(`<rss><channel><item><title>E</title></item></channel></rss>`)
    ).toEqual([]);
  });
});

describe("parseListing", () => {
  it("reads article links from a latest-news page, with their headlines", () => {
    const html = `<html><body><nav><a href="/Home/AboutUs">About</a></nav>
      <a href="/Pages/Details/176018"><img src="/a.jpg"></a>
      <a href="/Pages/Details/176018">EU condemns colonists&#x27; attacks</a>
      <a href="https://english.wafa.ps/Pages/Details/176019">Vice President commends Egypt</a>
      <a href="/Pages/Details/176019/print">Print</a></body></html>`;
    expect(
      parseListing(html, "https://english.wafa.ps/Pages/LastNews", {
        articlePath: /^\/Pages\/Details\/\d+$/u,
      })
    ).toEqual([
      {
        url: "https://english.wafa.ps/Pages/Details/176018",
        title: "EU condemns colonists' attacks",
        publishedAt: null,
      },
      {
        url: "https://english.wafa.ps/Pages/Details/176019",
        title: "Vice President commends Egypt",
        publishedAt: null,
      },
    ]);
  });

  it("matches query-string articles on the page's own host, within the scope given", () => {
    const html = `<html><body><nav><h3><a href="/eeas/contact_en">Contact</a></h3></nav>
      <h3 class="card-title"><a href="/eeas/statement-spokesperson-west-bank_en">
        Statement by the
        Spokesperson</a></h3>
      <h3 class="card-title"><a href="https://zh.example.eu/eeas/statement-zh_en">Chinese edition</a></h3>
      <a href="/press-releases?dtl/41886/Ambassador_to_Yemen">Ambassador to Yemen</a></body></html>`;
    expect(
      parseListing(html, "https://www.example.eu/eeas/press-material_en", {
        articlePath: /^\/eeas\/[a-z-]+_en$/u,
        links: "h3.card-title a",
      })
    ).toEqual([
      {
        url: "https://www.example.eu/eeas/statement-spokesperson-west-bank_en",
        title: "Statement by the Spokesperson",
        publishedAt: null,
      },
    ]);
    expect(
      parseListing(html, "https://www.example.eu/FetchListing?page=1", {
        articlePath: /^\/press-releases\?dtl\/\d+\//u,
      }).map((item) => item.url)
    ).toEqual([
      "https://www.example.eu/press-releases?dtl/41886/Ambassador_to_Yemen",
    ]);
  });
});

describe("a feed the browser fetched", () => {
  it("unwraps the XML Chrome prints as escaped text, and leaves other pages alone", () => {
    const shown = `<html><head></head><body><pre style="word-wrap: break-word;">&lt;?xml version="1.0"?&gt;
&lt;rss version="2.0"&gt;&lt;channel&gt;&lt;item&gt;&lt;title&gt;Talks &amp;amp; truce&lt;/title&gt;&lt;link&gt;https://www.dawn.com/news/1&lt;/link&gt;&lt;/item&gt;&lt;/channel&gt;&lt;/rss&gt;</pre></body></html>`;
    const feed = unwrapRenderedFeed(shown);
    expect(feed.startsWith('<?xml version="1.0"?>')).toBe(true);
    expect(parseFeed(feed).map((i) => i.url)).toEqual([
      "https://www.dawn.com/news/1",
    ]);
    expect(unwrapRenderedFeed("<html><pre>code</pre></html>")).toBe(
      "<html><pre>code</pre></html>"
    );
  });
});
