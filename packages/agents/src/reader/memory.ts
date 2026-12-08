import type { FileContext } from "@world-ledger/domain/contracts/check-file";
import type {
  ReadContext,
  ResolvedTime,
} from "@world-ledger/domain/contracts/check-read";
import type {
  FileSubmission,
  ReadSubmission,
} from "@world-ledger/domain/contracts/reader";

import type { Memory } from "../harness/session";
import type {
  Candidates,
  ReaderContext,
  RosterEntity,
  ToolAnswer,
} from "./ports";

// What a reader session remembers between steps: what the model was shown, so every check runs
// against the same roster and candidates after a restart.

export interface ReaderMemory {
  roster?: RosterEntity[];
  candidates?: Candidates;
  // Ledger IDs shown in candidates and tool answers: a filing may use only these.
  seen?: string[];
  // Events shown in full by tools, for the filing checks.
  shownEvents?: NonNullable<ToolAnswer["events"]>;
  // The read as submitted so far, before code resolves it.
  readRaw?: ReadSubmission;
  // The record as the self-check's edits leave it, and how many edits it has had.
  working?: { read: ReadSubmission; file: FileSubmission };
  edits?: number;
}

export const readerMemory = (memory: Memory): ReaderMemory =>
  memory as ReaderMemory;

export const emptyRead = (): ReadSubmission => ({
  entities: [],
  occurrences: [],
  claims: [],
  claim_links: [],
  relations: [],
});

/** A tool's answer for the model, with what it showed noted. */
export const remember = (memory: Memory, answer: ToolAnswer): string => {
  const m = readerMemory(memory);
  m.seen = [...new Set([...(m.seen ?? []), ...answer.ids])];
  m.shownEvents = [...(m.shownEvents ?? []), ...(answer.events ?? [])];
  return answer.text;
};

/** Several lookups answered as one, each under what was asked. */
export const lookUp = async (
  memory: Memory,
  asked: string[],
  answer: (one: string) => Promise<ToolAnswer>
): Promise<string> => {
  const unique = [...new Set(asked)];
  const answers = await Promise.all(
    unique.map((one) =>
      answer(one).catch((error: unknown): ToolAnswer => ({
        text: `failed: ${String(error)}`,
        ids: [],
      }))
    )
  );
  if (answers.length === 1 && answers[0]) {
    return remember(memory, answers[0]);
  }
  return answers
    .map((a, i) => `## ${unique[i]}\n${remember(memory, a)}`)
    .join("\n\n");
};

export const noteCandidates = (memory: Memory, candidates: Candidates) => {
  const m = readerMemory(memory);
  m.candidates = candidates;
  m.seen = [
    ...new Set([
      ...(m.seen ?? []),
      ...Object.values(candidates.events).flatMap((events) =>
        events.flatMap((e) => [e.id, e.storyId, ...e.claims.map((c) => c.id)])
      ),
      ...candidates.stories.map((s) => s.id),
      ...candidates.relations.map((r) => r.id),
      ...Object.values(candidates.newEntities).flatMap((f) =>
        f.ledger.map((l) => l.id)
      ),
    ]),
  ];
};

export const readContextOf = (
  ctx: ReaderContext,
  memory: Memory
): ReadContext => {
  const roster = readerMemory(memory).roster ?? [];
  return {
    body: ctx.doc.body,
    sentences: ctx.sentences,
    roster: new Set(roster.map((e) => e.id)),
    rosterNames: new Map(roster.map((e) => [e.id, [e.name, ...e.matched]])),
    publishedAt: ctx.doc.publishedAt,
    outlet: ctx.doc.source.name,
  };
};

/** What the filing may use: IDs shown, event times, and the claims of events shown in full. */
export const fileContextOf = (memory: Memory): FileContext => {
  const m = readerMemory(memory);
  const eventTimes = new Map<string, ResolvedTime>();
  const eventClaims = new Map<string, Set<string>>();
  const storyOfEvent = new Map<string, string>();
  const shown = m.shownEvents ?? [];
  for (const e of Object.values(m.candidates?.events ?? {}).flat()) {
    eventTimes.set(e.id, { start: e.start, precision: e.precision });
    storyOfEvent.set(e.id, e.storyId);
    // An event shown with only some of its claims is checked by the writer instead.
    if (e.moreClaims === 0) {
      eventClaims.set(e.id, new Set(e.claims.map((c) => c.id)));
    }
  }
  for (const e of shown) {
    eventTimes.set(e.id, { start: e.start, precision: e.precision });
    if (e.claims) {
      eventClaims.set(e.id, new Set(e.claims));
    }
  }
  return { seen: new Set(m.seen), eventTimes, eventClaims, storyOfEvent };
};
