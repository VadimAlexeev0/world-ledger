import type { EditorResult } from "@world-ledger/agents/editor/checks";
import { settleJudgements } from "@world-ledger/domain/contracts/settle-judge";
import type { StoryView } from "@world-ledger/domain/contracts/story";

import type { StoryEdit } from "./types";

/** A finished editor session as the writer takes it: the judgements settled into labels by rule. */
export const storyEditOf = (
  view: StoryView,
  sessionId: string,
  revision: number,
  result: EditorResult
): StoryEdit => {
  const settled = settleJudgements(view, result.judge);
  return {
    sessionId,
    storyId: view.story.id,
    revision,
    clock: view.clock,
    assessments: settled.assessments,
    relations: settled.relations,
    relinks: result.judge.relinks,
    merges: result.judge.merges,
    moves: result.judge.moves,
    regroups: result.judge.regroups,
    write: result.write,
    revised: result.revised,
  };
};
