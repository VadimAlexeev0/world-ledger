// Prints a playground run for reading together (PLAYGROUND-PLAN.md §5): its columns and sessions
// with their figures, and with --full every session's transcript, turn by turn, and each column's
// outputs. Given a column's ID, prints that column alone; given an advisor's, its rounds and, with
// --full, its own sessions. --save <dir> also writes the raw transcripts and outputs there.
//
// usage: pnpm --filter @world-ledger/qa playground <pg_… | pgc_… | adv_…> [--full] [--save <dir>] [--stage prod]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getR2, queryD1, stageOf } from "./stage.ts";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const [id] = args;
if (!id || id.startsWith("--")) {
  throw new Error(
    "usage: playground <pg_… | pgc_… | adv_…> [--full] [--save <dir>]"
  );
}
const stage = stageOf(flag("stage") ?? "prod");
const full = args.includes("--full");
const save = flag("save");
const { bucket } = stage;
if (!bucket) {
  throw new Error("This stage has no documents bucket");
}

// IDs are this tool's own arguments, checked to be IDs before they reach SQL.
const ID = /^[a-z]+_[a-z0-9]+$/u;
if (!ID.test(id)) {
  throw new Error(`Not a playground ID: ${id}`);
}

const rows = (sql: string) => queryD1(stage.database, sql);
const money = (n: unknown) => `$${Number(n ?? 0).toFixed(4)}`;
const SHORT = 600;
const clip = (text: string) =>
  full || text.length <= SHORT
    ? text
    : `${text.slice(0, SHORT)}… (${text.length} chars)`;

interface Transcript {
  agent: string;
  subjectId: string;
  status: string;
  outcome: string;
  turns?: {
    n: number;
    phase: string;
    model: string;
    cost_usd?: number;
    costUsd?: number;
    latency_ms?: number;
    latencyMs?: number;
  }[];
  messages: {
    role: string;
    content: string;
    tool_calls?: { function: { name: string; arguments: string } }[];
  }[];
}

const printTranscript = (key: string) => {
  const text = getR2(bucket, key);
  if (!text) {
    console.log(`    (no transcript at ${key})`);
    return;
  }
  if (save) {
    writeFileSync(path.join(save, path.basename(key)), text);
  }
  const t = JSON.parse(text) as Transcript;
  console.log(
    `    turns: ${(t.turns ?? []).map((u) => `${u.n} ${u.phase} ${u.model} ${money(u.costUsd ?? u.cost_usd)}`).join(" · ")}`
  );
  for (const m of t.messages) {
    console.log(`\n    — ${m.role}`);
    if (m.content) {
      console.log(
        clip(m.content)
          .split("\n")
          .map((line) => `      ${line}`)
          .join("\n")
      );
    }
    for (const call of m.tool_calls ?? []) {
      console.log(
        `      ↳ ${call.function.name} ${clip(call.function.arguments)}`
      );
    }
  }
};

const printColumn = (column: Record<string, unknown>) => {
  console.log(
    `\n## ${String(column.label)} (${String(column.id)}): ${String(column.status)}, ${money(column.cost_usd)}, ${String(column.turns)} turns${column.outcome ? ` — ${String(column.outcome)}` : ""}`
  );
  console.log(`  config: ${clip(String(column.config))}`);
  const sessions = rows(
    `select * from playground_session where column_id = '${String(column.id)}' order by started_at`
  );
  for (const s of sessions) {
    console.log(
      `\n  ### ${String(s.agent)} ${String(s.subject_id)} (${String(s.id)}): ${String(s.status)}, ${String(s.model ?? "")}, ${String(s.turns)} turns, ${money(s.cost_usd)}${s.outcome ? ` — ${clip(String(s.outcome))}` : ""}`
    );
    if (full && s.transcript_key) {
      printTranscript(String(s.transcript_key));
    }
  }
  if (column.outputs_key) {
    const outputs = getR2(bucket, String(column.outputs_key));
    if (outputs && save) {
      writeFileSync(
        path.join(save, `${String(column.id)}-outputs.json`),
        outputs
      );
    }
    if (outputs) {
      const o = JSON.parse(outputs) as {
        stories: {
          id: string;
          name: string | null;
          edition: { body: unknown } | null;
        }[];
        entities: {
          id: string;
          name: string | null;
          edition: { body: unknown } | null;
        }[];
      };
      console.log("\n  outputs:");
      for (const s of [...o.stories, ...o.entities]) {
        console.log(
          `    ${s.id} ${s.name ?? ""}: ${s.edition ? clip(JSON.stringify(s.edition.body)) : "(no edition)"}`
        );
      }
    }
  }
};

if (save) {
  mkdirSync(save, { recursive: true });
}
interface Round {
  n: number;
  name: string | null;
  reason: string | null;
  diagnosis: string | null;
  edits?: { part: string; find: string; replace: string }[];
  columnId: string | null;
  verdict: string | null;
  score: number | null;
  reasons: string | null;
  failed: string | null;
  sessions: {
    id: string;
    role: string;
    turns: number;
    costUsd: number;
    transcriptKey: string | null;
  }[];
}

const printAdvisor = (advisor: Record<string, unknown>) => {
  console.log(
    `# ${String(advisor.id)}: ${String(advisor.agent)} from ${String(advisor.base_column_id)}, ${String(advisor.status)}, advisor ${money(advisor.cost_usd)}, its run ${String(advisor.run_id ?? "")}${advisor.outcome ? ` — ${String(advisor.outcome)}` : ""}`
  );
  console.log(`  goal: ${String(advisor.goal)}`);
  for (const r of JSON.parse(String(advisor.rounds)) as Round[]) {
    console.log(
      `\n## Round ${r.n}: ${r.name ?? "(no proposal)"} → ${r.failed ? `failed: ${r.failed}` : `${r.verdict} ${r.score}/10`} (column ${r.columnId ?? "none"})`
    );
    console.log(
      `  tried: ${r.reason ?? ""}\n  diagnosis: ${clip(r.diagnosis ?? "")}`
    );
    for (const e of r.edits ?? []) {
      console.log(
        `  edit ${e.part}:\n    - ${clip(e.find)}\n    + ${clip(e.replace)}`
      );
    }
    if (r.reasons) {
      console.log(`  judged: ${clip(r.reasons)}`);
    }
    for (const session of r.sessions) {
      console.log(
        `\n  ### ${session.role} (${session.id}): ${session.turns} turns, ${money(session.costUsd)}`
      );
      if (full && session.transcriptKey) {
        printTranscript(session.transcriptKey);
      }
    }
  }
};

if (id.startsWith("adv_")) {
  const [advisor] = rows(`select * from advisor_run where id = '${id}'`);
  if (!advisor) {
    throw new Error(`No advisor run ${id}`);
  }
  printAdvisor(advisor);
} else if (id.startsWith("pgc_")) {
  const [column] = rows(`select * from playground_column where id = '${id}'`);
  if (!column) {
    throw new Error(`No column ${id}`);
  }
  printColumn(column);
} else {
  const [run] = rows(`select * from playground_run where id = '${id}'`);
  if (!run) {
    throw new Error(`No run ${id}`);
  }
  console.log(
    `# ${String(run.id)}: ${String(run.subject_kind)} ${String(run.subject_id)}, ${String(run.status)}, ${money(run.cost_usd)}, started by ${String(run.started_by)}${run.note ? ` — ${String(run.note)}` : ""}`
  );
  for (const column of rows(
    `select * from playground_column where run_id = '${id}' order by position`
  )) {
    printColumn(column);
  }
}
