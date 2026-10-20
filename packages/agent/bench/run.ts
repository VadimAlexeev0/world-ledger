// The reader benchmark: runs variants of the harness on one hard document, grades each record with
// the T1 judge, and reports cost, turns, time and quality side by side.
//
// usage:
//   tsx bench/run.ts run <rubric> --bench <name> [--variants a,b] [--runs N] [--parallel N]
//   tsx bench/run.ts judge <rubric> --bench <name> [--only file-prefix] [--again]
//   tsx bench/run.ts report --bench <name>
//   tsx bench/run.ts judge-file <rubric> <session.json>   (grade one saved trial session)
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { uncitedSentences } from "@world-ledger/ledger/contracts/check-read";
import type { ResolvedRead } from "@world-ledger/ledger/contracts/check-read";
import type { DocumentSentence } from "@world-ledger/ledger/sentences";

import {
  CORPUS,
  LOCAL,
  emptyLedger,
  readCorpusDoc,
  trialModel,
} from "../scripts/trial-kit";
import type { Usage } from "../src/model";
import type { ReaderResult } from "../src/reader/spec";
import { readerSpec } from "../src/reader/spec";
import { runSession } from "../src/session";
import type { SessionState, TurnRecord } from "../src/session";
import { judgeSpec, score } from "./judge";
import type { Judgement, Rubric } from "./judge";
import { variantNamed, variants } from "./variants";

interface Saved {
  variant: string;
  run: number;
  doc: string;
  state: SessionState;
  turns: TurnRecord[];
  judgement?: Judgement;
  judgeUsage?: Usage;
}

const args = process.argv.slice(2);
const flag = (name: string, fallback?: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};

const benchDir = (name: string) => path.join(LOCAL, "bench", name);

const loadRubric = (file: string): Rubric =>
  JSON.parse(readFileSync(file, "utf-8")) as Rubric;

const corpusFile = (id: string): string => {
  for (const dir of readdirSync(CORPUS)) {
    const file = path.join(CORPUS, dir, `${id}.json`);
    if (existsSync(file)) {
      return file;
    }
  }
  throw new Error(`document ${id} is not in ${CORPUS}`);
};

/** The record a session left: the checked one, or the read when the check never finished. */
const recordOf = (state: SessionState): ResolvedRead | null =>
  (state.results.check as ReaderResult | undefined)?.read ??
  (state.results.read as ResolvedRead | undefined) ??
  null;

const runOne = async (
  rubric: Rubric,
  variantName: string,
  run: number,
  out: string
): Promise<void> => {
  const variant = variantNamed(variantName);
  const { doc, sentences } = readCorpusDoc(corpusFile(rubric.doc));
  const model = trialModel(variant.extra);
  const turns: TurnRecord[] = [];
  const file = path.join(out, `${variantName}.${run}.json`);
  const save = (state: SessionState) =>
    writeFileSync(
      file,
      `${JSON.stringify({ variant: variantName, run, doc: doc.id, state, turns } satisfies Saved, null, 1)}\n`
    );
  const started = Date.now();
  const state = await runSession(
    variant.spec ?? readerSpec,
    { doc, sentences, ports: emptyLedger(doc) },
    model,
    (turn, current) => {
      turns.push(turn);
      save(current);
    },
    variant.options
  ).catch((error: unknown) => {
    console.log(`  ${variantName}.${run} crashed: ${String(error)}`);
    return null;
  });
  if (state) {
    save(state);
    console.log(
      `  ${variantName}.${run}: ${state.status} in ${state.turns} turns, $${state.usage.costUsd.toFixed(4)}, ${Math.round((Date.now() - started) / 1000)}s`
    );
  }
};

