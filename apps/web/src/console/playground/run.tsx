import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import {
  ChevronLeftIcon,
  CopyIcon,
  Minimize2Icon,
  Maximize2Icon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { notify } from "@/lib/toast";
import { Ago } from "@/reading/ago";
import { useNow } from "@/reading/data/now";

import { duration, usd } from "../format";
import { Nothing, Panel, ToneIcon } from "../ui";
import type { Tone } from "../ui";
import { AdvisorSection } from "./advisor";
import { useColumnOutputs, usePlaygroundRun, usePromptHistory } from "./data";
import type { ColumnView, RunView } from "./data";
import { FiledView } from "./filed";
import { Fold, FoldsProvider } from "./folds";
import { SessionsView } from "./sessions";
import { configLine, starterOf, tookOf } from "./text";
import { WrittenView } from "./written";

// A playground run (design.md §14.3): its header, then its columns side by side, each foldable to
// its header, with "Written", "Filed" and "Sessions" folds aligned across columns.

const TONE: Record<ColumnView["status"], Tone> = {
  waiting: "neutral",
  running: "neutral",
  done: "good",
  failed: "critical",
};

const STATUS: Record<ColumnView["status"], string> = {
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
};

const SUBJECT: Record<RunView["subjectKind"], string> = {
  document: "Document",
  story: "Story",
  entity: "Entity",
};

const copy = async (id: string) => {
  try {
    await navigator.clipboard.writeText(id);
    notify.success(`Copied ${id}`);
  } catch {
    notify.error("Could not copy");
  }
};

export const CopyId = ({ id }: { id: string }) => (
  <button
    type="button"
    onClick={() => {
      void copy(id);
    }}
    className="rd-focus text-rd-ink-3 hover:text-rd-ink inline-flex items-center gap-1 rounded font-mono text-[11px]"
    aria-label={`Copy ${id}`}
  >
    {id}
    <CopyIcon aria-hidden="true" className="size-3" />
  </button>
);

const Outputs = ({ column }: { column: ColumnView }) => {
  const query = useColumnOutputs(column.id, column.hasOutputs);
  if (!(column.config.storyEditor.run || column.config.entityEditor.run)) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        The editors did not run in this column. What the reader filed is under
        Filed.
      </p>
    );
  }
  if (!column.hasOutputs) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        {column.status === "failed"
          ? "The column failed before it wrote anything."
          : "Written when the column ends."}
      </p>
    );
  }
  if (!query.data) {
    return (
      <Nothing>
        {query.isError ? "The outputs did not load." : "Loading…"}
      </Nothing>
    );
  }
  return <WrittenView outputs={query.data} />;
};

const Filed = ({ column }: { column: ColumnView }) => {
  const query = useColumnOutputs(column.id, column.hasOutputs);
  if (!query.data) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        {column.hasOutputs ? "Loading…" : "Shown when the column ends."}
      </p>
    );
  }
  return <FiledView filed={query.data.filed} />;
};

/** Each revision's number by its ID, from the prompt history. */
const useRevisionNumbers = (): Map<string, number> => {
  const history = usePromptHistory();
  return useMemo(() => {
    const numbers = new Map<string, number>();
    for (const r of history.data?.agents.flatMap((a) => a.revisions) ?? []) {
      numbers.set(r.id, r.n);
    }
    return numbers;
  }, [history.data]);
};

