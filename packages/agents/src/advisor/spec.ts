import { z } from "zod";

import type { AgentSpec } from "../harness/session";
import { readTool, submitTool } from "../harness/tools";
import { ADVISOR_SYSTEM, JUDGE, PROPOSE } from "./prompt";

// The advisor's two sessions each round (PLAYGROUND-PLAN.md §3.4): one proposes edits to an agent's
// prompt, which code applies and checks; one judges the edited prompt's run against the best so far.
// Both run on tier 1, and read what they need through tools so their context stays small.

const MAX_PROPOSE_TURNS = 14;
const MAX_JUDGE_TURNS = 4;
const MAX_REJECTIONS = 3;
const MAX_EDITS = 12;
const MAX_RECORDS = 8;

export type Which = "best" | "base";

/** What the advisor works from: the goal, the prompt so far and readers of the runs. */
export interface AdvisorContext {
  goal: string;
  // "the reader", "the story editor", "the entity editor".
  agentName: string;
  round: number;
  maxRounds: number;
  // The rounds so far, in a few lines each.
  history: string;
  // The prompt parts the best version uses, in full, by name.
  parts: Readonly<Record<string, string>>;
  shippedVersion: string;
  // The tuned agent's sessions in the best column and the base one, by number, with their subjects.
  sessions: string;
  source: () => Promise<string>;
  // The ledger as the tuned agent saw it: its search and its records, as the reader's tools show them.
  searchLedger: (query: string) => Promise<string>;
  readRecord: (id: string) => Promise<string>;
  outputs: (which: Which) => Promise<string>;
  // A session's messages by position, from the best column or the base one.
  transcript: (
    which: Which,
    session: number,
    from: number,
    to: number
  ) => Promise<string>;
  // For judging: the candidate's outputs, and what its edits changed.
  candidate?: { outputs: string; change: string };
}

const proposalSchema = z.object({
  diagnosis: z
    .string()
    .min(1)
    .describe(
      "What in the outputs falls short of the goal, and which instruction in the prompt causes it"
    ),
  premiseHolds: z
    .boolean()
    .describe(
      "Whether the evidence bears out what the goal assumes about the ledger or the outputs"
    ),
  edits: z
    .array(
      z.object({
        part: z.string().describe("The prompt part's name"),
        find: z
          .string()
          .min(1)
          .describe(
            "Text that occurs exactly once in that part, copied exactly"
          ),
        replace: z.string().describe("What takes its place"),
      })
    )
    .max(MAX_EDITS)
    .describe(
      "Empty only when the premise does not hold and nothing needs changing"
    ),
  name: z.string().min(1).max(60).describe("A short name for this version"),
  reason: z.string().min(1).max(400).describe("What it tries, in a sentence"),
});

export interface Proposal {
  diagnosis: string;
  premiseHolds: boolean;
  name: string;
  reason: string;
  // The parts the edits changed, in full.
  parts: Record<string, string>;
  edits: z.infer<typeof proposalSchema>["edits"];
}

const occurrences = (text: string, find: string): number =>
  text.split(find).length - 1;

/** The edits applied to the parts, or why they cannot be. */
export const applyEdits = (
  parts: Readonly<Record<string, string>>,
  edits: z.infer<typeof proposalSchema>["edits"]
):
  | { ok: true; parts: Record<string, string> }
  | { ok: false; errors: string[] } => {
  const changed: Record<string, string> = {};
  const errors: string[] = [];
  for (const [i, edit] of edits.entries()) {
    const text = changed[edit.part] ?? parts[edit.part];
    if (text === undefined) {
      errors.push(
        `Edit ${i + 1}: there is no part "${edit.part}"; the parts are ${Object.keys(parts).join(", ")}.`
      );
      continue;
    }
    const n = occurrences(text, edit.find);
    if (n !== 1) {
      errors.push(
        `Edit ${i + 1}: "${edit.find.slice(0, 80)}" occurs ${n} times in ${edit.part}; it must occur exactly once. Copy a longer, exact passage.`
      );
      continue;
    }
    changed[edit.part] = text.replace(edit.find, () => edit.replace);
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, parts: changed };
};

const PART_PREVIEW = 400;

const renderParts = (parts: Readonly<Record<string, string>>) =>
  Object.entries(parts)
    .map(
      ([name, text]) =>
        `- ${name} (${text.length} characters): ${text.slice(0, PART_PREVIEW).replaceAll("\n", " ")}…`
    )
    .join("\n");

const lookups = z.object({
  which: z
    .enum(["best", "base"])
    .describe("The best column so far, or the one you started from"),
});

