import type { EditorPorts } from "@world-ledger/agents/editor/ports";
import type { Database } from "@world-ledger/db";

import { readRecord } from "../records";
import { searchLedger } from "../search";

// The story editor's lookups over D1: what the EditStory Workflow and local trials hand a session.

export const editorPorts = (db: Database): EditorPorts => ({
  searchLedger: (query) => searchLedger(db, query),
  readRecord: (id) => readRecord(db, id),
});
