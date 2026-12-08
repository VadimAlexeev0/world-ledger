import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import { entity, story } from "@world-ledger/db/schema/ledger";
import {
  OWNER_REQUEST_DONE,
  readSetting,
  writeSetting,
} from "@world-ledger/db/settings";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runOwnerRequest } from "../src/owner-request";

// Work asked of production through its database: read now and edit again, taken up by the cron.

let local: LocalD1;
const started: string[] = [];
const reedited: string[][] = [];
const reprofiled: string[][] = [];
const corrected: unknown[] = [];

const env = () =>
  ({
    DB: local.d1,
    COMMANDCODE_API_KEY: "key",
    COMMANDCODE_BASE_URL: "https://gateway.example/custom-commandcode",
    DAILY_BUDGET_USD: "5",
    READ_DOCUMENT: {
      createBatch: ({ instances }: { instances: { id: string }[] }) => {
        started.push(...instances.map((i) => i.id));
        return Promise.resolve([]);
      },
    },
    LEDGER: {
      getByName: () => ({
        reedit: (ids: string[]) => {
          reedited.push(ids);
          return Promise.resolve({ started: ids, waiting: [] });
        },
        reprofile: (ids: string[]) => {
          reprofiled.push(ids);
          return Promise.resolve(ids.length);
        },
        correct: (request: unknown) => {
          corrected.push(request);
          return Promise.resolve({ receipt: { seq: corrected.length } });
        },
      }),
    },
  }) as unknown as Env;

const done = async () =>
  JSON.parse((await readSetting(local.db, OWNER_REQUEST_DONE)) ?? "null") as {
    read?: unknown;
    edit?: unknown;
    invalid?: string;
  } | null;

beforeEach(async () => {
  local = await localD1();
  started.length = 0;
  reedited.length = 0;
  reprofiled.length = 0;
  corrected.length = 0;
  await local.db.insert(source).values({
    id: "s",
    name: "s",
    homepage: "https://s.example",
    kind: "outlet",
    originGroup: "s",
    bloc: "west",
    country: "GB",
    language: "en",
    feeds: [],
  });
  await local.db.insert(document).values({
    id: "doc",
    sourceId: "s",
    url: "https://s.example/doc",
    fingerprint: "doc",
    status: "fetched",
    fetchedAt: new Date(),
  });
  await local.db.insert(story).values({
    id: "st_one",
    title: "One",
    status: "developing",
    significance: 2,
    revision: 1,
    lastMaterialAt: new Date(),
  });
});

afterEach(async () => {
  await local.dispose();
});

describe("the owner's request through the database", () => {
  it("does nothing when none waits", async () => {
    await runOwnerRequest(env());
    expect(await done()).toBeNull();
  });

  it("reads and edits again through the console's paths, once", async () => {
    await writeSetting(
      local.db,
      "owner_request",
      JSON.stringify({ read: ["doc"], edit: ["st_one", "st_gone"] })
    );
    await runOwnerRequest(env());
    expect(started).toEqual(["doc"]);
    expect(reedited).toEqual([["st_one"]]);
    expect(await done()).toMatchObject({
      read: { started: ["doc"] },
      edit: { started: ["st_one"], waiting: [] },
    });
    await runOwnerRequest(env());
    expect(started).toEqual(["doc"]);
  });

  it("sends entities still in the ledger to their editors", async () => {
    await local.db.insert(entity).values({
      id: "ent_one",
      name: "One",
      nameKey: "one",
      type: "person",
    });
    await writeSetting(
      local.db,
      "owner_request",
      JSON.stringify({ entities: ["ent_one", "ent_gone"] })
    );
    await runOwnerRequest(env());
    expect(reprofiled).toEqual([["ent_one"]]);
    expect(await done()).toMatchObject({ entities: { marked: 1 } });
  });

  it("records a request it cannot read", async () => {
    await writeSetting(local.db, "owner_request", "not json");
    await runOwnerRequest(env());
    const outcome = await done();
    expect(outcome?.invalid).toBeDefined();
    expect(started).toEqual([]);
  });
});

describe("a hide asked through the database", () => {
  it("goes to the writer as the console's correction, with its reason", async () => {
    await writeSetting(
      local.db,
      "owner_request",
      JSON.stringify({
        hide: [
          {
            kind: "relation",
            id: "rel_one",
            reason: "Filed against the wrong party",
          },
        ],
      })
    );
    await runOwnerRequest(env());
    expect(corrected).toEqual([
      expect.objectContaining({
        author: "session",
        subject: { kind: "relation", id: "rel_one" },
        action: "hide",
        reason: "Filed against the wrong party",
      }),
    ]);
    const outcome = await done();
    expect(outcome?.invalid).toBeUndefined();
  });
});
