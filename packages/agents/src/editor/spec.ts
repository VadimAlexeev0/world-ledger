import { describeRemaining } from "@world-ledger/domain/contracts/check-judge";
import type { JudgeResult } from "@world-ledger/domain/contracts/check-judge";
import {
  judgePartSchema,
  reviewSchema,
  writeSchema,
} from "@world-ledger/domain/contracts/editor";
import { noticeWrite } from "@world-ledger/domain/contracts/notice-write";
import { kindOfKey } from "@world-ledger/domain/contracts/story";
import { describeSuspects } from "@world-ledger/domain/contracts/suspects";
import { z } from "zod";

import type { AgentSpec, Phase } from "../harness/session";
import { readTool, submitTool } from "../harness/tools";
import type { ReadTool } from "../harness/tools";
import { ownerNotesBlock } from "../learning/owner-notes";
import { precedentsBlock } from "../learning/precedents";
import type { PrecedentCase } from "../learning/precedents";
import type { ToolAnswer } from "../reader/ports";
import {
  checkEdition,
  checkJudge,
  checkReview,
  keepUnrevised,
  labelsOf,
  noticeContext,
} from "./checks";
import type { WriteDraft } from "./checks";
import type { StoryContext } from "./ports";
import { EDITOR_PROMPTS } from "./prompt";
import type { EditorPrompts } from "./prompt";
import {
  renderJudgeChanges,
  renderReview,
  renderStandings,
  renderStory,
} from "./render";

// The story editor (architecture.md §6): judge, write, check. Code checks every submission; the
// check phase's result is what goes to the Ledger writer.

export type { EditorResult } from "./checks";

const MAX_TURNS = 30;
const MAX_REJECTIONS = 3;
const MAX_LOOKUPS = 10;

const ID = /\b(?:ent|ev|st|cl|rel|as|tp)_[a-z0-9]+\b/gu;

/** A tool's answer with every record the story keys shown by its key. */
const keyed = (ctx: StoryContext, answer: ToolAnswer): string =>
  answer.text.replaceAll(ID, (id) => ctx.keys.key.get(id) ?? id);

const lookUp = async (
  ctx: StoryContext,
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
  return answers
    .map((a, i) =>
      unique.length === 1 ? keyed(ctx, a) : `## ${unique[i]}\n${keyed(ctx, a)}`
    )
    .join("\n\n");
};

export const READ_TOOLS: ReadTool<StoryContext>[] = [
  readTool({
    name: "search_ledger",
    description:
      "Search the ledger's entities, stories, events and claims, by one to three words per query. Give every query you need at once.",
    schema: z.object({
      queries: z.array(z.string().min(1)).min(1).max(MAX_LOOKUPS),
    }),
    run: (input, ctx: StoryContext) =>
      lookUp(ctx, input.queries, (q) => ctx.ports.searchLedger(q)),
  }),
  readTool({
    name: "read_record",
    description:
      "Read events with all their claims, stories with their events, or entities, by key (ev3, st2, en4) or ID. Give every one you need at once.",
    schema: z.object({
      ids: z.array(z.string().min(1)).min(1).max(MAX_LOOKUPS),
    }),
    run: (input, ctx: StoryContext) =>
      lookUp(ctx, input.ids, (ref) =>
        ctx.ports.readRecord(
          kindOfKey(ref) ? (ctx.keys.id.get(ref) ?? ref) : ref
        )
      ),
  }),
];

// With nothing to judge, the phase still looks at duplicates and stories: told only that its
// first part ends the phase, an editor sent {"done": true} at once and kept the US–Iran lead's
// two situations together (9 Dec 2026, editor-15).
export const NO_JUDGEMENTS_DUE =
  "No claim's evidence changed, so none needs a judgement. Your one part carries what the first step found, any relinks, merges, moves and regroups, with done true; look at every event of this story against its title's situation before you send it.";

