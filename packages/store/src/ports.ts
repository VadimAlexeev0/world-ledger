import type { ReaderPorts } from "@world-ledger/agents/reader/ports";
import { renderWikidataHits } from "@world-ledger/agents/wikidata/search";
import type { Wikidata } from "@world-ledger/agents/wikidata/search";
import type { Database } from "@world-ledger/db";

import { candidates } from "./candidates";
import { readRecord } from "./records";
import { roster } from "./roster";
import { searchLedger } from "./search";

// The reader's view of the world, over D1 and Wikidata: what the pipeline's Workflow and local
// trials hand a reader session.

export const readerPorts = (db: Database, wikidata: Wikidata): ReaderPorts => ({
  roster: (doc) => roster(db, doc),
  candidates: (read, doc) => candidates(db, wikidata, read, doc),
  searchLedger: (query) => searchLedger(db, query),
  readRecord: (id) => readRecord(db, id),
  searchWikidata: async (query) => ({
    text: renderWikidataHits(await wikidata.search(query)),
    ids: [],
  }),
});
