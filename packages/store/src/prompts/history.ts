import type { Database } from "@world-ledger/db";
import { promptVersion } from "@world-ledger/db/schema/playground";
import { promptLive, promptRevision } from "@world-ledger/db/schema/prompts";
import type {
  PromptEdit,
  RebaseConflict,
  RevisionKind,
} from "@world-ledger/db/schema/prompts";
import { newId } from "@world-ledger/ledger/ids";
import { and, asc, desc, eq, gt, inArray, max } from "drizzle-orm";

import { SHIPPED_PROMPTS, playgroundAgents } from "../playground/config";
import type { PlaygroundAgent } from "../playground/config";

// Every agent's prompt under version control (LEARNING-PLAN.md §6.1). A revision is the whole
// prompt; one per agent is live and production reads it at each session's start. Making a
// revision live, rolling back and importing the code's prompts are the only ways the live prompt
// changes, and each leaves a revision behind, so the history is a straight line.

export type Parts = Record<string, string>;
export const promptAgents = playgroundAgents;

export interface LiveRevision {
  id: string;
  n: number;
  parts: Parts;
  shipped: string;
}

/** The parts whose text differs between two prompts. */
export const changedParts = (from: Parts, to: Parts): string[] =>
  [...new Set([...Object.keys(from), ...Object.keys(to)])].filter(
    (part) => from[part] !== to[part]
  );

const occurrences = (text: string, find: string) =>
  find.length === 0 ? 0 : text.split(find).length - 1;

/**
 * A three-way merge, part by part. Where only one side changed a part, that side's text wins.
 * Where both did, the recorded edits of the change being carried are applied onto the other side:
 * an edit whose replacement is already there was folded in and is skipped; one whose text no
 * longer occurs exactly once is a conflict.
 */
export const mergeParts = (
  base: Parts,
  ours: Parts,
  theirs: Parts,
  carried: readonly PromptEdit[],
  onto: "ours" | "theirs"
): { parts: Parts; conflicts: RebaseConflict[] } => {
  const parts: Parts = {};
  const conflicts: RebaseConflict[] = [];
  for (const part of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const b = base[part];
    const o = ours[part];
    const t = theirs[part];
    if (o === t || t === undefined) {
      parts[part] = o ?? "";
    } else if (o === undefined || o === b) {
      parts[part] = t;
    } else if (t === b) {
      parts[part] = o;
    } else {
      let text = onto === "ours" ? o : t;
      const edits = carried.filter((e) => e.part === part);
      if (edits.length === 0) {
        conflicts.push({
          part,
          reason:
            "both sides changed this part, and no exact edit was recorded to carry across",
        });
      }
      for (const edit of edits) {
        if (edit.replace.length > 0 && text.includes(edit.replace)) {
          continue;
        }
        if (occurrences(text, edit.find) === 1) {
          text = text.replace(edit.find, () => edit.replace);
        } else {
          conflicts.push({
            part,
            reason: `"${edit.find.slice(0, 80)}" no longer occurs exactly once`,
          });
        }
      }
      parts[part] = text;
    }
  }
  return { parts, conflicts };
};

const nextN = async (db: Database, agent: string): Promise<number> => {
  const [row] = await db
    .select({ n: max(promptRevision.n) })
    .from(promptRevision)
    .where(eq(promptRevision.agent, agent));
  return (row?.n ?? 0) + 1;
};

export const liveRevision = async (
  db: Database,
  agent: PlaygroundAgent
): Promise<LiveRevision | null> => {
  const [row] = await db
    .select({
      id: promptRevision.id,
      n: promptRevision.n,
      parts: promptRevision.parts,
      shipped: promptRevision.shipped,
    })
    .from(promptLive)
    .innerJoin(promptRevision, eq(promptRevision.id, promptLive.revisionId))
    .where(eq(promptLive.agent, agent));
  return row ?? null;
};

/** A revision's text and number, to run it. */
export const revisionToRun = async (
  db: Database,
  id: string
): Promise<LiveRevision | null> => {
  const [row] = await db
    .select({
      id: promptRevision.id,
      n: promptRevision.n,
      parts: promptRevision.parts,
      shipped: promptRevision.shipped,
    })
    .from(promptRevision)
    .where(eq(promptRevision.id, id));
  return row ?? null;
};

