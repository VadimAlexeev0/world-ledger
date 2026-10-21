import type { WikidataHit } from "@world-ledger/agent/reader/ports";
import type { WikidataItem } from "@world-ledger/ledger/wikidata";
import type {
  CorrectionOutcome,
  CorrectionRequest,
} from "@world-ledger/store/correct";
import type { EditOutcome, StoryEdit } from "@world-ledger/store/editing/types";
import type {
  FileOptions,
  FileOutcome,
  Filing,
} from "@world-ledger/store/filing/types";
import type {
  ProfileOutcome,
  ProfileWrite,
} from "@world-ledger/store/profile/types";

import type { DirtyRow } from "./ledger/schedule";

// The Durable Objects' RPC surfaces and the Workflows' parameters, typed for the infra stack's
// bindings.

export interface FeedHubRpc extends Rpc.DurableObjectBranded {
  fetch: (request: Request) => Response | Promise<Response>;
  ping: (stories?: string[]) => void;
}

export interface ReadyRow {
  kind: DirtyRow["kind"];
  id: string;
  since: number;
  quietAt: number;
}

export interface SchedulingState {
  dirty: DirtyRow[];
  // Quiet long enough for an editor, waiting for one to start.
  ready: ReadyRow[];
  alarm: number | null;
}

/** The single writer (ARCHITECTURE.md §4): every ledger write goes through it. */
export interface LedgerRpc extends Rpc.DurableObjectBranded {
  file: (filing: Filing, options?: FileOptions) => Promise<FileOutcome>;
  correct: (request: CorrectionRequest) => Promise<CorrectionOutcome>;
  // An entity editor's write: its profile, relation upkeep, identity and enrichment.
  profile: (write: ProfileWrite) => Promise<ProfileOutcome>;
  // An entity editor run ended without writing (skipped or failed): the entity may be edited again.
  entityEditEnded: (entityId: string, revision: number) => void;
  scheduling: () => Promise<SchedulingState>;
  // A story editor's judgements, merges and edition; release frees the story when an editor ends
  // without writing.
  edit: (edit: StoryEdit) => Promise<EditOutcome>;
  release: (storyId: string, revision: number) => Promise<void>;
}

export interface ReadDocumentParams {
  documentId: string;
}

/** One story editor session per story revision (ARCHITECTURE.md §6). */
export interface EditStoryParams {
  storyId: string;
  revision: number;
}

/** One entity editor run per entity revision, keyed by both. */
export interface EditEntityParams {
  entityId: string;
  revision: number;
}

/** Wikidata for every reader: one request at a time across the pipeline, each name asked once a month. */
export interface WikidataRpc extends Rpc.DurableObjectBranded {
  search: (query: string, language?: string) => Promise<WikidataHit[]>;
  // An item's facts for the entity editor, each item read once a month.
  item: (qid: string) => Promise<WikidataItem | null>;
}
