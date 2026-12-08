import type { Message } from "@world-ledger/agents/harness/model";
import type { SessionState } from "@world-ledger/agents/harness/session";

// A Workflow step returns only what its turn added (ARCHITECTURE.md §1.4): the messages appended,
// the earlier ones a fresh phase set aside, the memory and results that changed, and the counters.
// Replaying the cached deltas in order rebuilds the session, so no step output carries the whole
// conversation and none nears the 1 MiB step limit.

type Scalars = Pick<
  SessionState,
  | "id"
  | "phase"
  | "entered"
  | "turns"
  | "rejections"
  | "nudges"
  | "usage"
  | "status"
  | "outcome"
>;

export interface SessionDelta {
  // How many leading messages stay.
  kept: number;
  // Messages after them.
  added: Message[];
  // What the archive gained: how many of the earlier messages from `kept` on were set aside, or
  // the messages themselves when they were not those.
  archived: number | Message[];
  // Top-level keys of memory and results whose value changed, with the new values.
  memory: Record<string, unknown>;
  memoryRemoved: string[];
  results: Record<string, unknown>;
  scalars: Scalars;
}

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

const changed = (
  before: Record<string, unknown>,
  after: Record<string, unknown>
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(after).filter(([key, value]) => !same(before[key], value))
  );

const scalarsOf = (state: SessionState): Scalars => ({
  id: state.id,
  phase: state.phase,
  entered: state.entered,
  turns: state.turns,
  rejections: state.rejections,
  nudges: state.nudges,
  usage: state.usage,
  status: state.status,
  outcome: state.outcome,
});

/** How many leading messages two conversations share. */
const sharedPrefix = (a: Message[], b: Message[]): number => {
  let n = 0;
  while (n < a.length && n < b.length && same(a[n], b[n])) {
    n += 1;
  }
  return n;
};

/** What a turn changed. */
export const sessionDelta = (
  before: SessionState,
  after: SessionState
): SessionDelta => {
  const kept = sharedPrefix(before.messages, after.messages);
  const gained = after.archive.slice(before.archive.length);
  const setAside = before.messages.slice(kept, kept + gained.length);
  return {
    kept,
    added: after.messages.slice(kept),
    archived: same(setAside, gained) ? gained.length : gained,
    memory: changed(before.memory, after.memory),
    memoryRemoved: Object.keys(before.memory).filter(
      (key) => !(key in after.memory)
    ),
    results: changed(before.results, after.results),
    scalars: scalarsOf(after),
  };
};

/** The session after a turn, from the session before it and the turn's delta. */
export const applySessionDelta = (
  before: SessionState,
  delta: SessionDelta
): SessionState => {
  const removed = new Set(delta.memoryRemoved);
  const memory = Object.fromEntries(
    Object.entries({ ...before.memory, ...delta.memory }).filter(
      ([key]) => !removed.has(key)
    )
  );
  const archived =
    typeof delta.archived === "number"
      ? before.messages.slice(delta.kept, delta.kept + delta.archived)
      : delta.archived;
  return {
    ...before,
    ...delta.scalars,
    messages: [...before.messages.slice(0, delta.kept), ...delta.added],
    archive: [...before.archive, ...archived],
    memory,
    results: { ...before.results, ...delta.results },
  };
};
