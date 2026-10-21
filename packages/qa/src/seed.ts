// Fills the local D1 with the reader's fixture ledger, as rows of the real ledger schema, so the
// local reader stack serves every view from D1 through the API (AGENT-LOOP-PLAN.md §11.4). No
// remote resource is touched. Auth tables are kept, so a local QA account survives a reseed.
//
// usage: pnpm --filter @world-ledger/qa seed [--as-captured]
//
// By default every record time (when a record was written: created, updated, feed entries) moves
// forward by the time since the fixtures were captured, so the local ledger reads as current. When
// things happened (event and claim times, publication dates) is left as captured, since the prose
// names those dates. --as-captured keeps every time as captured.
import { LOCAL_D1_DIR, localD1 } from "@world-ledger/db/local";
import {
  fixtureEditorial,
  fixtureRecords,
} from "@world-ledger/reader/fixtures/reader";

import { capturedAt, seedLedger } from "./seed-ledger.ts";

const HOUR_MS = 3_600_000;

const main = async (): Promise<void> => {
  const shift = process.argv.includes("--as-captured")
    ? 0
    : Date.now() - capturedAt;
  const local = await localD1(LOCAL_D1_DIR);
  try {
    await seedLedger(local, shift);
    console.log(
      `seeded ${LOCAL_D1_DIR}: ${fixtureRecords.stories.length} stories, ${fixtureRecords.events.length} events, ${fixtureRecords.claims.length} claims, ${fixtureRecords.entities.length} entities, ${fixtureEditorial.stories.length} editions${shift ? `; record times moved forward ${Math.round(shift / HOUR_MS)}h` : ""}`
    );
  } finally {
    await local.dispose();
  }
};

await main();
