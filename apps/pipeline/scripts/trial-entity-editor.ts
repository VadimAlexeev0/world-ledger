// Runs the entity editor on entities of a local ledger, with real model calls through the gateway,
// through the same runner and writer the EditEntity Workflow and the Ledger DO use. Every turn is
// printed and every session saved, so a trial is read call by call (ARCHITECTURE.md §9).
//
// usage: tsx scripts/trial-entity-editor.ts --db <persist dir> --entities <name or ID,...>
//          [--out <dir>] [--preview] [--force] [--no-write]
// Work on a copy of a seeded ledger: the editor writes into it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ENTITY_EDITOR_SYSTEM } from "@world-ledger/agent/entity-editor/prompt";
import { renderOpening } from "@world-ledger/agent/entity-editor/render";
import type { Usage } from "@world-ledger/agent/model";
import {
  trialModel,
  trialWikidata,
  wikidataRequests,
} from "@world-ledger/agent/scripts/trial-kit";
import type { TurnRecord } from "@world-ledger/agent/session";
import type { Database } from "@world-ledger/db";
import { localD1 } from "@world-ledger/db/local";
import { applyProfile } from "@world-ledger/store/profile/apply";
import {
  freshItem,
  loadDossier,
  nextRevision,
} from "@world-ledger/store/profile/dossier";
import { materialChange } from "@world-ledger/store/profile/material";
import { entityEditorPorts } from "@world-ledger/store/profile/ports";
import { sql } from "drizzle-orm";

import { runEntityEditor } from "../src/entity-editor/run";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const has = (name: string) => args.includes(`--${name}`);

const MIGRATIONS = path.join(
  import.meta.dirname,
  "../../../packages/db/src/migrations"
);

/** Columns added since the ledger was seeded, so an older copy still runs. */
const migrate = async (db: Database) => {
  const columns = await db.all<{ name: string }>(
    sql`select name from pragma_table_info('entity')`
  );
  if (columns.some((c) => c.name === "wikidata")) {
    return;
  }
  const file = path.join(
    MIGRATIONS,
    "20261020232229_entity_wikidata/migration.sql"
  );
  for (const statement of readFileSync(file, "utf-8").split(
    "--> statement-breakpoint"
  )) {
    // oxlint-disable-next-line no-await-in-loop -- migrations run in order
    await db.run(sql.raw(statement.trim()));
  }
};

const resolve = async (db: Database, wanted: string): Promise<string> => {
  if (wanted.startsWith("ent_")) {
    return wanted;
  }
  const row = await db.get<{ id: string }>(sql`
    select id from entity where merged_into is null and name like ${`%${wanted}%`}
    order by (select count(*) from event_entity where entity_id = entity.id) desc limit 1`);
  if (!row) {
    throw new Error(`no entity named like ${wanted}`);
  }
  return row.id;
};

const dollars = (n: number) => `$${n.toFixed(4)}`;

const turnLine = (t: TurnRecord): string =>
  `  turn ${t.n} ${t.phase}: ${t.outcome} · in ${t.usage.inputTokens} (cached ${t.usage.cachedTokens}) out ${t.usage.outputTokens} (reasoning ${t.usage.reasoningTokens}) · ${dollars(t.usage.costUsd)} · ${Math.round(t.latencyMs / 1000)}s · ${t.provider ?? "?"}${t.errors.length > 0 ? `\n    ${t.errors.join("\n    ")}` : ""}`;

const main = async () => {
  const dir = flag("db");
  const wanted = flag("entities")?.split(",").filter(Boolean) ?? [];
  if (!dir || wanted.length === 0) {
    throw new Error("usage: --db <persist dir> --entities <names or IDs>");
  }
  const out =
    flag("out") ??
    path.join(import.meta.dirname, "../.local/editor-trials", `${Date.now()}`);
  mkdirSync(out, { recursive: true });
  const local = await localD1(dir);
  await migrate(local.db);
  const model = trialModel();
  let spent = 0;
  for (const name of wanted) {
    // oxlint-disable-next-line no-await-in-loop -- one entity at a time, read in order
    const id = await resolve(local.db, name);
    const before = wikidataRequests.count;
    if (has("preview")) {
      // oxlint-disable-next-line no-await-in-loop -- one entity at a time
      const dossier = await loadDossier(local.db, trialWikidata, id);
      const opening = dossier ? renderOpening(dossier) : "(gone)";
      writeFileSync(path.join(out, `${id}-opening.txt`), opening);
      console.log(
        `${name} (${id}): opening ${opening.length} chars, system ${ENTITY_EDITOR_SYSTEM.length}; ${wikidataRequests.count - before} Wikidata requests\n${opening}`
      );
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- one entity at a time
    const revision = await nextRevision(local.db, id);
    const turns: TurnRecord[] = [];
    let usage: Usage | null = null;
    const started = Date.now();
    // oxlint-disable-next-line no-await-in-loop -- one entity at a time
    const ending = await runEntityEditor({
      sessionId: crypto.randomUUID(),
      entityId: id,
      revision,
      step: (_name, _kind, work) => work(),
      ports: () => entityEditorPorts(local.db, trialWikidata),
      model,
      materiality: async () => {
        const found = await materialChange(local.db, id);
        return has("force")
          ? { mode: "edit", reason: `forced (${found.reason})` }
          : found;
      },
      enrichment: () => freshItem(local.db, trialWikidata, id),
      open: () => Promise.resolve(),
      profile: (write) =>
        has("no-write")
          ? Promise.resolve({ invalid: ["not written: --no-write"] })
          : applyProfile(local.db, write),
      record: (turn, totals) => {
        turns.push(turn);
        usage = totals;
        console.log(turnLine(turn));
        return Promise.resolve();
      },
    });
    const cost = (usage as Usage | null)?.costUsd ?? 0;
    spent += cost;
    const result = ending.state?.results.check;
    writeFileSync(
      path.join(out, `${id}.json`),
      `${JSON.stringify({ entity: { id, name }, ending: { ...ending, state: undefined }, result, turns, messages: ending.state ? [...ending.state.archive, ...ending.state.messages] : [] }, null, 1)}\n`
    );
    console.log(
      `${name} (${id}) revision ${revision}: ${ending.mode} → ${ending.status} (${ending.outcome}) in ${turns.length} turns, ${dollars(cost)}, ${Math.round((Date.now() - started) / 1000)}s, ${wikidataRequests.count - before} Wikidata requests`
    );
    if (result) {
      console.log(JSON.stringify(result, null, 1));
    }
  }
  console.log(`spent ${dollars(spent)}; sessions in ${out}`);
  await local.dispose();
};

await main();
