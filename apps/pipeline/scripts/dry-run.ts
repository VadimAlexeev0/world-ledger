// The whole loop on a local ledger, as production runs it once the switch is on (AGENT-LOOP-PLAN.md
// §10.1, step 11): captured documents read concurrently and filed one at a time; then each story
// they touched gets its editor, which judges and writes its edition; then each entity they touched
// gets its editor if the change is material. Every model call goes through the gateway, and every
// write through the runner the Ledger DO uses. A step that fails is tried again, as a Workflow
// tries it. It reports cost per admitted document, editors
// included, with failures and timings, and keeps every session for reading call by call. Sessions
// and turns are recorded in the ledger as the Workflows record them, so the console shows the cost.
//
// Trials of models and prompts run in the playground, on production's ledger (PLAYGROUND-PLAN.md);
// this script stays for offline work on the local stack.
//
// usage: tsx scripts/dry-run.ts --out <dir> (--dir <corpus folder> | --match <regex> | --docs <ids>)
//          [--skip 0] [--limit 100] [--parallel 6] [--editors 3] [--skip-entities]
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
import { editStory } from "@world-ledger/store/editing/edit";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";
import { fileDocument } from "@world-ledger/store/filing/file";
import { readerPorts } from "@world-ledger/store/ports";
import { applyProfile } from "@world-ledger/store/profile/apply";
import { freshItem, nextRevision } from "@world-ledger/store/profile/dossier";
import { materialChange } from "@world-ledger/store/profile/material";
import { entityEditorPorts } from "@world-ledger/store/profile/ports";
import {
  closeSession,
  openEditorSession,
  openSession,
  recordTurn,
} from "@world-ledger/store/sessions";

import { runEditor } from "../src/editor/run";
import { runEntityEditor } from "../src/entity-editor/run";
import { runReader } from "../src/reader/run";
import type { StepRunner } from "../src/reader/run";
import { stoppedBy } from "../src/stopped";
import { addDocument, chosen, counts, serialWriter } from "./ledger-kit";
import type { CorpusEntry } from "./ledger-kit";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const has = (name: string) => args.includes(`--${name}`);

type Stage = "reader" | "story" | "entity";

interface Run {
  stage: Stage;
  subject: string;
  status: string;
  outcome: string;
  turns: number;
  cost: number;
  seconds: number;
}

const SECOND_MS = 1000;
const STEP_RETRIES = 3;
const RETRY_DELAY_MS = 5000;

const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- timers have no promise form
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** A step as a Workflow runs one: a failure is tried again with backoff, and each retry logged. */
const step: StepRunner = async (name, _kind, work) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- a retry waits for the attempt before it
      return await work();
    } catch (error) {
      if (attempt >= STEP_RETRIES) {
        throw error;
      }
      console.log(`    retrying ${name}: ${stoppedBy(error).slice(0, 200)}`);
      // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
      await sleep(RETRY_DELAY_MS * 2 ** attempt);
    }
  }
};

/** Up to `width` jobs at a time, in order of the list. */
const pool = async <T>(
  items: T[],
  width: number,
  job: (item: T, n: number) => Promise<void>
) => {
  const queue = [...items.entries()];
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        // oxlint-disable-next-line no-await-in-loop -- each worker takes the next job when it is free
        await job(next[1], next[0]);
      }
    })
  );
};

const summary = (runs: Run[], stage: Stage) => {
  const own = runs.filter((r) => r.stage === stage);
  const by = (status: string) => own.filter((r) => r.status === status).length;
  const seconds = own.map((r) => r.seconds).toSorted((a, b) => a - b);
  return {
    runs: own.length,
    done: by("done"),
    skipped: by("skipped"),
    failed: by("failed"),
    cost: own.reduce((sum, r) => sum + r.cost, 0),
    turns: own.reduce((sum, r) => sum + r.turns, 0),
    medianSeconds: seconds[Math.floor(seconds.length / 2)] ?? 0,
    maxSeconds: seconds.at(-1) ?? 0,
  };
};

