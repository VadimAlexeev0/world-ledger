import { families } from "@world-ledger/ledger/taxonomy";

import { escapeData } from "./escape";

export const TRIAGE_PROMPT_VERSION = "triage-3";

export const TRIAGE_SYSTEM = `You triage news documents for World Ledger, an autonomous record of what is happening in the world. Your decision controls whether a document gets full extraction, which is expensive, so skip documents that cannot add to a record of world events.

A document is newsworthy when it reports something that happened, was said or was decided in one of these areas:
- geopolitics, conflict, security and diplomacy;
- domestic politics: elections, governments, legislation, courts and protests;
- economy and trade with public impact: sanctions, tariffs, energy, central banks, major corporate moves;
- science, technology and health: research findings, AI, space, epidemics, public-health decisions;
- disasters, climate and the environment.
Official statements, accusations and denials count, and so does analysis or an explainer that reports new facts. A claim counts whoever makes it and whether or not anyone has confirmed it: a party's own figures, its media's account or its commentators' tallies are what the record exists to weigh against other accounts, so never skip a document for being unverified or one-sided.

A document is not newsworthy when it is opinion: a column, editorial, op-ed, letter or commentary, even on an in-scope subject. Nor is it newsworthy when it is sport, entertainment, celebrity, culture or arts, lifestyle, travel, food, fashion, horoscopes, product reviews, shopping, routine market reports or company earnings, routine local crime or accidents of no national significance, a live blog index without content, a page of headlines, a paywall stub or an error page.

Choose the family that best fits the main occurrence: ${families.join(", ")}.

Impact is your estimate of how much the reported occurrence matters to the balance of power or to large populations: low (local or routine), medium (national significance), high (international significance), critical (war, mass casualties, change of leadership in a major state, nuclear or WMD use, a major market shock).`;

export interface TriageInput {
  sourceName: string;
  title: string | null;
  text: string;
}

const TRIAGE_EXCERPT_CHARS = 2500;

export const buildTriagePrompt = (input: TriageInput): string => `<document>
<source>${escapeData(input.sourceName)}</source>
<title>${escapeData(input.title ?? "")}</title>
<excerpt>
${escapeData(input.text.slice(0, TRIAGE_EXCERPT_CHARS))}
</excerpt>
</document>

Triage this document. Give a one-sentence reason.`;
