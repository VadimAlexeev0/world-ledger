import type { WikidataHit } from "@world-ledger/agents/reader/ports";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import type { AuditOutcome, AuditWrite } from "@world-ledger/store/audit/apply";
import type {
  DecisionOutcome,
  DecisionRequest,
} from "@world-ledger/store/audit/decide";
import type {
  OwnerFixOutcome,
  OwnerFixRequest,
} from "@world-ledger/store/audit/owner-fix";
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
import type { PlaygroundSubject } from "@world-ledger/store/playground/records";
import type {
  ProfileOutcome,
  ProfileWrite,
} from "@world-ledger/store/profile/types";

import type { DirtyRow } from "./ledger/schedule";
import type { ScratchSql } from "./playground/scratch-d1";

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

/** The single writer (architecture.md §4): every ledger write goes through it. */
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
  // Entities marked for their editors, as after a filing.
  reprofile: (entityIds: string[]) => Promise<number>;
  // The owner's "Edit again": stories' editors start now; those held wait for their turn.
  reedit: (
    storyIds: string[]
  ) => Promise<{ started: string[]; waiting: string[] }>;
  // The auditor's findings: safe fixes applied, the rest proposed to the owner.
  audit: (write: AuditWrite) => Promise<AuditOutcome>;
  // The owner's approval or rejection of an auditor's proposal.
  decide: (request: DecisionRequest) => Promise<DecisionOutcome>;
  fix: (request: OwnerFixRequest) => Promise<OwnerFixOutcome>;
  reeditEntity: (entityId: string) => Promise<{ started: boolean }>;
}

export interface ReadDocumentParams {
  documentId: string;
}

/** One story editor session per story revision (architecture.md §6). */
export interface EditStoryParams {
  storyId: string;
  revision: number;
}

/** An audit the owner starts (architecture.md §6): one story, everything since the last, or a sample. */
export interface AuditParams {
  mode: "story" | "since" | "sample";
  storyId?: string;
  // Claims in a sample.
  size?: number;
  // The owner's user ID.
  requestedBy: string;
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

/** What a scratch ledger's seeding loaded, and how long it took (playground.md §3.2). */
export interface SeedReport {
  tables: Record<string, number>;
  migrateMs: number;
  loadMs: number;
  bytes: number;
}

/** A playground column's own ledger: statements as D1 runs them, seeding and emptying. */
export interface ScratchLedgerRpc extends ScratchSql, Rpc.DurableObjectBranded {
  seed: (snapshotId: string) => Promise<SeedReport>;
  wipe: () => Promise<void>;
}

/** A playground run: one snapshot of the ledger, then a Workflow for each column (playground.md §3). */
export interface PlaygroundRunParams {
  runId: string;
}

/** One playground column on its own scratch ledger, seeded from the run's snapshot. */
export interface PlaygroundColumnParams {
  runId: string;
  columnId: string;
  snapshotId: string;
  subject: PlaygroundSubject;
  // When the reader does not run but its kept filing is the snapshot: what that filing touched.
  touched?: { story: string[]; entity: string[] };
  // The advisor run to wake when the column ends.
  notify?: string;
}

/** The advisor tuning one agent's prompt toward a goal, round by round (playground.md §3.4). */
export interface AdvisorRunParams {
  advisorId: string;
}

/** The teacher's run (learning.md §6.2): its record is written before it starts. */
export interface TeacherRunParams {
  runId: string;
}

/** The owner's ledger action (design.md §13.7): save, start fresh, or restore a saved ledger. */
export type LedgerJobKind = "save" | "fresh" | "restore";

export interface LedgerJobParams {
  jobId: string;
  kind: LedgerJobKind;
  // The name to save the current ledger under.
  name: string;
  // The saved ledger to restore.
  restoreId?: string;
}
