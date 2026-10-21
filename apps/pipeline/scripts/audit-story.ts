// Runs the auditor on a story of a local ledger, as the Audit Workflow does: a story audit (findings
// with exact edits, written through the Ledger's audit runner with --apply), or a blind sample of
// its judged claims (--sample N) scored against the editor. Every model call goes through the
// gateway; the auditor is tier 1 (Opus on Anthropic). Saves the session for reading call by call.
//
// usage: tsx scripts/audit-story.ts --ledger <d1 dir> --story <id> --out <file>
//          [--apply] [--sample 20]
import { writeFileSync } from "node:fs";

import type { Usage } from "@world-ledger/agent/model";
import { trialModel } from "@world-ledger/agent/scripts/trial-kit";
import type { TurnRecord } from "@world-ledger/agent/session";
import { localD1 } from "@world-ledger/db/local";
import { applyAudit } from "@world-ledger/store/audit/apply";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";

import { runAudit, runSample } from "../src/auditor/run";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const has = (name: string) => args.includes(`--${name}`);

const main = async () => {
  const ledger = flag("ledger");
  const storyId = flag("story");
  const out = flag("out");
  if (!(ledger && storyId && out)) {
    throw new Error("usage: --ledger <d1 dir> --story <id> --out <file>");
  }
  const local = await localD1(ledger);
  const turns: TurnRecord[] = [];
  let usage: Usage | null = null;
  const started = Date.now();
  const common = {
    sessionId: crypto.randomUUID(),
    step: (_name: string, _kind: string, work: () => Promise<string>) => work(),
    load: () => loadStoryView(local.db, storyId),
    ports: editorPorts(local.db),
    model: trialModel(),
    record: (turn: TurnRecord, totals: Usage) => {
      turns.push(turn);
      usage = totals;
      console.log(
        `  turn ${turn.n} ${turn.phase} ${turn.outcome}: ${turn.usage.inputTokens} in (${turn.usage.cachedTokens} cached), ${turn.usage.outputTokens} out, $${turn.usage.costUsd.toFixed(4)}, ${Math.round(turn.latencyMs / 1000)}s${turn.errors.length > 0 ? `\n    ${turn.errors.slice(0, 4).join("\n    ")}` : ""}`
      );
      return Promise.resolve();
    },
  };
  const size = flag("sample");
  const ending = size
    ? await runSample({ ...common, size: Number(size), seed: Date.now() })
    : await runAudit({
        ...common,
        storyId,
        audit: (write) =>
          has("apply")
            ? applyAudit(local.db, write)
            : Promise.resolve({ invalid: ["not applied: pass --apply"] }),
      });
  const cost = (usage as Usage | null)?.costUsd ?? 0;
  writeFileSync(
    out,
    `${JSON.stringify({ story: storyId, cost, seconds: Math.round((Date.now() - started) / 1000), ...ending, turns }, null, 1)}\n`
  );
  console.log(
    `auditor on ${storyId}: ${ending.status} (${ending.outcome}) in ${turns.length} turns, $${cost.toFixed(4)} → ${out}`
  );
  await local.dispose();
};

await main();
