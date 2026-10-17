import { describe, expect, it } from "vitest";

import { canonicalizeUrl, isMediaPage } from "../src/ingest/url";

describe("canonicalizeUrl", () => {
  it("strips tracking params, fragments and trailing slashes", () => {
    expect(
      canonicalizeUrl(
        "https://WWW.Example.com/world/story/?utm_source=rss&b=2&a=1#comments"
      )
    ).toBe("https://www.example.com/world/story?a=1&b=2");
  });

  it("keeps content-bearing query params", () => {
    expect(canonicalizeUrl("https://example.com/article?id=42")).toBe(
      "https://example.com/article?id=42"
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

describe("isMediaPage", () => {
  it("recognizes video and photo pages", () => {
    expect(
      isMediaPage("https://www.france24.com/en/video/20261017-story")
    ).toBe(true);
    expect(isMediaPage("https://www.tehrantimes.com/photo/531174/Rally")).toBe(
      true
    );
    expect(isMediaPage("https://www.bbc.co.uk/news/videos/cm2ke1v8e4geo")).toBe(
      true
    );
    expect(isMediaPage("https://www.bbc.co.uk/news/articles/c1")).toBe(false);
  });
});
