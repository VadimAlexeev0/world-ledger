import { readFileSync } from "node:fs";
import path from "node:path";

import type { Model, ModelReply } from "@world-ledger/agents/harness/model";
import type { TurnRecord } from "@world-ledger/agents/harness/session";
import type {
  Wikidata,
  WikidataItems,
} from "@world-ledger/agents/wikidata/search";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { document, source } from "@world-ledger/db/schema/ingest";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import { fileDocument } from "@world-ledger/store/filing/file";
import type { Filing } from "@world-ledger/store/filing/types";
import { applyProfile } from "@world-ledger/store/profile/apply";
import { freshItem } from "@world-ledger/store/profile/dossier";
import { materialChange } from "@world-ledger/store/profile/material";
import { entityEditorPorts } from "@world-ledger/store/profile/ports";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runEntityEditor } from "../src/entity-editor/run";
import type { EntityEditorDeps } from "../src/entity-editor/run";
import type { StepRunner } from "../src/reader/run";

// The entity editor as the Workflow runs it, with a scripted model: the real spec, checks, ports
// and writer over a local D1 holding one filed document (the store's anadolu-haiku fixture).

interface Fixture {
  sessionId: string;
  doc: {
    id: string;
    url: string;
    title: string | null;
    language: string | null;
    publishedAt: number;
    source: {
      id: string;
      name: string;
      kind: string;
      bloc: string;
      originGroup: string;
      country: string;
      language: string;
    };
  };
  result: Filing["result"];
}

const fixture = JSON.parse(
  readFileSync(
    path.join(
      import.meta.dirname,
      "../../../packages/store/test/fixtures/anadolu-haiku.json"
    ),
    "utf-8"
  )
) as Fixture;

const stub = (qid: string): WikidataItem => ({
  qid,
  label: "Republic of South Africa",
  description: "country in southern Africa",
  aliases: ["RSA"],
  country: "ZA",
  coordinates: { latitude: -29, longitude: 24 },
  images: [{ file: "Flag of South Africa.svg", kind: "flag" }],
  facts: [],
});

const wikidata: Wikidata & WikidataItems = {
  search: () => Promise.resolve([]),
  item: (qid) => Promise.resolve(stub(qid)),
};

let local: LocalD1;
let ids: Record<string, string>;

beforeEach(async () => {
  local = await localD1();
  const { doc } = fixture;
  await local.db.insert(source).values({
    id: doc.source.id,
    name: doc.source.name,
    homepage: `https://${doc.source.id}.example`,
    kind: "outlet",
    originGroup: doc.source.originGroup,
    bloc: doc.source.bloc,
    country: doc.source.country,
    language: doc.source.language,
    feeds: [],
  });
  await local.db.insert(document).values({
    id: doc.id,
    sourceId: doc.source.id,
    url: doc.url,
    fingerprint: doc.id,
    title: doc.title,
    language: doc.language,
    publishedAt: new Date(doc.publishedAt),
    status: "fetched",
  });
  const outcome = await fileDocument(local.db, {
    sessionId: fixture.sessionId,
    doc: {
      id: doc.id,
      sourceId: doc.source.id,
      language: doc.language,
    },
    result: fixture.result,
  });
  if (!("receipt" in outcome)) {
    throw new Error("the fixture did not file");
  }
  ({ ids } = outcome.receipt);
});

afterEach(async () => {
  await local.dispose();
});

type Reply =
  | { tool: string; input: unknown }
  | (() => { tool: string; input: unknown });

/** A model that answers each turn with the next scripted tool call. */
const scripted = (replies: Reply[]): Model & { calls: number } => {
  const queue = [...replies];
  const model = (): Promise<ModelReply> => {
    model.calls += 1;
    const entry = queue.shift();
    if (!entry) {
      throw new Error("the script ran out");
    }
    const { tool, input } = typeof entry === "function" ? entry() : entry;
    return Promise.resolve({
      message: {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: `call_${model.calls}`,
            type: "function",
            function: { name: tool, arguments: JSON.stringify(input) },
          },
        ],
      },
      finish: "tool_calls",
      usage: {
        inputTokens: 10,
        cachedTokens: 0,
        outputTokens: 5,
        reasoningTokens: 0,
        costUsd: 0.0001,
      },
      provider: "test",
      latencyMs: 1,
    });
  };
  model.calls = 0;
  return model;
};

