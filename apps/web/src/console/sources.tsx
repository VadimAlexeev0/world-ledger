import { createColumnHelper, useTable } from "@tanstack/react-table";
import type { SortingState } from "@tanstack/react-table";
import { blocName, sortBlocs } from "@world-ledger/views/vocabulary";
import { useMemo, useState } from "react";

import { Ago } from "@/reading/ago";
import { usePauseSource, useSourceTable } from "@/reading/data/console";
import type { SourceRow } from "@/reading/data/console";

import { DataTable, consoleFeatures } from "./data-table";
import { count, percent } from "./format";
import { BUTTON, Nothing, Panel, Search, Select, ToneIcon } from "./ui";
import type { Tone } from "./ui";
import { WhySheet } from "./why";

// The Sources tab (design.md §13.3): every source in one sortable table, failing ones first.

const STATES = [
  { value: "", label: "Every state" },
  { value: "failing", label: "Failing" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "retired", label: "Retired" },
] as const;

type SourceState = "failing" | "active" | "paused" | "retired";

const stateOf = (s: SourceRow): SourceState => {
  if (!s.active) {
    return "retired";
  }
  if (s.paused) {
    return "paused";
  }
  return s.lastError ? "failing" : "active";
};

const STATE_TONE: Record<SourceState, Tone> = {
  failing: "critical",
  active: "good",
  paused: "warning",
  retired: "neutral",
};

const STATE_WORD: Record<SourceState, string> = {
  failing: "Failing",
  active: "Active",
  paused: "Paused",
  retired: "Retired",
};

// Failing first, then the rest by name.
const STATE_ORDER: Record<SourceState, number> = {
  failing: 0,
  paused: 1,
  active: 2,
  retired: 3,
};

const NONE: SourceRow[] = [];
const FIRST_SORT: SortingState = [{ id: "state", desc: false }];

const PauseButton = ({ source }: { source: SourceRow }) => {
  const pause = usePauseSource();
  const [asking, setAsking] = useState(false);
  if (!source.active) {
    return null;
  }
  const verb = source.paused ? "Resume" : "Pause";
  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className={BUTTON}>
        {verb}
      </button>
      {asking && (
        <WhySheet
          title={`${verb} ${source.name}`}
          action={verb}
          mode="operational"
          initialScope="source"
          pending={pause.isPending}
          error={pause.error?.message ?? null}
          onSubmit={(why) =>
            pause.mutate(
              { id: source.id, paused: !source.paused, why },
              { onSuccess: () => setAsking(false) }
            )
          }
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
};

const helper = createColumnHelper<typeof consoleFeatures, SourceRow>();
const columns = helper.columns([
  helper.accessor("name", {
    header: "Source",
    sortFn: "text",
    cell: (c) => (
      <span className="font-medium whitespace-nowrap">{c.getValue()}</span>
    ),
  }),
  helper.accessor((s) => STATE_ORDER[stateOf(s)], {
    id: "state",
    header: "State",
    sortFn: "basic",
    cell: (c) => {
      const state = stateOf(c.row.original);
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <ToneIcon tone={STATE_TONE[state]} />
          {STATE_WORD[state]}
        </span>
      );
    },
  }),
  helper.accessor((s) => blocName(s.bloc), {
    id: "bloc",
    header: "Bloc",
    sortFn: "text",
  }),
  helper.accessor("country", { header: "Country", sortFn: "text" }),
  helper.accessor("found24", {
    header: "Found, 24h",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor("found7", {
    header: "Found, 7d",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor("read7", {
    header: "Read, 7d",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor(
    (s) => {
      const offered = s.found7 - s.filtered7;
      return offered > 0 ? s.read7 / offered : -1;
    },
    {
      id: "share",
      header: "Read share",
      sortFn: "basic",
      sortDescFirst: true,
      meta: { align: "right" },
      cell: (c) =>
        percent(
          c.row.original.read7,
          c.row.original.found7 - c.row.original.filtered7
        ),
    }
  ),
  helper.accessor("filtered7", {
    header: "Filtered, 7d",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor((s) => s.lastRun ?? 0, {
    id: "lastRun",
    header: "Checked",
    sortFn: "basic",
    meta: { align: "right" },
    cell: (c) =>
      c.row.original.lastRun ? <Ago at={c.row.original.lastRun} /> : "Never",
  }),
  helper.accessor((s) => s.lastError ?? "", {
    id: "lastError",
    header: "Last error",
    sortFn: "text",
    meta: { width: "min-w-56" },
    cell: (c) =>
      c.row.original.lastError ? (
        <span className="text-rd-ink-2 line-clamp-2 text-[13px]">
          {c.row.original.lastError}
        </span>
      ) : (
        <span className="text-rd-ink-3">—</span>
      ),
  }),
  helper.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: (c) => <PauseButton source={c.row.original} />,
  }),
]);

export const SourcesTab = () => {
  const query = useSourceTable();
  const [bloc, setBloc] = useState("");
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const [sorting, setSorting] = useState<SortingState>(FIRST_SORT);
  const all = query.data ?? NONE;
  const blocs = useMemo(() => sortBlocs(all.map((s) => s.bloc)), [all]);
  const data = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all.filter(
      (s) =>
        (!bloc || s.bloc === bloc) &&
        (!state || stateOf(s) === state) &&
        (!words || s.name.toLowerCase().includes(words))
    );
  }, [all, bloc, state, q]);
  const table = useTable({
    features: consoleFeatures,
    columns,
    data,
    state: { sorting },
    onSortingChange: setSorting,
  });
  const failing = all.filter((s) => stateOf(s) === "failing").length;
  return (
    <Panel
      title={`${count(all.length)} sources${failing > 0 ? ` · ${failing} failing` : ""}`}
      flush
      actions={
        <>
          <Search label="Find a source" value={q} onChange={setQ} />
          <Select
            label="Bloc"
            value={bloc}
            onChange={setBloc}
            options={[
              { value: "", label: "Every bloc" },
              ...blocs.map((b) => ({ value: b, label: blocName(b) })),
            ]}
          />
          <Select
            label="State"
            value={state}
            onChange={setState}
            options={STATES}
          />
        </>
      }
    >
      <DataTable
        table={table}
        label="Sources"
        empty={
          <Nothing>
            {query.isPending ? "Loading sources…" : "No source matches."}
          </Nothing>
        }
      />
    </Panel>
  );
};
