// Runs the story editor on a story of a local ledger, the way the EditStory Workflow runs it: the
// story loaded once, every model call through the gateway, the edition written by the same runner
// the Ledger DO uses (with --apply). Saves the session, its turns and its cost for reading call by
// call. A session can start from another's state after its judge phase (--from), so models can be
// compared on the write phase over the same judgements.
//
// usage: tsx scripts/edit-story.ts --ledger <d1 dir> --story <id> --out <file>
//          [--variant production|muse|haiku-low|sonnet-medium|...] [--apply]
//          [--now <epoch ms>] [--from <session file>]
import { readFileSync, writeFileSync } from "node:fs";

import { storyContext } from "@world-ledger/agent/editor/ports";
import { EDITOR_SYSTEM } from "@world-ledger/agent/editor/prompt";
import { storyEditorSpec } from "@world-ledger/agent/editor/spec";
import type { Effort, Usage } from "@world-ledger/agent/model";
import { trialModel } from "@world-ledger/agent/scripts/trial-kit";
import type {
  RunOptions,
  SessionState,
  TurnRecord,
} from "@world-ledger/agent/session";
import { tiers } from "@world-ledger/agent/tiers";
import type { Tier } from "@world-ledger/agent/tiers";
import { localD1 } from "@world-ledger/db/local";
import { editStory } from "@world-ledger/store/editing/edit";
import { editorPorts } from "@world-ledger/store/editing/ports";
import type { EditOutcome } from "@world-ledger/store/editing/types";
import { loadStoryView } from "@world-ledger/store/editing/view";

import { runEditor } from "../src/editor/run";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const has = (name: string) => args.includes(`--${name}`);

const onClaude = (
  model: string,
  effort: Effort,
  maxTokens = 64_000
): Partial<Tier> => ({
  provider: "anthropic",
  model,
  effort,
  maxTokens,
});

// The write phase and its self-check on one model at one effort (the judge stays on its tier,
// unless the variant names it): Anthropic caches only a fixed prefix and one effort per session.
const writing = (tier: Partial<Tier>, judge = false): RunOptions => ({
  tiers: {
    ...(judge ? { judge: tier } : {}),
    write: tier,
    check: tier,
  },
});

// production is the tiers as deployed: Muse judges, Haiku writes and checks (owner, 21 Oct).
const VARIANTS: Record<string, RunOptions> = {
  production: {},
  muse: writing(tiers.work),
  "haiku-low": writing(onClaude("claude-haiku-5-5", "low")),
  "haiku-medium": writing(onClaude("claude-haiku-5-5", "medium")),
  "sonnet-medium": writing(onClaude("claude-sonnet-5-5", "medium")),
  "haiku-medium-all": writing(onClaude("claude-haiku-5-5", "medium"), true),
};

interface Saved {
  state: SessionState;
}

/** A session's state at the end of its judge phase, from a saved trial. */
const afterJudge = (file: string): SessionState => {
  const saved = JSON.parse(readFileSync(file, "utf-8")) as {
    afterJudge: SessionState | null;
  };
  if (!saved.afterJudge) {
    throw new Error(`${file} has no state after its judge phase`);
  }
  return saved.afterJudge;
};

const main = async () => {
  const ledger = flag("ledger");
  const storyId = flag("story");
  const out = flag("out");
  if (!(ledger && storyId && out)) {
    throw new Error("usage: --ledger <d1 dir> --story <id> --out <file>");
  }
  const variant = flag("variant") ?? "production";
  const options = VARIANTS[variant];
  if (!options) {
    throw new Error(
      `no variant ${variant}; known: ${Object.keys(VARIANTS).join(", ")}`
    );
  }
  const now = Number(flag("now") ?? Date.now());
  const local = await localD1(ledger);
  const view = await loadStoryView(local.db, storyId, now);
  if (!view) {
    throw new Error(`no story ${storyId}`);
  }
  const revision = view.story.revision + 1;
  if (has("show")) {
    const ctx = storyContext(view, editorPorts(local.db));
    const opening = await storyEditorSpec.opening(ctx, {});
    const judge = await storyEditorSpec.phases[0]?.enter(ctx, {}, {});
    writeFileSync(out, `${EDITOR_SYSTEM}\n\n${opening}\n\n${judge}\n`);
    console.log(
      `system ${EDITOR_SYSTEM.length} chars, opening ${opening.length} chars, ${ctx.due.size} claims due → ${out}`
    );
    await local.dispose();
    return;
  }
  const from = flag("from");
  const turns: TurnRecord[] = [];
  let usage: Usage | null = null;
  let judged: SessionState | null = null;
  const started = Date.now();
  const sessionId = crypto.randomUUID();
  // A session continued from another's judge phase replays nothing: its first step is the write.
  let first: SessionState | null = from
    ? { ...afterJudge(from), id: sessionId }
    : null;
  const ending = await runEditor({
    sessionId,
    revision,
    step: (_name, _kind, work) => work(),
    load: () => Promise.resolve(view),
    ports: editorPorts(local.db),
    model: trialModel(),
    edit: (edit): Promise<EditOutcome> =>
      has("apply")
        ? editStory(local.db, edit)
        : Promise.resolve({
            receipt: {
              seq: 0,
              revision,
              touched: {},
              replayed: false,
              notes: ["not applied"],
            },
          }),
    record: (turn, totals) => {
      turns.push(turn);
      usage = totals;
      const tokens = `${turn.usage.inputTokens} in (${turn.usage.cachedTokens} cached), ${turn.usage.outputTokens} out (${turn.usage.reasoningTokens} reasoning)`;
      console.log(
        `  turn ${turn.n} ${turn.phase} ${turn.model} ${turn.outcome}: ${tokens}, $${turn.usage.costUsd.toFixed(4)}, ${Math.round(turn.latencyMs / 1000)}s${turn.errors.length > 0 ? `\n    ${turn.errors.slice(0, 4).join("\n    ")}` : ""}`
      );
      return Promise.resolve();
    },
    spec: storyEditorSpec,
    options,
    initial: () => {
      const state = first;
      first = null;
      return state;
    },
    onState: (state) => {
      if (state.phase === 1 && !state.entered && !judged) {
        judged = structuredClone(state);
      }
    },
  });
  const cost = (usage as Usage | null)?.costUsd ?? 0;
  writeFileSync(
    out,
    `${JSON.stringify(
      {
        story: storyId,
        variant,
        from: from ?? null,
        seconds: Math.round((Date.now() - started) / 1000),
        cost,
        status: ending.status,
        outcome: ending.outcome,
        turns,
        edit: ending.edit,
        receipt: ending.receipt,
        afterJudge: judged,
        state: ending.state,
      } satisfies Record<string, unknown> & Partial<Saved>,
      null,
      1
    )}\n`
  );
  console.log(
    `${variant} on ${storyId}: ${ending.status} (${ending.outcome.slice(0, 160)}) in ${turns.length} turns, $${cost.toFixed(4)}, ${Math.round((Date.now() - started) / 1000)}s → ${out}`
  );
  await local.dispose();
};

await main();