const judgeInstructions = (
  ctx: StoryContext,
  prompts: EditorPrompts
): string => {
  const due = [...ctx.due]
    .map((id) => ctx.keys.key.get(id) ?? id)
    .toSorted((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  const task =
    due.length > 0
      ? `Then judge. ${due.length} claims need your judgement, marked JUDGE in the story: ${describeRemaining(due)}. Judge them in key order, in parts of about 40 claims, with done true on the last part. A claim you merged away needs none.`
      : NO_JUDGEMENTS_DUE;
  const suspects = describeSuspects(ctx.suspects, ctx.view, ctx.keys);
  const pairs =
    suspects.length > 0
      ? `Code found these pairs as a start. It misses pairs worded differently, and some of its pairs are not the same; the first of each pair is the newer one, which would merge into the second.\n${suspects.map((s) => `- ${s}`).join("\n")}`
      : "Code found no likely pairs; look all the same.";
  return `Phase 1 of 3: judge, in two steps.

First, duplicates. Documents read side by side can file one claim, event or story twice. Go through the story event by event, with its related stories in view, and find each record marked new that is the same as another (rules 11 and 12): a claim that says the same thing as another about the same happening, however worded; an event that is the same happening as another. Find too each claim marked new that sits on the wrong event. Then look at the stories (rule 13): a related story that follows the same situation as this one, and an event of this story that follows another situation. Submit what you find as your first part: relinks, merges, moves and regroups, with judgements empty.
${pairs}

${task}

Leave out every field that would be null or empty.

The shape:
${prompts.judgeShape}

${prompts.judgeChecklist}`;
};

const writeInstructions = (
  ctx: StoryContext,
  judge: JudgeResult,
  prompts: EditorPrompts
): string => {
  const changes = renderJudgeChanges(ctx, judge);
  return `Phase 2 of 3: write. Your judgements are in. Each claim's standing, as the page will mark the sentences that cite it:
${renderStandings(ctx, labelsOf(ctx, judge))}
${changes.length > 0 ? `\nWhat the judge phase changed:\n${changes.map((c) => `- ${c}`).join("\n")}\n` : ""}
Write the story's edition from the story above${ctx.view.edition ? ", keeping what still holds in its current edition and bringing it up to date with what is marked new" : ""}: its title, standfirst, template, status and significance; its blocks in order of importance, with at least one facts block; shorter headlines for timeline events whose filed ones are long; its topics; links to related stories it follows from or answers; an arc summary for a topic whose arc this story changes; and markers for anything the owner or the auditor should look at. Submit it with submit_write. Leave out every field that would be null or empty.

${prompts.writeChecklist}`;
};

const judgePhase = (prompts: EditorPrompts): Phase<StoryContext> => ({
  name: "judge",
  tier: "work",
  enter: (ctx) => Promise.resolve(judgeInstructions(ctx, prompts)),
  read: READ_TOOLS,
  submit: submitTool({
    name: "submit_judge",
    description:
      "Submit a part of your judgements, with any relinks, merges, moves and regroups; done on the last part.",
    schema: judgePartSchema,
    check: (input, ctx: StoryContext, results) =>
      Promise.resolve(checkJudge(input, ctx, results)),
  }),
});

const writePhase = (prompts: EditorPrompts): Phase<StoryContext> => ({
  name: "write",
  tier: "write",
  fresh: true,
  enter: (ctx, results) =>
    Promise.resolve(
      writeInstructions(ctx, results.judge as JudgeResult, prompts)
    ),
  read: READ_TOOLS,
  submit: submitTool({
    name: "submit_write",
    description: "Submit the story's edition.",
    schema: writeSchema,
    check: (input, ctx: StoryContext, results) =>
      Promise.resolve(checkEdition(input, ctx, results)),
  }),
});

const checkPhase = (prompts: EditorPrompts): Phase<StoryContext> => ({
  name: "check",
  tier: "write",
  fresh: true,
  enter: (ctx, results) => {
    const judge = results.judge as JudgeResult;
    const written = results.write as WriteDraft;
    const notices = noticeContext(ctx, judge);
    const { labels } = notices;
    const noticed = noticeWrite(written.draft, notices);
    return Promise.resolve(
      renderReview(
        ctx,
        labels,
        written.draft,
        written.result,
        noticed,
        prompts.reviewQuestions
      )
    );
  },
  read: READ_TOOLS,
  giveUp: keepUnrevised,
  submit: submitTool({
    name: "submit_check",
    description: "Confirm the edition, or submit fixes.",
    schema: reviewSchema,
    check: (input, ctx: StoryContext, results) =>
      Promise.resolve(checkReview(input, ctx, results)),
  }),
});

export interface EditorSpecOptions {
  // Prompt parts in place of the shipped ones, for trials and the playground.
  prompts?: Partial<EditorPrompts>;
  // The owner's notes for this run, from "Redo with my note".
  notes?: readonly string[];
  // The owner's past corrections of the editor's work, nearest first.
  precedents?: readonly PrecedentCase[];
}

export const makeStoryEditorSpec = ({
  prompts: replaced = {},
  notes = [],
  precedents = [],
}: EditorSpecOptions = {}): AgentSpec<StoryContext> => {
  const prompts = { ...EDITOR_PROMPTS, ...replaced };
  return {
    agent: "story_editor",
    system: prompts.system,
    opening: (ctx) =>
      Promise.resolve(
        `${renderStory(ctx)}${precedentsBlock(precedents)}${ownerNotesBlock(notes)}`
      ),
    maxTurns: MAX_TURNS,
    maxRejections: MAX_REJECTIONS,
    phases: [judgePhase(prompts), writePhase(prompts), checkPhase(prompts)],
  };
};

export const storyEditorSpec = makeStoryEditorSpec();
