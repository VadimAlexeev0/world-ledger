// Exports captured documents from a stage, with their sources and bodies, as a local corpus for
// the reader benchmark (docs/development.md §7). Documents go to .local/corpus/<name>/<id>.json.
//
// usage:
//   pnpm --filter @world-ledger/qa corpus <name> [--stage prod] [--hours 72] [--limit 60] [--match regex]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { localDir, queryD1, stageOf } from "./stage.ts";

interface Options {
  name: string;
  stage: string;
  hours: number;
  limit: number;
  match: string | null;
}

const DEFAULT_HOURS = 72;
const DEFAULT_LIMIT = 60;
const HOUR_MS = 3_600_000;

const parseArgs = (args: string[]): Options => {
  const options: Options = {
    name: args[0] ?? "corpus",
    stage: "prod",
    hours: DEFAULT_HOURS,
    limit: DEFAULT_LIMIT,
    match: null,
  };
  for (let i = 1; i < args.length; i += 1) {
    const flag = args[i];
    const value = args[i + 1] ?? "";
    i += 1;
    if (flag === "--stage") {
      options.stage = value;
    } else if (flag === "--hours") {
      options.hours = Number(value);
    } else if (flag === "--limit") {
      options.limit = Number(value);
    } else if (flag === "--match") {
      options.match = value;
    }
  }
  return options;
};

const credentials = () => {
  const profile = JSON.parse(
    readFileSync(
      path.join(homedir(), ".alchemy/profiles/default/cloudflare.json"),
      "utf-8"
    )
  ) as { values: { access: string; accountId: string } };
  return profile.values;
};

const readBody = async (bucket: string, key: string): Promise<string> => {
  const { access, accountId } = credentials();
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`,
    { headers: { authorization: `Bearer ${access}` } }
  );
  if (!response.ok) {
    throw new Error(`R2 ${key}: ${response.status} ${await response.text()}`);
  }
  return response.text();
};

const DOCUMENT_COLUMNS = `d.id, d.url, d.title, d.language, d.published_at, d.discovered_at, d.body_key,
  s.id as source_id, s.name as source_name, s.kind as source_kind, s.bloc, s.origin_group,
  s.country as source_country, s.language as source_language`;

type Row = Record<string, unknown>;

const recentDocuments = (database: string, options: Options): Row[] => {
  const since = Date.now() - options.hours * HOUR_MS;
  const rows = queryD1(
    database,
    `select ${DOCUMENT_COLUMNS} from document d join source s on s.id = d.source_id
     where d.body_key is not null and d.discovered_at >= ${since}
     and d.status in ('fetched', 'processing', 'processed', 'skipped', 'failed')
     order by d.discovered_at desc limit ${options.limit * 5}`
  );
  const match = options.match ? new RegExp(options.match, "iu") : null;
  return rows
    .filter((row) => !match || match.test(String(row.title ?? "")))
    .slice(0, options.limit);
};

const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  const stage = stageOf(options.stage);
  const { bucket } = stage;
  if (!bucket) {
    throw new Error(`No documents bucket known for ${options.stage}`);
  }
  const rows = recentDocuments(stage.database, options);
  const dir = path.join(localDir, "corpus", options.name);
  mkdirSync(dir, { recursive: true });
  for (const row of rows) {
    const body = await readBody(bucket, String(row.body_key));
    const doc = {
      id: row.id,
      url: row.url,
      title: row.title,
      language: row.language,
      publishedAt: row.published_at,
      discoveredAt: row.discovered_at,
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
    };
    writeFileSync(
      path.join(dir, `${String(row.id)}.json`),
      `${JSON.stringify(doc, null, 2)}\n`
    );
    console.log(String(row.source_name).padEnd(28), row.title);
  }
  console.log(`${rows.length} documents in ${dir}`);
};

await main();