const runAll = async () => {
  const rubric = loadRubric(args[1] ?? "");
  const name = flag("bench") ?? "b1";
  const chosen = (flag("variants") ?? variants.map((v) => v.name).join(","))
    .split(",")
    .filter(Boolean);
  const runs = Number(flag("runs", "1"));
  const parallel = Number(flag("parallel", "4"));
  const out = benchDir(name);
  mkdirSync(out, { recursive: true });
  const queue = chosen.flatMap((v) =>
    Array.from({ length: runs }, (_, i) => ({ variant: v, run: i + 1 }))
  );
  console.log(`${queue.length} sessions, ${parallel} at a time → ${out}`);
  const workers = Array.from({ length: parallel }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      // oxlint-disable-next-line no-await-in-loop -- each worker takes the next job when free
      await runOne(rubric, job.variant, job.run, out);
    }
  });
  await Promise.all(workers);
};

/** Grades one record with the T1 judge; returns the judgement and what it cost. */
const judgeRecord = async (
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
    trialModel()
  );
  return {
    judgement: (state.results.judge as Judgement | undefined) ?? null,
    usage: state.usage,
    outcome: `${state.status}${state.outcome ? `: ${state.outcome}` : ""}`,
  };
};

const judgeAll = async () => {
  const rubric = loadRubric(args[1] ?? "");
  const out = benchDir(flag("bench") ?? "b1");
  const only = flag("only");
  const again = args.includes("--again");
  const { doc, sentences } = readCorpusDoc(corpusFile(rubric.doc));
  let spent = 0;
  for (const file of readdirSync(out).filter((f) => f.endsWith(".json"))) {
    if (only && !file.startsWith(only)) {
      continue;
    }
    const saved = JSON.parse(
      readFileSync(path.join(out, file), "utf-8")
    ) as Saved;
    const read = recordOf(saved.state);
    if (!read || (saved.judgement && !again)) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- one judgement at a time keeps its cache warm
    const judged = await judgeRecord(
      rubric,
      read,
      sentences,
      doc.title ?? "",
      doc.publishedAt
    );
    spent += judged.usage.costUsd;
    if (judged.judgement) {
      saved.judgement = judged.judgement;
      saved.judgeUsage = judged.usage;
      writeFileSync(
        path.join(out, file),
        `${JSON.stringify(saved, null, 1)}\n`
      );
    }
    const s = judged.judgement
      ? score(judged.judgement, rubric.checkpoints.length)
      : null;
    console.log(
      `  ${file}: ${s ? `quality ${s.quality} (checkpoints ${s.checkpoints}%, ${s.major} major, ${s.minor} minor)` : judged.outcome} · judge $${judged.usage.costUsd.toFixed(4)} (${judged.usage.inputTokens} in + ${judged.usage.cachedTokens} cached, ${judged.usage.outputTokens} out)`
    );
  }
  console.log(`judge (Opus) total: $${spent.toFixed(4)}`);
};

/** What a judgement found wrong, briefly. */
const printJudgement = (j: Judgement) => {
  for (const c of j.checkpoints.filter((x) => x.verdict !== "pass")) {
    console.log(`  ${c.verdict.padEnd(7)} ${c.id}: ${c.note}`);
  }
  for (const e of j.errors) {
    console.log(`  ${e.severity} ${e.kind} [${e.claims.join(",")}]: ${e.note}`);
  }
  for (const m of j.missing) {
    console.log(`  missing: ${m}`);
  }
};

