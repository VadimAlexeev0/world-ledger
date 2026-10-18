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

// textContent glues adjacent paragraphs ("Friday.President"); break after every block instead.
const blockText = (html: string): string => {
  const { document } = parseHTML(
    `<!doctype html><html><body>${html}</body></html>`
  );
  for (const element of document.querySelectorAll(BLOCK_ELEMENTS)) {
    element.after(document.createTextNode("\n"));
  }
  return document.body.textContent ?? "";
};

// Overlays carry long legal or consent text that can outweigh a short article in Readability's
// scoring (a KVKK notice won over Medyascope's columns). They are never the article.
const OVERLAY_SELECTOR =
  'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [data-elementor-type="popup"]';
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

// Layouts that set every paragraph in its own row between ads and promos, split over public and
// subscriber sections (Politico): Readability reads the rows as rival articles and keeps one. Such
// pages mark their paragraphs, which are then read directly.
const MARKED_PARAGRAPHS = '[data-testid="plain-text-block"]';
const MIN_MARKED_PARAGRAPHS = 3;

const markedText = (document: HtmlDocument): string | null => {
  const paragraphs = [...document.querySelectorAll(MARKED_PARAGRAPHS)];
  return paragraphs.length >= MIN_MARKED_PARAGRAPHS
    ? paragraphs.map((p) => p.textContent ?? "").join("\n")
    : null;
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
  const marked = markedText(document);
  const article = new Readability(document as never).parse();
  const text = normalizeText(
    marked ?? (article?.content ? blockText(article.content) : "")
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
