import { useState } from "react";

import { Ago } from "@/reader/ago";

import { labelOf } from "../audit";
import { duration, percent, usd } from "../format";
import { starterOf } from "../playground/text";
import { Meter, Nothing, ToneIcon } from "../ui";
import type { Tone } from "../ui";
import type { Learning } from "./data";

// The teacher's runs and the flags' precision (DESIGN.md §15.2): what each run read, proposed and
// cost, with its notes for code; and how often each kind of flag was right.

type Run = Learning["runs"][number];

const RUN_WORDS: Record<string, { word: string; tone: Tone }> = {
  running: { word: "Reading the cases", tone: "neutral" },
  replaying: { word: "Replaying its lessons", tone: "neutral" },
  done: { word: "Done", tone: "good" },
  failed: { word: "Failed", tone: "critical" },
};

const Proposals = ({ run }: { run: Run }) => {
  const [open, setOpen] = useState(false);
  if (run.codeProposals.length === 0) {
    return null;
  }
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rd-focus text-rd-accent rounded text-[12px] hover:underline"
      >
        {open
          ? "Hide its notes for code"
          : `${run.codeProposals.length} ${run.codeProposals.length === 1 ? "note" : "notes"} for code`}
      </button>
      {open && (
        <ul className="mt-1 space-y-2">
          {run.codeProposals.map((p) => (
            <li key={p.title} className="text-[12px]">
              <span className="text-rd-ink font-medium">{p.title}</span>
              <p className="text-rd-ink-2 whitespace-pre-line">{p.detail}</p>
              {p.cases.length > 0 && (
                <p className="text-rd-ink-3">From {p.cases.join(", ")}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const RunLine = ({ run }: { run: Run }) => {
  const words = RUN_WORDS[run.status] ?? {
    word: run.status,
    tone: "neutral" as const,
  };
  return (
    <li className="border-rd-hair space-y-1 border-t px-4 py-2">
      <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
        <ToneIcon tone={words.tone} />
        <span className="text-rd-ink font-medium">{words.word}</span>
        {run.trial && (
          <span className="bg-rd-bg text-rd-ink-2 rounded-full px-1.5 text-[11px] leading-[18px]">
            Trial
          </span>
        )}
        <span className="text-rd-ink-3 text-[12px]">
          started by {starterOf(run.startedBy)}, <Ago at={run.startedAt} />
          {run.endedAt !== null &&
            `, took ${duration(run.endedAt - run.startedAt)}`}
        </span>
      </p>
      <p className="text-rd-ink-2 text-[12px] tabular-nums">
        {run.cases} {run.cases === 1 ? "case" : "cases"} read ·{" "}
        {run.lessons.length} {run.lessons.length === 1 ? "lesson" : "lessons"}{" "}
        proposed · {run.replays} {run.replays === 1 ? "replay" : "replays"} ·{" "}
        {usd(run.costUsd)}
      </p>
      {run.reason && (
        <p className="text-rd-ink-3 line-clamp-2 text-[12px]">
          Why: {run.reason}
        </p>
      )}
      {run.summary && (
        <p className="text-rd-ink-2 text-[12px] whitespace-pre-line">
          {run.summary}
        </p>
      )}
      {run.error && (
        <p className="text-rd-ink flex items-start gap-1.5 text-[12px]">
          <span className="mt-0.5">
            <ToneIcon tone="critical" />
          </span>
          {run.error}
        </p>
      )}
      <Proposals run={run} />
    </li>
  );
};

export const TeacherRuns = ({ runs }: { runs: Learning["runs"] }) => {
  if (runs.length === 0) {
    return (
      <Nothing>
        The teacher has not run. It runs when you ask it, and on its own once
        processing is on.
      </Nothing>
    );
  }
  return (
    <ul>
      {runs.map((r) => (
        <RunLine key={r.id} run={r} />
      ))}
    </ul>
  );
};

const PRECISE = 0.5;

const toneOf = (tuned: boolean, share: number): Tone => {
  if (tuned) {
    return "warning";
  }
  return share >= PRECISE ? "good" : "neutral";
};

/** How often each kind of flag was confirmed, of the verdicts on it. */
export const FlagPrecision = ({ flags }: { flags: Learning["flags"] }) => {
  if (flags.length === 0) {
    return (
      <p className="text-rd-ink-3 py-2 text-[13px]">
        No flag decided yet. Confirm or dismiss flags in Quality, and how often
        each kind is right shows here.
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {flags.map((f) => {
        const decisions = f.confirmed + f.dismissed;
        const share = decisions > 0 ? f.confirmed / decisions : 0;
        const tone = toneOf(f.tuned, share);
        return (
          <li key={f.kind} className="space-y-1">
            <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-[13px]">
              <span className="text-rd-ink">{labelOf(f.kind)}</span>
              <span className="text-rd-ink-3 text-[12px] tabular-nums">
                {f.confirmed} of {decisions} confirmed (
                {percent(f.confirmed, decisions)})
              </span>
            </p>
            <Meter value={f.confirmed} max={decisions} tone={tone} />
            {f.tuned && (
              <p className="text-rd-ink flex items-center gap-1.5 text-[12px]">
                <ToneIcon tone="warning" />
                Being tuned: wrong more often than right; the teacher reads why.
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
};
