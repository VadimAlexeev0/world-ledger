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

// What one site wraps around its articles beyond what every site does (sourceTrims).
export interface PageFurniture {
  // Elements to remove before reading the page.
  strip?: string;
  // Whole lines of the extracted text to drop.
  dropLines?: RegExp;
  // The lead paragraph, when the site sets it apart from the body (Tasnim's opening sentence,
  // which names who said what, sits above the story).
  lead?: string;
}

// Invisible characters scattered through the text (Reuters puts zero-width spaces inside words):
// they cost tokens and break matching.
const INVISIBLE = /[­​-‏⁠﻿]/gu;

// Screen-reader text Reuters adds to every link.
const LINK_NOTE = /, opens new tab/gu;

const normalizeText = (raw: string): string =>
  raw
    .replaceAll(INVISIBLE, "")
    .replaceAll(LINK_NOTE, "")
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

// Images with their captions and credits, and short blocks that are nearly all link: related
// headlines, "Read more" teasers, app and newsletter buttons. None of it is the article's text.
// Quoted posts stay: an embedded tweet is often the statement a report rests on.
const MEDIA_ELEMENTS = "figure, figcaption, picture";
const LINK_BLOCKS = "p, li, h2, h3, h4, h5, h6";
const MAX_LINK_BLOCK_CHARS = 250;
const MIN_LINK_SHARE = 0.7;
// A linked paragraph this long that ends a sentence is prose (Medyascope links whole sentences to
// their sources); teasers and headlines are shorter or are not paragraphs.
const MAX_TEASER_CHARS = 150;
const SENTENCE_END = /[.!?…»"”]$/u;

const isProse = (element: Element, text: string): boolean =>
  element.tagName === "P" &&
  text.length > MAX_TEASER_CHARS &&
  SENTENCE_END.test(text);

const stripFurniture = (document: HtmlDocument, strip?: string) => {
  if (strip) {
    for (const element of document.querySelectorAll(strip)) {
      element.remove();
    }
  }
  for (const element of document.querySelectorAll(MEDIA_ELEMENTS)) {
    // Embeds come wrapped in a figure too; the post stays, its caption goes.
    if (!element.querySelector("blockquote")) {
      element.remove();
    }
  }
  for (const element of document.querySelectorAll(LINK_BLOCKS)) {
    const text = element.textContent?.trim() ?? "";
    const quoted = element.closest("blockquote") !== null;
    if (
      !quoted &&
      text.length > 0 &&
      text.length <= MAX_LINK_BLOCK_CHARS &&
      !isProse(element, text)
    ) {
      const linked = [...element.querySelectorAll("a")].reduce(
        (sum, link) => sum + (link.textContent?.trim().length ?? 0),
        0
      );
      if (linked / text.length >= MIN_LINK_SHARE) {
        element.remove();
      }
    }
  }
};

// Furniture lines many sites print as plain text inside the body.
const FURNITURE_LINES = [
  /^(?:advertisement|story continues below this ad|recommended stories|(?:list of \d+ items)?end of list|continue reading|embed from getty images|listen to this article|powered by speechify|audio by vocalize|share this article|share|leave a comment|(?:read|see) also|also read|read more|related topics|on the same subject|more about|skip to main content)$/iu,
  /^(?:image|figure) (?:source|caption), /u,
  /^video duration \d/iu,
  /^(?:add .{2,40} as (?:a )?preferred source|prefer .{2,40} on google)$/iu,
];

// Captions set outside a figure end on the picture's credit: "… Photo: Ankit Raj/The Wire",
// "… (Xinhua/Liang Xu)".
const CAPTION_LINES = [
  /(?:^|[.\s])Photo(?:graph)?s?(?::| by) [^.]{2,60}$/u,
  /\(\p{L}[^()]*\/[^()]*\p{L}\)$/u,
];
const MAX_CAPTION_CHARS = 300;

const isFurnitureLine = (line: string, dropLines?: RegExp): boolean =>
  FURNITURE_LINES.some((pattern) => pattern.test(line)) ||
  (line.length <= MAX_CAPTION_CHARS &&
    CAPTION_LINES.some((pattern) => pattern.test(line))) ||
  dropLines?.test(line) === true;

const dropFurnitureLines = (text: string, dropLines?: RegExp): string =>
  text
    .split("\n")
    .filter((line) => !isFurnitureLine(line.trim(), dropLines))
    .join("\n");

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

const SPACING = /\s+/gu;

// A lead is one paragraph, however the page's source wraps it.
const leadText = (document: HtmlDocument, selector?: string): string =>
  selector
    ? normalizeText(
        (document.querySelector(selector)?.textContent ?? "").replaceAll(
          SPACING,
          " "
        )
      )
    : "";

// Lines are matched once spacing is normalised, then the gaps they leave are closed.
const cleanText = (raw: string, dropLines?: RegExp): string =>
  normalizeText(dropFurnitureLines(normalizeText(raw), dropLines));

const withLead = (lead: string, body: string): string =>
  lead && !body.includes(lead) ? `${lead}\n${body}` : body;

/** Extracts the readable article body from a page's HTML. Returns null when no body is found. */
export const extractArticle = (
  html: string,
  furniture: PageFurniture = {}
): ExtractedArticle | null => {
  const { document } = parseHTML(html);
  const language =
    document.documentElement?.getAttribute("lang")?.split("-")[0] ?? null;
  const publishedAt = parseDate(
    metaContent(document, 'meta[property="article:published_time"]') ??
      metaContent(document, 'meta[name="date"]')
  );
  stripOverlays(document);
  stripFurniture(document, furniture.strip);
  const lead = leadText(document, furniture.lead);
  const split = splitBodyText(document);
  const article = new Readability(document as never).parse();
  const raw = split ?? (article?.content ? blockText(article.content) : "");
  const text = withLead(lead, cleanText(raw, furniture.dropLines));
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