const getRevision = async (db: Database, id: string) => {
  const [row] = await db
    .select()
    .from(promptRevision)
    .where(eq(promptRevision.id, id));
  return row ?? null;
};

/** The live pointer moved to a revision, and the one it replaces retired, in one batch. */
const goLive = (
  db: Database,
  agent: string,
  revisionId: string,
  previous: string | null,
  now: Date
) => [
  ...(previous
    ? [
        db
          .update(promptRevision)
          .set({ status: "retired", retiredAt: now })
          .where(eq(promptRevision.id, previous)),
      ]
    : []),
  db
    .insert(promptLive)
    .values({ agent, revisionId, since: now })
    .onConflictDoUpdate({
      target: promptLive.agent,
      set: { revisionId, since: now },
    }),
];

/** The playground's saved versions, from before version control, kept as drafts on r1. */
const importLegacy = async (
  db: Database,
  agent: PlaygroundAgent,
  parent: { id: string; parts: Parts; shipped: string }
) => {
  const legacy = await db
    .select()
    .from(promptVersion)
    .where(eq(promptVersion.agent, agent))
    .orderBy(asc(promptVersion.createdAt));
  let n = await nextN(db, agent);
  for (const v of legacy) {
    const parts = { ...parent.parts, ...v.parts };
    // oxlint-disable-next-line no-await-in-loop -- numbered in order
    await db
      .insert(promptRevision)
      .values({
        id: v.id,
        agent,
        n,
        parentId: parent.id,
        kind: v.author.startsWith("adv_") ? "advisor" : "edit",
        status: "draft",
        title: v.name,
        why: v.reason,
        parts,
        changed: changedParts(parent.parts, parts),
        shipped: parent.shipped,
        author: v.author,
        createdAt: v.createdAt,
      })
      .onConflictDoNothing();
    n += 1;
  }
};

/** The changes made live since a revision, in order: what a rebase carries across. */
const liveSince = (db: Database, agent: string, after: number) =>
  db
    .select({
      n: promptRevision.n,
      kind: promptRevision.kind,
      edits: promptRevision.edits,
      liveAt: promptRevision.liveAt,
    })
    .from(promptRevision)
    .where(
      and(
        eq(promptRevision.agent, agent),
        gt(promptRevision.n, after),
        inArray(promptRevision.status, ["live", "retired"])
      )
    )
    .orderBy(asc(promptRevision.n));

export type SyncOutcome =
  | { agent: PlaygroundAgent; did: "seeded" | "imported"; revision: string }
  | {
      agent: PlaygroundAgent;
      did: "conflict";
      revision: string;
      conflicts: RebaseConflict[];
    }
  | { agent: PlaygroundAgent; did: "nothing" };

/** An edit the live text still carries: one later rolled back is not carried into an import. */
const inEffect = (edit: PromptEdit, live: Parts) => {
  const text = live[edit.part] ?? "";
  return edit.replace.length > 0
    ? text.includes(edit.replace)
    : !text.includes(edit.find);
};

