import { extraction } from "@world-ledger/db/schema/ledger";
import {
  extractionSchema,
  verifyExtraction,
} from "@world-ledger/ledger/extraction";
import type { VerificationReport } from "@world-ledger/ledger/extraction";
import { createSpanVerifier } from "@world-ledger/ledger/spans";
import { stageConfig } from "@world-ledger/llm/config";
import type { Effort } from "@world-ledger/llm/config";
import {
  EXTRACT_PROMPT_VERSION,
  EXTRACT_SYSTEM,
  buildExtractPrompt,
} from "@world-ledger/llm/prompts/extract";

import type { Services } from "../services";
import type { LoadedDocument } from "./document";
import { findKnownEntities } from "./known-entities";

export interface ExtractionOptions {
  stage?: "extract" | "label";
  // Trial runs only: a variant's effort and cost-record tag.
  effort?: Effort;
  promptTag?: string;
}

export const runExtraction = async (
  services: Services,
  doc: LoadedDocument,
  text: string,
  { stage = "extract", effort, promptTag }: ExtractionOptions = {}
): Promise<VerificationReport> => {
  const knownEntities = await findKnownEntities(
    services,
    `${doc.title ?? ""}\n${text}`
  );
  const raw = await services.llm.run({
    stage,
    promptVersion: promptTag
      ? `${EXTRACT_PROMPT_VERSION}+${promptTag}`
      : EXTRACT_PROMPT_VERSION,
    system: EXTRACT_SYSTEM,
    effort,
    prompt: buildExtractPrompt({
      sourceName: doc.sourceName,
      sourceCountry: doc.sourceCountry,
      url: doc.url,
      title: doc.title,
      publishedAt: doc.publishedAt,
      text,
      knownEntities,
    }),
    schema: extractionSchema,
    refId: doc.id,
  });
  return verifyExtraction(raw, createSpanVerifier(text));
};

export const extractDocument = async (
  services: Services,
  doc: LoadedDocument,
  text: string
): Promise<VerificationReport> => {
  const report = await runExtraction(services, doc, text);
  const row = {
    promptVersion: EXTRACT_PROMPT_VERSION,
    model: stageConfig.extract.model,
    output: report.extraction,
    spansTotal: report.spansTotal,
    spansDropped: report.spansDropped,
  };
  await services.db
    .insert(extraction)
    .values({ documentId: doc.id, ...row })
    .onConflictDoUpdate({ target: extraction.documentId, set: row });
  return report;
};
