import { describe, expect, it } from "vitest";

import { canonicalizeUrl, isSkippedPage } from "../src/ingest/url";

describe("canonicalizeUrl", () => {
  it("strips tracking params and fragments, keeping the path as published", () => {
    expect(
      canonicalizeUrl(
        "https://WWW.Example.com/world/story/?utm_source=rss&b=2&a=1#comments"
      )
    ).toBe("https://www.example.com/world/story/?a=1&b=2");
  });

  it("keeps content-bearing query params", () => {
    expect(canonicalizeUrl("https://example.com/article?id=42")).toBe(
      "https://example.com/article?id=42"
    );
  });

  it("keeps a query that is a path of its own", () => {
    expect(
      canonicalizeUrl(
        "https://www.mea.gov.in/press-releases?dtl/41886/Ambassador_to_Yemen#top"
      )
    ).toBe(
      "https://www.mea.gov.in/press-releases?dtl/41886/Ambassador_to_Yemen"
    );
  });

  it("strips tracking params regardless of case", () => {
    expect(
      canonicalizeUrl(
        "https://news.example.com/p.html?UTM_Campaign=World&traffic_source=rss"
      )
    ).toBe("https://news.example.com/p.html");
  });
});

describe("isSkippedPage", () => {
  it("recognizes video and photo pages", () => {
    expect(
      isSkippedPage("https://www.france24.com/en/video/20261017-story")
    ).toBe(true);
    expect(
      isSkippedPage("https://www.tehrantimes.com/photo/531174/Rally")
    ).toBe(true);
    expect(
      isSkippedPage("https://www.bbc.co.uk/news/videos/cm2ke1v8e4geo")
    ).toBe(true);
    expect(isSkippedPage("https://www.bbc.co.uk/news/articles/c1")).toBe(false);
  });

  it("drops sections outside the ledger's scope in any feed language", () => {
    for (const url of [
      "https://www.theguardian.com/commentisfree/2026/oct/17/a-column",
      "https://www.thehindu.com/sport/cricket/a-match/article1.ece",
      "https://www.aljazeera.net/sport/2026/10/17/story",
      "https://elpais.com/opinion/2026-10-17/tribuna.html",
      "https://www.spiegel.de/kultur/kino/a-film-a-123",
      "https://www1.folha.uol.com.br/esporte/2026/10/jogo.shtml",
      "https://www.hurriyet.com.tr/kelebek/magazin/haber-433",
    ]) {
      expect(isSkippedPage(url)).toBe(true);
    }
    expect(
      isSkippedPage(
        "https://www.thehindu.com/sci-tech/science/a-study/article2.ece"
      )
    ).toBe(false);
    expect(
      isSkippedPage(
        "https://www.dawn.com/news/1950000/fashion-week-protest-arrests"
      )
    ).toBe(false);
  });
});
