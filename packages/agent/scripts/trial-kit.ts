// What local trials share: keys from packages/infra/.env, model clients through the dev AI Gateway
// (owner: every model call goes through the gateway), corpus documents, and ports over an empty
// ledger with Wikidata searched live and cached on disk.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { splitSentences } from "@world-ledger/ledger/sentences";
import type { DocumentSentence } from "@world-ledger/ledger/sentences";
import type { WikidataItem } from "@world-ledger/ledger/wikidata";

import { createAnthropicModel } from "../src/anthropic";
import { createModel, routeModels } from "../src/model";
import type { Model } from "../src/model";
import type {
  ReaderDocument,
  ReaderPorts,
  ToolAnswer,
  WikidataHit,
} from "../src/reader/ports";
import {
  createWikidata,
  renderWikidataHits,
  wikidataMatches,
} from "../src/wikidata";
import type { Wikidata, WikidataItems } from "../src/wikidata";

export const ROOT = path.join(import.meta.dirname, "..", "..", "..");
export const LOCAL = path.join(import.meta.dirname, "..", ".local");
const ACCOUNT = "da31ab6f8e1f1a9a8f1d5a54e64d6b0e";
const GATEWAY = "world-ledger-gateway-dev-vadim-z7vtupj6bhfk2qpb";
export const CORPUS = path.join(ROOT, "packages/qa/.local/corpus");

export const envValue = (name: string): string => {
  const line = readFileSync(path.join(ROOT, "packages/infra/.env"), "utf-8")
    .split("\n")
    .find((l) => l.startsWith(`${name}=`));
  if (!line) {
    throw new Error(`${name} is not in packages/infra/.env`);
  }
  return line
    .slice(name.length + 1)
    .trim()
    .replaceAll('"', "");
};

const accountId = (): string => {
  const profile = JSON.parse(
    readFileSync(
      path.join(
        process.env.HOME ?? "",
        ".alchemy/profiles/default/cloudflare.json"
      ),
      "utf-8"
    )
  ) as { values: { accountId: string } };
  return profile.values.accountId || ACCOUNT;
};

const gateway = (provider: string) =>
  `https://gateway.ai.cloudflare.com/v1/${accountId()}/${GATEWAY}/${provider}`;

/** Every provider's client, through the gateway; `extra` goes into OpenRouter requests. */
export const trialModel = (extra?: Record<string, unknown>): Model =>
  routeModels({
    openrouter: createModel({
      apiKey: envValue("OPENROUTER_API_KEY"),
      baseURL: gateway("openrouter"),
      title: "World Ledger trials",
      ...(extra ? { extra } : {}),
    }),
    anthropic: createAnthropicModel({
      apiKey: envValue("ANTHROPIC_API_KEY"),
      baseURL: gateway("anthropic"),
    }),
  });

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

const USER_AGENT = "WorldLedger/0.1 (https://worldledger.co.uk) trials";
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