const syncAgent = async (
  db: Database,
  agent: PlaygroundAgent,
  code: { version: string; parts: object },
  now: Date
): Promise<SyncOutcome> => {
  const codeParts = { ...code.parts } as Parts;
  const live = await liveRevision(db, agent);
  if (!live) {
    const id = `pr_${agent}_${code.version}`;
    await db.batch([
      db
        .insert(promptRevision)
        .values({
          id,
          agent,
          n: 1,
          kind: "shipped",
          status: "live",
          title: `From the code: ${code.version}`,
          why: "The prompt production ran when version control began.",
          parts: codeParts,
          shipped: code.version,
          codeParts,
          author: "code",
          liveAt: now,
        })
        .onConflictDoNothing(),
      ...goLive(db, agent, id, null, now),
    ]);
    await importLegacy(db, agent, {
      id,
      parts: codeParts,
      shipped: code.version,
    });
    return { agent, did: "seeded", revision: id };
  }
  const [lastImport] = await db
    .select()
    .from(promptRevision)
    .where(
      and(eq(promptRevision.agent, agent), eq(promptRevision.kind, "shipped"))
    )
    .orderBy(desc(promptRevision.n))
    .limit(1);
  if (!lastImport || lastImport.shipped === code.version) {
    return { agent, did: "nothing" };
  }
  const since = await liveSince(db, agent, lastImport.n);
  const carried = since
    .flatMap((r) => r.edits ?? [])
    .filter((edit) => inEffect(edit, live.parts));
  const merged = mergeParts(
    lastImport.codeParts ?? lastImport.parts,
    live.parts,
    codeParts,
    carried,
    "theirs"
  );
  const id = `pr_${agent}_${code.version}`;
  const clean = merged.conflicts.length === 0;
  const kept = since.length;
  await db.batch([
    db
      .insert(promptRevision)
      .values({
        id,
        agent,
        n: await nextN(db, agent),
        parentId: live.id,
        kind: "shipped",
        status: clean ? "live" : "proposed",
        title: `From the code: ${code.version}`,
        why:
          kept === 0
            ? `The code's prompt set changed from ${lastImport.shipped} to ${code.version}.`
            : `The code's prompt set changed from ${lastImport.shipped} to ${code.version}; the ${kept === 1 ? "change" : `${kept} changes`} made live since were carried across.`,
        parts: merged.parts,
        changed: changedParts(live.parts, merged.parts),
        shipped: code.version,
        codeParts,
        author: "code",
        conflicts: clean ? null : merged.conflicts,
        liveAt: clean ? now : null,
      })
      .onConflictDoNothing(),
    ...(clean ? goLive(db, agent, id, live.id, now) : []),
  ]);
  return clean
    ? { agent, did: "imported", revision: id }
    : { agent, did: "conflict", revision: id, conflicts: merged.conflicts };
};

/**
 * Brings each agent's history up to the code: the first time, the code's prompts become r1, live,
 * with the playground's saved versions as drafts; when the code's prompt set has a new version, it
 * is imported on top of the live revision with every change made live since re-applied. A clean
 * import goes live, as a deploy always changed the prompts; one with conflicts waits as proposed.
 */
export const syncPromptHistory = async (
  db: Database,
  now: () => Date = () => new Date(),
  // The code's prompt sets; a test passes others to stand for a new version.
  shipped: Record<
    PlaygroundAgent,
    { version: string; parts: object }
  > = SHIPPED_PROMPTS
): Promise<SyncOutcome[]> => {
  const outcomes: SyncOutcome[] = [];
  for (const agent of promptAgents) {
    // oxlint-disable-next-line no-await-in-loop -- one agent at a time, each a few small reads
    outcomes.push(await syncAgent(db, agent, shipped[agent], now()));
  }
  return outcomes;
};

export interface NewRevision {
  agent: PlaygroundAgent;
  // The revision it starts from; the live one when absent.
  parentId?: string | null;
  parts: Parts;
  kind: Exclude<RevisionKind, "shipped" | "rollback">;
  status: "draft" | "proposed";
  title: string;
  why: string | null;
  author: string;
  edits?: PromptEdit[] | null;
  cases?: string[];
  evidence?: unknown;
}

/** A draft or proposed revision on top of its parent, with what it changes. */
export const saveRevision = async (
  db: Database,
  revision: NewRevision
): Promise<{ id: string; n: number; parts: Parts }> => {
  const parent = revision.parentId
    ? await getRevision(db, revision.parentId)
    : await liveRevision(db, revision.agent).then((live) =>
        live ? getRevision(db, live.id) : null
      );
  if (!parent) {
    throw new Error(`No prompt history for ${revision.agent} yet`);
  }
  // Every part the agent has: what the revision leaves out stays as its parent has it.
  const parts = { ...parent.parts, ...revision.parts };
  const id = newId("pr");
  const n = await nextN(db, revision.agent);
  await db.insert(promptRevision).values({
    id,
    agent: revision.agent,
    n,
    parentId: parent.id,
    kind: revision.kind,
    status: revision.status,
    title: revision.title,
    why: revision.why,
    parts,
    changed: changedParts(parent.parts, parts),
    edits: revision.edits ?? null,
    shipped: parent.shipped,
    author: revision.author,
    cases: revision.cases ?? [],
    evidence: revision.evidence ?? null,
  });
  return { id, n, parts };
};

