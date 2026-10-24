import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { mirrorDocuments } from "../src/ingest/mirror";

// A stage that reads production's captured documents: each cron copies what production fetched
// since the last copy, row and body, as fetched here. Production is only read.

let from: LocalD1;
let here: LocalD1;

const bucket = () => {
  const objects = new Map<string, string>();
  const store = {
    get: (key: string) => {
      const text = objects.get(key);
      return Promise.resolve(
        text === undefined ? null : { text: () => Promise.resolve(text) }
      );
    },
    put: (key: string, text: string) => {
      objects.set(key, text);
      return Promise.resolve();
    },
  };
  return { objects, store: store as unknown as R2Bucket };
};

const outlet = (id: string) => ({
  id,
  name: id,
  homepage: `https://${id}.example`,
  kind: "outlet" as const,
  originGroup: id,
  bloc: "west" as const,
  country: "GB",
  language: "en",
  feeds: [],
});

const captured = (
  id: string,
  at: string,
  status: "fetched" | "processed" | "skipped" = "processed",
  sourceId = "s"
) =>
  from.db.insert(document).values({
    id,
    sourceId,
    url: `https://s.example/${id}`,
    fingerprint: id,
    status,
    bodyKey: `documents/${id}.txt`,
    fetchedAt: new Date(at),
    processedAt: status === "processed" ? new Date(at) : null,
  });

beforeEach(async () => {
  [from, here] = await Promise.all([localD1(), localD1()]);
  await from.db.insert(source).values([outlet("s"), outlet("gone")]);
  await here.db.insert(source).values(outlet("s"));
});

afterEach(async () => {
  await Promise.all([from.dispose(), here.dispose()]);
});

describe("the mirror of production's documents", () => {
  it("copies bodies and rows as fetched, once, and carries on from where it stopped", async () => {
    const prod = bucket();
    const mine = bucket();
    for (const id of ["old", "read", "waiting", "relayed", "elsewhere"]) {
      prod.objects.set(`documents/${id}.txt`, `body of ${id}`);
    }
    await captured("old", "2026-10-24T01:00:00Z");
    await captured("read", "2026-10-24T08:00:00Z");
    await captured("waiting", "2026-10-24T09:00:00Z", "fetched");
    await captured("relayed", "2026-10-24T09:10:00Z", "skipped");
    await captured("elsewhere", "2026-10-24T09:20:00Z", "processed", "gone");
    const now = new Date("2026-10-24T10:00:00Z");
    const production = { db: from.db, bodies: prod.store };

    // The first look reaches six hours back.
    expect(await mirrorDocuments(here.db, mine.store, production, now)).toEqual(
      ["read", "waiting"]
    );
    const rows = await here.db
      .select({ id: document.id, status: document.status })
      .from(document);
    expect(rows.toSorted((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "read", status: "fetched" },
      { id: "waiting", status: "fetched" },
    ]);
    expect(mine.objects.get("documents/read.txt")).toBe("body of read");

    // The next look starts at the last one copied and copies only what is new.
    await captured("later", "2026-10-24T10:05:00Z");
    prod.objects.set("documents/later.txt", "body of later");
    expect(
      await mirrorDocuments(
        here.db,
        mine.store,
        production,
        new Date("2026-10-24T10:10:00Z")
      )
    ).toEqual(["later"]);
    // Production's rows are untouched.
    const [read] = await from.db
      .select({ status: document.status })
      .from(document)
      .where(eq(document.id, "read"));
    expect(read?.status).toBe("processed");
  });
});
