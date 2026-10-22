import type { Database } from "@world-ledger/db";
import { ownerCase, teacherRun } from "@world-ledger/db/schema/cases";
import { promptRevision } from "@world-ledger/db/schema/prompts";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import type { PlaygroundAgent } from "../playground/config";
import { CASE_AGENT, unreadCounts } from "./teacher";

// Self-regulation (LEARNING-PLAN.md §8): when the learning loop starts the teacher on its own, and
// how often each kind of flag turns out right. The teacher starts on five new cases about one
// agent, on a live lesson whose fault came back twice, or once a week while any case waits.

// A kind of flag is tuned when fewer than half its verdicts confirm it, after this many.
export const FLAG_DECISIONS = 10;
export const FLAG_PRECISION = 0.5;
// Two recurrences put a live lesson back with the teacher.
export const RECURRENCES = 2;
const NEW_CASES = 5;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// After a run of its own, the loop waits this long before another, so a failing run is not
// retried every five minutes.
const BACKOFF_MS = 6 * 60 * 60 * 1000;
const FLAG_CASES = 2000;

/** The kind of flag a flag case decided, from what it captured. */
export const flagKindOf = (before: unknown): string | null => {
  const parsed = z
    .object({ flag: z.object({ kind: z.string() }) })
    .safeParse(before);
  return parsed.success ? parsed.data.flag.kind : null;
};

export interface FlagPrecision {
  kind: string;
  confirmed: number;
  dismissed: number;
  tuned: boolean;
}

/** Confirmed against dismissed, per kind of flag, most decided first. */
export const flagPrecision = (
  cases: readonly { action: string; before: unknown }[]
): FlagPrecision[] => {
  const kinds = new Map<string, { confirmed: number; dismissed: number }>();
  for (const c of cases) {
    if (c.action !== "flag_confirm" && c.action !== "flag_dismiss") {
      continue;
    }
    const kind = flagKindOf(c.before) ?? "unknown";
    const k = kinds.get(kind) ?? { confirmed: 0, dismissed: 0 };
    if (c.action === "flag_confirm") {
      k.confirmed += 1;
    } else {
      k.dismissed += 1;
    }
    kinds.set(kind, k);
  }
  return [...kinds.entries()]
    .map(([kind, k]) => {
      const decisions = k.confirmed + k.dismissed;
      return {
        kind,
        ...k,
        tuned:
          decisions >= FLAG_DECISIONS &&
          k.confirmed / decisions < FLAG_PRECISION,
      };
    })
    .toSorted(
      (a, b) => b.confirmed + b.dismissed - (a.confirmed + a.dismissed)
    );
};

/** The kinds of flag the owner dismisses more often than confirms: the teacher is told of them. */
export const tunedFlags = async (db: Database) => {
  const rows = await db
    .select({ action: ownerCase.action, before: ownerCase.before })
    .from(ownerCase)
    .where(
      and(
        eq(ownerCase.status, "done"),
        inArray(ownerCase.action, ["flag_confirm", "flag_dismiss"])
      )
    )
    .orderBy(desc(ownerCase.createdAt))
    .limit(FLAG_CASES);
  return flagPrecision(rows).filter((f) => f.tuned);
};

/** Live lessons whose fault came back, with how often, since each went live. */
const reopenedLessons = async (db: Database) => {
  const live = await db
    .select({
      agent: promptRevision.agent,
      n: promptRevision.n,
      title: promptRevision.title,
      cases: promptRevision.cases,
      liveAt: promptRevision.liveAt,
    })
    .from(promptRevision)
    .where(
      and(eq(promptRevision.kind, "lesson"), eq(promptRevision.status, "live"))
    );
  const out: {
    agent: PlaygroundAgent;
    n: number;
    title: string;
    recurrences: number;
  }[] = [];
  for (const lesson of live) {
    if (!lesson.liveAt || lesson.cases.length === 0) {
      continue;
    }
    const agent = lesson.agent as PlaygroundAgent;
    // oxlint-disable-next-line no-await-in-loop -- a lesson live per agent, three at most
    const faults = await db
      .selectDistinct({ fault: ownerCase.fault })
      .from(ownerCase)
      .where(inArray(ownerCase.id, lesson.cases));
    // oxlint-disable-next-line no-await-in-loop -- as above
    const since = await db
      .select({ id: ownerCase.id })
      .from(ownerCase)
      .where(
        and(
          eq(ownerCase.status, "done"),
          eq(ownerCase.agent, CASE_AGENT[agent]),
          isNull(ownerCase.seenBy),
          gt(ownerCase.createdAt, lesson.liveAt),
          inArray(
            ownerCase.fault,
            faults.map((f) => f.fault)
          )
        )
      );
    out.push({
      agent,
      n: lesson.n,
      title: lesson.title,
      recurrences: since.length,
    });
  }
  return out;
};

/**
 * Why the loop would start the teacher now, or null. Never while a run is open, nor within a few
 * hours of the last run of its own; the owner's own runs and trials do not hold it back.
 */
export const selfStartReason = async (
  db: Database,
  now: number = Date.now()
): Promise<string | null> => {
  const runs = await db
    .select({
      status: teacherRun.status,
      startedBy: teacherRun.startedBy,
      trial: teacherRun.trial,
      startedAt: teacherRun.startedAt,
    })
    .from(teacherRun)
    .orderBy(desc(teacherRun.startedAt))
    .limit(20);
  if (runs.some((r) => r.status === "running" || r.status === "replaying")) {
    return null;
  }
  const lastSelf = runs.find((r) => r.startedBy === "self");
  if (lastSelf && now - lastSelf.startedAt.getTime() < BACKOFF_MS) {
    return null;
  }
  const counts = await unreadCounts(db);
  const waiting = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0);
  if (waiting === 0) {
    return null;
  }
  const [busiest] = Object.entries(counts).toSorted(
    ([, a], [, b]) => (b ?? 0) - (a ?? 0)
  );
  if (busiest && (busiest[1] ?? 0) >= NEW_CASES) {
    return `${busiest[1]} new cases about the ${CASE_AGENT[busiest[0] as PlaygroundAgent].replace("_", " ")}.`;
  }
  const lessons = await reopenedLessons(db);
  const reopened = lessons.find((l) => l.recurrences >= RECURRENCES);
  if (reopened) {
    return `Lesson r${reopened.n} of the ${CASE_AGENT[reopened.agent].replace("_", " ")} ("${reopened.title}") did not hold: its fault came back ${reopened.recurrences} times since it went live.`;
  }
  const lastReal = runs.find((r) => !r.trial);
  if (!lastReal || now - lastReal.startedAt.getTime() >= WEEK_MS) {
    return `The weekly look: ${waiting} ${waiting === 1 ? "case waits" : "cases wait"}.`;
  }
  return null;
};
