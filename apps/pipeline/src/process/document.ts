import { document, source } from "@world-ledger/db/schema/ingest";
import type { DocumentTriage } from "@world-ledger/db/schema/ingest";
import { eq } from "drizzle-orm";

import { addMarker } from "../markers";
import type { Services } from "../services";

export interface LoadedDocument {
  id: string;
  url: string;
  title: string | null;
  language: string | null;
  publishedAt: Date | null;
  status: string;
  bodyKey: string | null;
  sourceId: string;
  sourceName: string;
  sourceCountry: string;
  originGroup: string;
  bloc: string;
  triage: DocumentTriage | null;
}

export const loadDocument = async (
  { db }: Services,
  documentId: string
): Promise<LoadedDocument | null> => {
  const [row] = await db
    .select({
      id: document.id,
      url: document.url,
      title: document.title,
      language: document.language,
      publishedAt: document.publishedAt,
      status: document.status,
      bodyKey: document.bodyKey,
      sourceId: source.id,
      sourceName: source.name,
      sourceCountry: source.country,
      originGroup: source.originGroup,
      bloc: source.bloc,
      triage: document.triage,
    })
    .from(document)
    .innerJoin(source, eq(source.id, document.sourceId))
    .where(eq(document.id, documentId))
    .limit(1);
  return row ?? null;
};

/** Ends a document's processing as failed, with a marker saying why. */
export const failDocument = async (
  { db }: Services,
  documentId: string,
  message: string
) => {
  await db
    .update(document)
    .set({ status: "failed", failureReason: message.slice(0, 500) })
    .where(eq(document.id, documentId));
  await addMarker(db, {
    kind: message.includes("declined") ? "refusal" : "stage_failure",
    targetType: "document",
    targetId: documentId,
    message: `Processing failed: ${message.slice(0, 200)}`,
  });
};

export const loadBody = async (env: Env, bodyKey: string): Promise<string> => {
  const object = await env.DOCUMENTS.get(bodyKey);
  if (!object) {
    throw new Error(`Body ${bodyKey} is missing from R2`);
  }
  return object.text();
};
