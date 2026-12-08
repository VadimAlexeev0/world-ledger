import { Link, useNavigate } from "@tanstack/react-router";
import { createColumnHelper, useTable } from "@tanstack/react-table";
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Ago } from "@/reading/ago";

import { DataTable, consoleFeatures } from "../data-table";
import { count, usd } from "../format";
import { BUTTON, Nothing, Pager, Panel, ToneIcon } from "../ui";
import type { Tone } from "../ui";
import { usePlaygroundRuns } from "./data";
import type { RunRow } from "./data";
import { NewRun } from "./new-run";
import { PromptsPanel } from "./prompts";
import { RunPage } from "./run";
import { starterOf } from "./text";

// The Playground tab (design.md §14): the runs, newest first, a new run above them, and a run of
// its own when the address names one.

const PAGE_SIZE = 25;

const TONE: Record<RunRow["status"], Tone> = {
  waiting: "neutral",
  running: "neutral",
  done: "good",
  failed: "critical",
};

const STATUS: Record<RunRow["status"], string> = {
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
};

const KIND: Record<RunRow["subjectKind"], string> = {
  document: "Document",
  story: "Story",
  entity: "Entity",
};

const helper = createColumnHelper<typeof consoleFeatures, RunRow>();
const columns = helper.columns([
  helper.accessor("createdAt", {
    header: "Started",
    enableSorting: false,
    cell: (c) => (
      <span className="whitespace-nowrap">
        <Ago at={c.getValue()} />
      </span>
    ),
  }),
  helper.accessor((r) => r.subjectName ?? r.subjectId, {
    id: "subject",
    header: "Ran on",
    enableSorting: false,
    meta: { width: "min-w-72" },
    cell: (c) => (
      <Link
        to="/console"
        search={{ tab: "playground", run: c.row.original.id }}
        className="rd-focus line-clamp-2 rounded hover:underline"
      >
        <span className="text-rd-ink-3">
          {KIND[c.row.original.subjectKind]} ·{" "}
        </span>
        {c.getValue()}
      </Link>
    ),
  }),
  helper.accessor((r) => r.columns.map((c) => c.label).join(", "), {
    id: "columns",
    header: "Columns",
    enableSorting: false,
    meta: { width: "min-w-56" },
    cell: (c) =>
      c.row.original.columns.length === 0 ? (
        <span className="text-rd-ink-3">No columns</span>
      ) : (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5">
          {c.row.original.columns.map((col, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- columns keep their order
            <span
              key={i}
              className="inline-flex items-center gap-1 whitespace-nowrap"
            >
              <ToneIcon tone={TONE[col.status]} />
              {col.label}
            </span>
          ))}
        </span>
      ),
  }),
  helper.accessor((r) => starterOf(r.startedBy), {
    id: "by",
    header: "By",
    enableSorting: false,
    cell: (c) => (
      <span className="whitespace-nowrap">
        {c.getValue().charAt(0).toUpperCase()}
        {c.getValue().slice(1)}
      </span>
    ),
  }),
  helper.accessor("status", {
    header: "Status",
    enableSorting: false,
    cell: (c) => (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <ToneIcon tone={TONE[c.getValue()]} />
        {STATUS[c.getValue()]}
      </span>
    ),
  }),
  helper.accessor("costUsd", {
    header: "Cost",
    enableSorting: false,
    meta: { align: "right" },
    cell: (c) => usd(c.getValue()),
  }),
]);

const NONE: RunRow[] = [];

const Runs = () => {
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const query = usePlaygroundRuns(page, PAGE_SIZE);
  const table = useTable({
    features: consoleFeatures,
    columns,
    data: query.data?.rows ?? NONE,
  });
  return (
    <div className="space-y-3">
      {creating && (
        <Panel
          title="New run"
          actions={
            <button
              type="button"
              aria-label="Close the new run"
              onClick={() => setCreating(false)}
              className="rd-focus text-rd-ink-3 hover:text-rd-ink rounded p-1"
            >
              <XIcon aria-hidden="true" className="size-4" />
            </button>
          }
        >
          <NewRun
            onStarted={(runId) =>
              navigate({
                to: "/console",
                search: { tab: "playground", run: runId },
              })
            }
          />
        </Panel>
      )}
      {editing && (
        <Panel
          title="Prompts"
          actions={
            <button
              type="button"
              aria-label="Close the prompts"
              onClick={() => setEditing(false)}
              className="rd-focus text-rd-ink-3 hover:text-rd-ink rounded p-1"
            >
              <XIcon aria-hidden="true" className="size-4" />
            </button>
          }
        >
          <PromptsPanel />
        </Panel>
      )}
      <Panel
        title={`Runs · ${count(query.data?.total ?? 0)}`}
        flush
        actions={
          <>
            {!editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className={BUTTON}
              >
                Prompts
              </button>
            )}
            {!creating && (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className={BUTTON}
              >
                <PlusIcon aria-hidden="true" className="size-3.5" />
                New run
              </button>
            )}
            <Pager
              page={page}
              size={PAGE_SIZE}
              total={query.data?.total ?? 0}
              onPage={setPage}
            />
          </>
        }
      >
        <DataTable
          table={table}
          label="Playground runs"
          empty={
            <Nothing>
              {query.isPending
                ? "Loading runs…"
                : "No run yet. Start one to compare models and prompts on a document."}
            </Nothing>
          }
        />
      </Panel>
    </div>
  );
};

export const PlaygroundTab = ({ run }: { run?: string }) =>
  run ? <RunPage id={run} /> : <Runs />;
