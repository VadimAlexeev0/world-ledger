import { createAnthropicModel } from "@world-ledger/agent/anthropic";
import { createModel, routeModels } from "@world-ledger/agent/model";
import type { Model } from "@world-ledger/agent/model";
import type {
  ReaderContext,
  ReaderDocument,
} from "@world-ledger/agent/reader/ports";
import { createWikidata } from "@world-ledger/agent/wikidata";
import type { Wikidata } from "@world-ledger/agent/wikidata";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
import { splitSentences } from "@world-ledger/ledger/sentences";
import { readerPorts } from "@world-ledger/store/ports";
import { eq } from "drizzle-orm";

// What a reader session runs against in the pipeline: the captured document and its body, ports
// over D1 and Wikidata, and the model clients, every call through AI Gateway.

const USER_AGENT = "WorldLedger/0.1 (https://worldledger.co.uk) reader";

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

export const wikidataClient = (): Wikidata =>
  createWikidata({
    fetch: (input, init) => fetch(input, init),
    userAgent: USER_AGENT,
    wait: (ms) => scheduler.wait(ms),
  });

/** The session's context: the document split into sentences, and ports over the ledger. */
export const readerContext = async (
  env: Env,
  documentId: string
): Promise<ReaderContext | null> => {
  const db = createDb(env);
  const doc = await loadDocument(db, env.DOCUMENTS, documentId);
  return doc
    ? {
        doc,
        sentences: splitSentences(doc.body),
        ports: readerPorts(db, wikidataClient()),
      }
    : null;
};

/** Each tier's provider, through the gateway (ARCHITECTURE.md §5). There is no fallback model. */
export const readerModel = (env: Env): Model =>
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
  });

/** Whether reader sessions can run: without a model key every turn would fail. */
export const canRead = (env: Env): boolean => Boolean(env.OPENROUTER_API_KEY);