export type Decision =
  | { ok: true; revision: string }
  | { ok: false; reason: string; conflicts?: RebaseConflict[] };

/**
 * A draft or proposed revision made live. When the live revision has moved since it was made, its
 * change is carried onto the live text first; a conflict stops it, and nothing changes.
 */
export const makeLive = async (
  db: Database,
  decision: { id: string; by: string; why: string },
  now: Date = new Date()
): Promise<Decision> => {
  const revision = await getRevision(db, decision.id);
  if (!revision) {
    return { ok: false, reason: "No such revision" };
  }
  if (revision.status !== "draft" && revision.status !== "proposed") {
    return {
      ok: false,
      reason: `A ${revision.status} revision cannot be made live; roll back to it instead`,
    };
  }
  const agent = revision.agent as PlaygroundAgent;
  const live = await liveRevision(db, agent);
  if (!live) {
    return { ok: false, reason: "No live revision to replace" };
  }
  let { parts } = revision;
  if (revision.parentId !== live.id) {
    const parent = revision.parentId
      ? await getRevision(db, revision.parentId)
      : null;
    const merged = mergeParts(
      parent?.parts ?? live.parts,
      live.parts,
      revision.parts,
      revision.edits ?? [],
      "ours"
    );
    if (merged.conflicts.length > 0) {
      await db
        .update(promptRevision)
        .set({ conflicts: merged.conflicts })
        .where(eq(promptRevision.id, revision.id));
      return {
        ok: false,
        reason: "The live prompt has changed where this revision changes it",
        conflicts: merged.conflicts,
      };
    }
    ({ parts } = merged);
  }
  await db.batch([
    db
      .update(promptRevision)
      .set({
        status: "live",
        parts,
        parentId: live.id,
        changed: changedParts(live.parts, parts),
        conflicts: null,
        decidedBy: decision.by,
        decidedWhy: decision.why,
        decidedAt: now,
        liveAt: now,
      })
      .where(eq(promptRevision.id, revision.id)),
    ...goLive(db, agent, revision.id, live.id, now),
  ]);
  return { ok: true, revision: revision.id };
};

/** An older revision's text made live again, as a new revision, so the history stays straight. */
export const rollBack = async (
  db: Database,
  decision: { to: string; by: string; why: string },
  now: Date = new Date()
): Promise<Decision> => {
  const target = await getRevision(db, decision.to);
  if (!target) {
    return { ok: false, reason: "No such revision" };
  }
  const agent = target.agent as PlaygroundAgent;
  const live = await liveRevision(db, agent);
  if (!live) {
    return { ok: false, reason: "No live revision to replace" };
  }
  if (live.id === target.id) {
    return { ok: false, reason: "That revision is already live" };
  }
  const id = newId("pr");
  await db.batch([
    db.insert(promptRevision).values({
      id,
      agent,
      n: await nextN(db, agent),
      parentId: live.id,
      kind: "rollback",
      status: "live",
      title: `Back to r${target.n}`,
      why: decision.why,
      parts: target.parts,
      changed: changedParts(live.parts, target.parts),
      shipped: target.shipped,
      author: decision.by,
      decidedBy: decision.by,
      decidedWhy: decision.why,
      decidedAt: now,
      liveAt: now,
    }),
    ...goLive(db, agent, id, live.id, now),
  ]);
  return { ok: true, revision: id };
};

export const rejectRevision = async (
  db: Database,
  decision: { id: string; by: string; why: string },
  now: Date = new Date()
): Promise<Decision> => {
  const revision = await getRevision(db, decision.id);
  if (
    !revision ||
    (revision.status !== "draft" && revision.status !== "proposed")
  ) {
    return {
      ok: false,
      reason: "Only a draft or proposed revision can be rejected",
    };
  }
  await db
    .update(promptRevision)
    .set({
      status: "rejected",
      decidedBy: decision.by,
      decidedWhy: decision.why,
      decidedAt: now,
    })
    .where(eq(promptRevision.id, decision.id));
  return { ok: true, revision: decision.id };
};
