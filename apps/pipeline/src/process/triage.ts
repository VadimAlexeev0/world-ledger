import { TRIAGE_REASON_PREFIX } from "@world-ledger/db/reasons";
import { document } from "@world-ledger/db/schema/ingest";
import { triageSchema } from "@world-ledger/ledger/stages";
import type { Triage } from "@world-ledger/ledger/stages";
import type { LlmRequest } from "@world-ledger/llm/client";
import {
  TRIAGE_PROMPT_VERSION,
  TRIAGE_SYSTEM,
  buildTriagePrompt,
} from "@world-ledger/llm/prompts/triage";
import { eq } from "drizzle-orm";

import type { Services } from "../services";
import type { LoadedDocument } from "./document";

// promptTag marks trial calls in llm_call; trials judge without writing.
export const triageRequest = (
  doc: LoadedDocument,
  text: string,
  promptTag?: string
): LlmRequest<typeof triageSchema> => ({
  stage: "triage",
  promptVersion: promptTag
    ? `${TRIAGE_PROMPT_VERSION}+${promptTag}`
    : TRIAGE_PROMPT_VERSION,
  system: TRIAGE_SYSTEM,
  prompt: buildTriagePrompt({
    sourceName: doc.sourceName,
    title: doc.title,
    text,
  }),
  schema: triageSchema,
  refId: doc.id,
});

export const judgeTriage = (
  services: Services,
  doc: LoadedDocument,
  text: string,
  promptTag?: string
): Promise<Triage> => services.llm.run(triageRequest(doc, text, promptTag));

// Local or routine happenings are not worth full extraction (budget decision, 2026-10-18).
export const isAdmitted = (triage: Triage): boolean =>
  triage.newsworthy && triage.impact !== "low";

const skipReason = (triage: Triage): string =>
  triage.newsworthy
    ? `${TRIAGE_REASON_PREFIX} low impact: ${triage.reason}`
    : `${TRIAGE_REASON_PREFIX} ${triage.reason}`;

/** Keeps the verdict; a document triage does not admit ends skipped. */
export const recordTriage = async (
  { db }: Services,
  documentId: string,
  triage: Triage
) => {
  await db
    .update(document)
    .set(
      isAdmitted(triage)
        ? { triage }
        : { triage, status: "skipped", failureReason: skipReason(triage) }
    )
    .where(eq(document.id, documentId));
};

export const triageDocument = async (
  services: Services,
  doc: LoadedDocument,
  text: string
): Promise<Triage> => {
  const triage = await judgeTriage(services, doc, text);
  await recordTriage(services, doc.id, triage);
  return triage;
};
