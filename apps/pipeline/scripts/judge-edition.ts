// The writing benchmark's judge (AGENT-LOOP-PLAN.md §10.1, step 10): tier 1 grades the editions
// several writers made of one story against the editor's own writing rules, with the story's claims
// and standings beside them. Each edition gets every fault, located and graded, and a score from
// them; the same judge reads every variant of a story in one session, so they are graded alike.
// The editions are shown in an order shuffled by --seed, so no writer always comes first.
//
// usage: tsx scripts/judge-edition.ts --ledger <d1 dir> --story <id> --out <file> [--seed 1]
//          <edit-story output>...
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { EditorResult } from "@world-ledger/agent/editor/checks";
import { storyContext } from "@world-ledger/agent/editor/ports";
import { WRITING_RULES } from "@world-ledger/agent/editor/prompt";
import { renderStory } from "@world-ledger/agent/editor/render";
import type { Usage } from "@world-ledger/agent/model";
import { trialModel } from "@world-ledger/agent/scripts/trial-kit";
import { runSession } from "@world-ledger/agent/session";
import type { AgentSpec } from "@world-ledger/agent/session";
import { submitTool } from "@world-ledger/agent/tools";
import { localD1 } from "@world-ledger/db/local";
import type { Edition } from "@world-ledger/ledger/contracts/story";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";
import { z } from "zod";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const files: string[] = args.filter(
  (a: string, i: number) =>
    !(a.startsWith("--") || args[i - 1]?.startsWith("--"))
);

const faultKinds = [
  "misattribution",
  "misstated_standing",
  "mixed_standing",
  "hedging",
  "presupposition",
  "neutralized",
  "verb_too_strong",
  "missed_development",
  "wrong_lead",
  "missing_role",
  "wasted_words",
  "repetition",
  "weak_analysis",
  "shape",
  "other",
] as const;

const MAJOR = 10;
const MINOR = 3;
const FULL = 100;

const gradeSchema = z.object({
  editions: z.array(
    z.object({
      label: z.string().describe("The edition's label, as shown"),
      faults: z.array(
        z.object({
          kind: z.enum(faultKinds),
          severity: z.enum(["major", "minor"]),
          where: z
            .string()
            .describe(
              "title, standfirst 1, a block's title and sentence number, analysis 2…"
            ),
          note: z.string().describe("At most 25 words"),
        })
      ),
      strengths: z.string().describe("At most 30 words"),
    })
  ),
});
type Grades = z.infer<typeof gradeSchema>;

const SYSTEM = `You judge the editions that different writers made of one news story, for World Ledger, an autonomous record of world events. Each edition was written from the same record: the story's claims, who asserts them, and each claim's standing. Judge each edition strictly against the writing rules below, sentence by sentence, against the claims it cites.

Report every fault you find, located and graded: major for what misleads a reader (misattribution, a standing misstated or mixed in one sentence, hedging words, a presupposition the claims dispute, a softened or neutralized term, a verb stronger than its claim, a missed central development or a lead that is not the newest development); minor for what costs clarity (a party given no role on first mention, wasted words, repetition, weak or unattributed analysis, a title or standfirst of the wrong shape). Do not reward length: a shorter edition that says what matters is better. Judge every edition by the same standard; they are labelled, not ranked.

The analysis block is the editor's own realist analysis (rule 31): its judgements about the parties' power and security are the editor's, so no claim needs to state them. Fault analysis only when it misstates the claims it builds on, presupposes what they dispute, or puts its own judgement in a party's mouth.

${WRITING_RULES}

Submit with submit_grades, one entry per edition shown.`;

interface Ctx {
  story: string;
  editions: { label: string; text: string }[];
}

const spec: AgentSpec<Ctx> = {
  agent: "auditor",
  system: SYSTEM,
  opening: (ctx) =>
    Promise.resolve(
      `${ctx.story}\n\n${ctx.editions.map((e) => `<edition label="${e.label}">\n${e.text}\n</edition>`).join("\n\n")}`
    ),
  maxTurns: 4,
  maxRejections: 2,
  phases: [
    {
      name: "grade",
      tier: "audit",
      enter: () =>
        Promise.resolve("Grade every edition shown, then call submit_grades."),
      submit: submitTool({
        name: "submit_grades",
        description: "Submit the faults and strengths of every edition.",
        schema: gradeSchema,
        check: (input, ctx: Ctx) => {
          const wanted = ctx.editions.map((e) => e.label).toSorted();
          const got = input.editions.map((e) => e.label).toSorted();
          return Promise.resolve(
            JSON.stringify(wanted) === JSON.stringify(got)
              ? { ok: true, result: input }
              : {
                  ok: false,
                  errors: [
                    `grade exactly these editions: ${wanted.join(", ")}`,
                  ],
                }
          );
        },
      }),
    },
  ],
};

