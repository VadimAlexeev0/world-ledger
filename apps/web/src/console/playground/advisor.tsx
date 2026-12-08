import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useState } from "react";

import { Ago } from "@/reading/ago";

import { usd } from "../format";
import {
  BUTTON,
  CONTROL,
  LINK,
  Nothing,
  PRIMARY,
  Select,
  ToneIcon,
} from "../ui";
import type { Tone } from "../ui";
import {
  useAdvise,
  useAdvisorTranscript,
  useAdvisors,
  useStopAdvisor,
} from "./data";
import type { Advisor, AdvisorRound, RunView } from "./data";
import { Fold } from "./folds";
import { Messages } from "./sessions";
import { AGENT_LABELS, AGENTS } from "./text";
import type { AgentKey } from "./text";

// The advisor on a run's page (design.md §14.5): a form to start it from a finished column, then
// each advisor run with its rounds, what each tried, how it was judged and its sessions.

const DEFAULT_ROUNDS = 4;
const MAX_ROUNDS = 8;

const STATUS_TONE: Record<Advisor["status"], Tone> = {
  waiting: "neutral",
  running: "neutral",
  done: "good",
  failed: "critical",
};

const STATUS: Record<Advisor["status"], string> = {
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
};

const VERDICT_TONE: Record<NonNullable<AdvisorRound["verdict"]>, Tone> = {
  better: "good",
  same: "neutral",
  worse: "warning",
};

const VERDICT: Record<NonNullable<AdvisorRound["verdict"]>, string> = {
  better: "Better",
  same: "Same",
  worse: "Worse",
};

const ROLE = { propose: "Proposal", judge: "Judgement" } as const;

/** A round that ended the run because the goal assumed what the evidence did not bear out. */
const unfounded = (round: AdvisorRound) =>
  round.premiseHolds === false && round.edits.length === 0;

