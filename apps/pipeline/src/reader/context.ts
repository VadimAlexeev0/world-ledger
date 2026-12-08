import { withChoices } from "@world-ledger/agents/harness/model";
import type { Choices, Model } from "@world-ledger/agents/harness/model";
import {
  createProviders,
  providerIds,
} from "@world-ledger/agents/harness/providers";
import type {
  ProviderAccess,
  ProviderId,
} from "@world-ledger/agents/harness/providers";
import { liveChoices, resolveJob } from "@world-ledger/agents/jobs";
import type {
  ReaderContext,
  ReaderDocument,
} from "@world-ledger/agents/reader/ports";
import type { Wikidata } from "@world-ledger/agents/wikidata/search";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
import { modelChoices } from "@world-ledger/db/settings";
import { splitSentences } from "@world-ledger/domain/sentences";
import { readerPorts } from "@world-ledger/store/ports";
import { eq } from "drizzle-orm";

import { EUROPE } from "../placement";

// What a reader session runs against in the pipeline: the captured document and its body, ports
// over D1 and Wikidata, and the model clients, every call through AI Gateway.

/** The document as the reader reads it, or null when capture left no body. */
export const loadDocument = async (
  db: Database,
  bodies: R2Bucket,
  documentId: string
): Promise<ReaderDocument | null> => {
  const [row] = await db
    .select({
      id: document.id,
      url: document.url,
      title: document.title,
      language: document.language,
      publishedAt: document.publishedAt,
      discoveredAt: document.discoveredAt,
      bodyKey: document.bodyKey,
      source: {
        id: source.id,
        name: source.name,
        kind: source.kind,
        bloc: source.bloc,
        originGroup: source.originGroup,
        country: source.country,
      },
    })
    .from(document)
    .innerJoin(source, eq(source.id, document.sourceId))
    .where(eq(document.id, documentId))
    .limit(1);
  if (!row?.bodyKey) {
    return null;
  }
  const body = await bodies.get(row.bodyKey);
  if (!body) {
    return null;
  }
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    language: row.language,
    publishedAt: row.publishedAt ?? row.discoveredAt,
    source: row.source,
    body: await body.text(),
  };
};

/** Wikidata through the one gate every session shares (`WikidataGate`). */
export const wikidataClient = (env: Env): Wikidata => {
  const gate = env.WIKIDATA.getByName("global", EUROPE);
  return { search: (query, language) => gate.search(query, language) };
};

/**
 * The session's context: the document split into sentences, and ports over the ledger: production's,
 * or a playground column's scratch ledger.
 */
export const readerContext = async (
  env: Env,
  documentId: string,
  db: Database = createDb(env)
): Promise<ReaderContext | null> => {
  const doc = await loadDocument(db, env.DOCUMENTS, documentId);
  return doc
    ? {
        doc,
        sentences: splitSentences(doc.body),
        ports: readerPorts(db, wikidataClient(env)),
      }
    : null;
};

/**
 * Where each provider is reached in this stage: `<PROVIDER>_API_KEY` and `<PROVIDER>_BASE_URL`, the
 * base URL through the gateway (architecture.md §5). A provider without a key is not offered.
 */
export const providerAccess = (
  env: Env
): Partial<Record<ProviderId, ProviderAccess>> => {
  const vars = env as unknown as Record<string, unknown>;
  const access: Partial<Record<ProviderId, ProviderAccess>> = {};
  for (const id of providerIds) {
    const name = id.toUpperCase();
    const apiKey = vars[`${name}_API_KEY`];
    const baseURL = vars[`${name}_BASE_URL`];
    if (typeof apiKey === "string" && apiKey && typeof baseURL === "string") {
      access[id] = { apiKey, baseURL };
    }
  }
  return access;
};

/** The owner's model for each job, as saved in the console; jobs it no longer fits fall back. */
export const loadChoices = async (db: Database): Promise<Choices> =>
  liveChoices(await modelChoices(db));

/** Every provider the stage has a key for, with the owner's choices over the tiers. No fallback. */
export const readerModel = (env: Env, choices?: Choices): Model =>
  withChoices(
    createProviders(providerAccess(env), { title: "World Ledger" }),
    choices
  );

/** Whether the stage has a key for the provider reading runs on: without it nothing starts. */
export const hasModelKey = async (env: Env, db: Database): Promise<boolean> => {
  const read = resolveJob("reader.read", await loadChoices(db));
  return Boolean(providerAccess(env)[read.provider]);
};
