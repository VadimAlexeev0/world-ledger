// Copies recent captured documents from a deployed stage into the local corpus, in the format the
// trial scripts read (packages/qa/.local/corpus/<folder>/<id>.json), so a dry run reads real
// traffic. Read-only on the stage: it queries D1 and reads bodies from R2 through the Cloudflare
// API, with the Alchemy profile's token (refresh it with `alchemy profile refresh` on a 401).
//
// usage: tsx scripts/pull-documents.ts --stage prod [--hours 24] [--limit 100] [--folder <name>]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { CORPUS } from "@world-ledger/agent/scripts/trial-kit";

const args = process.argv.slice(2);
const flag = (name: string, fallback?: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};

const HOUR_MS = 3_600_000;
const API = "https://api.cloudflare.com/client/v4";

interface Profile {
  access: string;
  accountId: string;
}

const profile = (): Profile =>
  (
    JSON.parse(
      readFileSync(
        path.join(homedir(), ".alchemy/profiles/default/cloudflare.json"),
        "utf-8"
      )
    ) as { values: Profile }
  ).values;

const call = async (p: Profile, route: string, init?: RequestInit) => {
  const response = await fetch(`${API}/accounts/${p.accountId}${route}`, {
    ...init,
    headers: {
      authorization: `Bearer ${p.access}`,
      "content-type": "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`${route}: ${response.status} ${await response.text()}`);
  }
  return response;
};

const json = async <T>(
  p: Profile,
  route: string,
  init?: RequestInit
): Promise<T> => {
  const response = await call(p, route, init);
  return (await response.json()) as T;
};

/** The stage's D1 database ID and R2 bucket name, found by Alchemy's naming. */
const stageResources = async (p: Profile, stage: string) => {
  const dbs = await json<{ result: { name: string; uuid: string }[] }>(
    p,
    `/d1/database?name=world-ledger-db-${stage}-&per_page=50`
  );
  const buckets = await json<{ result: { buckets: { name: string }[] } }>(
    p,
    "/r2/buckets?per_page=100"
  );
  const db = dbs.result.find((d) =>
    d.name.startsWith(`world-ledger-db-${stage}-`)
  );
  const bucket = buckets.result.buckets.find((b) =>
    b.name.startsWith(`world-ledger-documents-${stage}-`)
  );
  if (!(db && bucket)) {
    throw new Error(`no database or documents bucket for stage ${stage}`);
  }
  return { database: db.uuid, bucket: bucket.name };
};

interface Row {
  id: string;
  url: string;
  title: string | null;
  language: string | null;
  published_at: number | null;
  discovered_at: number;
  body_key: string;
  source_id: string;
  source_name: string;
  source_kind: string;
  bloc: string;
  origin_group: string;
  source_country: string;
  source_language: string;
}

const query = async (p: Profile, database: string, sql: string) => {
  const body = await json<{ result: { results: Row[] }[] }>(
    p,
    `/d1/database/${database}/query`,
    { method: "POST", body: JSON.stringify({ sql }) }
  );
  return body.result[0]?.results ?? [];
};

const main = async () => {
  const stage = flag("stage", "prod") ?? "prod";
  const hours = Number(flag("hours", "24"));
  const limit = Number(flag("limit", "100"));
  const folder =
    flag("folder") ?? `${stage}-${new Date().toISOString().slice(0, 10)}`;
  const p = profile();
  const { database, bucket } = await stageResources(p, stage);
  const since = Date.now() - hours * HOUR_MS;
  const rows = await query(
    p,
    database,
    `select d.id, d.url, d.title, d.language, d.published_at, d.discovered_at, d.body_key,
       s.id as source_id, s.name as source_name, s.kind as source_kind, s.bloc,
       s.origin_group, s.country as source_country, s.language as source_language
     from document d join source s on s.id = d.source_id
     where d.body_key is not null and d.status = 'fetched' and d.discovered_at >= ${since}
     order by d.discovered_at desc limit ${limit}`
  );
  const out = path.join(CORPUS, folder);
  mkdirSync(out, { recursive: true });
  let saved = 0;
  for (const row of rows) {
    // oxlint-disable-next-line no-await-in-loop -- one body at a time is gentle on the API
    const response = await call(
      p,
      `/r2/buckets/${bucket}/objects/${encodeURIComponent(row.body_key)}`
    );
    // oxlint-disable-next-line no-await-in-loop -- the body of the response just fetched
    const body = await response.text();
    writeFileSync(
      path.join(out, `${row.id}.json`),
      `${JSON.stringify(
        {
          id: row.id,
          url: row.url,
          title: row.title,
          language: row.language,
          publishedAt: row.published_at,
          discoveredAt: row.discovered_at,
          cluster: null,
          source: {
            id: row.source_id,
            name: row.source_name,
            kind: row.source_kind,
            bloc: row.bloc,
            originGroup: row.origin_group,
            country: row.source_country,
            language: row.source_language,
          },
          body,
        },
        null,
        1
      )}\n`
    );
    saved += 1;
  }
  console.log(`${saved} documents from ${stage} → ${out}`);
};

await main();
