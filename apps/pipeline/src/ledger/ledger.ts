import { createDb } from "@world-ledger/db";
import { story } from "@world-ledger/db/schema/ledger";
import type { Impact } from "@world-ledger/domain/vocabulary";
import { applyAudit, auditKey } from "@world-ledger/store/audit/apply";
import type { AuditOutcome, AuditWrite } from "@world-ledger/store/audit/apply";
import { decideProposal } from "@world-ledger/store/audit/decide";
import type {
  DecisionOutcome,
  DecisionRequest,
} from "@world-ledger/store/audit/decide";
import { ownerFix } from "@world-ledger/store/audit/owner-fix";
import type {
  OwnerFixOutcome,
  OwnerFixRequest,
} from "@world-ledger/store/audit/owner-fix";
import {
  correct as applyCorrection,
  correctionKey,
} from "@world-ledger/store/correct";
import type {
  CorrectionOutcome,
  CorrectionRequest,
} from "@world-ledger/store/correct";
import { editStory } from "@world-ledger/store/editing/edit";
import type { EditOutcome, StoryEdit } from "@world-ledger/store/editing/types";
import { fileDocument, filingKey } from "@world-ledger/store/filing/file";
import type {
  FileOptions,
  FileOutcome,
  Filing,
  FilingReceipt,
} from "@world-ledger/store/filing/types";
import { applyProfile } from "@world-ledger/store/profile/apply";
import type {
  ProfileOutcome,
  ProfileWrite,
} from "@world-ledger/store/profile/types";
import { DurableObject } from "cloudflare:workers";
import { eq } from "drizzle-orm";

import { stageBudget } from "../budget";
import { editEntityInstance } from "../entity-editor/edit-entity";
import { EUROPE } from "../placement";
import { hasModelKey } from "../reader/context";
import { editorsFollow } from "../reader/gate";
import type { LedgerRpc, ReadyRow, SchedulingState } from "../rpc";
import {
  READY_RETRY_MS,
  editHolds,
  editInstanceId,
  editorMayStart,
  higherImpact,
  markDirty,
  marksOf,
  quietRows,
} from "./schedule";
import type { DirtyKind, DirtyRow } from "./schedule";

// The Ledger writer (architecture.md §4): one global object through which every ledger write goes,
// so nothing races. Records live in D1; what the writer schedules lives in its own SQLite, private
// and strongly consistent: which stories and entities are dirty and since when, which are quiet
// enough for an editor, and which filings it has already marked.

const SCHEMA = [
  `create table if not exists dirty (
    kind text not null, id text not null, since integer not null, last integer not null,
    impact text not null, primary key (kind, id))`,
  `create table if not exists ready (
    kind text not null, id text not null, since integer not null, quiet_at integer not null,
    primary key (kind, id))`,
  `create table if not exists applied (
    key text primary key, seq integer not null, at integer not null)`,
  // Each story's last editor: its revision, when it started while it still runs, and the impact of
  // what waits for the next one.
  `create table if not exists edits (
    story_id text primary key, revision integer not null, started_at integer,
    waiting text not null default 'low')`,
  // Entity editors running, at most one per entity, and the last revision each entity's editor was given.
  `create table if not exists editing (
    kind text not null, id text not null, revision integer not null, started integer not null,
    primary key (kind, id))`,
  `create table if not exists revisions (
    kind text not null, id text not null, revision integer not null, primary key (kind, id))`,
];

// An entity editor run still marked as running after this long has died without saying so.
const EDIT_STALE_MS = 3 * 3_600_000;
// How long one look at the gate (switch, key, budget) holds for the entities an alarm starts.
const GATE_KEPT_MS = 60_000;

// How long a filing's key is remembered after it marked what it touched: far past any replay.
const APPLIED_KEPT_MS = 30 * 86_400_000;

interface DirtyRecord extends Record<string, SqlStorageValue> {
  kind: DirtyKind;
  id: string;
  since: number;
  last: number;
  impact: Impact;
}

interface EditingRecord extends Record<string, SqlStorageValue> {
  revision: number;
  started: number;
}

interface ReadyRecord extends Record<string, SqlStorageValue> {
  kind: DirtyKind;
  id: string;
  since: number;
  quiet_at: number;
}

