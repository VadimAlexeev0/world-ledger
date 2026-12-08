import type { Model, Usage } from "@world-ledger/agents/harness/model";
import { runSession } from "@world-ledger/agents/harness/session";
import type { AgentSpec } from "@world-ledger/agents/harness/session";
import { submitTool } from "@world-ledger/agents/harness/tools";
// The benchmark's judge: a T1 agent that grades a reader's record against the document and a
// rubric of checkpoints, and lists every other error it finds. The rubric and the document come
// first and stay the same across runs, so they are cached; the record follows.
import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import { numberedText } from "@world-ledger/domain/sentences";
import type { DocumentSentence } from "@world-ledger/domain/sentences";
import { z } from "zod";

export interface Rubric {
  doc: string;
  why: string;
  checkpoints: { id: string; expect: string }[];
}

export interface JudgeContext {
  rubric: Rubric;
  sentences: DocumentSentence[];
  title: string;
  published: string;
  read: ResolvedRead;
}

const errorKinds = [
  "misattribution",
  "outlet_voice",
  "unsupported",
  "softened",
  "wrong_modality",
  "wrong_time",
  "wrong_quantity",
  "wrong_background",
  "duplicate",
  "other",
] as const;

export const judgementSchema = z.object({
  checkpoints: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(["pass", "partial", "fail", "absent"]),
      note: z.string().describe("At most 20 words: what is wrong, or empty"),
    })
  ),
  errors: z.array(
    z.object({
      claims: z.array(z.string()).describe("The claim keys involved"),
      kind: z.enum(errorKinds),
      severity: z.enum(["major", "minor"]),
      note: z.string().describe("At most 25 words"),
    })
  ),
  missing: z
    .array(z.string())
    .describe(
      "Things the document reports that no claim records, beyond the checkpoints, at most 12 words each"
    ),
});
export type Judgement = z.infer<typeof judgementSchema>;

const SYSTEM = `You are an exacting editor who checks how an automated reader recorded one news document. The reader turns a document into entities, occurrences (happenings, each dated, some marked background or scheduled) and claims. Each claim is a proposition in the source's own terms with a modality (fact, allegation, intention, threat, prediction, evaluation) and one or more assertions: who asserts it, through whom it was relayed, and the sentences it rests on.

What the reader must get right, in order of weight:
1. Attribution. Every claim names who said it. What a source told the outlet is attributed to that source, never stated in the outlet's own voice (outlet_voice). A relay (an outlet citing officials) keeps both.
2. Faithfulness. A claim says what its cited text says, no more (unsupported) and no less: the source's terms kept, conditions and hedges kept (softened). Allegations and opinions are not facts (wrong_modality).
3. Time. Each occurrence and dated claim carries the date the document gives or implies, resolved against the publication date; background is history recalled as context, scheduled is planned and not yet begun (wrong_time, wrong_background).
4. Figures. Counts and ranges as given, with what is counted (wrong_quantity).
5. Completeness. Everything the document reports, including background, is recorded.

Grade each checkpoint: pass (recorded right in content, attribution, modality and time), partial (recorded with a flaw: name it), fail (recorded wrongly), absent (not recorded). Then list every other error, citing claim keys, as major (it would mislead a reader about who said what or what happened) or minor. Then list what the document reports that the record lacks, beyond the checkpoints. Be strict, concrete and brief. Submit with submit_judgement.`;

const DIGITS: Record<string, number> = { year: 4, month: 7 };

const time = (start: number, precision: string) =>
  new Date(start).toISOString().slice(0, DIGITS[precision] ?? 10);

