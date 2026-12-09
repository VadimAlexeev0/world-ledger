import type { Database } from "@world-ledger/db";
import { change, correction } from "@world-ledger/db/schema/ledger";
import type {
  ResolvedFinding,
  ResolvedFix,
  SentencePlace,
} from "@world-ledger/domain/contracts/audit";
import type {
  Edition,
  EditionSentence,
} from "@world-ledger/domain/contracts/story";
import { newId } from "@world-ledger/domain/ids";
import type { SubjectKind } from "@world-ledger/domain/vocabulary";
import { eq, sql } from "drizzle-orm";

import { correctionLine } from "../correction-lines";
import { runBatch } from "../statements";
import type { Statement } from "../statements";

// The auditor's write (architecture.md §4, `Ledger.audit`): one D1 batch per audited story. Safe
// fixes are applied at once, each beside a correction row holding what it changed, so the owner can
// undo it; every other finding becomes a proposed correction with its exact edit, for the owner to
// approve or reject. Keyed by the session and story, so a replay writes nothing.

export interface AuditWrite {
  // The auditor's session ID.
  sessionId: string;
  storyId: string;
  findings: ResolvedFinding[];
}

export interface AuditReceipt {
  seq: number;
  applied: number;
  proposed: number;
  touched: Partial<Record<SubjectKind, string[]>>;
  replayed: boolean;
}

export type AuditOutcome = { receipt: AuditReceipt } | { invalid: string[] };

export const auditKey = (sessionId: string, storyId: string) =>
  `audit:${sessionId}:${storyId}`;

// What an applied fix changed, kept on its correction row so an undo restores it exactly.
export type AppliedAuditEdit =
  | {
      fix: "prose";
      storyId: string;
      revision: number;
      at: SentencePlace;
      before: EditionSentence;
      after: EditionSentence[];
      // The correction's line in the feed, taken away by an undo.
      feedEntryId?: string;
    }
  | { fix: "retype"; entityId: string; before: string; after: string }
  | {
      fix: "describe";
      entityId: string;
      before: string | null;
      after: string;
    }
  | { fix: "relink"; claimId: string; otherId: string; relation: string }
  // The owner's own (learning.md §4): an assertion's speaker, and a claim's trust label.
  | {
      fix: "attribution";
      assertionId: string;
      before: { actorEntityId: string | null; actorLabel: string };
      after: { actorEntityId: string | null; actorLabel: string };
    }
  | {
      fix: "rejudge";
      claimId: string;
      assessmentId: string;
      before: { label: string | null; judgedKey: string | null };
      after: string;
    }
  // A story editor's reorganisation (owner, 9 Dec 2026): an event moved to another story, perhaps
  // one opened for it, and a story merged into the one edited, with the events it brought.
  | {
      fix: "regroup";
      eventId: string;
      fromStoryId: string;
      toStoryId: string;
      newStory: boolean;
    }
  | {
      fix: "story_merge";
      fromStoryId: string;
      intoStoryId: string;
      eventIds: string[];
    };

const REASON_WORDS = 12;

/** A revision reason readers can see: the finding's note, cut to whole words. */
export const reasonOf = (note: string) =>
  note
    .split(/\s+/u)
    .slice(0, REASON_WORDS)
    .join(" ")
    .replace(/[,;:]$/u, "");

const plainText = (text: string) =>
  text.replaceAll(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, "$<label>");

/**
 * The edition with each prose fix in place, last place first so earlier places keep their index.
 * A fix after publishing is a correction, dated, and reads apart from the editor's own revisions.
 */
export const patched = (
  edition: Edition,
  fixes: { fix: Extract<ResolvedFix, { kind: "prose" }>; note: string }[],
  at: number
): { edition: Edition; applied: Set<SentencePlace> } => {
  const next = structuredClone(edition);
  const applied = new Set<SentencePlace>();
  const order = fixes.toSorted(
    (a, b) => b.fix.at.block - a.fix.at.block || b.fix.at.index - a.fix.at.index
  );
  for (const { fix, note } of order) {
    const list =
      fix.at.list === "standfirst"
        ? next.standfirst
        : (() => {
            const block = next.blocks[fix.at.block];
            return block?.kind === "facts" || block?.kind === "analysis"
              ? block.sentences
              : null;
          })();
    // The edition moved on since the audit read it: that fix waits for the next audit.
    if (list?.[fix.at.index]?.text !== fix.before.text) {
      continue;
    }
    const revised = fix.after.map((s): EditionSentence => ({
      ...s,
      check: {
        status: "corrected",
        reason: reasonOf(note),
        before: plainText(fix.before.text),
        at,
      },
    }));
    list.splice(fix.at.index, 1, ...revised);
    applied.add(fix.at);
  }
  return { edition: next, applied };
};

const subjectOf = (finding: ResolvedFinding) => {
  const { fix } = finding;
  switch (fix?.kind) {
    case "merge": {
      return { kind: fix.record, id: fix.fromId };
    }
    case "move":
    case "relink": {
      return { kind: "claim" as const, id: fix.claimId };
    }
    case "hide": {
      return fix.subject;
    }
    case "retype": {
      return { kind: "entity" as const, id: fix.entityId };
    }
    default: {
      return finding.about[0] ?? null;
    }
  }
};