export class Ledger extends DurableObject<Env> implements LedgerRpc {
  // Calls run one at a time: a D1 round trip lets another call in, and two filings must not
  // interleave between the freshness check and the write.
  private tail: Promise<unknown> = Promise.resolve();
  // The last look at whether entity editors may start, kept for one alarm's worth of entities.
  private gate: { at: number; open: boolean } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const statement of SCHEMA) {
      ctx.storage.sql.exec(statement);
    }
  }

  file(filing: Filing, options?: FileOptions): Promise<FileOutcome> {
    return this.serial(async () => {
      const outcome = await fileDocument(createDb(this.env), filing, options);
      if ("receipt" in outcome) {
        await this.markTouched(filingKey(filing.doc.id), outcome.receipt);
        this.announce(outcome.receipt.touched.story ?? []);
      }
      return outcome;
    });
  }

  /** Hides, deletes or undoes for the owner's tools and the auditor's safe fixes. */
  correct(request: CorrectionRequest): Promise<CorrectionOutcome> {
    return this.serial(async () => {
      const outcome = await applyCorrection(createDb(this.env), request);
      if ("receipt" in outcome && !outcome.receipt.replayed) {
        const { seq, touched } = outcome.receipt;
        // Its story goes back to its editor, as after a filing, at no new impact.
        await this.markTouched(correctionKey(request.key), {
          seq,
          ids: {},
          touched,
          impact: {},
          replayed: false,
          notes: [],
        });
        this.announce(touched.story ?? []);
      }
      return outcome;
    });
  }

  /** A story editor's result: one batch, then the story is free for its next editor. */
  edit(edit: StoryEdit): Promise<EditOutcome> {
    return this.serial(async () => {
      const outcome = await editStory(createDb(this.env), edit);
      if ("receipt" in outcome) {
        const stories = outcome.receipt.touched.story ?? [];
        await this.afterEdit(edit, stories);
        this.announce(stories);
      }
      return outcome;
    });
  }

  /**
   * The auditor's findings (architecture.md §6). Pages refresh; a story whose evidence the audit
   * changed (an added claim link, an entity's type) goes back to its editor to be judged again,
   * while prose fixes alone need no editor.
   */
  audit(write: AuditWrite): Promise<AuditOutcome> {
    return this.serial(async () => {
      const outcome = await applyAudit(createDb(this.env), write);
      if ("receipt" in outcome && !outcome.receipt.replayed) {
        const { seq, touched } = outcome.receipt;
        if (touched.claim || touched.entity) {
          await this.markTouched(auditKey(write.sessionId, write.storyId), {
            seq,
            ids: {},
            touched,
            impact: {},
            replayed: false,
            notes: [],
          });
        }
        this.announce(touched.story ?? []);
      }
      return outcome;
    });
  }

  /** The owner's precise correction (learning.md §4): what it changed goes back to its editors. */
  fix(request: OwnerFixRequest): Promise<OwnerFixOutcome> {
    return this.serial(async () => {
      const outcome = await ownerFix(createDb(this.env), request);
      if ("receipt" in outcome && !outcome.receipt.replayed) {
        const { seq, touched } = outcome.receipt;
        await this.markTouched(`fix:${request.key}`, {
          seq,
          ids: {},
          touched,
          impact: {},
          replayed: false,
          notes: [],
        });
        this.announce(touched.story ?? []);
      }
      return outcome;
    });
  }

  /** The owner's decision on an auditor's proposal: what it changed goes back to its editors. */
  decide(request: DecisionRequest): Promise<DecisionOutcome> {
    return this.serial(async () => {
      const outcome = await decideProposal(createDb(this.env), request);
      if ("receipt" in outcome && !outcome.receipt.replayed) {
        const { seq, touched } = outcome.receipt;
        await this.markTouched(`decide:${request.key}`, {
          seq,
          ids: {},
          touched,
          impact: {},
          replayed: false,
          notes: [],
        });
        this.announce(touched.story ?? []);
      }
      return outcome;
    });
  }

  /**
   * The owner's "Edit again": each story's editor starts now, not after a quiet spell. A story
   * whose editor still runs, or that the gate holds, waits in `ready` and starts when it can.
   */
  /**
   * The owner's "Redo with my note" on an entity: its editor starts now, the gate looked at afresh
   * since the owner's request has just opened it. Busy or shut, it waits a quiet spell.
   */
  reeditEntity(entityId: string): Promise<{ started: boolean }> {
    return this.serial(async () => {
      const now = Date.now();
      const { sql } = this.ctx.storage;
      const revisionOf = () =>
        sql
          .exec<{ revision: number }>(
            "select revision from revisions where kind = 'entity' and id = ?",
            entityId
          )
          .toArray()[0]?.revision ?? 0;
      const before = revisionOf();
      this.gate = null;
      await this.startEditEntity({
        kind: "entity",
        id: entityId,
        since: now,
        last: now,
        impact: "medium",
      });
      return { started: revisionOf() > before };
    });
  }

  reedit(
    storyIds: string[]
  ): Promise<{ started: string[]; waiting: string[] }> {
    return this.serial(async () => {
      const now = Date.now();
      const { sql } = this.ctx.storage;
      const started: string[] = [];
      const waiting: string[] = [];
      for (const id of storyIds) {
        // oxlint-disable-next-line no-await-in-loop -- each start reads the gate and the story
        const ok = await this.startEditStory({
          kind: "story",
          id,
          since: now,
          last: now,
          impact: "medium",
        });
        if (ok) {
          started.push(id);
          continue;
        }
        waiting.push(id);
        sql.exec(
          `insert into ready (kind, id, since, quiet_at) values ('story', ?, ?, ?)
           on conflict (kind, id) do update set quiet_at = excluded.quiet_at`,
          id,
          now,
          now
        );
      }
      if (waiting.length > 0) {
        const at = now + READY_RETRY_MS;
        const current = await this.ctx.storage.getAlarm();
        if (current === null || at < current) {
          await this.ctx.storage.setAlarm(at);
        }
      }
      return { started, waiting };
    });
  }

  /**
   * Entities for their editors, as a filing that touched them would leave them: dirty, looked at
   * after the quiet spell (owner's requests through the database: a trial's entities on production).
   */
  reprofile(entityIds: string[]): Promise<number> {
    return this.serial(async () => {
      for (const id of entityIds) {
        // oxlint-disable-next-line no-await-in-loop -- one row and one alarm check each
        await this.markEntity(id);
      }
      return entityIds.length;
    });
  }

  /** An editor ended without writing: the story is free, and waits if it was touched meanwhile. */
  release(storyId: string, revision: number): Promise<void> {
    return this.serial(async () => {
      this.ctx.storage.sql.exec(
        "update edits set started_at = null where story_id = ? and revision = ?",
        storyId,
        revision
      );
      await this.startWaiting(storyId);
    });
  }

  /**
   * An entity editor's write (architecture.md §6). It ends the entity's edit; an entity merged
   * into another because they share a Wikidata ID leaves the survivor dirty, for its own editor.
   */
  profile(write: ProfileWrite): Promise<ProfileOutcome> {
    return this.serial(async () => {
      const outcome = await applyProfile(createDb(this.env), write);
      const merged = "receipt" in outcome ? outcome.receipt.mergedInto : null;
      if (merged && "receipt" in outcome && !outcome.receipt.replayed) {
        await this.markEntity(merged);
      }
      this.entityEditEnded(write.entityId, write.revision);
      return outcome;
    });
  }

  /** An entity editor run that ended without writing: the entity may have its editor again. */
  entityEditEnded(entityId: string, revision: number): void {
    this.ctx.storage.sql.exec(
      "delete from editing where kind = 'entity' and id = ? and revision = ?",
      entityId,
      revision
    );
  }

  async scheduling(): Promise<SchedulingState> {
    const ready = this.ctx.storage.sql
      .exec<ReadyRecord>("select kind, id, since, quiet_at from ready")
      .toArray()
      .map((row): ReadyRow => ({
        kind: row.kind,
        id: row.id,
        since: row.since,
        quietAt: row.quiet_at,
      }));
    return {
      dirty: this.dirtyRows(),
      ready,
      alarm: await this.ctx.storage.getAlarm(),
    };
  }

  /** Records which dirty subjects are quiet enough for an editor, and rings again for the rest. */
  async alarm(): Promise<void> {
    const now = Date.now();
    const { sql } = this.ctx.storage;
    const { due } = quietRows(this.dirtyRows(), now);
    for (const row of due) {
      sql.exec("delete from dirty where kind = ? and id = ?", row.kind, row.id);
      const started =
        row.kind === "story"
          ? // oxlint-disable-next-line no-await-in-loop -- each start reads the gate and the story
            await this.startEditStory(row)
          : // oxlint-disable-next-line no-await-in-loop -- one subject at a time, each with its own row
            await this.startEditEntity(row);
      if (!started) {
        sql.exec(
          `insert into ready (kind, id, since, quiet_at) values (?, ?, ?, ?)
           on conflict (kind, id) do update set quiet_at = excluded.quiet_at`,
          row.kind,
          row.id,
          row.since,
          now
        );
      }
    }
    sql.exec("delete from applied where at < ?", now - APPLIED_KEPT_MS);
    const retry = await this.retryWaitingStories(due);
    // After the starts: an entity that could not start yet is dirty again and needs its ring.
    const { next } = quietRows(this.dirtyRows(), now);
    const ring = [next, retry].filter((t): t is number => t !== null);
    if (ring.length > 0) {
      await this.ctx.storage.setAlarm(Math.min(...ring));
    }
  }

  /**
   * The story editor's start (architecture.md §4): one EditStory instance per story revision, so
   * starting twice is a no-op. At most one editor per story: while one runs, the story waits in
   * `ready` and starts again when the editor ends. The gate holds it too: a model key, the owner's
   * switch, and at the daily cap only high-impact news. A story no longer in the ledger is dropped.
   */
  private async startEditStory(row: DirtyRow): Promise<boolean> {
    const now = Date.now();
    const { sql } = this.ctx.storage;
    const [last] = sql
      .exec<{ revision: number; started_at: number | null; waiting: Impact }>(
        "select revision, started_at, waiting from edits where story_id = ?",
        row.id
      )
      .toArray();
    const running =
      last?.started_at === null || last === undefined
        ? null
        : { startedAt: last.started_at };
    const impact = higherImpact(last?.waiting, row.impact);
    if (editHolds(running, now) || !(await this.editorGateOpen(impact))) {
      sql.exec(
        `insert into edits (story_id, revision, started_at, waiting) values (?, 0, null, ?)
         on conflict (story_id) do update set waiting = excluded.waiting`,
        row.id,
        impact
      );
      return false;
    }
    const db = createDb(this.env);
    const [current] = await db
      .select({ revision: story.revision, mergedInto: story.mergedInto })
      .from(story)
      .where(eq(story.id, row.id))
      .limit(1);
    if (!current || current.mergedInto) {
      return true;
    }
    const revision = Math.max(current.revision, last?.revision ?? 0) + 1;
    // An instance that already exists was started before: the edit is under way either way.
    await this.env.EDIT_STORY.create({
      id: editInstanceId(row.id, revision),
      params: { storyId: row.id, revision },
      locationHint: EUROPE.locationHint,
    }).catch(() => null);
    sql.exec(
      `insert into edits (story_id, revision, started_at, waiting) values (?, ?, ?, 'low')
       on conflict (story_id) do update
         set revision = excluded.revision, started_at = excluded.started_at, waiting = 'low'`,
      row.id,
      revision,
      now
    );
    return true;
  }

  private async editorGateOpen(impact: Impact): Promise<boolean> {
    const db = createDb(this.env);
    const [live, budget, hasKey] = await Promise.all([
      editorsFollow(db),
      stageBudget(this.env, db),
      hasModelKey(this.env, db),
    ]);
    return editorMayStart(
      {
        hasKey,
        live,
        budgetReached: budget.reached,
      },
      impact
    );
  }

  /** Stories waiting for their editor, tried again; when to ring next if any still wait. */
  private async retryWaitingStories(
    justTried: readonly DirtyRow[]
  ): Promise<number | null> {
    const tried = new Set(
      justTried.filter((r) => r.kind === "story").map((r) => r.id)
    );
    const waiting = this.ctx.storage.sql
      .exec<ReadyRecord>(
        "select kind, id, since, quiet_at from ready where kind = 'story'"
      )
      .toArray()
      .filter((r) => !tried.has(r.id));
    for (const r of waiting) {
      // oxlint-disable-next-line no-await-in-loop -- one start at a time, each reading the gate
      await this.startWaiting(r.id);
    }
    const still = this.ctx.storage.sql
      .exec("select 1 from ready where kind = 'story'")
      .toArray().length;
    return still > 0 ? Date.now() + READY_RETRY_MS : null;
  }

  /** Starts a story's editor if the story waits in `ready`; true when it no longer waits. */
  private async startWaiting(storyId: string): Promise<boolean> {
    const { sql } = this.ctx.storage;
    const [row] = sql
      .exec<ReadyRecord>(
        "select kind, id, since, quiet_at from ready where kind = 'story' and id = ?",
        storyId
      )
      .toArray();
    if (!row) {
      return true;
    }
    const started = await this.startEditStory({
      kind: "story",
      id: row.id,
      since: row.since,
      last: row.quiet_at,
      impact: "low",
    });
    if (started) {
      sql.exec("delete from ready where kind = 'story' and id = ?", storyId);
    }
    return started;
  }

  /**
   * After an edition: the story is free; stories merged into it leave the queue, and since their
   * events are new to it, it goes dirty again for its next editor, as does each story given or
   * opened for an event moved out.
   */
  private async afterEdit(edit: StoryEdit, touched: string[]) {
    const { sql } = this.ctx.storage;
    sql.exec(
      "update edits set started_at = null where story_id = ? and revision <= ?",
      edit.storyId,
      edit.revision
    );
    const mergedAway = new Set(
      edit.merges.filter((m) => m.kind === "story").map((m) => m.fromId)
    );
    for (const id of mergedAway) {
      sql.exec("delete from dirty where kind = 'story' and id = ?", id);
      sql.exec("delete from ready where kind = 'story' and id = ?", id);
    }
    // A story that merged others writes them in; one that took a moved event, or was opened for
    // it, writes it in too (owner, 9 Dec 2026: the editor reorganises stories).
    const again = [
      ...(mergedAway.size > 0 ? [edit.storyId] : []),
      ...touched.filter((id) => id !== edit.storyId && !mergedAway.has(id)),
    ];
    if (again.length > 0) {
      const now = Date.now();
      const rows = this.dirtyRows();
      for (const id of again) {
        const row = markDirty(
          rows.find((r) => r.kind === "story" && r.id === id),
          { kind: "story", id, impact: "medium" },
          now
        );
        sql.exec(
          `insert into dirty (kind, id, since, last, impact) values (?, ?, ?, ?, ?)
           on conflict (kind, id) do update set last = excluded.last, impact = excluded.impact`,
          row.kind,
          row.id,
          row.since,
          row.last,
          row.impact
        );
      }
      const { next } = quietRows(this.dirtyRows(), now);
      if (next !== null) {
        await this.ctx.storage.setAlarm(next);
      }
    }
    await this.startWaiting(edit.storyId);
  }

  /**
   * The entity editor's start: an EditEntity Workflow keyed by entity and revision, so starting twice
   * is a no-op, and at most one per entity. While one runs, or while the gate is shut (switch off, no
   * key, the day's budget spent: entity editors never run past the cap), the entity goes back to
   * dirty and is looked at after another quiet spell. Always handled, so never left in `ready`.
   */
  private async startEditEntity(row: DirtyRow): Promise<boolean> {
    const { sql } = this.ctx.storage;
    const now = Date.now();
    const [running] = sql
      .exec<EditingRecord>(
        "select revision, started from editing where kind = 'entity' and id = ?",
        row.id
      )
      .toArray();
    const busy = running !== undefined && now - running.started < EDIT_STALE_MS;
    if (busy || !(await this.editorsMayStart(now))) {
      this.redirty(row, now);
      return true;
    }
    const [last] = sql
      .exec<{ revision: number }>(
        "select revision from revisions where kind = 'entity' and id = ?",
        row.id
      )
      .toArray();
    const revision = (last?.revision ?? 0) + 1;
    try {
      await this.env.EDIT_ENTITY.create({
        id: editEntityInstance(row.id, revision),
        params: { entityId: row.id, revision },
      });
    } catch {
      // Not started (the engine refused or the instance exists): looked at again later.
      this.redirty(row, now);
      return true;
    }
    sql.exec(
      `insert into revisions (kind, id, revision) values ('entity', ?, ?)
       on conflict (kind, id) do update set revision = excluded.revision`,
      row.id,
      revision
    );
    sql.exec(
      "insert or replace into editing (kind, id, revision, started) values ('entity', ?, ?, ?)",
      row.id,
      revision,
      now
    );
    return true;
  }

  /**
   * Whether entity editors may start: a model key, the switch on or the owner's "Read now" still
   * followed, and the day's budget unspent. One look serves an alarm's worth of subjects.
   */
  private async editorsMayStart(now: number): Promise<boolean> {
    if (!this.gate || now - this.gate.at > GATE_KEPT_MS) {
      const db = createDb(this.env);
      const [follow, budget, hasKey] = await Promise.all([
        editorsFollow(db, new Date(now)),
        stageBudget(this.env, db),
        hasModelKey(this.env, db),
      ]);
      this.gate = {
        at: now,
        open: hasKey && follow && !budget.reached,
      };
    }
    return this.gate.open;
  }

  /** A subject that cannot have its editor yet waits another quiet spell. */
  private redirty(row: DirtyRow, now: number): void {
    this.ctx.storage.sql.exec(
      `insert into dirty (kind, id, since, last, impact) values (?, ?, ?, ?, ?)
       on conflict (kind, id) do update set last = excluded.last`,
      row.kind,
      row.id,
      row.since,
      now,
      row.impact
    );
  }

  /** Marks one entity dirty, as a filing that touched it would. */
  private async markEntity(id: string): Promise<void> {
    const now = Date.now();
    const existing = this.dirtyRows().find(
      (r) => r.kind === "entity" && r.id === id
    );
    const row = markDirty(existing, { kind: "entity", id, impact: "low" }, now);
    this.redirty(row, now);
    const { next } = quietRows(this.dirtyRows(), now);
    const current = await this.ctx.storage.getAlarm();
    if (next !== null && (current === null || next < current)) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  private dirtyRows(): DirtyRow[] {
    return this.ctx.storage.sql
      .exec<DirtyRecord>("select kind, id, since, last, impact from dirty")
      .toArray()
      .map((row) => ({ ...row }));
  }

  /** Open pages learn which stories changed; a ping that fails never fails the write. */
  private announce(stories: string[]) {
    if (stories.length === 0) {
      return;
    }
    const ping = async () => {
      try {
        await this.env.FEED_HUB.getByName("global", EUROPE).ping(stories);
      } catch {
        // Pages that miss a ping catch up on their next read.
      }
    };
    this.ctx.waitUntil(ping());
  }

  /** Marks what a filing touched, once per filing however often it is replayed. */
  private async markTouched(key: string, receipt: FilingReceipt) {
    const { sql } = this.ctx.storage;
    const now = Date.now();
    if (sql.exec("select 1 from applied where key = ?", key).toArray().length) {
      return;
    }
    const existing = new Map(
      this.dirtyRows().map((row) => [`${row.kind} ${row.id}`, row])
    );
    for (const mark of marksOf(receipt)) {
      const row = markDirty(existing.get(`${mark.kind} ${mark.id}`), mark, now);
      sql.exec(
        `insert into dirty (kind, id, since, last, impact) values (?, ?, ?, ?, ?)
         on conflict (kind, id) do update
           set last = excluded.last, impact = excluded.impact`,
        row.kind,
        row.id,
        row.since,
        row.last,
        row.impact
      );
    }
    sql.exec(
      "insert into applied (key, seq, at) values (?, ?, ?)",
      key,
      receipt.seq,
      now
    );
    const { next } = quietRows(this.dirtyRows(), now);
    const current = await this.ctx.storage.getAlarm();
    if (next !== null && (current === null || next < current)) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  private async serial<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    const lock = Promise.withResolvers<null>();
    this.tail = lock.promise;
    try {
      await previous;
      return await work();
    } finally {
      lock.resolve(null);
    }
  }
}
