// Fills a local ledger the way production fills one: corpus documents read concurrently by the
// reader, with real model calls through the gateway, each filed through the same runner and writer
// the ReadDocument Workflow and the Ledger DO use, one filing at a time. The editors' trials and
// filing audits start from it.
//
// usage: tsx scripts/seed-ledger.ts --out <dir> (--docs <id,...> | --match <cluster regex> |
//          --dir <corpus folder>)
//          [--parallel 4]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Usage } from "@world-ledger/agent/model";
import {
  CORPUS,
  corpusFile,
  readCorpusDoc,
  trialModel,
  trialWikidata,
} from "@world-ledger/agent/scripts/trial-kit";
import type { TurnRecord } from "@world-ledger/agent/session";
import type { Database } from "@world-ledger/db";
import { localD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { fileDocument } from "@world-ledger/store/filing/file";
import type {
  FileOptions,
  FileOutcome,
  Filing,
} from "@world-ledger/store/filing/types";
import { readerPorts } from "@world-ledger/store/ports";
import { sql } from "drizzle-orm";

import { runReader } from "../src/reader/run";

interface CorpusEntry {
  id: string;
  url: string;
  title: string | null;
  language: string | null;
  publishedAt: number | null;
  discoveredAt: number;
  cluster: string | null;
  // The corpus folder it was read from.
  folder?: string;
  source: {
    id: string;
    name: string;
    kind: string;
    bloc: string;
    originGroup: string;
    country: string;
    language: string;
  };
}

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

const corpusEntries = (): CorpusEntry[] =>
  readdirSync(CORPUS).flatMap((dir) =>
    readdirSync(path.join(CORPUS, dir))
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({
        ...(JSON.parse(
          readFileSync(path.join(CORPUS, dir, f), "utf-8")
        ) as CorpusEntry),
        folder: dir,
      }))
  );

/** The documents asked for, oldest first, as production would have read them. */
const chosen = (): CorpusEntry[] => {
  const ids = flag("docs")?.split(",").filter(Boolean);
  const match = flag("match");
  const folder = flag("dir");
  const pattern = match ? new RegExp(match, "iu") : null;
  const all = corpusEntries();
  const pick = (e: CorpusEntry) => {
    if (ids) {
      return ids.some((id) => e.id.startsWith(id));
    }
    return folder
      ? e.folder === folder
      : (pattern?.test(e.cluster ?? "") ?? false);
  };
  const picked = all.filter(pick);
  return picked.toSorted(
    (a, b) =>
      (a.publishedAt ?? a.discoveredAt) - (b.publishedAt ?? b.discoveredAt)
  );
};

/** Its source and document rows, as capture leaves them. */
const addDocument = async (db: Database, entry: CorpusEntry) => {
  await db
    .insert(source)
    .values({
      id: entry.source.id,
      name: entry.source.name,
      homepage: `https://${entry.source.id}.example`,
      kind: entry.source.kind as "outlet",
      originGroup: entry.source.originGroup,
      bloc: entry.source.bloc,
      country: entry.source.country,
      language: entry.source.language,
      feeds: [],
    })
    .onConflictDoNothing();
  await db
    .insert(document)
    .values({
      id: entry.id,
      sourceId: entry.source.id,
      url: entry.url,
      fingerprint: entry.id,
      title: entry.title,
      language: entry.language,
      publishedAt: new Date(entry.publishedAt ?? entry.discoveredAt),
      discoveredAt: new Date(entry.discoveredAt),
      status: "fetched",
    })
    .onConflictDoNothing();
};

/** The Ledger DO's one-at-a-time calls, without the DO. */
const serialWriter = (db: Database) => {
  let tail: Promise<unknown> = Promise.resolve();
  return async (
    filing: Filing,
    options?: FileOptions
  ): Promise<FileOutcome> => {
    const previous = tail;
    const lock = Promise.withResolvers<null>();
    tail = lock.promise;
    try {
      await previous;
      return await fileDocument(db, filing, options);
    } finally {
      lock.resolve(null);
    }
  };
};

const COUNTED = ["story", "event", "claim", "assertion", "entity", "relation"];

const counts = async (db: Database) =>
  Object.fromEntries(
    await Promise.all(
      COUNTED.map(async (table) => {
        const row = await db.get<{ n: number }>(
          sql`select count(*) as n from ${sql.identifier(table)}`
        );
        return [table, row?.n ?? 0] as const;
      })
    )
  );

const main = async () => {
  const out = flag("out");
  if (!out) {
    throw new Error(
      "usage: --out <dir> (--docs <ids> | --match <regex> | --dir <corpus folder>)"
    );
  }
  const entries = chosen();
  const parallel = Number(flag("parallel") ?? "4");
  mkdirSync(path.join(out, "sessions"), { recursive: true });
  const local = await localD1(path.join(out, "d1"));
  const file = serialWriter(local.db);
  const model = trialModel();
  console.log(`${entries.length} documents, ${parallel} at a time → ${out}`);
  let spent = 0;
  const queue = [...entries.entries()];
  const read = async ([n, entry]: [number, CorpusEntry]) => {
    await addDocument(local.db, entry);
    const { doc, sentences } = readCorpusDoc(corpusFile(entry.id));
    const turns: TurnRecord[] = [];
    let usage: Usage | null = null;
    const started = Date.now();
    const ending = await runReader({
      sessionId: crypto.randomUUID(),
      step: (_name, _kind, work) => work(),
      context: () =>
        Promise.resolve({
          doc,
          sentences,
          ports: readerPorts(local.db, trialWikidata),
        }),
      model,
      file,
      record: (turn, totals) => {
        turns.push(turn);
        usage = totals;
        return Promise.resolve();
      },
    });
    const cost = (usage as Usage | null)?.costUsd ?? 0;
    spent += cost;
    writeFileSync(
      path.join(
        out,
        "sessions",
        `${String(n + 1).padStart(2, "0")}-${entry.id}.json`
      ),
      `${JSON.stringify({ doc: { id: entry.id, title: entry.title, source: entry.source.name, cluster: entry.cluster }, ...ending, turns }, null, 1)}\n`
    );
    console.log(
      `  ${String(n + 1).padStart(2)} ${entry.source.name}: ${ending.status} (${ending.outcome.slice(0, 120)}) in ${turns.length} turns, $${cost.toFixed(4)}, ${Math.round((Date.now() - started) / 1000)}s`
    );
  };
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        await read(job);
      }
    })
  );
  console.log(`spent $${spent.toFixed(4)}; ledger:`, await counts(local.db));
  await local.dispose();
};

await main();
