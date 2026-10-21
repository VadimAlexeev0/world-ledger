// Fills a local ledger the way production fills one: corpus documents read concurrently by the
// reader, with real model calls through the gateway, each filed through the same runner and writer
// the ReadDocument Workflow and the Ledger DO use, one filing at a time. The editors' trials and
// filing audits start from it.
//
// usage: tsx scripts/seed-ledger.ts --out <dir> (--docs <id,...> | --match <cluster regex> |
//          --dir <corpus folder>)
//          [--parallel 4]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Usage } from "@world-ledger/agent/model";
import {
  corpusFile,
  readCorpusDoc,
  trialModel,
  trialWikidata,
} from "@world-ledger/agent/scripts/trial-kit";
import type { TurnRecord } from "@world-ledger/agent/session";
import { localD1 } from "@world-ledger/db/local";
import { fileDocument } from "@world-ledger/store/filing/file";
import type {
  FileOptions,
  FileOutcome,
  Filing,
} from "@world-ledger/store/filing/types";
import { readerPorts } from "@world-ledger/store/ports";

import { runReader } from "../src/reader/run";
import { addDocument, chosen, counts, serialWriter } from "./ledger-kit";
import type { CorpusEntry } from "./ledger-kit";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

const main = async () => {
  const out = flag("out");
  if (!out) {
    throw new Error(
      "usage: --out <dir> (--docs <ids> | --match <regex> | --dir <corpus folder>)"
    );
  }
  const entries = chosen({
    docs: flag("docs")?.split(",").filter(Boolean),
    match: flag("match"),
    dir: flag("dir"),
  });
  const parallel = Number(flag("parallel") ?? "4");
  mkdirSync(path.join(out, "sessions"), { recursive: true });
  const local = await localD1(path.join(out, "d1"));
  const serial = serialWriter();
  const file = (filing: Filing, options?: FileOptions): Promise<FileOutcome> =>
    serial(() => fileDocument(local.db, filing, options));
  const model = trialModel();
  console.log(`${entries.length} documents, ${parallel} at a time → ${out}`);
  let spent = 0;
  const queue = [...entries.entries()];
  const read = async ([n, entry]: [number, CorpusEntry]) => {
    await addDocument(local.db, entry);
    const { doc, sentences } = readCorpusDoc(corpusFile(entry.id));
    const turns: TurnRecord[] = [];
    let usage: Usage | null = null;
    const started = Date.now();
    const ending = await runReader({
      sessionId: crypto.randomUUID(),
      step: (_name, _kind, work) => work(),
      context: () =>
        Promise.resolve({
          doc,
          sentences,
          ports: readerPorts(local.db, trialWikidata),
        }),
      model,
      file,
      record: (turn, totals) => {
        turns.push(turn);
        usage = totals;
        return Promise.resolve();
      },
    });
    const cost = (usage as Usage | null)?.costUsd ?? 0;
    spent += cost;
    writeFileSync(
      path.join(
        out,
        "sessions",
        `${String(n + 1).padStart(2, "0")}-${entry.id}.json`
      ),
      `${JSON.stringify({ doc: { id: entry.id, title: entry.title, source: entry.source.name, cluster: entry.cluster }, ...ending, turns }, null, 1)}\n`
    );
    console.log(
      `  ${String(n + 1).padStart(2)} ${entry.source.name}: ${ending.status} (${ending.outcome.slice(0, 120)}) in ${turns.length} turns, $${cost.toFixed(4)}, ${Math.round((Date.now() - started) / 1000)}s`
    );
  };
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        await read(job);
      }
    })
  );
  console.log(`spent $${spent.toFixed(4)}; ledger:`, await counts(local.db));
  await local.dispose();
};

await main();
