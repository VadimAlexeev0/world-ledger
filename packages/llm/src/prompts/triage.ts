import { families } from "@world-ledger/ledger/taxonomy";

import { escapeData } from "./escape";

export const TRIAGE_PROMPT_VERSION = "triage-1";

export const TRIAGE_SYSTEM = `You triage news documents for World Ledger, an autonomous record of what is happening in the world. Your decision controls whether a document gets full extraction, which is expensive, so skip documents that cannot add to a record of world events.

A document is newsworthy when it reports something that happened, was said, or was decided that bears on states, power, conflict, politics, economies, technology, energy, health, disasters or society at large. Official statements, accusations, denials and analysis that reports new facts are newsworthy.

A document is not newsworthy when it is sport results, entertainment, celebrity, lifestyle, recipes, horoscopes, product reviews, shopping, a live blog index without content, a page of headlines, a paywall stub, an error page, or opinion that reports no new facts.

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