const replayed = async (
  db: Database,
  key: string
): Promise<AuditReceipt | null> => {
  const [row] = await db
    .select({
      seq: change.seq,
      touched: change.touched,
      receipt: change.receipt,
    })
    .from(change)
    .where(eq(change.key, key))
    .limit(1);
  if (!row) {
    return null;
  }
  return {
    seq: row.seq,
    applied: Number(row.receipt?.ids.applied ?? 0),
    proposed: Number(row.receipt?.ids.proposed ?? 0),
    touched: row.touched,
    replayed: true,
  };
};

export const currentEdition = async (db: Database, storyId: string) => {
  const [row] = await db.all<{ revision: number; body: string }>(sql`
    select e.revision, e.body from edition e join story s on s.id = e.subject_id
    where e.subject_kind = 'story' and e.subject_id = ${storyId}
      and e.revision = s.revision`);
  return row
    ? { revision: row.revision, edition: JSON.parse(row.body) as Edition }
    : null;
};

/** Applies the safe fixes and proposes the rest, as one batch. */
export const applyAudit = async (
  db: Database,
  write: AuditWrite
): Promise<AuditOutcome> => {
  const key = auditKey(write.sessionId, write.storyId);
  const first = await replayed(db, key);
  if (first) {
    return { receipt: first };
  }
  const statements: Statement[] = [];
  const touched: Partial<Record<SubjectKind, string[]>> = {
    story: [write.storyId],
  };
  const touch = (kind: SubjectKind, id: string) => {
    touched[kind] = [...new Set([...(touched[kind] ?? []), id])];
  };
  const record = (
    finding: ResolvedFinding,
    status: "applied" | "proposed",
    payload: unknown
  ) => {
    const subject =
      finding.fix?.kind === "prose"
        ? { kind: "story" as const, id: write.storyId }
        : subjectOf(finding);
    if (!subject) {
      return;
    }
    statements.push(
      db.insert(correction).values({
        id: newId("cor"),
        subjectKind: subject.kind,
        subjectId: subject.id,
        action: finding.fix?.kind === "hide" ? "hide" : "audit_edit",
        payload,
        status,
        author: write.sessionId,
        reason: `${finding.check}: ${finding.note}`,
        decidedAt: status === "applied" ? new Date() : null,
      }) as Statement
    );
  };

  const prose = write.findings.flatMap((f) =>
    f.safe && f.fix?.kind === "prose" ? [{ fix: f.fix, note: f.note, f }] : []
  );
  let applied = 0;
  let proposed = 0;
  // Prose fixes applied to the edition; one whose sentence changed since is proposed instead.
  const inPlace = new Set<ResolvedFinding>();
  const current =
    prose.length > 0 ? await currentEdition(db, write.storyId) : null;
  if (current) {
    const patch = patched(current.edition, prose, Date.now());
    if (patch.applied.size > 0) {
      statements.push(
        db.run(sql`update edition set body = ${JSON.stringify(patch.edition)}
          where subject_kind = 'story' and subject_id = ${write.storyId}
            and revision = ${current.revision}`) as Statement
      );
    }
    for (const { fix, note, f } of prose) {
      if (!patch.applied.has(fix.at)) {
        continue;
      }
      // Readers see the correction in the feed, by the reason shown beside the sentence.
      const line = correctionLine(db, {
        storyId: write.storyId,
        headline: reasonOf(note),
        claimIds: [...new Set(fix.after.flatMap((s) => s.cites))],
        sessionId: write.sessionId,
      });
      statements.push(line.statement);
      const edit: AppliedAuditEdit = {
        fix: "prose",
        storyId: write.storyId,
        revision: current.revision,
        at: fix.at,
        before: fix.before,
        after: fix.after,
        feedEntryId: line.id,
      };
      record(f, "applied", edit);
      inPlace.add(f);
      applied += 1;
    }
  }

  for (const f of write.findings) {
    const { fix } = f;
    if (inPlace.has(f)) {
      continue;
    }
    if (f.safe && fix?.kind === "retype") {
      statements.push(
        db.run(
          sql`update entity set type = ${fix.after} where id = ${fix.entityId}`
        ) as Statement
      );
      const edit: AppliedAuditEdit = {
        fix: "retype",
        entityId: fix.entityId,
        before: fix.before,
        after: fix.after,
      };
      record(f, "applied", edit);
      touch("entity", fix.entityId);
      applied += 1;
    } else if (f.safe && fix?.kind === "relink") {
      statements.push(
        db.run(sql`insert into claim_relation (claim_id, other_claim_id, kind)
          values (${fix.claimId}, ${fix.otherId}, ${fix.relation})
          on conflict do nothing`) as Statement
      );
      const edit: AppliedAuditEdit = {
        fix: "relink",
        claimId: fix.claimId,
        otherId: fix.otherId,
        relation: fix.relation,
      };
      record(f, "applied", edit);
      touch("claim", fix.claimId);
      applied += 1;
    } else {
      record(f, "proposed", { check: f.check, note: f.note, fix });
      proposed += 1;
    }
  }

  statements.push(
    db.insert(change).values({
      kind: "audit",
      actor: write.sessionId,
      key,
      touched,
      receipt: {
        ids: { applied: String(applied), proposed: String(proposed) },
        impact: {},
      },
    }) as Statement
  );
  await runBatch(db, statements);
  const done = await replayed(db, key);
  if (!done) {
    throw new Error("the audit was written but its change row is missing");
  }
  return { receipt: { ...done, replayed: false } };
};
