import { extraction } from "@world-ledger/db/schema/ledger";
import {
  extractionSchema,
  verifyExtraction,
} from "@world-ledger/ledger/extraction";
import type {
  VerificationReport,
  VerifiedExtraction,
} from "@world-ledger/ledger/extraction";
import { createSpanVerifier } from "@world-ledger/ledger/spans";
import type { LlmRequest } from "@world-ledger/llm/client";
import { stageConfig } from "@world-ledger/llm/config";
import type { Effort } from "@world-ledger/llm/config";
import {
  EXTRACT_PROMPT_VERSION,
  EXTRACT_SYSTEM,
  buildExtractPrompt,
} from "@world-ledger/llm/prompts/extract";
import { eq } from "drizzle-orm";

import type { Services } from "../services";
import type { LoadedDocument } from "./document";
import { findKnownEntities } from "./known-entities";

export interface ExtractionOptions {
  stage?: "extract" | "label";
  // Trial runs only: a variant's effort and cost-record tag.
  effort?: Effort;
  promptTag?: string;
}

// The ledger's known entities go into the prompt, so names resolve at write time.
export const extractionRequest = async (
  services: Services,
  doc: LoadedDocument,
  text: string,
  { stage = "extract", effort, promptTag }: ExtractionOptions = {}
): Promise<LlmRequest<typeof extractionSchema>> => ({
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
    knownEntities: await findKnownEntities(
      services,
      `${doc.title ?? ""}\n${text}`
    ),
  }),
  schema: extractionSchema,
  refId: doc.id,
});

export const runExtraction = async (
  services: Services,
  doc: LoadedDocument,
  text: string,
  options: ExtractionOptions = {}
): Promise<VerificationReport> => {
  const raw = await services.llm.run(
    await extractionRequest(services, doc, text, options)
  );
  return verifyExtraction(raw, createSpanVerifier(text));
};

export const storeExtraction = async (
  { db }: Services,
  documentId: string,
  report: VerificationReport
) => {
  const row = {
    promptVersion: EXTRACT_PROMPT_VERSION,
    model: stageConfig.extract.model,
    output: report.extraction,
    spansTotal: report.spansTotal,
    spansDropped: report.spansDropped,
  };
  await db
    .insert(extraction)
    .values({ documentId, ...row })
    .onConflictDoUpdate({ target: extraction.documentId, set: row });
};

export const extractDocument = async (
  services: Services,
  doc: LoadedDocument,
  text: string
): Promise<VerificationReport> => {
  const report = await runExtraction(services, doc, text);
  await storeExtraction(services, doc.id, report);
  return report;
};

/** The extraction a backlog batch stored for the document. */
export const loadExtraction = async (
  { db }: Services,
  documentId: string
): Promise<VerifiedExtraction | null> => {
  const [row] = await db
    .select({ output: extraction.output })
    .from(extraction)
    .where(eq(extraction.documentId, documentId))
    .limit(1);
  // The column holds what storeExtraction wrote.
  return (row?.output as VerifiedExtraction | undefined) ?? null;
};
