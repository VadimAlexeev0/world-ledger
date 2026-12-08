import { checkFile } from "@world-ledger/domain/contracts/check-file";
import { checkRead } from "@world-ledger/domain/contracts/check-read";
import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import {
  applyFilePatch,
  applyReadPatch,
  patchChanges,
} from "@world-ledger/domain/contracts/patch";
import type {
  CheckSubmission,
  FileSubmission,
  ReadPart,
  ReadSubmission,
} from "@world-ledger/domain/contracts/reader";
import { tidyFile } from "@world-ledger/domain/contracts/tidy-file";

import type { Memory } from "../harness/session";
import type { Verdict } from "../harness/tools";
import {
  emptyRead,
  fileContextOf,
  readContextOf,
  readerMemory,
} from "./memory";
import type { ReaderContext } from "./ports";
import { EMPTY_FIX } from "./prompt";

// The reader's submissions as code judges them: parts of the read, the filing, the self-check.

export interface ReaderResult {
  read: ResolvedRead;
  file: FileSubmission;
  // Whether the self-check changed anything, and why.
  revised: string | null;
  // The ledger clock the candidates were read at.
  clock: number;
  // By entity key, the ledger entities the reader was shown for an entity it filed as new: it
  // judged each another thing, so filing never reuses one by name or alias (architecture.md §4).
  declined?: Record<string, string[]>;
}

/** The ledger candidates passed over for each entity filed as new: code's record, not the model's. */
export const declinedOf = (
  file: FileSubmission,
  memory: Memory
): Record<string, string[]> => {
  const found = readerMemory(memory).candidates?.newEntities ?? {};
  return Object.fromEntries(
    file.entities.flatMap((d) => {
      const shown = (found[d.key]?.ledger ?? []).map((l) => l.id);
      return d.decision === "new" && shown.length > 0 ? [[d.key, shown]] : [];
    })
  );
};

// How close to the last sentence a part must cite to be taken as the last part.
const END_SLACK = 3;

const reachesEnd = (read: ReadSubmission, sentences: number): boolean =>
  Math.max(
    0,
    ...read.claims.flatMap((c) => c.assertions.flatMap((a) => a.cite.sentences))
  ) >=
  sentences - END_SLACK;

const union = (a: ReadSubmission, b: ReadSubmission): ReadSubmission => ({
  entities: [...a.entities, ...b.entities],
  occurrences: [...a.occurrences, ...b.occurrences],
  claims: [...a.claims, ...b.claims],
  claim_links: [...a.claim_links, ...b.claim_links],
  relations: [...a.relations, ...b.relations],
});

/** A part of the read: kept with the earlier parts; the last is shown what it left uncited, once. */
export const checkReadPart = (
  input: ReadPart,
  ctx: ReaderContext,
  memory: Memory
): Verdict => {
  const { done: said, ...part } = input;
  const m = readerMemory(memory);
  const read = union(m.readRaw ?? emptyRead(), part);
  // A part that leaves out done is the last when it cites the document's closing sentences.
  const done = said ?? reachesEnd(read, ctx.sentences.length);
  const checked = checkRead(read, {
    ...readContextOf(ctx, memory),
    final: done,
  });
  if (!checked.ok) {
    return { ok: false, errors: checked.errors };
  }
  m.readRaw = read;
  if (!done) {
    const last = Math.max(
      0,
      ...checked.read.claims.flatMap((c) =>
        c.assertions.flatMap((a) => a.span.sentences)
      )
    );
    return {
      ok: true,
      result: null,
      more: true,
      note: `Part kept${said === undefined ? " (done was not given, and it does not reach the end)" : ""}: ${read.claims.length} claims so far, citing up to s${last} of s${ctx.sentences.length}. Submit the next part, about 30 sentences, or an empty part with done true if nothing remains.`,
    };
  }
  const merged = Object.entries(checked.read.merged).map(
    ([key, root]) => `${key} into ${root}`
  );
  return {
    ok: true,
    result: checked.read,
    ...(merged.length > 0
      ? {
          note: `Code merged ${merged.join(", ")} (part_of); file only ${checked.read.occurrences.map((o) => o.key).join(", ")}.`,
        }
      : {}),
  };
};

