// Scores the story editor's merges and relinks against an identity audit of the same ledger
// (scripts/audit-ledger.ts on lean-loop): for each duplicate the audit found within reach of the
// story, whether code proposed it as a suspect and whether the editor merged it; and every merge the
// editor made that the audit did not ask for, to read by hand.
//
// usage: tsx scripts/score-merges.ts --ledger <d1 dir> --story <id> --audit <audit.json>
//          [--trial <edit-story output>] [--now <epoch ms>]
import { readFileSync } from "node:fs";

import { localD1 } from "@world-ledger/db/local";
import { suspectDuplicates } from "@world-ledger/ledger/contracts/suspects";
import type { StoryEdit } from "@world-ledger/store/editing/types";
import { loadStoryView } from "@world-ledger/store/editing/view";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

interface Audit {
  audit: { duplicates: { kind: string; ids: string[]; note: string }[] };
}

const pairKey = (a: string, b: string) => [a, b].toSorted().join(" ");

const main = async () => {
  const ledger = flag("ledger");
  const storyId = flag("story");
  const auditFile = flag("audit");
  if (!(ledger && storyId && auditFile)) {
    throw new Error("usage: --ledger <d1 dir> --story <id> --audit <file>");
  }
  const local = await localD1(ledger);
  const view = await loadStoryView(
    local.db,
    storyId,
    Number(flag("now") ?? Date.now())
  );
  await local.dispose();
  if (!view) {
    throw new Error(`no story ${storyId}`);
  }
  const inReach = new Set([
    view.story.id,
    ...view.claims.map((c) => c.id),
    ...view.events.map((e) => e.id),
    ...view.related.flatMap((s) => [s.id, ...s.events.map((e) => e.id)]),
  ]);
  const mine = new Set([
    view.story.id,
    ...view.claims.map((c) => c.id),
    ...view.events.map((e) => e.id),
  ]);
  const audit = JSON.parse(readFileSync(auditFile, "utf-8")) as Audit;
  // An audit group of three is three pairs; a pair is in reach when both ends are and one is this story's.
  const wanted = audit.audit.duplicates
    .filter((d) => d.kind !== "entity")
    .flatMap((d) =>
      d.ids.flatMap((a, i) =>
        d.ids.slice(i + 1).map((b) => ({ kind: d.kind, a, b, note: d.note }))
      )
    )
    .filter(
      (p) =>
        inReach.has(p.a) && inReach.has(p.b) && (mine.has(p.a) || mine.has(p.b))
    );
  const suspects = new Set(
    suspectDuplicates(view).map((s) => pairKey(s.a, s.b))
  );
  const trialFile = flag("trial");
  const edit = trialFile
    ? (
        JSON.parse(readFileSync(trialFile, "utf-8")) as {
          edit: StoryEdit | null;
        }
      ).edit
    : null;
  const merged = new Map<string, string>();
  for (const r of edit?.relinks ?? []) {
    if (r.kind === "same_as") {
      merged.set(pairKey(r.claimId, r.otherId), "claim");
    }
  }
  for (const m of edit?.merges ?? []) {
    merged.set(pairKey(m.fromId, m.intoId), m.kind);
  }
  let proposed = 0;
  let caught = 0;
  for (const p of wanted) {
    const key = pairKey(p.a, p.b);
    const s = suspects.has(key);
    const m = merged.has(key);
    proposed += Number(s);
    caught += Number(m);
    console.log(
      `${p.kind} ${p.a} ${p.b}: ${s ? "suspected" : "not suspected"}, ${m ? "merged" : "not merged"} — ${p.note}`
    );
  }
  const auditKeys = new Set(wanted.map((p) => pairKey(p.a, p.b)));
  const extra = [...merged].filter(([key]) => !auditKeys.has(key));
  console.log(
    `\n${wanted.length} audit pairs in reach; code suspected ${proposed}; the editor merged ${caught}; ${extra.length} merges the audit did not list:`
  );
  for (const [key, kind] of extra) {
    console.log(`  ${kind} ${key}`);
  }
};

await main();
