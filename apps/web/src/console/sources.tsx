import { createColumnHelper, useTable } from "@tanstack/react-table";
import type { SortingState } from "@tanstack/react-table";
import { cn } from "@world-ledger/ui/lib/utils";
import { blocName, sortBlocs } from "@world-ledger/views/vocabulary";
import { createContext, use, useCallback, useMemo, useState } from "react";

import { Ago } from "@/reading/ago";
import {
  usePauseSource,
  usePauseSources,
  useSourceTable,
} from "@/reading/data/console";
import type { SourceRow } from "@/reading/data/console";

import { DataTable, consoleFeatures } from "./data-table";
import { count, percent } from "./format";
import { BUTTON, LINK, Nothing, Panel, Search, Select, ToneIcon } from "./ui";
import type { Tone } from "./ui";
import { WhySheet } from "./why";

// The Sources tab (design.md §13.3): every source in one sortable table, failing ones first, with a
// summary that says plainly how many are being ingested, and checkboxes to pause or resume several
// at once with one reason (owner, 8 Dec 2026).

type SourceState = "failing" | "browser" | "ingesting" | "paused" | "retired";

// Failing first, then what needs a hand, then the rest; the summary reads in the same order.
const STATE_ORDER: Record<SourceState, number> = {
  failing: 0,
  browser: 1,
  ingesting: 2,
  paused: 3,
  retired: 4,
};
const ORDERED = Object.keys(STATE_ORDER) as SourceState[];

const stateOf = (s: SourceRow): SourceState => {
  if (!s.active) {
    return "retired";
  }
  if (s.paused) {
    return "paused";
  }
  // A source that renders its pages fails while browser rendering is off; that is the cause to
  // name, not the error it leaves.
  if (s.needsBrowser === true && s.browserOn === false) {
    return "browser";
  }
  return s.lastError ? "failing" : "ingesting";
};

// Status colour is for state (§13.1): paused and retired are the owner's choices, not trouble.
const STATE_TONE: Record<SourceState, Tone> = {
  failing: "critical",
  browser: "warning",
  ingesting: "good",
  paused: "neutral",
  retired: "neutral",
};

const STATE_WORD: Record<SourceState, string> = {
  failing: "Failing",
  browser: "Needs the browser",
  ingesting: "Ingesting",
  paused: "Paused",
  retired: "Retired",
};

// The summary's counts, as a sentence reads them.
const STATE_COUNT: Record<SourceState, (n: number) => string> = {
  failing: (n) => `${count(n)} failing`,
  browser: (n) => `${count(n)} ${n === 1 ? "needs" : "need"} the browser`,
  ingesting: (n) => `${count(n)} ingesting`,
  paused: (n) => `${count(n)} paused`,
  retired: (n) => `${count(n)} retired`,
};

const STATES = [
  { value: "", label: "Every state" },
  ...ORDERED.map((s) => ({ value: s, label: STATE_WORD[s] })),
];

// At most this many in one go, as the server holds.
const MAX_PICKED = 200;

// What is picked, for the checkboxes in the table's rows and head.
interface Picking {
  picked: ReadonlySet<string>;
  shown: readonly SourceRow[];
  toggle: (id: string) => void;
  setAll: (on: boolean) => void;
}
const PickingContext = createContext<Picking | null>(null);

const BOX = "accent-rd-ink rd-focus size-4 align-middle";

const PickBox = ({ source }: { source: SourceRow }) => {
  const picking = use(PickingContext);
  // A retired source is neither paused nor resumed.
  if (!picking || !source.active) {
    return null;
  }
  const on = picking.picked.has(source.id);
  return (
    <input
      type="checkbox"
      aria-label={`Pick ${source.name}`}
      checked={on}
      disabled={!on && picking.picked.size >= MAX_PICKED}
      onChange={() => picking.toggle(source.id)}
      className={BOX}
    />
  );
};

