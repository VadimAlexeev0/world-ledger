import { blindView } from "@world-ledger/domain/contracts/audit-sample";
import { describeRemaining } from "@world-ledger/domain/contracts/check-judge";
import { judgePartSchema } from "@world-ledger/domain/contracts/editor";
import type { StoryView } from "@world-ledger/domain/contracts/story";

import { checkJudge } from "../editor/checks";
import { storyContext } from "../editor/ports";
import type { EditorPorts, StoryContext } from "../editor/ports";
import { EDITOR_SYSTEM, JUDGE_CHECKLIST, JUDGE_SHAPE } from "../editor/prompt";
import { renderStory } from "../editor/render";
import { READ_TOOLS } from "../editor/spec";
import type { AgentSpec } from "../harness/session";
import { submitTool } from "../harness/tools";

// The auditor's random sample (ARCHITECTURE.md §6): a sample of a story's judged claims, judged
// again blind by the editor's own rules (its system prompt, on the auditor's tier), with every
// label, judgement and the edition taken out. Code settles the labels and scores the agreement.

/** The blind story, with only the sampled claims due a judgement. */
export const sampleContext = (
  view: StoryView,
  ports: EditorPorts,
  sample: readonly string[]
): StoryContext => ({
  ...storyContext(blindView(view), ports),
  due: new Set(sample),
});

const instructions = (ctx: StoryContext): string => {
  const due = [...ctx.due]
    .map((id) => ctx.keys.key.get(id) ?? id)
    .toSorted((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  return `Judge the ${due.length} claims marked JUDGE in the story, by rules 1 to 9, from their assertions and rivals: ${describeRemaining(due)}. Judge only: leave relinks, merges and moves out. Submit them with submit_judge, with done true on the last part. Leave out every field that would be null or empty.

The shape:
${JUDGE_SHAPE}

${JUDGE_CHECKLIST}`;
};

export const sampleSpec: AgentSpec<StoryContext> = {
  agent: "auditor",
  system: EDITOR_SYSTEM,
  opening: (ctx) => Promise.resolve(renderStory(ctx)),
  maxTurns: 6,
  maxRejections: 3,
  phases: [
    {
      name: "judge",
      tier: "audit",
      enter: (ctx) => Promise.resolve(instructions(ctx)),
      read: READ_TOOLS,
      submit: submitTool({
        name: "submit_judge",
        description:
          "Submit your judgements of the claims marked JUDGE; done on the last part.",
        schema: judgePartSchema,
        check: (input, ctx: StoryContext, results) =>
          Promise.resolve(checkJudge(input, ctx, results)),
      }),
    },
  ],
};
