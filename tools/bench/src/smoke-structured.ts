// One session in structured mode on a short document, to see the path work before benchmarking it.
import path from "node:path";

import { runSession } from "@world-ledger/agents/harness/session";
import { readerSpec } from "@world-ledger/agents/reader/spec";

import { CORPUS, emptyLedger, readCorpusDoc, trialModel } from "./kit";

const { doc, sentences } = readCorpusDoc(
  path.join(CORPUS, "clusters", "2b12cdbf-7654-4717-bc72-c721aaa34488.json")
);
const state = await runSession(
  readerSpec,
  { doc, sentences, ports: emptyLedger(doc) },
  trialModel({ plugins: [{ id: "response-healing" }] }),
  (turn) => {
    console.log(
      `${turn.n} ${turn.phase} ${turn.outcome} out ${turn.usage.outputTokens} $${turn.usage.costUsd.toFixed(5)} ${turn.finish}${turn.errors.length > 0 ? ` | ${turn.errors.slice(0, 3).join(" | ")}` : ""}`
    );
  },
  { structured: true }
);
console.log(state.status, state.outcome, `$${state.usage.costUsd.toFixed(4)}`);
const last = state.messages.at(-1);
console.log(JSON.stringify(last).slice(0, 300));
