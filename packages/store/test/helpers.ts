import { readFileSync } from "node:fs";
import path from "node:path";

import type { ReaderDocument } from "@world-ledger/agents/reader/ports";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { sql } from "drizzle-orm";

import type { FileOutcome, Filing, FilingReceipt } from "../src/filing/types";

// Fixtures are finished reader sessions from the benchmark, filed against an empty ledger.

interface FixtureDoc {
  id: string;
  url: string;
  title: string | null;
  language: string | null;
  publishedAt: number;
  source: ReaderDocument["source"] & { language: string };
}

export interface Fixture {
  sessionId: string;
  doc: FixtureDoc;
  result: Filing["result"];
}

export const fixtureNames = [
  "anadolu-haiku",
  "mada-masr-haiku",
  "mada-masr-muse",
] as const;

export const loadFixture = (name: (typeof fixtureNames)[number]): Fixture =>
  JSON.parse(
    readFileSync(
      path.join(import.meta.dirname, "fixtures", `${name}.json`),
      "utf-8"
    )
  ) as Fixture;

/** The fixture's document as another document of the same outlet, with its own ID. */
export const asDocument = (fixture: Fixture, id: string): Fixture => ({
  ...structuredClone(fixture),
  doc: { ...fixture.doc, id, url: `${fixture.doc.url}#${id}` },
});

export const receiptOf = (outcome: FileOutcome): FilingReceipt => {
  if (!("receipt" in outcome)) {
    throw new Error(`expected a receipt, got ${JSON.stringify(outcome)}`);
  }
  return outcome.receipt;
};

/** A second report of the same happenings: every occurrence attaches, every claim is the same. */
export const attaching = (
  base: Fixture,
  first: FilingReceipt,
  id: string
): Fixture => {
  const next = asDocument(base, id);
  const { read } = next.result;
  next.result.clock = first.seq;
  next.result.file = {
    entities: read.entities.map((e) => ({
      key: e.key,
      decision: "existing" as const,
      ref: first.ids[e.key] ?? "",
    })),
    occurrences: read.occurrences.map((o) => ({
      key: o.key,
      decision: "attach" as const,
      event: first.ids[o.key] ?? "",
    })),
    claims: read.claims.map((c) => ({
      key: c.key,
      decision: "same_as" as const,
      claim: first.ids[c.key] ?? "",
    })),
    relations: read.relations.map((_, index) => ({
      index,
      decision: "existing" as const,
      relation: first.ids[`r${index}`] ?? "",
    })),
    updates: [],
    markers: [],
  };
  return next;
};

/** Its source and document rows, as capture leaves them. */
export const seedDocument = async (
  { db }: LocalD1,
  fixture: Fixture
): Promise<void> => {
  const { doc } = fixture;
  await db
    .insert(source)
    .values({
      id: doc.source.id,
      name: doc.source.name,
      homepage: `https://${doc.source.id}.example`,
      kind: doc.source.kind as "outlet",
      originGroup: doc.source.originGroup,
      bloc: doc.source.bloc,
      country: doc.source.country,
      language: doc.source.language,
      feeds: [],
    })
    .onConflictDoNothing();
  await db.insert(document).values({
    id: doc.id,
    sourceId: doc.source.id,
    url: doc.url,
    fingerprint: doc.id,
    title: doc.title,
    language: doc.language,
    publishedAt: new Date(doc.publishedAt),
    status: "fetched",
  });
};

export const filingOf = (fixture: Fixture): Filing => ({
  sessionId: fixture.sessionId,
  doc: {
    id: fixture.doc.id,
    sourceId: fixture.doc.source.id,
    language: fixture.doc.language,
  },
  result: fixture.result,
});

export const readerDocument = (
  fixture: Fixture,
  body = ""
): ReaderDocument => ({
  id: fixture.doc.id,
  url: fixture.doc.url,
  title: fixture.doc.title,
  publishedAt: new Date(fixture.doc.publishedAt),
  language: fixture.doc.language,
  source: fixture.doc.source,
  body,
});

const TABLES = [
  "entity",
  "entity_alias",
  "story",
  "event",
  "event_entity",
  "claim",
  "assertion",
  "claim_relation",
  "relation",
  "relation_claim",
  "feed_entry",
  "marker",
  "search",
  "change",
] as const;

export type Counts = Record<(typeof TABLES)[number], number>;

export const countRows = async ({ db }: LocalD1): Promise<Counts> => {
  const counts = await Promise.all(
    TABLES.map(async (table) => {
      const row = await db.get<{ n: number }>(
        sql`select count(*) as n from ${sql.identifier(table)}`
      );
      return [table, row?.n ?? 0] as const;
    })
  );
  return Object.fromEntries(counts) as Counts;
};
