import type { EntityEditorPorts } from "@world-ledger/agents/entity-editor/ports";
import type {
  Wikidata,
  WikidataItems,
} from "@world-ledger/agents/wikidata/search";
import type { Database } from "@world-ledger/db";

import { readRecord } from "../records";
import { searchLedger } from "../search";
import { loadClaimRows, toDossierClaims } from "./claims";
import { loadDossier } from "./dossier";

// The entity editor's view of the world, over D1 and Wikidata: what the pipeline's Workflow and
// local trials hand an entity editor session.

export const entityEditorPorts = (
  db: Database,
  wikidata: Wikidata & WikidataItems
): EntityEditorPorts => ({
  dossier: (id) => loadDossier(db, wikidata, id),
  claims: async (ids) =>
    toDossierClaims(db, await loadClaimRows(db, ids), new Map()),
  searchLedger: (query) => searchLedger(db, query),
  readRecord: (id) => readRecord(db, id),
  searchWikidata: (query) => wikidata.search(query),
  wikidataItem: (qid) => wikidata.item(qid),
});
