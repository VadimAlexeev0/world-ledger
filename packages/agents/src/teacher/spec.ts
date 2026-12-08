import { z } from "zod";

import { applyEdits } from "../advisor/spec";
import type { AgentSpec } from "../harness/session";
import { readTool, submitTool } from "../harness/tools";
import {
  REPLAY_JUDGE,
  REPLAY_JUDGE_SYSTEM,
  TEACH,
  TEACHER_SYSTEM,
} from "./prompt";

// The teacher's session and its replay judge (LEARNING-PLAN.md §6.2). Both run on tier 1 and read
// what they need through tools. The teacher's lessons are checked by code before they are taken:
// every edit applies to the live text, every case cited is one it was given, and each lesson rests
// on two cases or on one the owner marked "everywhere".

const MAX_TURNS = 16;
const MAX_JUDGE_TURNS = 4;
const MAX_REJECTIONS = 3;
const MAX_LESSONS = 3;
const MAX_EDITS = 8;
const MAX_RECORDS = 8;
const MIN_CASES = 2;
// A part that grows by more than this share is flagged on the lesson's card.
const GROWTH = 0.1;

export interface TeacherContext {
  // "the reader", "the story editor", "the entity editor".
  agentName: string;
  // "Reader r4, from the code's reader-11".
  revision: string;
  parts: Readonly<Record<string, string>>;
  // The cases, a few lines each, newest first.
  cases: string;
  // The lessons already in the prompt, newest first, a line each; empty when none.
  lessons: string;
  // Kinds of flag the owner dismisses more often than confirms, a line each; empty when none.
  flags: string;
  caseIds: ReadonlySet<string>;
  // Cases the owner marked "everywhere": one alone may carry a lesson.
  everywhere: ReadonlySet<string>;
  readCase: (id: string) => Promise<string>;
  readTranscript: (caseId: string, from: number, to: number) => Promise<string>;
  searchLedger: (query: string) => Promise<string>;
  readRecord: (id: string) => Promise<string>;
}

const editSchema = z.object({
  part: z.string().describe("The prompt part's name"),
  find: z
    .string()
    .min(1)
    .describe("Text that occurs exactly once in that part, copied exactly"),
  replace: z.string().describe("What takes its place"),
});

const lessonsSchema = z.object({
  premises: z
    .array(
      z.object({
        caseId: z.string(),
        holds: z.boolean(),
        note: z.string().min(1).max(400),
      })
    )
    .describe("Each case, and whether the record bears out what it says"),
  lessons: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        why: z
          .string()
          .min(1)
          .max(800)
          .describe("The cause the cases share, and how the edits fix it"),
        cases: z.array(z.string()).min(1),
        edits: z.array(editSchema).min(1).max(MAX_EDITS),
      })
    )
    .max(MAX_LESSONS),
  code: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        detail: z.string().min(1).max(1200),
        cases: z.array(z.string()),
      })
    )
    .max(5)
    .describe(
      "Changes that belong in code or in WRITING.md, for a development session"
    ),
  summary: z.string().min(1).max(800),
});
export type TeacherInput = z.infer<typeof lessonsSchema>;

export interface Lesson {
  title: string;
  why: string;
  cases: string[];
  edits: TeacherInput["lessons"][number]["edits"];
  // Every part the edits changed, in full.
  parts: Record<string, string>;
  // Parts grown by more than a tenth.
  grown: string[];
}

export interface Taught {
  premises: TeacherInput["premises"];
  lessons: Lesson[];
  code: TeacherInput["code"];
  summary: string;
}

/** A lesson as code takes it, or why it cannot be taken. */
const checkLesson = (
  lesson: TeacherInput["lessons"][number],
  n: number,
  ctx: TeacherContext
): { ok: true; lesson: Lesson } | { ok: false; errors: string[] } => {
  const errors: string[] = [];
  const unknown = lesson.cases.filter((c) => !ctx.caseIds.has(c));
  if (unknown.length > 0) {
    errors.push(
      `Lesson ${n}: ${unknown.join(", ")} is not one of the cases you were given.`
    );
  }
  const cited = new Set(lesson.cases);
  if (
    cited.size < MIN_CASES &&
    ![...cited].some((c) => ctx.everywhere.has(c))
  ) {
    errors.push(
      `Lesson ${n} rests on one case; a lesson needs two with the same cause, or one the owner marked "everywhere". Leave it to the precedents.`
    );
  }
  const applied = applyEdits(ctx.parts, lesson.edits);
  if (!applied.ok) {
    errors.push(...applied.errors.map((e) => `Lesson ${n}: ${e}`));
  }
  if (errors.length > 0 || !applied.ok) {
    return { ok: false, errors };
  }
  const grown = Object.entries(applied.parts)
    .filter(([part, text]) => {
      const before = ctx.parts[part]?.length ?? 0;
      return before > 0 && text.length > before * (1 + GROWTH);
    })
    .map(([part]) => part);
  return {
    ok: true,
    lesson: {
      title: lesson.title,
      why: lesson.why,
      cases: [...cited],
      edits: lesson.edits,
      parts: applied.parts,
      grown,
    },
  };
};

const PART_PREVIEW = 300;

const renderParts = (parts: Readonly<Record<string, string>>) =>
  Object.entries(parts)
    .map(
      ([name, text]) =>
        `- ${name} (${text.length} characters): ${text.slice(0, PART_PREVIEW).replaceAll("\n", " ")}…`
    )
    .join("\n");