const plain = (text: string) =>
  text.replaceAll(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, "$<label>");

/** An edition as a reader reads it, each sentence with the claims it cites by key. */
const renderEdition = (e: Edition, keyOf: (id: string) => string): string => {
  const sentence = (s: { text: string; cites: string[] }) =>
    `${plain(s.text)} [${s.cites.map(keyOf).join(", ")}]`;
  const lines = [
    `Title: ${e.title}`,
    `Template ${e.template}, ${e.status}, significance ${e.significance}`,
    "Standfirst:",
    ...e.standfirst.map((s, i) => `  ${i + 1}. ${sentence(s)}`),
  ];
  for (const b of e.blocks) {
    if (b.kind === "facts" || b.kind === "analysis") {
      lines.push(
        b.kind === "facts" ? `Facts block "${b.title}":` : "Analysis:",
        ...b.sentences.map((s, i) => `  ${i + 1}. ${sentence(s)}`)
      );
    } else {
      lines.push(`[${b.kind} block]`);
    }
  }
  const headlines = Object.entries(e.eventHeadlines);
  if (headlines.length > 0) {
    lines.push(
      "Event headlines:",
      ...headlines.map(([id, h]) => `  ${keyOf(id)}: ${h}`)
    );
  }
  return lines.join("\n");
};

const score = (faults: Grades["editions"][number]["faults"]) =>
  Math.max(
    0,
    FULL -
      faults.reduce(
        (sum, f) => sum + (f.severity === "major" ? MAJOR : MINOR),
        0
      )
  );

const main = async () => {
  const ledger = flag("ledger");
  const storyId = flag("story");
  const out = flag("out");
  if (!(ledger && storyId && out && files.length > 0)) {
    throw new Error(
      "usage: --ledger <d1 dir> --story <id> --out <file> <edit-story output>..."
    );
  }
  const local = await localD1(ledger);
  const view = await loadStoryView(local.db, storyId);
  if (!view) {
    throw new Error(`no story ${storyId}`);
  }
  const ctx = storyContext(view, editorPorts(local.db));
  const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
  // A seeded shuffle: the same seed shows the same order.
  let state = Number(flag("seed") ?? "1") || 1;
  const order = files
    .map((file) => {
      state = (state * 16_807) % 2_147_483_647;
      return { file, at: state };
    })
    .toSorted((a, b) => a.at - b.at)
    .map((o) => o.file);
  const editions = order.map((file, i) => {
    const saved = JSON.parse(readFileSync(file, "utf-8")) as {
      variant: string;
      cost: number;
      state: { results: { check?: EditorResult } };
    };
    const edition = saved.state.results.check?.write.edition;
    if (!edition) {
      throw new Error(`${file} has no edition`);
    }
    return {
      label: `E${i + 1}`,
      variant: saved.variant,
      file: path.basename(file),
      cost: saved.cost,
      text: renderEdition(edition, keyOf),
    };
  });
  const session = await runSession(
    spec,
    {
      story: renderStory({ ...ctx, view: { ...view, edition: null } }),
      editions,
    },
    trialModel()
  );
  const grades = session.results.grade as Grades | undefined;
  const usage: Usage = session.usage;
  const rows = editions.map((e) => {
    const graded = grades?.editions.find((g) => g.label === e.label);
    const faults = graded?.faults ?? [];
    return {
      ...e,
      score: score(faults),
      major: faults.filter((f) => f.severity === "major").length,
      minor: faults.filter((f) => f.severity === "minor").length,
      faults,
      strengths: graded?.strengths ?? "",
    };
  });
  writeFileSync(
    out,
    `${JSON.stringify({ story: storyId, judgeCost: usage.costUsd, rows }, null, 1)}\n`
  );
  for (const r of rows) {
    console.log(
      `${r.variant.padEnd(16)} score ${r.score} (${r.major} major, ${r.minor} minor), writer $${r.cost.toFixed(4)}`
    );
  }
  console.log(`judge (Opus) $${usage.costUsd.toFixed(4)} → ${out}`);
  await local.dispose();
};

await main();