const sentence = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}${text.endsWith(".") ? "" : "."}`;

const roundCost = (round: AdvisorRound) =>
  round.sessions.reduce((sum, s) => sum + s.costUsd, 0);

const StartForm = ({ run, onDone }: { run: RunView; onDone: () => void }) => {
  const advise = useAdvise();
  const goalId = useId();
  const roundsId = useId();
  const finished = run.columns.filter((c) => c.status === "done");
  const [columnId, setColumnId] = useState(finished[0]?.id ?? "");
  const column = finished.find((c) => c.id === columnId);
  const ran = AGENTS.filter((a) => column?.config[a].run);
  const [agent, setAgent] = useState<AgentKey>(ran[0] ?? "reader");
  const [goal, setGoal] = useState("");
  const [rounds, setRounds] = useState(DEFAULT_ROUNDS);
  const chosen = ran.includes(agent) ? agent : ran[0];
  if (finished.length === 0) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        The advisor starts from a finished column.
      </p>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!chosen) {
          return;
        }
        advise.mutate(
          {
            baseColumnId: columnId,
            agent: chosen,
            goal: goal.trim(),
            maxRounds: rounds,
          },
          { onSuccess: (outcome) => !("refused" in outcome) && onDone() }
        );
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          label="Column to start from"
          value={columnId}
          onChange={setColumnId}
          options={finished.map((c) => ({ value: c.id, label: c.label }))}
        />
        <Select
          label="Agent to tune"
          value={chosen ?? ""}
          onChange={(value) => setAgent(value as AgentKey)}
          options={ran.map((a) => ({ value: a, label: AGENT_LABELS[a] }))}
        />
        <label htmlFor={roundsId} className="text-rd-ink-2 text-[13px]">
          Rounds
        </label>
        <input
          id={roundsId}
          type="number"
          min={1}
          max={MAX_ROUNDS}
          value={rounds}
          onChange={(e) =>
            setRounds(
              Math.min(MAX_ROUNDS, Math.max(1, Number(e.target.value) || 1))
            )
          }
          className={cn(CONTROL, "w-16 tabular-nums")}
        />
      </div>
      <div>
        <label htmlFor={goalId} className="text-rd-ink-3 block text-[12px]">
          Goal: what should change, in your words
        </label>
        <textarea
          id={goalId}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          rows={3}
          placeholder="Fewer background events filed as new; keep every claim attributed."
          className={cn(CONTROL, "mt-1 h-auto w-full py-2 leading-relaxed")}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!goal.trim() || !chosen || advise.isPending}
          className={PRIMARY}
        >
          Start the advisor
        </button>
        <button type="button" onClick={onDone} className={BUTTON}>
          Cancel
        </button>
        <p className="text-rd-ink-3 text-[12px]">
          Runs on tier 1 (Opus) with no cap. Each round proposes an edit, runs a
          column with it and judges the result against the best so far.
        </p>
      </div>
    </form>
  );
};

// Longer prose folds to its first lines (design.md §14.5).
const FOLD_AT = 320;

const Folded = ({ label, text }: { label: string; text: string }) => {
  const [open, setOpen] = useState(text.length <= FOLD_AT);
  return (
    <div>
      <p className={cn("text-rd-ink-2", !open && "line-clamp-3")}>
        <span className="text-rd-ink-3">{label}: </span>
        {text}
      </p>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(LINK, "text-[12px]")}
        >
          Show all
        </button>
      )}
    </div>
  );
};

const Edits = ({ round }: { round: AdvisorRound }) => (
  <ol className="space-y-2">
    {round.edits.map((edit, i) => (
      // oxlint-disable-next-line react/no-array-index-key -- edits apply in order
      <li
        key={i}
        className="bg-rd-bg rounded-lg p-2 text-[12px] leading-relaxed"
      >
        <p className="text-rd-ink-3 mb-1 text-[11px] font-medium">
          {edit.part}
        </p>
        <p className="text-rd-ink-2 font-mono break-words whitespace-pre-wrap line-through">
          − {edit.find}
        </p>
        <p className="text-rd-ink font-mono break-words whitespace-pre-wrap underline decoration-[var(--cs-good)]">
          + {edit.replace}
        </p>
      </li>
    ))}
  </ol>
);

const AdvisorSession = ({
  advisorId,
  session,
}: {
  advisorId: string;
  session: AdvisorRound["sessions"][number];
}) => {
  const [open, setOpen] = useState(false);
  const query = useAdvisorTranscript(advisorId, session.id, open);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(LINK, "text-[12px]")}
      >
        {ROLE[session.role]} · {session.turns} turns · {usd(session.costUsd)}
      </button>
      {open && (
        <div className="mt-1">
          {query.data ? (
            <Messages transcript={query.data} />
          ) : (
            <Nothing>
              {query.isError ? "The transcript did not load." : "Loading…"}
            </Nothing>
          )}
        </div>
      )}
    </div>
  );
};

const RoundTitle = ({
  round,
  best,
}: {
  round: AdvisorRound;
  best: boolean;
}) => (
  <span className="inline-flex min-w-0 items-center gap-2">
    <span className="text-rd-ink-3 shrink-0 tabular-nums">{round.n}</span>
    <span className="truncate">{round.name ?? "No proposal"}</span>
    {round.verdict && (
      <span className="text-rd-ink-2 inline-flex shrink-0 items-center gap-1 font-normal">
        <ToneIcon tone={VERDICT_TONE[round.verdict]} />
        {VERDICT[round.verdict]}
        {round.score !== null && ` · ${round.score}/10`}
      </span>
    )}
    {round.failed && (
      <span className="text-rd-ink-2 inline-flex shrink-0 items-center gap-1 font-normal">
        <ToneIcon tone={unfounded(round) ? "warning" : "critical"} />
        {unfounded(round) ? "Premise does not hold" : "Failed"}
      </span>
    )}
    {best && (
      <span className="border-rd-ink-3/35 text-rd-ink shrink-0 rounded border px-1 text-[11px]">
        Best
      </span>
    )}
  </span>
);

const Round = ({
  advisor,
  round,
}: {
  advisor: Advisor;
  round: AdvisorRound;
}) => (
  <Fold
    foldKey={`advisor:${advisor.id}:${round.n}`}
    title={
      <RoundTitle
        round={round}
        best={
          round.versionId !== null && round.versionId === advisor.bestVersionId
        }
      />
    }
    aside={usd(roundCost(round))}
  >
    <div className="space-y-2 text-[13px]">
      {round.failed && <p className="text-rd-ink">{sentence(round.failed)}</p>}
      {round.premiseHolds === false && !unfounded(round) && (
        <p className="text-rd-ink">
          The goal&rsquo;s premise did not hold; it tuned toward what the
          evidence showed.
        </p>
      )}
      {round.reason && <p className="text-rd-ink">{round.reason}</p>}
      {round.diagnosis && <Folded label="Diagnosis" text={round.diagnosis} />}
      {round.edits.length > 0 && <Edits round={round} />}
      {round.reasons && (
        <Folded
          label="Judged"
          text={`${round.reasons}${round.goalMet ? " The goal is met." : ""}`}
        />
      )}
      <div className="flex flex-wrap gap-x-4">
        {round.sessions.map((s) => (
          <AdvisorSession key={s.id} advisorId={advisor.id} session={s} />
        ))}
      </div>
    </div>
  </Fold>
);

const AdvisorPanel = ({
  advisor,
  runId,
}: {
  advisor: Advisor;
  runId: string;
}) => {
  const stop = useStopAdvisor();
  const live = advisor.status === "running" || advisor.status === "waiting";
  const total = advisor.costUsd + advisor.columnsCostUsd;
  return (
    <section
      aria-label={`Advisor: ${advisor.goal}`}
      className="bg-rd-tile space-y-2 rounded-xl px-4 py-3"
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <h3 className="text-rd-ink text-[14px] font-semibold">
            Advisor · {AGENT_LABELS[advisor.agent]}
          </h3>
          <p className="text-rd-ink-2 text-[13px]">{advisor.goal}</p>
        </div>
        <p className="text-rd-ink-2 flex flex-wrap items-center gap-x-3 text-[12px] tabular-nums">
          <span className="inline-flex items-center gap-1">
            <ToneIcon tone={STATUS_TONE[advisor.status]} />
            {STATUS[advisor.status]}
          </span>
          <span>
            {advisor.rounds.length} of {advisor.maxRounds} rounds
          </span>
          <span title="The advisor's own sessions, then its columns">
            {usd(total)} ({usd(advisor.costUsd)} advisor,{" "}
            {usd(advisor.columnsCostUsd)} columns)
          </span>
          <Ago at={advisor.createdAt} />
        </p>
        <div className="flex items-center gap-2">
          {advisor.runId && advisor.runId !== runId && (
            <Link
              to="/console"
              search={{ tab: "playground", run: advisor.runId }}
              className={cn(LINK, "text-[12px]")}
            >
              Open its columns
            </Link>
          )}
          {advisor.baseRunId !== runId && (
            <Link
              to="/console"
              search={{ tab: "playground", run: advisor.baseRunId }}
              className={cn(LINK, "text-[12px]")}
            >
              Open the run it started from
            </Link>
          )}
          {live && (
            <button
              type="button"
              disabled={advisor.stopRequested || stop.isPending}
              onClick={() => stop.mutate({ advisorId: advisor.id })}
              className={BUTTON}
            >
              {advisor.stopRequested ? "Stopping…" : "Stop"}
            </button>
          )}
        </div>
      </header>
      {advisor.rounds.length > 0 && (
        <div className="space-y-0.5">
          {advisor.rounds.map((r) => (
            <Round key={r.n} advisor={advisor} round={r} />
          ))}
        </div>
      )}
      {advisor.outcome && !live && (
        <p className="text-rd-ink-2 text-[12px]">Ended: {advisor.outcome}.</p>
      )}
      {live && advisor.rounds.length === 0 && (
        <p className="text-rd-ink-3 text-[12px]">
          Reading the column it starts from…
        </p>
      )}
    </section>
  );
};

/** The advisor's section of a run's page: its runs, and the form to start one. */
export const AdvisorSection = ({ run }: { run: RunView }) => {
  const advisors = useAdvisors(run.id);
  const [starting, setStarting] = useState(false);
  const runs = advisors.data ?? [];
  const startable = run.columns.some((c) => c.status === "done");
  if (runs.length === 0 && !startable) {
    return null;
  }
  return (
    <div className="space-y-2">
      {startable && !starting && (
        <button
          type="button"
          onClick={() => setStarting(true)}
          className={BUTTON}
        >
          Tune a prompt
        </button>
      )}
      {starting && (
        <section
          aria-label="Tune a prompt"
          className="bg-rd-tile rounded-xl px-4 py-3"
        >
          <StartForm run={run} onDone={() => setStarting(false)} />
        </section>
      )}
      {runs.map((a) => (
        <AdvisorPanel key={a.id} advisor={a} runId={run.id} />
      ))}
    </div>
  );
};
