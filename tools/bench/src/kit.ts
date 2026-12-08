// What benchmark runs share: keys and the gateway from packages/infra/.env, model clients, corpus
// documents, and ports over an empty ledger with Wikidata searched live and cached on disk.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Model } from "@world-ledger/agents/harness/model";
import {
  createProviders,
  providerIds,
} from "@world-ledger/agents/harness/providers";
import type {
  ProviderAccess,
  ProviderId,
} from "@world-ledger/agents/harness/providers";
import type {
  ReaderDocument,
  ReaderPorts,
  ToolAnswer,
  WikidataHit,
} from "@world-ledger/agents/reader/ports";
import {
  createWikidata,
  renderWikidataHits,
  wikidataMatches,
} from "@world-ledger/agents/wikidata/search";
import type {
  Wikidata,
  WikidataItems,
} from "@world-ledger/agents/wikidata/search";
import { splitSentences } from "@world-ledger/domain/sentences";
import type { DocumentSentence } from "@world-ledger/domain/sentences";
import type { WikidataItem } from "@world-ledger/domain/wikidata";

export const ROOT = path.join(import.meta.dirname, "..", "..", "..");
export const LOCAL = path.join(import.meta.dirname, "..", ".local");
// Captured documents exported from a stage by `pnpm --filter @world-ledger/qa corpus`.
export const CORPUS = path.join(ROOT, "tools/qa/.local/corpus");

const optionalEnvValue = (name: string): string | null => {
  const line = readFileSync(path.join(ROOT, "packages/infra/.env"), "utf-8")
    .split("\n")
    .find((l) => l.startsWith(`${name}=`));
  const value = line
    ?.slice(name.length + 1)
    .trim()
    .replaceAll('"', "");
  return value || null;
};

export const envValue = (name: string): string => {
  const value = optionalEnvValue(name);
  if (!value) {
    throw new Error(`${name} is not in packages/infra/.env`);
  }
  return value;
};

// Each provider's own address, for a run without a gateway.
const DIRECT: Record<ProviderId, string> = {
  commandcode: "https://api.commandcode.ai/provider",
  openrouter: "https://openrouter.ai/api",
  anthropic: "https://api.anthropic.com",
};

// The gateway's name for a provider: Command Code is a custom provider there (architecture.md §5).
const GATEWAY_PATH: Record<ProviderId, string> = {
  commandcode: "custom-commandcode",
  openrouter: "openrouter",
  anthropic: "anthropic",
};

/**
 * Where a provider's requests go: through the AI Gateway named by AI_GATEWAY_URL, so every call is
 * logged there, or straight to the provider when none is set.
 */
export const providerUrl = (provider: ProviderId): string => {
  const gateway = optionalEnvValue("AI_GATEWAY_URL");
  return gateway
    ? `${gateway.replace(/\/$/u, "")}/${GATEWAY_PATH[provider]}`
    : DIRECT[provider];
};

/** Every provider with a key in the environment; `extra` goes into chat requests. */
export const trialModel = (extra?: Record<string, unknown>): Model => {
  const access: Partial<Record<ProviderId, ProviderAccess>> = {};
  for (const id of providerIds) {
    const apiKey = optionalEnvValue(`${id.toUpperCase()}_API_KEY`);
    if (apiKey) {
      access[id] = { apiKey, baseURL: providerUrl(id) };
    }
  }
  return createProviders(access, {
    title: "World Ledger benchmark",
    ...(extra ? { extra } : {}),
  });
};

interface CorpusDoc {
  id: string;
  url: string;
  title: string | null;
  language: string | null;
  publishedAt: number | null;
  discoveredAt: number;
  source: ReaderDocument["source"] & { language: string };
  body: string;
}

/** The corpus file of a document, from whichever corpus folder holds it. */
export const corpusFile = (id: string): string => {
  for (const dir of readdirSync(CORPUS)) {
    const file = path.join(CORPUS, dir, `${id}.json`);
    if (existsSync(file)) {
      return file;
    }
  }
  throw new Error(`document ${id} is not in ${CORPUS}`);
};

export const readCorpusDoc = (
  file: string
): { doc: ReaderDocument; sentences: DocumentSentence[] } => {
  const raw = JSON.parse(readFileSync(file, "utf-8")) as CorpusDoc;
  const doc: ReaderDocument = {
    id: raw.id,
    url: raw.url,
    title: raw.title,
    language: raw.language,
    publishedAt: new Date(raw.publishedAt ?? raw.discoveredAt),
    source: raw.source,
    body: raw.body,
  };
  return { doc, sentences: splitSentences(doc.body) };
};

const USER_AGENT = "WorldLedger/0.1 (https://worldledger.co.uk) benchmark";
const WIKIDATA_CACHE = path.join(LOCAL, "wikidata-cache.json");
const WIKIDATA_ITEMS = path.join(LOCAL, "wikidata-items.json");

const readCache = <T>(file: string): Record<string, T> =>
  existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf-8")) as Record<string, T>)
    : {};

/** Requests sent to Wikidata itself by this process, for counting what a trial costs it. */
export const wikidataRequests = { count: 0 };

const counted: typeof fetch = (input, init) => {
  wikidataRequests.count += 1;
  return fetch(input, init);
};

/** Wikidata, with every answer kept on disk: repeated trials ask the same names. */
const cachedWikidata = (): Wikidata & WikidataItems => {
  const live = createWikidata({
    fetch: counted,
    userAgent: USER_AGENT,
    wait: sleep,
  });
  const cache = readCache<WikidataHit[]>(WIKIDATA_CACHE);
  const items = readCache<WikidataItem | null>(WIKIDATA_ITEMS);
  return {
    item: async (qid) => {
      if (qid in items) {
        return items[qid] ?? null;
      }
      const found = await live.item(qid);
      items[qid] = found;
      mkdirSync(LOCAL, { recursive: true });
      writeFileSync(WIKIDATA_ITEMS, JSON.stringify(items));
      return found;
    },
    search: async (query, language = "en") => {
      const key = `${language}:${query}`;
      const kept = cache[key];
      if (kept) {
        return kept;
      }
      const hits = await live.search(query, language);
      cache[key] = hits;
      mkdirSync(LOCAL, { recursive: true });
      writeFileSync(WIKIDATA_CACHE, JSON.stringify(cache));
      return hits;
    },
  };
};

/** Wikidata for trials, every answer kept on disk. */
export const trialWikidata = cachedWikidata();
const wikidata = trialWikidata;
const EMPTY: ToolAnswer = { text: "The ledger is empty.", ids: [] };

/** An empty ledger: nothing to attach to, so every event and story is new. */
export const emptyLedger = (doc: ReaderDocument): ReaderPorts => ({
  roster: () => Promise.resolve([]),
  candidates: async (read) => {
    const matches = await wikidataMatches(
      wikidata,
      read.entities.filter((e) => !e.ref),
      doc.language
    );
    const newEntities = Object.fromEntries(
      Object.entries(matches).map(([key, hits]) => [
        key,
        { ledger: [], wikidata: hits },
      ])
    );
    return { events: {}, stories: [], relations: [], newEntities, clock: 0 };
  },
  searchLedger: () => Promise.resolve(EMPTY),
  readRecord: () => Promise.resolve(EMPTY),
  searchWikidata: async (query) => ({
    text: renderWikidataHits(await wikidata.search(query)),
    ids: [],
  }),
});
