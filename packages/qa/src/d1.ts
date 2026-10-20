// Runs one SQL statement against a stage's D1 and prints the rows as a tab-separated table.
//
// usage: pnpm --filter @world-ledger/qa d1 "<sql>" [stage]
import { queryD1, stageOf } from "./stage.ts";

const [sql, stageName = "canary"] = process.argv.slice(2);
if (!sql) {
  throw new Error('usage: d1 "<sql>" [stage]');
}
const rows = queryD1(stageOf(stageName).database, sql);
const [first] = rows;
if (first) {
  const columns = Object.keys(first);
  console.log(columns.join("\t"));
  for (const row of rows) {
    console.log(columns.map((c) => String(row[c])).join("\t"));
  }
} else {
  console.log("(no rows)");
}