const tidied = (notes: string[]) =>
  notes.length > 0 ? { note: `Code ${notes.join("; ")}.` } : {};

/** Entities nothing was found for need no decision: they are new, with no Wikidata ID. */
const withDefaults = (
  input: FileSubmission,
  read: ResolvedRead,
  memory: Memory
): FileSubmission => {
  const found = readerMemory(memory).candidates?.newEntities ?? {};
  const decided = new Set(input.entities.map((e) => e.key));
  const nothingFound = (key: string) => {
    const f = found[key];
    return !f || (f.ledger.length === 0 && f.wikidata.length === 0);
  };
  const added = read.entities
    .filter((e) => !(e.ref || decided.has(e.key)) && nothingFound(e.key))
    .map((e) => ({ key: e.key, decision: "new" as const, qid: null }));
  return added.length > 0
    ? { ...input, entities: [...input.entities, ...added] }
    : input;
};

export const checkFiling = (
  input: FileSubmission,
  results: Record<string, unknown>,
  memory: Memory
): Verdict => {
  const read = results.read as ResolvedRead;
  const context = fileContextOf(memory);
  const { file, notes } = tidyFile(
    withDefaults(input, read, memory),
    read,
    context.storyOfEvent
  );
  const filed = checkFile(file, read, context);
  return filed.ok
    ? { ok: true, result: filed.file, ...tidied(notes) }
    : { ok: false, errors: filed.errors };
};

const NO_FILE_PATCH = {
  entities: [],
  occurrences: [],
  claims: [],
  relations: [],
};

/** The self-check: a confirmation, or patches that must change something and pass every check. */
export const checkReview = (
  input: CheckSubmission,
  ctx: ReaderContext,
  results: Record<string, unknown>,
  memory: Memory
): Verdict => {
  const read = results.read as ResolvedRead;
  const file = results.file as FileSubmission;
  const m = readerMemory(memory);
  const clock = m.candidates?.clock ?? 0;
  if (input.verdict === "confirm") {
    return {
      ok: true,
      result: {
        read,
        file,
        revised: null,
        clock,
        declined: declinedOf(file, memory),
      } satisfies ReaderResult,
    };
  }
  if (!patchChanges(input.read, input.file)) {
    return { ok: false, errors: [EMPTY_FIX] };
  }
  if (!input.reason) {
    return {
      ok: false,
      errors: ["reason: say in one sentence what was wrong"],
    };
  }
  let nextRead = read;
  if (input.read) {
    const raw = applyReadPatch(m.readRaw ?? emptyRead(), input.read);
    const checked = checkRead(raw, readContextOf(ctx, memory));
    if (!checked.ok) {
      return { ok: false, errors: checked.errors };
    }
    nextRead = checked.read;
    m.readRaw = raw;
  }
  const removed = new Set(input.read?.remove);
  const nextFile =
    input.file || removed.size > 0
      ? applyFilePatch(file, input.file ?? NO_FILE_PATCH, removed)
      : file;
  const context = fileContextOf(memory);
  const { file: tidy, notes } = tidyFile(
    nextFile,
    nextRead,
    context.storyOfEvent
  );
  const filed = checkFile(tidy, nextRead, context);
  if (!filed.ok) {
    return { ok: false, errors: filed.errors };
  }
  return {
    ok: true,
    ...tidied(notes),
    result: {
      read: nextRead,
      file: filed.file,
      revised: input.reason,
      clock,
      declined: declinedOf(filed.file, memory),
    } satisfies ReaderResult,
  };
};

/** A self-check that cannot express its fixes keeps the record it was checking, flagged. */
export const keepUnrevised = (
  results: Record<string, unknown>,
  errors: string[],
  memory: Memory
): ReaderResult => ({
  read: results.read as ResolvedRead,
  file: results.file as FileSubmission,
  revised: `self-check could not submit its fixes: ${errors.slice(0, 2).join("; ")}`,
  clock: readerMemory(memory).candidates?.clock ?? 0,
});