const judgeFile = async () => {
  const rubric = loadRubric(args[1] ?? "");
  const saved = JSON.parse(readFileSync(args[2] ?? "", "utf-8")) as {
    state: SessionState;
  };
  const read = recordOf(saved.state);
  if (!read) {
    throw new Error("the session left no record");
  }
  const { doc, sentences } = readCorpusDoc(corpusFile(rubric.doc));
  const judged = await judgeRecord(
    rubric,
    read,
    sentences,
    doc.title ?? "",
    doc.publishedAt
  );
  const out = path.join(LOCAL, "bench", "judged");
  mkdirSync(out, { recursive: true });
  const file = path.join(
    out,
    `${path.basename(args[2] ?? "", ".json")}.${Date.now()}.json`
  );
  writeFileSync(file, `${JSON.stringify(judged, null, 1)}\n`);
  if (judged.judgement) {
    printJudgement(judged.judgement);
    console.log(score(judged.judgement, rubric.checkpoints.length));
  }
  console.log(`saved ${file}`);
  console.log(
    `judge (Opus): ${judged.outcome} · $${judged.usage.costUsd.toFixed(4)} (${judged.usage.inputTokens} in + ${judged.usage.cachedTokens} cached, ${judged.usage.outputTokens} out, ${judged.usage.reasoningTokens} thinking)`
  );
};

const fmt = (x: number, digits = 0) =>
  Number.isNaN(x) ? "–" : x.toFixed(digits);

const mean = (xs: number[]) =>
  xs.length === 0 ? Number.NaN : xs.reduce((a, b) => a + b, 0) / xs.length;

const report = () => {
  const out = benchDir(flag("bench") ?? "b1");
  const rows = readdirSync(out)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(path.join(out, f), "utf-8")) as Saved);
  const byVariant = Map.groupBy(rows, (r) => r.variant);
  const lines = [
    "| variant | runs | done | quality | checkpoints | major | minor | cost $ | turns | rejected | cached % | minutes | claims | uncited |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const [variant, runs] of byVariant) {
    const judged = runs.filter((r) => r.judgement);
    const scores = judged.map((r) =>
      score(
        r.judgement as Judgement,
        (r.judgement as Judgement).checkpoints.length
      )
    );
    const usage = runs.map((r) => r.state.usage);
    const read = runs.map((r) => recordOf(r.state));
    const sentences = (r: Saved) => readCorpusDoc(corpusFile(r.doc)).sentences;
    lines.push(
      `| ${variant} | ${runs.length} | ${runs.filter((r) => r.state.status === "done").length} | ${fmt(mean(scores.map((s) => s.quality)))} | ${fmt(mean(scores.map((s) => s.checkpoints)))} | ${fmt(mean(scores.map((s) => s.major)), 1)} | ${fmt(mean(scores.map((s) => s.minor)), 1)} | ${fmt(mean(usage.map((u) => u.costUsd)), 4)} | ${fmt(mean(runs.map((r) => r.state.turns)), 1)} | ${fmt(mean(runs.map((r) => r.turns.filter((t) => t.outcome === "rejected").length)), 1)} | ${fmt(mean(usage.map((u) => (100 * u.cachedTokens) / Math.max(1, u.cachedTokens + u.inputTokens))))} | ${fmt(mean(runs.map((r) => r.turns.reduce((a, t) => a + t.latencyMs, 0) / 60_000)), 1)} | ${fmt(mean(read.map((x) => x?.claims.length ?? 0)))} | ${fmt(
        mean(
          runs.map((r, i) => {
            const x = read[i];
            return x ? uncitedSentences(x, sentences(r)).length : Number.NaN;
          })
        )
      )} |`
    );
  }
  const judgeSpent = rows.reduce((a, r) => a + (r.judgeUsage?.costUsd ?? 0), 0);
  const museSpent = rows.reduce((a, r) => a + r.state.usage.costUsd, 0);
  lines.push(
    "",
    `Muse $${museSpent.toFixed(4)} · judge (Opus) $${judgeSpent.toFixed(4)} · ${rows.length} sessions`
  );
  const text = lines.join("\n");
  writeFileSync(path.join(out, "report.md"), `${text}\n`);
  console.log(text);
};

const commands: Record<string, () => Promise<void> | void> = {
  run: runAll,
  judge: judgeAll,
  "judge-file": judgeFile,
  report,
};
const command = commands[args[0] ?? ""];
if (!command) {
  throw new Error(`usage: run | judge | judge-file | report`);
}
await command();