const PickAll = () => {
  const picking = use(PickingContext);
  if (!picking) {
    return null;
  }
  const pickable = picking.shown.filter((s) => s.active);
  const all =
    pickable.length > 0 && pickable.every((s) => picking.picked.has(s.id));
  return (
    <input
      type="checkbox"
      aria-label="Pick every source shown"
      checked={all}
      disabled={pickable.length === 0}
      onChange={() => picking.setAll(!all)}
      className={BOX}
    />
  );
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
  helper.display({
    id: "pick",
    header: () => <PickAll />,
    meta: { width: "w-10" },
    cell: (c) => <PickBox source={c.row.original} />,
  }),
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
    cell: (c) => <span className="whitespace-nowrap">{c.getValue()}</span>,
  }),
  helper.accessor("country", { header: "Country", sortFn: "text" }),
  helper.accessor("foundToday", {
    header: "Today",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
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

/** The picked sources, and Pause or Resume for all of them, which ask why once. */
const PickBar = ({
  picked,
  names,
  onClear,
}: {
  picked: ReadonlySet<string>;
  names: ReadonlyMap<string, string>;
  onClear: () => void;
}) => {
  const pause = usePauseSources();
  const [asking, setAsking] = useState<"pause" | "resume" | null>(null);
  const n = picked.size;
  const what =
    n === 1
      ? (names.get([...picked][0] ?? "") ?? "1 source")
      : `${count(n)} sources`;
  const verb = asking === "pause" ? "Pause" : "Resume";
  return (
    <div className="bg-rd-tile border-rd-hair sticky bottom-0 flex flex-wrap items-center gap-3 rounded-b-xl border-t px-4 py-3">
      <p className="text-rd-ink-2 flex-1 text-[13px]">
        {count(n)} picked{n >= MAX_PICKED ? " (the most at once)" : ""}
      </p>
      <button type="button" onClick={onClear} className={LINK}>
        Clear
      </button>
      <button
        type="button"
        onClick={() => setAsking("resume")}
        className={BUTTON}
      >
        Resume {count(n)}…
      </button>
      <button
        type="button"
        onClick={() => setAsking("pause")}
        className={BUTTON}
      >
        Pause {count(n)}…
      </button>
      {asking && (
        <WhySheet
          title={`${verb} ${what}`}
          note={
            asking === "pause"
              ? "Capture stops checking them from its next run; what was found stays."
              : "Capture checks them again from its next run."
          }
          action={verb}
          mode="operational"
          initialScope="source"
          pending={pause.isPending}
          error={pause.error?.message ?? null}
          onSubmit={(why) =>
            pause.mutate(
              { ids: [...picked], paused: asking === "pause", why },
              {
                onSuccess: () => {
                  onClear();
                  setAsking(null);
                },
              }
            )
          }
          onCancel={() => setAsking(null)}
        />
      )}
    </div>
  );
};

/** "26 ingesting · 52 paused · …": each count filters the table to its state. */
const Summary = ({
  all,
  state,
  onState,
}: {
  all: readonly SourceRow[];
  state: string;
  onState: (state: string) => void;
}) => {
  const counts = new Map<SourceState, number>();
  for (const s of all) {
    const k = stateOf(s);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const shown = ORDERED.filter((k) => (counts.get(k) ?? 0) > 0);
  if (shown.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label="Sources by state"
      className="text-rd-ink-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-2 text-[13px]"
    >
      {shown.map((k) => (
        <li key={k}>
          <button
            type="button"
            aria-pressed={state === k}
            onClick={() => onState(state === k ? "" : k)}
            className={cn(
              "rd-focus hover:text-rd-ink inline-flex items-center gap-1.5 rounded",
              state === k && "text-rd-ink font-medium"
            )}
          >
            <ToneIcon tone={STATE_TONE[k]} />
            {STATE_COUNT[k](counts.get(k) ?? 0)}
          </button>
        </li>
      ))}
    </ul>
  );
};

export const SourcesTab = () => {
  const query = useSourceTable();
  const [bloc, setBloc] = useState("");
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const [sorting, setSorting] = useState<SortingState>(FIRST_SORT);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const all = query.data ?? NONE;
  const blocs = useMemo(() => sortBlocs(all.map((s) => s.bloc)), [all]);
  const names = useMemo(
    () => new Map(all.map((s) => [s.id, s.name] as const)),
    [all]
  );
  const data = useMemo(() => {
    const words = q.trim().toLowerCase();
    return all.filter(
      (s) =>
        (!bloc || s.bloc === bloc) &&
        (!state || stateOf(s) === state) &&
        (!words || s.name.toLowerCase().includes(words))
    );
  }, [all, bloc, state, q]);
  const toggle = useCallback(
    (id: string) =>
      setPicked((now) => {
        const next = new Set(now);
        if (!next.delete(id)) {
          next.add(id);
        }
        return next;
      }),
    []
  );
  const setAll = useCallback(
    (on: boolean) =>
      setPicked((now) => {
        const next = new Set(now);
        for (const s of data) {
          if (!s.active) {
            continue;
          }
          if (!on) {
            next.delete(s.id);
          } else if (next.size < MAX_PICKED) {
            next.add(s.id);
          }
        }
        return next;
      }),
    [data]
  );
  const picking = useMemo(
    () => ({ picked, shown: data, toggle, setAll }),
    [picked, data, toggle, setAll]
  );
  const table = useTable({
    features: consoleFeatures,
    columns,
    data,
    state: { sorting },
    onSortingChange: setSorting,
  });
  return (
    <Panel
      title={`Sources · ${count(all.length)}`}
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
      <Summary all={all} state={state} onState={setState} />
      <PickingContext value={picking}>
        <DataTable
          table={table}
          label="Sources"
          empty={
            <Nothing>
              {query.isPending ? "Loading sources…" : "No source matches."}
            </Nothing>
          }
        />
      </PickingContext>
      {picked.size > 0 && (
        <PickBar
          picked={picked}
          names={names}
          onClear={() => setPicked(new Set())}
        />
      )}
    </Panel>
  );
};