const Column = ({ column }: { column: ColumnView }) => {
  const [folded, setFolded] = useState(false);
  const numbers = useRevisionNumbers();
  const now = useNow();
  const took = tookOf(
    column.startedAt,
    column.endedAt ?? (column.status === "running" ? now : null)
  );
  return (
    <section
      aria-label={column.label}
      className={cn(
        "bg-rd-tile flex shrink-0 flex-col rounded-xl",
        folded ? "w-56" : "min-w-[22rem] flex-1 basis-0"
      )}
    >
      <header className="border-rd-hair space-y-1 border-b px-4 pt-3 pb-3">
        <div className="flex items-start gap-2">
          <h3 className="text-rd-ink min-w-0 flex-1 text-[15px] font-semibold">
            {column.label}
          </h3>
          <button
            type="button"
            aria-label={
              folded ? `Open ${column.label}` : `Fold ${column.label}`
            }
            onClick={() => setFolded((f) => !f)}
            className="rd-focus text-rd-ink-3 hover:text-rd-ink rounded p-0.5"
          >
            {folded ? (
              <Maximize2Icon aria-hidden="true" className="size-3.5" />
            ) : (
              <Minimize2Icon aria-hidden="true" className="size-3.5" />
            )}
          </button>
        </div>
        <p className="text-rd-ink-2 flex flex-wrap items-center gap-x-2 text-[12px] tabular-nums">
          <span className="inline-flex items-center gap-1">
            <ToneIcon tone={TONE[column.status]} />
            {STATUS[column.status]}
          </span>
          <span>
            {usd(
              column.costUsd ||
                column.sessions.reduce((s, x) => s + x.costUsd, 0)
            )}
          </span>
          <span>
            {column.turns || column.sessions.reduce((s, x) => s + x.turns, 0)}{" "}
            turns
          </span>
          {took !== null && <span>{duration(took)}</span>}
        </p>
        {!folded && (
          <>
            <p className="text-rd-ink-3 text-[12px]">
              {configLine(column.config, (id) => numbers.get(id) ?? null)}
            </p>
            {column.outcome && column.status === "failed" && (
              <p className="text-rd-ink text-[12px]">{column.outcome}</p>
            )}
            <CopyId id={column.id} />
          </>
        )}
      </header>
      {!folded && (
        <div className="space-y-1 p-2">
          <Fold foldKey="written" title="Written">
            <Outputs column={column} />
          </Fold>
          <Fold foldKey="filed" title="Filed">
            <Filed column={column} />
          </Fold>
          <Fold
            foldKey="sessions"
            title="Sessions"
            aside={`${column.sessions.length}`}
          >
            <SessionsView sessions={column.sessions} />
          </Fold>
        </div>
      )}
    </section>
  );
};

const RunHeader = ({ run }: { run: RunView }) => (
  <div className="space-y-1">
    <Link
      to="/console"
      search={{ tab: "playground" }}
      className="rd-focus text-rd-accent inline-flex items-center rounded text-[13px] hover:underline"
    >
      <ChevronLeftIcon aria-hidden="true" className="size-4" />
      All runs
    </Link>
    <h2 className="text-rd-ink text-[18px] font-semibold tracking-[-0.01em]">
      {run.subjectName ?? run.subjectId}
    </h2>
    <p className="text-rd-ink-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
      <span>{SUBJECT[run.subjectKind]}</span>
      <span className="inline-flex items-center gap-1">
        <ToneIcon tone={TONE[run.status]} />
        {STATUS[run.status]}
      </span>
      <span className="tabular-nums">{usd(run.costUsd)}</span>
      <span>
        Started <Ago at={run.createdAt} /> by {starterOf(run.startedBy)}
      </span>
      <CopyId id={run.id} />
    </p>
    {run.note && <p className="text-rd-ink-2 text-[13px]">{run.note}</p>}
  </div>
);

export const RunPage = ({ id }: { id: string }) => {
  const query = usePlaygroundRun(id);
  if (!query.data) {
    return (
      <Panel title="Run">
        <Nothing>
          {query.isError ? "This run did not load." : "Loading the run…"}
        </Nothing>
      </Panel>
    );
  }
  const run = query.data;
  return (
    <div className="space-y-4">
      <RunHeader run={run} />
      <AdvisorSection run={run} />
      <FoldsProvider initial={["written"]}>
        <div className="-mx-[var(--rd-page-gutter)] flex items-start gap-3 overflow-x-auto px-[var(--rd-page-gutter)] pb-2">
          {run.columns.map((c) => (
            <Column key={c.id} column={c} />
          ))}
        </div>
      </FoldsProvider>
    </div>
  );
};
