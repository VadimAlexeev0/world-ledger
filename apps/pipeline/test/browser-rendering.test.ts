import { afterEach, describe, expect, it, vi } from "vitest";

import { BROWSER_RENDERING_OFF, fetchArticle } from "../src/ingest/capture";
import { FetchFailureError } from "../src/ingest/fetch-page";
import { isActive, needsBrowser, sources } from "../src/ingest/sources";

const sourceOf = (id: string) => {
  const definition = sources.find((s) => s.id === id);
  if (!definition) {
    throw new Error(`No source ${id} in the registry`);
  }
  return definition;
};

const ARTICLE = `<html lang="en"><head><title>Parliament votes</title></head><body><article><h1>Parliament votes</h1>${"<p>The chamber passed the measure after a long debate on Tuesday evening.</p>".repeat(8)}</article></body></html>`;

const failure = async (attempt: Promise<unknown>): Promise<unknown> => {
  try {
    await attempt;
  } catch (error) {
    return error;
  }
  throw new Error("The fetch did not fail");
};

const blocs = (rendering: boolean) =>
  new Set(sources.filter((s) => isActive(s, rendering)).map((s) => s.bloc));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("needsBrowser", () => {
  it("names a source whose articles only a browser can read", () => {
    expect(needsBrowser(sourceOf("reuters"))).toBe(true);
  });

  it("names a source whose listing only a browser can read", () => {
    expect(sourceOf("nato").fetchMode).toBeUndefined();
    expect(needsBrowser(sourceOf("nato"))).toBe(true);
  });

  it("leaves a source read by plain fetch", () => {
    expect(needsBrowser(sourceOf("bbc"))).toBe(false);
  });
});

describe("isActive", () => {
  it("reads a browser source only while browser rendering is on", () => {
    expect(isActive(sourceOf("reuters"), false)).toBe(false);
    expect(isActive(sourceOf("reuters"), true)).toBe(true);
  });

  it("reads a plain source either way", () => {
    expect(isActive(sourceOf("bbc"), false)).toBe(true);
    expect(isActive(sourceOf("bbc"), true)).toBe(true);
  });

  it("keeps a source the registry switched off, off", () => {
    expect(isActive(sourceOf("foxnews"), true)).toBe(false);
  });

  it("leaves sources in every bloc but Pakistan with rendering off", () => {
    const lost = [...blocs(true)].filter((bloc) => !blocs(false).has(bloc));
    expect(lost).toEqual(["pakistan"]);
  });
});

describe("fetchArticle with browser rendering off", () => {
  it("does not read a page only a browser can read", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const error = await failure(
      fetchArticle("https://example.com/story", "browser", null)
    );
    expect(error).toBeInstanceOf(FetchFailureError);
    expect(error).toMatchObject({
      reason: BROWSER_RENDERING_OFF,
      retryable: false,
    });
    expect(fetched).not.toHaveBeenCalled();
  });

  it("lets a direct fetch's failure stand", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("busy", { status: 503 })))
    );
    const error = await failure(
      fetchArticle("https://www.example.com/story", "direct", null)
    );
    expect(error).toMatchObject({ reason: "http_503", retryable: true });
  });

  it("gives up on a page with no article in it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("<html><body></body></html>", {
            headers: { "content-type": "text/html" },
          })
        )
      )
    );
    const error = await failure(
      fetchArticle("https://www.example.com/story", "direct", null)
    );
    expect(error).toMatchObject({ reason: "no_body", retryable: false });
  });

  it("still reads a page a plain fetch can read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(ARTICLE, { headers: { "content-type": "text/html" } })
        )
      )
    );
    const article = await fetchArticle(
      "https://www.example.com/story",
      "direct",
      null
    );
    expect(article.text).toContain("The chamber passed the measure");
  });
});

describe("fetchArticle with browser rendering on", () => {
  it("falls back to the browser when a direct fetch is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("no", { status: 403 })))
    );
    const renderPage = vi.fn(() => Promise.resolve(ARTICLE));
    const article = await fetchArticle(
      "https://www.example.com/story",
      "direct",
      renderPage
    );
    expect(renderPage).toHaveBeenCalledWith("https://www.example.com/story");
    expect(article.text).toContain("The chamber passed the measure");
  });
});
