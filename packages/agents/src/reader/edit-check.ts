import { checkFile } from "@world-ledger/domain/contracts/check-file";
import { checkRead } from "@world-ledger/domain/contracts/check-read";
import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import { noticeRead } from "@world-ledger/domain/contracts/notice-read";
import type { FileSubmission } from "@world-ledger/domain/contracts/reader";
import { tidyFile } from "@world-ledger/domain/contracts/tidy-file";
import { zoneOf } from "@world-ledger/domain/local-time";

import type { Memory } from "../harness/session";
import type { Verdict } from "../harness/tools";
import { declinedOf } from "./checks";
import type { ReaderResult } from "./checks";
import { applyEdits } from "./edits";
import type { EditInput, Working } from "./edits";
import {
  emptyRead,
  fileContextOf,
  readContextOf,
  readerMemory,
} from "./memory";
import type { ReaderContext } from "./ports";
import { claimLines, occurrenceLine } from "./render";
import { escape } from "./render-text";

// The self-check in edit mode: edit_record changes the working record and is answered with the
// items as they now stand and what code still notices; finish_check sends the record on.

type Verified =
  | { ok: true; read: ResolvedRead; file: FileSubmission }
  | { ok: false; errors: string[] };

/** The working record checked as a whole, as the filing and the writer will check it. */
const verify = (
  working: Working,
  ctx: ReaderContext,
  memory: Memory
): Verified => {
  const checked = checkRead(working.read, {
    ...readContextOf(ctx, memory),
    final: true,
  });
  if (!checked.ok) {
    return { ok: false, errors: checked.errors };
  }
  const context = fileContextOf(memory);
  const { file } = tidyFile(working.file, checked.read, context.storyOfEvent);
  const filed = checkFile(file, checked.read, context);
  return filed.ok
    ? { ok: true, read: checked.read, file: filed.file }
    : { ok: false, errors: filed.errors };
};

export const startEditing = (
  results: Record<string, unknown>,
  memory: Memory
) => {
  const m = readerMemory(memory);
  m.working = {
    read: m.readRaw ?? emptyRead(),
    file: results.file as FileSubmission,
  };
  m.edits = 0;
};

const itemLines = (read: ResolvedRead, file: FileSubmission, key: string) => {
  const claim = read.claims.find((c) => c.key === key);
  if (claim) {
    return claimLines(
      claim,
      file.claims.find((d) => d.key === key)
    );
  }
  const occurrence = read.occurrences.find((o) => o.key === key);
  if (occurrence) {
    return [occurrenceLine(occurrence)];
  }
  const entity = read.entities.find((e) => e.key === key);
  return entity
    ? [`  ${entity.key} ${escape(entity.name)} [${entity.type}]`]
    : [];
};

const bullets = (lines: string[]) => lines.map((l) => `- ${l}`).join("\n");

export const editRecord = (
  input: EditInput,
  ctx: ReaderContext,
  memory: Memory
): string => {
  const m = readerMemory(memory);
  if (!m.working) {
    return "There is no record to edit yet.";
  }
  const applied = applyEdits(m.working, input.edits);
  if (!applied.ok) {
    return `Nothing was changed:\n${bullets(applied.errors)}`;
  }
  const verified = verify(applied.working, ctx, memory);
  if (!verified.ok) {
    return `Nothing was changed; the record would fail its checks:\n${bullets(verified.errors)}`;
  }
  m.working = applied.working;
  m.edits = (m.edits ?? 0) + input.edits.length;
  const shown = [
    ...new Set(applied.touched.map((k) => verified.read.merged[k] ?? k)),
  ].flatMap((key) => itemLines(verified.read, verified.file, key));
  const notices = noticeRead(verified.read, {
    sentences: ctx.sentences,
    publishedAt: ctx.doc.publishedAt,
    zone: zoneOf(ctx.doc.source.country),
    outlet: ctx.doc.source.name,
  });
  return [
    `Applied ${input.edits.length} edits. As they now stand:`,
    ...shown,
    notices.length > 0
      ? `Code still notices these; each may be fine:\n${bullets(notices)}`
      : "Code notices nothing more.",
  ].join("\n");
};

export const finishCheck = (
  input: { reason?: string | undefined },
  ctx: ReaderContext,
  results: Record<string, unknown>,
  memory: Memory
): Verdict => {
  const m = readerMemory(memory);
  const working = m.working ?? {
    read: m.readRaw ?? emptyRead(),
    file: results.file as FileSubmission,
  };
  const verified = verify(working, ctx, memory);
  if (!verified.ok) {
    return { ok: false, errors: verified.errors };
  }
  const edited = (m.edits ?? 0) > 0;
  return {
    ok: true,
    result: {
      read: verified.read,
      file: verified.file,
      revised: edited ? (input.reason ?? "edited in the self-check") : null,
      clock: m.candidates?.clock ?? 0,
      declined: declinedOf(verified.file, memory),
    } satisfies ReaderResult,
  };
};
