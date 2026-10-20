// Runs the reader agent on documents from a local corpus (pnpm --filter @world-ledger/qa corpus),
// with real model calls through the dev AI Gateway, and saves each session for reading call by
// call (owner, 19 Oct). The ledger is empty here: every entity, event and story is new. Filing
// against a real ledger comes with the local store.
//
// usage: pnpm --filter @world-ledger/agent trial <corpus dir> [doc id prefix ...] [--limit N] [--run name]
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { readerSpec } from "../src/reader/spec";
import { runSession } from "../src/session";
import { LOCAL, emptyLedger, readCorpusDoc, trialModel } from "./trial-kit";

const parseArgs = (args: string[]) => {
  const options = {
    corpus: args[0] ?? "",
    prefixes: [] as string[],
    limit: Infinity,
    run: new Date().toISOString().slice(0, 16).replaceAll(":", ""),
  };
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--limit") {
      options.limit = Number(args[(i += 1)]);
    } else if (arg === "--run") {
      options.run = args[(i += 1)] ?? options.run;
    } else {
      options.prefixes.push(arg);
    }
  }
  return options;
};

const main = async () => {
  const options = parseArgs(process.argv.slice(2));
  const model = trialModel();
  const files = readdirSync(options.corpus)
    .filter((f) => f.endsWith(".json"))
    .filter(
      (f) =>
        options.prefixes.length === 0 ||
        options.prefixes.some((p) => f.startsWith(p))
    )
    .slice(0, options.limit);
  const out = path.join(LOCAL, "trials", options.run);
  mkdirSync(out, { recursive: true });
  let total = 0;
  for (const file of files) {
    const { doc, sentences } = readCorpusDoc(path.join(options.corpus, file));
    const raw = { id: doc.id, title: doc.title, source: doc.source };
    console.log(
      `\n=== ${raw.source.name}: ${raw.title} (${sentences.length} sentences)`
    );
    const turns: unknown[] = [];
    const state = await runSession(
      readerSpec,
      { doc, sentences, ports: emptyLedger(doc) },
      model,
      (turn, current) => {
        turns.push(turn);
        writeFileSync(
          path.join(out, `${raw.id}.json`),
          `${JSON.stringify({ doc: { id: raw.id, title: raw.title, source: raw.source.name }, sentences, state: current, turns }, null, 2)}\n`
        );
        const u = turn.usage;
        console.log(
          `  ${String(turn.n).padStart(2)} ${turn.phase.padEnd(6)} ${turn.outcome.padEnd(9)} in ${u.inputTokens}+${u.cachedTokens}c out ${u.outputTokens} (reason ${u.reasoningTokens}) $${u.costUsd.toFixed(5)} ${(turn.latencyMs / 1000).toFixed(0)}s${turn.errors.length > 0 ? `\n     ${turn.errors.slice(0, 6).join("\n     ")}` : ""}`
        );
      }
    );
    total += state.usage.costUsd;
    const result = state.results.check as
      | {
          read?: {
            entities: unknown[];
            occurrences: unknown[];
            claims: unknown[];
          };
          revised?: string | null;
        }
      | undefined;
    console.log(
      `  → ${state.status}${state.outcome && state.outcome !== "done" ? `: ${state.outcome}` : ""} · $${state.usage.costUsd.toFixed(4)}${result?.read ? ` · ${result.read.entities.length} entities, ${result.read.occurrences.length} occurrences, ${result.read.claims.length} claims${result.revised ? ` · revised: ${result.revised}` : ""}` : ""}`
    );
    writeFileSync(
      path.join(out, `${raw.id}.json`),
      `${JSON.stringify({ doc: { id: raw.id, title: raw.title, source: raw.source.name }, sentences, state, turns }, null, 2)}\n`
    );
  }
  console.log(`\n${files.length} documents · $${total.toFixed(4)} · ${out}`);
};

await main();