const main = async () => {
  const out = flag("out");
  if (!out) {
    throw new Error(
      "usage: --out <dir> (--dir <corpus folder> | --match <regex> | --docs <ids>)"
    );
  }
  const skip = Number(flag("skip") ?? "0");
  const limit = Number(flag("limit") ?? "100");
  const entries = chosen({
    docs: flag("docs")?.split(",").filter(Boolean),
    match: flag("match"),
    dir: flag("dir"),
  }).slice(skip, skip + limit);
  const parallel = Number(flag("parallel") ?? "6");
  const editors = Number(flag("editors") ?? "3");
  for (const stage of ["reader", "story", "entity"]) {
    mkdirSync(path.join(out, stage), { recursive: true });
  }
  const local = await localD1(path.join(out, "d1"));
  const { db } = local;
  const serial = serialWriter();
  const model = trialModel();
  const runs: Run[] = [];
  const stories = new Set<string>();
  const entities = new Set<string>();
  const started = Date.now();

  const keep = (
    stage: Stage,
    name: string,
    body: Record<string, unknown>,
    run: Run
  ) => {
    runs.push(run);
    writeFileSync(
      path.join(out, stage, `${name}.json`),
      `${JSON.stringify(body, null, 1)}\n`
    );
    console.log(
      `  ${stage} ${run.subject}: ${run.status} (${run.outcome.slice(0, 100)}) in ${run.turns} turns, $${run.cost.toFixed(4)}, ${run.seconds}s`
    );
  };

  console.log(`${entries.length} documents, ${parallel} at a time → ${out}`);
  await pool(entries, parallel, async (entry: CorpusEntry, n) => {
    await addDocument(db, entry);
    const { doc, sentences } = readCorpusDoc(corpusFile(entry.id));
    const turns: TurnRecord[] = [];
    let usage: Usage | null = null;
    const at = Date.now();
    const readerSession = crypto.randomUUID();
    await openSession(db, {
      id: readerSession,
      agent: "reader",
      documentId: entry.id,
    });
    const ending = await runReader({
      sessionId: readerSession,
      step,
      context: () =>
        Promise.resolve({
          doc,
          sentences,
          ports: readerPorts(db, trialWikidata),
        }),
      model,
      file: (filing, options) =>
        serial(() => fileDocument(db, filing, options)),
      record: (turn, totals) => {
        turns.push(turn);
        usage = totals;
        return recordTurn(db, readerSession, turn, totals);
      },
    });
    await closeSession(db, readerSession, {
      status: ending.status,
      outcome: ending.outcome,
      revised: false,
      transcriptKey: null,
    });
    for (const id of ending.receipt?.touched.story ?? []) {
      stories.add(id);
    }
    for (const id of ending.receipt?.touched.entity ?? []) {
      entities.add(id);
    }
    keep(
      "reader",
      `${String(n + 1).padStart(3, "0")}-${entry.id}`,
      {
        doc: { id: entry.id, title: entry.title, source: entry.source.name },
        ...ending,
        turns,
      },
      {
        stage: "reader",
        subject: `${entry.source.name} ${entry.id.slice(0, 8)}`,
        status: ending.status,
        outcome: ending.outcome,
        turns: turns.length,
        cost: (usage as Usage | null)?.costUsd ?? 0,
        seconds: Math.round((Date.now() - at) / SECOND_MS),
      }
    );
  });

  // Story editors next: their judgements set the labels the entity editors cite.
  console.log(`${stories.size} stories to edit, ${editors} at a time`);
  await pool([...stories], editors, async (storyId) => {
    const turns: TurnRecord[] = [];
    let usage: Usage | null = null;
    const at = Date.now();
    const view = await loadStoryView(db, storyId);
    if (!view) {
      return;
    }
    const storySession = crypto.randomUUID();
    await openEditorSession(db, {
      id: storySession,
      agent: "story_editor",
      subjectKind: "story",
      subjectId: storyId,
    });
    const ending = await runEditor({
      sessionId: storySession,
      revision: view.story.revision + 1,
      step,
      // Loaded again at the start, as the Workflow does: an editor before it may have merged it.
      load: () => loadStoryView(db, storyId),
      ports: editorPorts(db),
      model,
      edit: (edit) => serial(() => editStory(db, edit)),
      record: (turn, totals) => {
        turns.push(turn);
        usage = totals;
        return recordTurn(db, storySession, turn, totals);
      },
    });
    await closeSession(db, storySession, {
      status: ending.status,
      outcome: ending.outcome,
      revised: false,
      transcriptKey: null,
    });
    keep(
      "story",
      storyId,
      {
        story: storyId,
        status: ending.status,
        outcome: ending.outcome,
        turns,
        edit: ending.edit,
        state: ending.state,
      },
      {
        stage: "story",
        subject: `${storyId} "${view.story.title.slice(0, 50)}"`,
        status: ending.status,
        outcome: ending.outcome,
        turns: turns.length,
        cost: (usage as Usage | null)?.costUsd ?? 0,
        seconds: Math.round((Date.now() - at) / SECOND_MS),
      }
    );
  });

  if (!has("skip-entities")) {
    console.log(`${entities.size} entities to look at, ${editors} at a time`);
    await pool([...entities], editors, async (entityId) => {
      const turns: TurnRecord[] = [];
      let usage: Usage | null = null;
      const at = Date.now();
      const entitySession = crypto.randomUUID();
      let opened = false;
      const ending = await runEntityEditor({
        sessionId: entitySession,
        entityId,
        revision: await nextRevision(db, entityId),
        step,
        ports: () => entityEditorPorts(db, trialWikidata),
        model,
        materiality: () => materialChange(db, entityId),
        enrichment: () => freshItem(db, trialWikidata, entityId),
        open: async () => {
          opened = true;
          await openEditorSession(db, {
            id: entitySession,
            agent: "entity_editor",
            subjectKind: "entity",
            subjectId: entityId,
          });
        },
        profile: (write) => serial(() => applyProfile(db, write)),
        record: (turn, totals) => {
          turns.push(turn);
          usage = totals;
          return recordTurn(db, entitySession, turn, totals);
        },
      });
      if (opened) {
        await closeSession(db, entitySession, {
          status: ending.status,
          outcome: ending.outcome,
          revised: ending.revised,
          transcriptKey: null,
        });
      }
      keep(
        "entity",
        entityId,
        {
          entity: entityId,
          ...ending,
          result: ending.state?.results.check ?? null,
          turns,
        },
        {
          stage: "entity",
          subject: entityId,
          status: ending.status,
          outcome: ending.outcome,
          turns: turns.length,
          cost: (usage as Usage | null)?.costUsd ?? 0,
          seconds: Math.round((Date.now() - at) / SECOND_MS),
        }
      );
    });
  }

  const reader = summary(runs, "reader");
  const story = summary(runs, "story");
  const entity = summary(runs, "entity");
  const total = reader.cost + story.cost + entity.cost;
  const report = {
    documents: entries.length,
    admitted: reader.done,
    reader,
    story,
    entity,
    total,
    perAdmitted: reader.done > 0 ? total / reader.done : null,
    minutes: Math.round((Date.now() - started) / 60_000),
    ledger: await counts(db),
  };
  writeFileSync(
    path.join(out, "report.json"),
    `${JSON.stringify({ report, runs }, null, 1)}\n`
  );
  console.log(JSON.stringify(report, null, 1));
  await local.dispose();
};

await main();
