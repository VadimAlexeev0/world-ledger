import { document } from "@world-ledger/db/schema/ingest";
import { triageSchema } from "@world-ledger/ledger/stages";
import type { Triage } from "@world-ledger/ledger/stages";
import {
  TRIAGE_PROMPT_VERSION,
  TRIAGE_SYSTEM,
  buildTriagePrompt,
} from "@world-ledger/llm/prompts/triage";
import { eq } from "drizzle-orm";

import type { Services } from "../services";
import type { LoadedDocument } from "./document";

// promptTag marks trial calls in llm_call; trials judge without writing.
export const judgeTriage = (
  services: Services,
  doc: LoadedDocument,
  text: string,
  promptTag?: string
): Promise<Triage> =>
  services.llm.run({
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

export const triageDocument = async (
  services: Services,
  doc: LoadedDocument,
  text: string
): Promise<Triage> => {
  const triage = await judgeTriage(services, doc, text);
  await services.db
    .update(document)
    .set(
      triage.newsworthy
        ? { triage }
        : {
            triage,
            status: "skipped",
            failureReason: `triage: ${triage.reason}`,
          }
    )
    .where(eq(document.id, doc.id));
  return triage;
};
