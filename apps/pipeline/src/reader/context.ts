import { createAnthropicModel } from "@world-ledger/agents/harness/anthropic";
import { createCommandCodeModel } from "@world-ledger/agents/harness/commandcode";
import {
  createModel,
  routeModels,
  withProfile,
} from "@world-ledger/agents/harness/model";
import type { Model, Provider } from "@world-ledger/agents/harness/model";
import { profileOf, tiers } from "@world-ledger/agents/harness/tiers";
import type {
  ReaderContext,
  ReaderDocument,
} from "@world-ledger/agents/reader/ports";
import type { Wikidata } from "@world-ledger/agents/wikidata/search";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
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
 * Each tier's provider, through the gateway (ARCHITECTURE.md §5), with the stage's tier profile.
 * There is no fallback model.
 */
export const readerModel = (env: Env): Model =>
  withProfile(
    routeModels({
      openrouter: createModel({
        apiKey: env.OPENROUTER_API_KEY,
        baseURL: env.OPENROUTER_BASE_URL,
        title: "World Ledger",
      }),
      anthropic: createAnthropicModel({
        apiKey: env.ANTHROPIC_API_KEY,
        baseURL: env.ANTHROPIC_BASE_URL,
      }),
      commandcode: createCommandCodeModel({
        apiKey: env.COMMANDCODE_API_KEY,
        baseURL: env.COMMANDCODE_BASE_URL,
      }),
    }),
    profileOf(env.MODEL_PROFILE)
  );

const KEYS: Record<Provider, (env: Env) => string> = {
  openrouter: (env) => env.OPENROUTER_API_KEY,
  anthropic: (env) => env.ANTHROPIC_API_KEY,
  commandcode: (env) => env.COMMANDCODE_API_KEY,
};

/** Whether the stage has the key its reading runs on: without it no reader or editor starts. */
export const hasModelKey = (env: Env): boolean => {
  const work = profileOf(env.MODEL_PROFILE)?.work ?? tiers.work;
  return Boolean(KEYS[work.provider](env));
};
