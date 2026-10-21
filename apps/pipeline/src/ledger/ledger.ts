import { createDb } from "@world-ledger/db";
import type { Impact } from "@world-ledger/ledger/vocabulary";
import {
  correct as applyCorrection,
  correctionKey,
} from "@world-ledger/store/correct";
import type {
  CorrectionOutcome,
  CorrectionRequest,
} from "@world-ledger/store/correct";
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

import { editEntityInstance } from "../entity-editor/edit-entity";
import { EUROPE } from "../placement";
import { readingGate } from "../reader/gate";
import type { LedgerRpc, ReadyRow, SchedulingState } from "../rpc";
import { markDirty, marksOf, quietRows } from "./schedule";
import type { DirtyKind, DirtyRow } from "./schedule";

// The Ledger writer (ARCHITECTURE.md §4): one global object through which every ledger write goes,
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
  // Editors running, at most one per subject, and the last revision each subject's editor was given.
  `create table if not exists editing (
    kind text not null, id text not null, revision integer not null, started integer not null,
    primary key (kind, id))`,
  `create table if not exists revisions (
    kind text not null, id text not null, revision integer not null, primary key (kind, id))`,
];

// An editor run still marked as running after this long has died without saying so.
const EDIT_STALE_MS = 3 * 3_600_000;
// How long one look at the gate (switch, key, budget) holds for the subjects an alarm starts.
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
  // The last look at whether editors may start, kept for one alarm's worth of subjects.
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

  /**
   * An entity editor's write (ARCHITECTURE.md §6). It ends the entity's edit; an entity merged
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
          ? this.startEditStory(row)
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
    // After the starts: a subject that could not start yet is dirty again and needs its ring.
    const { next } = quietRows(this.dirtyRows(), now);
    if (next !== null) {
      await this.ctx.storage.setAlarm(next);
    }
  }

  /**
   * The story editor's start (AGENT-LOOP-PLAN.md §10, step 8). Once the EditStory Workflow exists,
   * this creates its instance, keyed by story and revision so starting twice is a no-op, notes the
   * story as being edited (at most one editor per story; a write during an edit marks it dirty
   * again) and returns true. Until then the story waits in `ready`.
   */
  // oxlint-disable-next-line class-methods-use-this -- the hook will start a Workflow through this.env
  private startEditStory(_row: DirtyRow): boolean {
    return false;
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

  /** Whether editors may start: one look at the gate serves an alarm's worth of subjects. */
  private async editorsMayStart(now: number): Promise<boolean> {
    if (!this.gate || now - this.gate.at > GATE_KEPT_MS) {
      const gate = await readingGate(this.env, createDb(this.env));
      this.gate = { at: now, open: gate.open };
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

  /** Marks what a filing touched, once per filing however often it is replayed. */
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
