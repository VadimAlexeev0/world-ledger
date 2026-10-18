import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

export interface ExtractedArticle {
  title: string | null;
  byline: string | null;
  language: string | null;
  publishedAt: Date | null;
  text: string;
}

// Below this many characters, extraction found navigation or a paywall stub, not an article body.
export const MIN_BODY_CHARS = 300;

const normalizeText = (raw: string): string =>
  raw
    .replaceAll(" ", " ")
    .replaceAll(/[ \t]+/gu, " ")
    .replaceAll(/\s*\n\s*/gu, "\n")
    .replaceAll(/\n{3,}/gu, "\n\n")
    .trim();

type HtmlDocument = ReturnType<typeof parseHTML>["document"];

const BLOCK_ELEMENTS =
  "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, figcaption, tr, div, section, article, br";

// Inline ad and layout scripts can sit among the paragraphs of a split body.
const NON_TEXT_ELEMENTS = "script, style, noscript, template";

// textContent glues adjacent paragraphs ("Friday.President"); break after every block instead.
const blockText = (html: string): string => {
  const { document } = parseHTML(
    `<!doctype html><html><body>${html}</body></html>`
  );
  for (const element of document.querySelectorAll(NON_TEXT_ELEMENTS)) {
    element.remove();
  }
  for (const element of document.querySelectorAll(BLOCK_ELEMENTS)) {
    element.after(document.createTextNode("\n"));
  }
  return document.body.textContent ?? "";
};

// Overlays carry long legal or consent text, and lists of other stories carry their titles and
// excerpts; either can outweigh a short article in Readability's scoring (a KVKK notice won over
// Medyascope's columns, four related cards over a Politico Europe report). Neither is the article.
const OVERLAY_SELECTOR =
  'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-elementor-type="popup"], .content-listing';
const OVERLAY_TOKEN = /^(?:popup|modal|cookie|consent|gdpr)/iu;
const STRUCTURAL = new Set(["HTML", "BODY", "MAIN", "ARTICLE"]);

const stripOverlays = (document: HtmlDocument) => {
  for (const element of document.querySelectorAll(OVERLAY_SELECTOR)) {
    element.remove();
  }
  for (const element of document.querySelectorAll("[class], [id]")) {
    const tokens = [
      ...(element.getAttribute("class") ?? "").split(/\s+/u),
      element.getAttribute("id") ?? "",
    ];
    if (
      !STRUCTURAL.has(element.tagName) &&
      tokens.some((token) => OVERLAY_TOKEN.test(token))
    ) {
      element.remove();
    }
  }
};

const metaContent = (document: HtmlDocument, selector: string): string | null =>
  document.querySelector(selector)?.getAttribute("content")?.trim() || null;

const parseDate = (raw: string | null): Date | null => {
  if (!raw) {
    return null;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

// Layouts that split the body into blocks between ads and promos (Politico sets each paragraph in
// its own row, Politico Europe breaks the text around in-story ads): Readability reads the blocks
// as rival articles and keeps one. Such pages mark the blocks, which are then read together.
const BODY_BLOCKS = ['[data-testid="plain-text-block"]', ".article__content"];
const MIN_BODY_BLOCKS = 2;

const splitBodyText = (document: HtmlDocument): string | null => {
  for (const selector of BODY_BLOCKS) {
    const blocks = [...document.querySelectorAll(selector)].filter(
      (block) => !block.parentElement?.closest(selector)
    );
    if (blocks.length >= MIN_BODY_BLOCKS) {
      return blocks.map((block) => blockText(block.innerHTML)).join("\n");
    }
  }
  return null;
};

/** Extracts the readable article body from a page's HTML. Returns null when no body is found. */
export const extractArticle = (html: string): ExtractedArticle | null => {
  const { document } = parseHTML(html);
  const language =
    document.documentElement?.getAttribute("lang")?.split("-")[0] ?? null;
  const publishedAt = parseDate(
    metaContent(document, 'meta[property="article:published_time"]') ??
      metaContent(document, 'meta[name="date"]')
  );
  stripOverlays(document);
  const split = splitBodyText(document);
  const article = new Readability(document as never).parse();
  const text = normalizeText(
    split ?? (article?.content ? blockText(article.content) : "")
  );
  if (text.length < MIN_BODY_CHARS) {
    return null;
  }
  return {
    title: article?.title?.trim() || null,
    // The credit line alone: some bylines run on into a timestamp ("By AFP\n\tToday, 5:20 pm").
    byline: article?.byline?.trim().split("\n")[0]?.trim() || null,
    language: article?.lang?.split("-")[0] ?? language,
    publishedAt,
    text,
  };
};