/** Durable steps as the engine keeps them: each result cached by name, replayed when asked again. */
const steps = (
  cache = new Map<string, string>()
): StepRunner & { cache: Map<string, string>; names: string[] } => {
  const runner = async (
    name: string,
    _kind: string,
    work: () => Promise<string>
  ) => {
    runner.names.push(name);
    const kept = cache.get(name);
    if (kept !== undefined) {
      return kept;
    }
    const result = await work();
    cache.set(name, result);
    return result;
  };
  runner.cache = cache;
  runner.names = [] as string[];
  return runner;
};

const depsFor = (
  entityId: string,
  model: Model,
  step: StepRunner
): EntityEditorDeps & { turns: TurnRecord[] } => {
  const turns: TurnRecord[] = [];
  return {
    sessionId: "ses_editor",
    entityId,
    revision: 1,
    step,
    ports: () => entityEditorPorts(local.db, wikidata),
    model,
    materiality: () => materialChange(local.db, entityId),
    enrichment: () => freshItem(local.db, wikidata, entityId),
    open: () => Promise.resolve(),
    profile: (write) => applyProfile(local.db, write),
    record: (turn) => {
      turns.push(turn);
      return Promise.resolve();
    },
    turns,
  };
};

const PROFILE_TEXT = `Benjamin Netanyahu is [Israel](ID)'s prime minister.`;

const profileReply = (text: string) => () => ({
  tool: "submit_profile",
  input: {
    profile: [
      {
        text: text.replace("ID", ids.e4 ?? ""),
        cites: [ids.c11 ?? ""],
      },
    ],
  },
});

describe("runEntityEditor", () => {
  it("runs upkeep, profile and check, then writes through the profile call, and replays without the model", async () => {
    const model = scripted([
      () => ({
        tool: "submit_upkeep",
        input: {
          duplicates: [{ entity: ids.e3, reason: "a test of the marker" }],
        },
      }),
      profileReply("Benjamin Netanyahu reportedly leads [Israel](ID)."),
      profileReply(PROFILE_TEXT),
      { tool: "submit_check", input: { verdict: "confirm" } },
    ]);
    const step = steps();
    const deps = depsFor(ids.e2 ?? "", model, step);
    const ending = await runEntityEditor(deps);
    expect(ending.mode).toBe("edit");
    expect(ending.status).toBe("done");
    expect(ending.receipt?.touched.entity).toEqual([ids.e2]);
    expect(deps.turns.map((t) => `${t.phase} ${t.outcome}`)).toEqual([
      "upkeep accepted",
      "profile rejected",
      "profile accepted",
      "check accepted",
    ]);
    expect(deps.turns[1]?.errors[0]).toContain('"reportedly"');
    const edition = await local.db.get<{ body: string }>(
      sql`select body from edition where subject_id = ${ids.e2}`
    );
    expect(JSON.parse(edition?.body ?? "{}")).toEqual({
      profile: [
        {
          text: PROFILE_TEXT.replace("ID", ids.e4 ?? ""),
          cites: [ids.c11],
          check: { status: "confirmed" },
        },
      ],
    });
    const markers = await local.db.get<{ n: number }>(
      sql`select count(*) as n from marker where kind = 'duplicate_suspected'`
    );
    expect(markers?.n).toBe(1);
    expect(step.names).toEqual([
      "plan",
      "open",
      "turn 1",
      "turn 2",
      "turn 3",
      "turn 4",
      "write",
    ]);

    // A replay from the engine's cache: no model call, the same receipt.
    const again = await runEntityEditor(
      depsFor(ids.e2 ?? "", scripted([]), steps(step.cache))
    );
    expect(again.status).toBe("done");
    expect(again.receipt?.seq).toBe(ending.receipt?.seq);
  });

  it("enriches from Wikidata without a model when nothing else is needed", async () => {
    const model = scripted([]);
    const ending = await runEntityEditor(
      depsFor(ids.e12 ?? "", model, steps())
    );
    expect(ending).toMatchObject({ mode: "enrich", status: "done" });
    expect(model.calls).toBe(0);
    const row = await local.db.get<{ country: string; image: string }>(
      sql`select country, image from entity where id = ${ids.e12}`
    );
    expect(row?.country).toBe("ZA");
    expect(JSON.parse(row?.image ?? "{}").file).toBe(
      "Flag of South Africa.svg"
    );
  });

  it("skips an entity with too little about it and no Wikidata ID", async () => {
    const model = scripted([]);
    const ending = await runEntityEditor(depsFor(ids.e8 ?? "", model, steps()));
    expect(ending.mode).toBe("skip");
    expect(ending.status).toBe("skipped");
    expect(model.calls).toBe(0);
  });
});
