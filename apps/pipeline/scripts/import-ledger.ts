// A dry run's ledger as SQL for a deployed stage's empty ledger (owner, 21 Oct 2026: production gets
// the reviewed trial so the owner can try it with the switch off). The dry run read documents pulled
// from that stage (scripts/pull-documents.ts), under the same IDs, through the same code, prompts and
// models, so its records stand as the stage's own:
//   - every ledger table, in an order that keeps foreign keys whole, with the search index;
//   - the sessions and their turns, so the console's cost and the day's budget count what was spent;
//   - each document's ending: filed ones processed, ones the reader turned away skipped, with why.
// Sources, documents and accounts are the stage's already, and are left alone. It refuses a ledger
// whose documents it cannot match, and writes the SQL for `wrangler d1 execute --remote --file`.
//
// usage: tsx scripts/import-ledger.ts --from .local/dry-4 --out <file.sql>
import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

// Parents before children, as the foreign keys run.
const LEDGER_TABLES = [
  "entity",
  "entity_alias",
  "topic",
  "story",
  "story_topic",
  "story_link",
  "event",
  "event_entity",
  "event_link",
  "claim",
  "assertion",
  "assessment",
  "claim_relation",
  "relation",
  "relation_claim",
  "marker",
  "correction",
  "edition",
  "change",
  "feed_entry",
  "agent_session",
  "agent_turn",
  "story_card",
] as const;

const quote = (value: SQLInputValue | undefined): string => {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  if (typeof value === "string") {
    return `'${value.replaceAll("'", "''")}'`;
  }
  return `X'${Buffer.from(value as Uint8Array).toString("hex")}'`;
};

const insertsOf = (
  table: string,
  rows: Record<string, SQLInputValue>[]
): string[] =>
  rows.map((row) => {
    const columns = Object.keys(row);
    return `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map((c) => quote(row[c])).join(", ")});`;
  });

const ledgerFile = (dir: string): string => {
  const folder = path.join(dir, "d1", "miniflare-D1DatabaseObject");
  const file = readdirSync(folder).find(
    (f) => f.endsWith(".sqlite") && f !== "metadata.sqlite"
  );
  if (!file) {
    throw new Error(`No ledger under ${folder}`);
  }
  return path.join(folder, file);
};

const from = flag("from");
const out = flag("out");
if (!(from && out)) {
  throw new Error("usage: --from <dry run dir> --out <file.sql>");
}
const db = new DatabaseSync(ledgerFile(from), { readOnly: true });
const all = (query: string) =>
  db.prepare(query).all() as Record<string, SQLInputValue>[];

const statements: string[] = [];
const counts: Record<string, number> = {};
// A run stopped part way leaves its last sessions open: they and their turns stay behind.
const ONLY: Partial<Record<(typeof LEDGER_TABLES)[number], string>> = {
  agent_session: "where ended_at is not null",
  agent_turn:
    "where session_id in (select id from agent_session where ended_at is not null)",
};
for (const table of LEDGER_TABLES) {
  const rows = all(`select * from "${table}" ${ONLY[table] ?? ""}`);
  counts[table] = rows.length;
  statements.push(...insertsOf(table, rows));
}

// The search index, from its content table: the importing stage builds its own index from these.
const search = all(
  "select c0 as kind, c1 as id, c2 as text from search_content order by id"
);
counts.search = search.length;
statements.push(...insertsOf("search", search));

// How each document ended: filed, or turned away by its reader with the reason it gave.
const endings =
  all(`select d.id, d.processed_at, s.status, s.outcome, s.ended_at
  from document d left join agent_session s
    on s.subject_kind = 'document' and s.subject_id = d.id and s.agent = 'reader'`);
const unended = endings.filter((e) => e.status === null);
if (unended.length > 0) {
  throw new Error(
    `Documents without a reader session: ${unended.map((e) => e.id).join(", ")}`
  );
}
for (const e of endings) {
  const skipped = e.status === "skipped";
  statements.push(
    `UPDATE "document" SET "status" = '${skipped ? "skipped" : "processed"}', "failure_reason" = ${skipped ? quote(e.outcome) : "NULL"}, "processed_at" = ${quote(e.processed_at ?? e.ended_at)} WHERE "id" = ${quote(e.id)} AND "status" = 'fetched';`
  );
}
counts.documents = endings.length;

// The stage must hold every document and source the ledger cites, or its foreign keys break.
const cited = all(
  "select distinct document_id as id from assertion where document_id is not null"
);
const sources = all(
  "select distinct source_id as id from assertion where source_id is not null"
);
writeFileSync(
  path.join(path.dirname(out), "import-check.sql"),
  [
    `select count(*) as documents_found, ${cited.length} as documents_cited from document where id in (${cited.map((c) => quote(c.id)).join(", ")});`,
    `select count(*) as sources_found, ${sources.length} as sources_cited from source where id in (${sources.map((s) => quote(s.id)).join(", ")});`,
  ].join("\n")
);
writeFileSync(out, `${statements.join("\n")}\n`);
console.log(JSON.stringify({ out, statements: statements.length, counts }));