const readTools = [
  readTool({
    name: "read_case",
    description:
      "Read one case in full: what the owner did and said, the record before and after, the session behind it.",
    schema: z.object({ caseId: z.string().min(1) }),
    run: (input, ctx: TeacherContext) => ctx.readCase(input.caseId),
  }),
  readTool({
    name: "read_transcript",
    description:
      "Read the session that produced a case's record, messages from..to (0 is the system prompt, 1 the opening).",
    schema: z.object({
      caseId: z.string().min(1),
      from: z.number().int().min(0),
      to: z.number().int().min(0),
    }),
    run: (input, ctx: TeacherContext) =>
      ctx.readTranscript(input.caseId, input.from, input.to),
  }),
  readTool({
    name: "read_prompt_part",
    description: "Read one part of the live prompt in full.",
    schema: z.object({ part: z.string() }),
    run: (input, ctx: TeacherContext) =>
      Promise.resolve(
        ctx.parts[input.part] ??
          `No part "${input.part}"; the parts are ${Object.keys(ctx.parts).join(", ")}.`
      ),
  }),
  readTool({
    name: "search_ledger",
    description:
      "Search the ledger by name or words: entities, stories, events and claims, with their IDs.",
    schema: z.object({ query: z.string().min(1) }),
    run: (input, ctx: TeacherContext) => ctx.searchLedger(input.query),
  }),
  readTool({
    name: "read_record",
    description:
      "Read records of the ledger by their IDs (ent_…, st_…, ev_…, cl_…), as the agents read them.",
    schema: z.object({
      ids: z.array(z.string().min(1)).min(1).max(MAX_RECORDS),
    }),
    run: async (input, ctx: TeacherContext) => {
      const records = await Promise.all(
        input.ids.map((id) => ctx.readRecord(id))
      );
      return records.join("\n\n");
    },
  }),
];

export const teacherSpec: AgentSpec<TeacherContext> = {
  agent: "auditor",
  system: TEACHER_SYSTEM,
  opening: (ctx) =>
    Promise.resolve(`You are teaching ${ctx.agentName}. Its live prompt is ${ctx.revision}.

The owner's new cases about its work, newest first:
${ctx.cases}
${ctx.lessons ? `\nLessons already folded into the prompt, newest first. A new case of the same fault means the lesson did not hold: sharpen it rather than add another.\n${ctx.lessons}\n` : ""}${ctx.flags ? `\nKinds of flag the owner dismisses more often than confirms. A model's note is raised by its prompt: a lesson may say when not to raise one. A rule's flag is raised by code: propose its threshold for a development session.\n${ctx.flags}\n` : ""}

The live prompt's parts:
${renderParts(ctx.parts)}`),
  maxTurns: MAX_TURNS,
  maxRejections: MAX_REJECTIONS,
  phases: [
    {
      name: "teach",
      tier: "audit",
      enter: () => Promise.resolve(TEACH),
      read: readTools,
      submit: submitTool({
        name: "submit_lessons",
        description:
          "Submit each case's premise, your lessons as exact edits, and proposals for code.",
        schema: lessonsSchema,
        check: (input, ctx: TeacherContext) => {
          const errors: string[] = [];
          const lessons: Lesson[] = [];
          for (const [i, lesson] of input.lessons.entries()) {
            const checked = checkLesson(lesson, i + 1, ctx);
            if (checked.ok) {
              lessons.push(checked.lesson);
            } else {
              errors.push(...checked.errors);
            }
          }
          return Promise.resolve(
            errors.length > 0
              ? { ok: false as const, errors }
              : {
                  ok: true as const,
                  result: {
                    premises: input.premises,
                    lessons,
                    code: input.code,
                    summary: input.summary,
                  } satisfies Taught,
                }
          );
        },
      }),
    },
  ],
};

/** What the replay judge compares: the case or control, and the two runs' outputs. */
export interface ReplayJudgeContext {
  agentName: string;
  // The owner's case, in a few lines, or null for a control.
  case: string | null;
  // What the lesson changed.
  change: string;
  live: string;
  candidate: string;
}

const verdictSchema = z.object({
  faultInLive: z
    .boolean()
    .nullable()
    .describe(
      "Whether the live run repeats the case's fault; null for a control"
    ),
  faultInCandidate: z
    .boolean()
    .nullable()
    .describe(
      "Whether the candidate's run repeats the case's fault; null for a control"
    ),
  worse: z
    .boolean()
    .describe(
      "Whether the candidate's run is worse than the live one by the record's standards"
    ),
  reasons: z.string().min(1).max(1200),
});
export type ReplayVerdict = z.infer<typeof verdictSchema>;

export const replayJudgeSpec: AgentSpec<ReplayJudgeContext> = {
  agent: "auditor",
  system: REPLAY_JUDGE_SYSTEM,
  opening: (ctx) =>
    Promise.resolve(`You are judging ${ctx.agentName}.

${ctx.case ? `The owner's case:\n${ctx.case}` : "A control: nobody found a fault in this work."}

What the candidate's lesson changed:
${ctx.change}

<live>
${ctx.live}
</live>

<candidate>
${ctx.candidate}
</candidate>`),
  maxTurns: MAX_JUDGE_TURNS,
  maxRejections: MAX_REJECTIONS,
  phases: [
    {
      name: "judge",
      tier: "audit",
      enter: () => Promise.resolve(REPLAY_JUDGE),
      submit: submitTool({
        name: "submit_verdict",
        description: "Submit your verdict on the two runs.",
        schema: verdictSchema,
        check: (input) => Promise.resolve({ ok: true, result: input }),
      }),
    },
  ],
};
