import { describe, expect, it } from "vitest";

import { MIN_BODY_CHARS, extractArticle } from "../src/ingest/extract";

const paragraph =
  "Officials said the talks would resume next week after a pause. ".repeat(10);

// One paragraph in its own row, as Politico sets them.
const row = (text: string) =>
  `<div class="article-row"><div class="w-full"><p data-testid="plain-text-block">${text}</p></div></div>`;

describe("extractArticle", () => {
  it("extracts the article body and metadata", () => {
    const html = `<html lang="en-GB"><head><title>Talks resume</title>
      <meta property="article:published_time" content="2026-10-17T07:00:00Z"></head>
      <body><nav>Home World Sport</nav><article><h1>Talks resume</h1><p>${paragraph}</p><p>${paragraph}</p></article></body></html>`;
    const article = extractArticle(html);
    expect(article?.text).toContain("Officials said the talks");
    expect(article?.text).not.toContain("Home World Sport");
    expect(article?.language).toBe("en");
    expect(article?.publishedAt).toEqual(new Date("2026-10-17T07:00:00Z"));
  });

  it("keeps paragraphs apart when the markup has no whitespace between them", () => {
    const html = `<html><body><article><p>${paragraph}said on Friday.</p><p>President Xi spoke. ${paragraph}</p></article></body></html>`;
    const article = extractArticle(html);
    expect(article?.text).toContain("said on Friday.\nPresident Xi spoke.");
  });

  it("ignores a pop-up whose legal text outweighs the article", () => {
    const notice =
      "Personal data is processed under the data protection law. ".repeat(40);
    const html = `<html><body><article><p>${paragraph}</p></article>
      <div data-elementor-type="popup"><section class="popup-approval"><p>${notice}</p></section></div>
      <div class="cookie-banner"><p>${notice}</p></div></body></html>`;
    const article = extractArticle(html);
    expect(article?.text).toContain("Officials said the talks");
    expect(article?.text).not.toContain("data protection law");
  });

  it("reads a body split into marked blocks between promos", () => {
    const html = `<html><body><div class="public-article-content">${row(`Lead paragraph. ${paragraph}`)}<aside>Related: other story</aside>${row(`${paragraph}<script>googletag.cmd.push(() => {});</script>`)}</div>
      <div class="private-article-content">${row(`Closing paragraph. ${paragraph}`)}</div></body></html>`;
    const text = extractArticle(html)?.text ?? "";
    expect(text).toContain("Lead paragraph.");
    expect(text).toContain("Closing paragraph.");
    expect(text).not.toContain("Related: other story");
    expect(text).not.toContain("googletag");
  });

  it("keeps a byline's credit line without the timestamp it runs into", () => {
    const html = `<html><body><article><div class="byline">By AFP\t\t\n\t\t\tToday, 5:20 pm</div><p>${paragraph}</p></article></body></html>`;
    expect(extractArticle(html)?.byline).toBe("By AFP");
  });

  it("drops captions, related links and furniture lines but keeps quoted posts", () => {
    const linkedProse =
      "The climate activist joined the students in Paris on Sunday and said the young were being left out of every debate that will decide what their future looks like.";
    const html = `<html><body><article><p>${paragraph}</p>
      <figure><img src="a.jpg"><figcaption>Police at the scene. Photo: Staff</figcaption></figure>
      <p><a href="/other">Read more: Another story entirely</a></p>
      <ul><li><a href="/x">Related headline one</a></li></ul>
      <p>Story continues below this ad</p>
      <p>Protesters outside the ministry on Sunday. (Jane Doe/Reuters)</p>
      <p><a href="https://x.com/post">${linkedProse}</a></p>
      <figure class="wp-block-embed"><blockquote class="twitter-tweet"><p><a href="https://x.com/pm">We will not let violence win</a></p></blockquote></figure>
      <p>Rel​iance said on Mon⁠day it had no rival bid<a href="/r"><span>, opens new tab</span></a>.</p>
      <p>${paragraph}</p></article></body></html>`;
    const text = extractArticle(html)?.text ?? "";
    expect(text).toContain("Officials said the talks");
    expect(text).not.toContain("Police at the scene");
    expect(text).not.toContain("Another story");
    expect(text).not.toContain("Related headline");
    expect(text).not.toContain("Story continues");
    expect(text).not.toContain("Jane Doe/Reuters");
    expect(text).toContain(linkedProse);
    expect(text).toContain("We will not let violence win");
    expect(text).toContain("Reliance said on Monday it had no rival bid.");
  });

  it("applies a site's own furniture rules", () => {
    const html = `<html><body><article><p>${paragraph}</p>
      <div class="support-box"><p>Support our journalism today and every day.</p></div>
      <p>Published in Dawn, October 18th, 2026</p></article></body></html>`;
    const text =
      extractArticle(html, {
        strip: ".support-box",
        dropLines: /^Published in Dawn, /u,
      })?.text ?? "";
    expect(text).toContain("Officials said the talks");
    expect(text).not.toContain("Support our journalism");
    expect(text).not.toContain("Published in Dawn");
  });

  it("keeps a lead set apart from the body", () => {
    const html = `<html><body><h3 class="lead">TEHRAN – Settlers attacked diplomats, the minister said.</h3>
      <div class="story"><p>${paragraph}</p><p>${paragraph}</p></div></body></html>`;
    const text = extractArticle(html, { lead: "h3.lead" })?.text ?? "";
    expect(text.startsWith("TEHRAN – Settlers attacked diplomats")).toBe(true);
    expect(text).toContain("Officials said the talks");
  });

  it("returns null when no substantive body exists", () => {
    const html = `<html><body><p>Subscribe to read this article.</p></body></html>`;
    expect("Subscribe to read this article.".length).toBeLessThan(
      MIN_BODY_CHARS
    );
    expect(extractArticle(html)).toBeNull();
  });
});
