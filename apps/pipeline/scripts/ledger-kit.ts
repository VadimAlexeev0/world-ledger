// What the local ledger scripts share: corpus documents chosen as production would have read them,
// their capture rows, the Ledger DO's one-at-a-time writes, and the ledger's size.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { CORPUS } from "@world-ledger/agent/scripts/trial-kit";
import type { Database } from "@world-ledger/db";
import { document, source } from "@world-ledger/db/schema/ingest";
import { sql } from "drizzle-orm";

export interface CorpusEntry {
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

export interface Choice {
  // Document IDs, or their prefixes.
  docs?: string[];
  // A regular expression over corpus clusters.
  match?: string;
  // A corpus folder.
  dir?: string;
}

export const corpusEntries = (): CorpusEntry[] =>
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
export const chosen = ({
  docs: ids,
  match,
  dir: folder,
}: Choice): CorpusEntry[] => {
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
export const addDocument = async (db: Database, entry: CorpusEntry) => {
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

/** The Ledger DO's one-at-a-time calls, without the DO: every write waits for the one before. */
export const serialWriter = () => {
  let tail: Promise<unknown> = Promise.resolve();
  return async <T>(work: () => Promise<T>): Promise<T> => {
    const previous = tail;
    const lock = Promise.withResolvers<null>();
    tail = lock.promise;
    try {
      await previous;
      return await work();
    } finally {
      lock.resolve(null);
    }
  };
};

const COUNTED = ["story", "event", "claim", "assertion", "entity", "relation"];

export const counts = async (db: Database) =>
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