const readTools = [
  readTool({
    name: "read_source",
    description: "Read the document the agents worked from, in full.",
    schema: z.object({}),
    run: (_input, ctx: AdvisorContext) => ctx.source(),
  }),
  readTool({
    name: "search_ledger",
    description:
      "Search the ledger as the tuned agent saw it, by name or words: entities, stories, events and claims, with their IDs.",
    schema: z.object({ query: z.string().min(1) }),
    run: (input, ctx: AdvisorContext) => ctx.searchLedger(input.query),
  }),
  readTool({
    name: "read_record",
    description:
      "Read records of that ledger by their IDs (ent_…, st_…, ev_…, cl_…), as the agents read them.",
    schema: z.object({
      ids: z.array(z.string().min(1)).min(1).max(MAX_RECORDS),
    }),
    run: async (input, ctx: AdvisorContext) => {
      const records = await Promise.all(
        input.ids.map((id) => ctx.readRecord(id))
      );
      return records.join("\n\n");
    },
  }),
  readTool({
    name: "read_prompt_part",
    description: "Read one prompt part in full, as the best version has it.",
    schema: z.object({ part: z.string() }),
    run: (input, ctx: AdvisorContext) =>
      Promise.resolve(
        ctx.parts[input.part] ??
          `No part "${input.part}"; the parts are ${Object.keys(ctx.parts).join(", ")}.`
      ),
  }),
  readTool({
    name: "read_outputs",
    description:
      "Read what a column produced: what the reader filed, the editions and profiles written.",
    schema: lookups,
    run: (input, ctx: AdvisorContext) => ctx.outputs(input.which),
  }),
  readTool({
    name: "read_transcript",
    description:
      "Read one of the tuned agent's sessions in a column, messages from..to (0 is the system prompt, 1 the opening).",
    schema: lookups.extend({
      session: z.number().int().min(0).default(0),
      from: z.number().int().min(0),
      to: z.number().int().min(0),
    }),
    run: (input, ctx: AdvisorContext) =>
      ctx.transcript(input.which, input.session, input.from, input.to),
  }),
];

export const advisorProposeSpec: AgentSpec<AdvisorContext> = {
  agent: "auditor",
  system: ADVISOR_SYSTEM,
  opening: (ctx) =>
    Promise.resolve(`Goal: ${ctx.goal}

You are tuning ${ctx.agentName}'s prompt, starting from ${ctx.shippedVersion}. Round ${ctx.round} of ${ctx.maxRounds}.

${ctx.history || "No round has run yet: the best so far is the column you started from."}

${ctx.sessions}

The prompt parts the best version uses:
${renderParts(ctx.parts)}`),
  maxTurns: MAX_PROPOSE_TURNS,
  maxRejections: MAX_REJECTIONS,
  phases: [
    {
      name: "propose",
      tier: "audit",
      enter: () => Promise.resolve(PROPOSE),
      read: readTools,
      submit: submitTool({
        name: "submit_proposal",
        description: "Submit your diagnosis and the exact edits to the prompt.",
        schema: proposalSchema,
        check: (input, ctx: AdvisorContext) => {
          if (input.edits.length === 0) {
            return Promise.resolve(
              input.premiseHolds
                ? {
                    ok: false as const,
                    errors: [
                      "Propose at least one edit, or set premiseHolds to false when the goal's premise does not hold.",
                    ],
                  }
                : {
                    ok: true as const,
                    result: { ...input, parts: {} } satisfies Proposal,
                  }
            );
          }
          const applied = applyEdits(ctx.parts, input.edits);
          return Promise.resolve(
            applied.ok
              ? {
                  ok: true,
                  result: {
                    diagnosis: input.diagnosis,
                    premiseHolds: input.premiseHolds,
                    name: input.name,
                    reason: input.reason,
                    parts: applied.parts,
                    edits: input.edits,
                  } satisfies Proposal,
                }
              : { ok: false, errors: applied.errors }
          );
        },
      }),
    },
  ],
};

const judgementSchema = z.object({
  verdict: z
    .enum(["better", "worse", "same"])
    .describe("The candidate against the best so far"),
  score: z
    .number()
    .int()
    .min(1)
    .max(10)
    .describe("The candidate against the goal, 10 meeting it fully"),
  goalMet: z.boolean(),
  reasons: z
    .string()
    .min(1)
    .describe("The specific differences that decide it"),
});
export type Judgement = z.infer<typeof judgementSchema>;

export const advisorJudgeSpec: AgentSpec<AdvisorContext> = {
  agent: "auditor",
  system: ADVISOR_SYSTEM,
  opening: async (ctx) => `Goal: ${ctx.goal}

You are judging ${ctx.agentName}'s prompt. Round ${ctx.round} of ${ctx.maxRounds}.

What the candidate's edits changed:
${ctx.candidate?.change ?? "(unknown)"}

<best>
${await ctx.outputs("best")}
</best>

<candidate>
${ctx.candidate?.outputs ?? "(no outputs)"}
</candidate>`,
  maxTurns: MAX_JUDGE_TURNS,
  maxRejections: MAX_REJECTIONS,
  phases: [
    {
      name: "judge",
      tier: "audit",
      enter: () => Promise.resolve(JUDGE),
      read: readTools,
      submit: submitTool({
        name: "submit_judgement",
        description: "Submit your verdict on the candidate.",
        schema: judgementSchema,
        check: (input) => Promise.resolve({ ok: true, result: input }),
      }),
    },
  ],
};
