import {
  checkJudgePart,
  describeRemaining,
  emptyJudgeResult,
} from "@world-ledger/domain/contracts/check-judge";
import type { JudgeResult } from "@world-ledger/domain/contracts/check-judge";
import {
  checkWrite,
  rivalPairs,
} from "@world-ledger/domain/contracts/check-write";
import type { WriteResult } from "@world-ledger/domain/contracts/check-write";
import type {
  JudgePart,
  ReviewSubmission,
  WriteSubmission,
} from "@world-ledger/domain/contracts/editor";
import type { NoticeWriteContext } from "@world-ledger/domain/contracts/notice-write";
import {
  faultsInFixes,
  reviseDraft,
  withRevisions,
} from "@world-ledger/domain/contracts/review-write";
import { settleJudgements } from "@world-ledger/domain/contracts/settle-judge";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";

import type { Verdict } from "../harness/tools";
import type { StoryContext } from "./ports";
import { EMPTY_FIX } from "./prompt";

// The story editor's submissions as code judges them: parts of the judge phase, the edition, the
// self-check. Results stay plain JSON, since a Workflow step stores them.

export interface WriteDraft {
  // The submission as code completed it, which the self-check's fixes apply to.
  draft: WriteSubmission;
  result: WriteResult;
}

export interface EditorResult {
  judge: JudgeResult;
  write: WriteResult;
  // Why the self-check changed the edition, or null when it confirmed it.
  revised: string | null;
  // How many lines the self-check changed.
  changes: number;
}

const noted = (notes: string[]) =>
  notes.length > 0 ? `Code ${notes.join("; ")}.` : "";

/** A part of the judge phase: kept with the earlier parts until every due claim is judged. */
export const checkJudge = (
  input: JudgePart,
  ctx: StoryContext,
  results: Record<string, unknown>
): Verdict => {
  const checked = checkJudgePart(
    input,
    ctx,
    results.judge as JudgeResult | undefined
  );
  if (!checked.ok) {
    return { ok: false, errors: checked.errors };
  }
  const { result, remaining, notes } = checked;
  if (remaining.length > 0) {
    return {
      ok: true,
      result,
      more: true,
      note: `Part kept: ${result.judgements.length} claims judged so far. ${noted(notes)} Still to judge: ${describeRemaining(remaining)}. Submit the next part of about 40, with done true on the last.`,
    };
  }
  const note = noted(notes);
  return { ok: true, result, ...(note ? { note } : {}) };
};

/** Records the judge phase merged away, and claims that left the story with an event. */
export const goneAfter = (
  ctx: StoryContext,
  judge: JudgeResult
): Set<string> => {
  const story = new Set(ctx.view.events.map((e) => e.id));
  const leaving = new Set(
    judge.merges
      .filter((m) => m.kind === "event" && !story.has(m.intoId))
      .map((m) => m.fromId)
  );
  // An event moved to another story leaves with its claims (architecture.md §6).
  for (const r of judge.regroups) {
    leaving.add(r.eventId);
  }
  return new Set([
    ...judge.relinks.filter((r) => r.kind === "same_as").map((r) => r.claimId),
    ...judge.merges.map((m) => m.fromId),
    ...judge.regroups.map((r) => r.eventId),
    ...ctx.view.claims
      .filter(
        (c) =>
          leaving.has(c.eventId) && !judge.moves.some((m) => m.claimId === c.id)
      )
      .map((c) => c.id),
  ]);
};

export const labelsOf = (
  ctx: StoryContext,
  judge: JudgeResult
): Map<string, TrustLabel> => settleJudgements(ctx.view, judge).labels;

/** What the notices read once the judge phase applies: labels, and this edit's judgements. */
export const noticeContext = (
  ctx: StoryContext,
  judge: JudgeResult
): NoticeWriteContext => ({
  view: ctx.view,
  keys: ctx.keys,
  labels: labelsOf(ctx, judge),
  judged: new Map(judge.judgements.map((j) => [j.claimId, j.dimensions])),
});

export const checkEdition = (
  input: WriteSubmission,
  ctx: StoryContext,
  results: Record<string, unknown>
): Verdict => {
  const judge =
    (results.judge as JudgeResult | undefined) ?? emptyJudgeResult();
  const checked = checkWrite(input, {
    view: ctx.view,
    keys: ctx.keys,
    gone: goneAfter(ctx, judge),
    rivals: rivalPairs(ctx.view, judge.relinks),
  });
  if (!checked.ok) {
    return { ok: false, errors: checked.errors };
  }
  const note = noted(checked.notes);
  return {
    ok: true,
    result: {
      draft: checked.draft,
      result: checked.result,
    } satisfies WriteDraft,
    ...(note ? { note } : {}),
  };
};

/** The self-check: a confirmation, or fixes that change something and pass every check again. */
export const checkReview = (
  input: ReviewSubmission,
  ctx: StoryContext,
  results: Record<string, unknown>
): Verdict => {
  const judge =
    (results.judge as JudgeResult | undefined) ?? emptyJudgeResult();
  const written = results.write as WriteDraft;
  if (input.verdict === "confirm") {
    return {
      ok: true,
      result: {
        judge,
        write: written.result,
        revised: null,
        changes: 0,
      } satisfies EditorResult,
    };
  }
  const revised = reviseDraft(written.draft, input);
  if (!revised.ok) {
    return { ok: false, errors: revised.errors };
  }
  if (revised.changed === 0) {
    return { ok: false, errors: [EMPTY_FIX] };
  }
  const checked = checkWrite(revised.draft, {
    view: ctx.view,
    keys: ctx.keys,
    gone: goneAfter(ctx, judge),
    rivals: rivalPairs(ctx.view, judge.relinks),
  });
  if (!checked.ok) {
    return { ok: false, errors: checked.errors };
  }
  const faults = faultsInFixes(input, written.draft, noticeContext(ctx, judge));
  if (faults.length > 0) {
    return { ok: false, errors: faults };
  }
  const reasons = (input.fixes ?? []).map((f) => `${f.sentence}: ${f.reason}`);
  const note = noted(checked.notes);
  return {
    ok: true,
    ...(note ? { note } : {}),
    result: {
      judge,
      write: withRevisions(checked.result, revised.revisions),
      revised: reasons.length > 0 ? reasons.join("; ") : "title or headlines",
      changes: revised.changed,
    } satisfies EditorResult,
  };
};

/** A self-check that cannot express its fixes keeps the edition it was checking, flagged. */
export const keepUnrevised = (
  results: Record<string, unknown>,
  errors: string[]
): EditorResult => ({
  judge: (results.judge as JudgeResult | undefined) ?? emptyJudgeResult(),
  write: (results.write as WriteDraft).result,
  revised: `self-check could not submit its fixes: ${errors.slice(0, 2).join("; ")}`,
  changes: 0,
});