/** The record as the judge reads it: occurrences, then their claims with what each rests on. */
export const renderRecord = (read: ResolvedRead): string => {
  const names = new Map(read.entities.map((e) => [e.key, e.name]));
  const lines: string[] = [];
  for (const o of read.occurrences) {
    const flags = [
      o.background && "background",
      o.scheduled && "scheduled",
    ].filter(Boolean);
    lines.push(
      `${o.key} "${o.headline}" (${o.type}, ${time(o.time.start, o.time.precision)}${flags.length > 0 ? `, ${flags.join(", ")}` : ""})`
    );
    for (const c of read.claims.filter((x) => x.occurrence === o.key)) {
      const marks = [
        c.modality,
        c.central && "central",
        c.self_attested && "self-attested",
        c.time && `dated ${time(c.time.start, c.time.precision)}`,
        c.quantity &&
          `${c.quantity.bound} ${c.quantity.value}${c.quantity.upper ? `–${c.quantity.upper}` : ""} ${c.quantity.measure}`,
      ].filter(Boolean);
      lines.push(`  ${c.key} [${marks.join(", ")}] ${c.proposition}`);
      for (const a of c.assertions) {
        const who = a.actor
          ? `${a.actor_label} (${names.get(a.actor) ?? a.actor})`
          : a.actor_label;
        const via = a.via.length > 0 ? ` via ${a.via.join(" → ")}` : "";
        lines.push(
          `     ${a.stance} by ${who}${via}: s${a.span.sentences.join(",s")}${a.span.quoted ? ` "${a.span.text}"` : ""}`
        );
      }
    }
  }
  return lines.join("\n");
};

export const judgeSpec: AgentSpec<JudgeContext> = {
  agent: "auditor",
  system: SYSTEM,
  opening: (ctx) =>
    Promise.resolve(`<checkpoints>
${ctx.rubric.checkpoints.map((c) => `${c.id}: ${c.expect}`).join("\n")}
</checkpoints>

<document title="${ctx.title}" published="${ctx.published}">
${numberedText(ctx.sentences)}
</document>`),
  maxTurns: 4,
  maxRejections: 2,
  phases: [
    {
      name: "judge",
      tier: "audit",
      enter: (ctx) =>
        Promise.resolve(`<record>
${renderRecord(ctx.read)}
</record>

Grade every checkpoint once, by id, then the other errors and what is missing.`),
      submit: submitTool({
        name: "submit_judgement",
        description: "Submit the grades, the errors and what is missing.",
        schema: judgementSchema,
        check: (input, ctx: JudgeContext) => {
          const ids = new Set(input.checkpoints.map((c) => c.id));
          const missing = ctx.rubric.checkpoints.filter((c) => !ids.has(c.id));
          return Promise.resolve(
            missing.length > 0
              ? {
                  ok: false,
                  errors: [
                    `grade these checkpoints too: ${missing.map((c) => c.id).join(", ")}`,
                  ],
                }
              : { ok: true, result: input }
          );
        },
      }),
    },
  ],
};

const CREDIT: Record<string, number> = { pass: 1, partial: 0.5 };
const MAJOR_PENALTY = 3;
const MINOR_PENALTY = 1;
const PERCENT = 100;

/** One number per judgement: checkpoints earned (partial is half), less errors in points. */
export const score = (j: Judgement, checkpoints: number) => {
  const earned = j.checkpoints.reduce(
    (sum, c) => sum + (CREDIT[c.verdict] ?? 0),
    0
  );
  const major = j.errors.filter((e) => e.severity === "major").length;
  const minor = j.errors.length - major;
  return {
    checkpoints: Math.round((earned / checkpoints) * PERCENT),
    major,
    minor,
    missing: j.missing.length,
    quality: Math.round(
      (earned / checkpoints) * PERCENT -
        MAJOR_PENALTY * major -
        MINOR_PENALTY * minor
    ),
  };
};

/** Grades one record with the T1 judge; returns the judgement and what it cost. */
export const judgeRecord = async (
  model: Model,
  rubric: Rubric,
  read: ResolvedRead,
  sentences: DocumentSentence[],
  title: string,
  published: Date
): Promise<{ judgement: Judgement | null; usage: Usage; outcome: string }> => {
  const state = await runSession(
    judgeSpec,
    {
      rubric,
      sentences,
      title,
      published: published.toISOString().slice(0, 10),
      read,
    },
    model
  );
  return {
    judgement: (state.results.judge as Judgement | undefined) ?? null,
    usage: state.usage,
    outcome: `${state.status}${state.outcome ? `: ${state.outcome}` : ""}`,
  };
};
