import { createColumnHelper, useTable } from "@tanstack/react-table";
import { blocName, sortBlocs } from "@world-ledger/reader/vocabulary";
import {
  createContext,
  use,
  useCallback,
  useDeferredValue,
  useMemo,
  useState,
} from "react";

import { Ago } from "@/reader/ago";
import { useReadNow, useReadQueue } from "@/reader/data/console";
import type { QueuePage } from "@/reader/data/console";

import { DataTable, consoleFeatures } from "./data-table";
import { count, usd } from "./format";
import {
  BUTTON,
  LINK,
  Nothing,
  Pager,
  Panel,
  PRIMARY,
  Search,
  Select,
} from "./ui";

// The Read now tab (DESIGN.md §13.3): documents waiting for a reader, 50 a page from the server,
// searched and filtered there. Up to 20 can be picked across pages; a bar fixed to the bottom says
// how many and what they will cost, and reads them after asking once more.

const PAGE_SIZE = 50;
// At most this many in one go, as the server holds; and what one costs with its editors, as the
// dry runs measured it (FINDINGS.md §5).
const MAX_PICKED = 20;
const COST_PER_DOCUMENT = 0.04;

type Row = QueuePage["rows"][number];
const NONE: Row[] = [];

// What is picked, for the checkboxes in the table's rows.
interface Picking {
  picked: ReadonlyMap<string, Row>;
  full: boolean;
  toggle: (row: Row) => void;
}
const PickingContext = createContext<Picking | null>(null);

const PickBox = ({ row }: { row: Row }) => {
  const picking = use(PickingContext);
  if (!picking) {
    return null;
  }
  const { picked, full, toggle } = picking;
  const on = picked.has(row.id);
  return (
    <input
      type="checkbox"
      aria-label={`Pick ${row.title ?? row.url}`}
      checked={on}
      disabled={full && !on}
      onChange={() => toggle(row)}
      className="accent-rd-ink rd-focus size-4 align-middle"
    />
  );
};

const helper = createColumnHelper<typeof consoleFeatures, Row>();

const columns = helper.columns([
  helper.display({
    id: "pick",
    header: () => <span className="sr-only">Pick</span>,
    meta: { width: "w-10" },
    cell: (c) => <PickBox row={c.row.original} />,
  }),
  helper.accessor("title", {
    header: "Title",
    enableSorting: false,
    meta: { width: "min-w-80" },
    cell: (c) => (
      <a
        href={c.row.original.url}
        target="_blank"
        rel="noopener noreferrer"
        className="rd-focus line-clamp-2 rounded hover:underline"
      >
        {c.getValue() ?? c.row.original.url}
      </a>
    ),
  }),
  helper.accessor("source", {
    header: "Source",
    enableSorting: false,
    cell: (c) => <span className="whitespace-nowrap">{c.getValue()}</span>,
  }),
  helper.accessor((r) => blocName(r.bloc), {
    id: "bloc",
    header: "Bloc",
    enableSorting: false,
    cell: (c) => <span className="whitespace-nowrap">{c.getValue()}</span>,
  }),
  helper.accessor("language", {
    header: "Language",
    enableSorting: false,
    cell: (c) => c.getValue() ?? "—",
  }),
  helper.accessor((r) => r.publishedAt ?? r.discoveredAt, {
    id: "published",
    header: "Published",
    enableSorting: false,
    meta: { align: "right" },
    cell: (c) => <Ago at={c.getValue()} />,
  }),
]);

export const QueueTab = () => {
  const [page, setPage] = useState(0);
  const [source, setSource] = useState("");
  const [bloc, setBloc] = useState("");
  const [typed, setTyped] = useState("");
  const q = useDeferredValue(typed.trim());
  const query = useReadQueue({
    page,
    size: PAGE_SIZE,
    ...(source ? { source } : {}),
    ...(bloc ? { bloc } : {}),
    ...(q ? { q } : {}),
  });
  const read = useReadNow();
  const [picked, setPicked] = useState<ReadonlyMap<string, Row>>(new Map());
  const [asking, setAsking] = useState(false);
  const full = picked.size >= MAX_PICKED;

  const toggle = useCallback(
    (row: Row) =>
      setPicked((now) => {
        const next = new Map(now);
        if (!next.delete(row.id)) {
          next.set(row.id, row);
        }
        return next;
      }),
    []
  );
  const picking = useMemo(
    () => ({ picked, full, toggle }),
    [picked, full, toggle]
  );

  const data = query.data?.rows ?? NONE;
  const table = useTable({ features: consoleFeatures, columns, data });
  const sources = query.data?.sources ?? [];
  const blocs = sortBlocs(sources.map((s) => s.bloc));
  const n = picked.size;

  const refilter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(0);
  };

  return (
    <Panel
      title={`Waiting for a reader · ${count(query.data?.total ?? 0)}`}
      flush
      actions={
        <>
          <Search
            label="Search titles"
            value={typed}
            onChange={refilter(setTyped)}
          />
          <Select
            label="Source"
            value={source}
            onChange={refilter(setSource)}
            options={[
              { value: "", label: "Every source" },
              ...sources.map((s) => ({
                value: s.id,
                label: `${s.name} (${count(s.n)})`,
              })),
            ]}
          />
          <Select
            label="Bloc"
            value={bloc}
            onChange={refilter(setBloc)}
            options={[
              { value: "", label: "Every bloc" },
              ...blocs.map((b) => ({ value: b, label: blocName(b) })),
            ]}
          />
          <Pager
            page={page}
            size={PAGE_SIZE}
            total={query.data?.total ?? 0}
            onPage={setPage}
          />
        </>
      }
    >
      <div className={query.isPlaceholderData ? "opacity-60" : undefined}>
        <PickingContext value={picking}>
          <DataTable
            table={table}
            label="Documents waiting for a reader"
            empty={
              <Nothing>
                {query.isPending
                  ? "Loading the queue…"
                  : "Nothing waits that matches."}
              </Nothing>
            }
          />
        </PickingContext>
      </div>
      <div className="bg-rd-tile border-rd-hair sticky bottom-0 flex flex-wrap items-center gap-3 rounded-b-xl border-t px-4 py-3">
        {asking ? (
          <>
            <p className="text-rd-ink flex-1 text-[13px]">
              Reads {n === 1 ? "1 document" : `${n} documents`} now, about{" "}
              {usd(n * COST_PER_DOCUMENT)} with their editors, within the day’s
              budget. Editors follow what they file for three hours.
            </p>
            <button
              type="button"
              disabled={read.isPending}
              onClick={() =>
                read.mutate(
                  { ids: [...picked.keys()] },
                  {
                    onSuccess: () => {
                      setPicked(new Map());
                      setAsking(false);
                    },
                  }
                )
              }
              className={PRIMARY}
            >
              Read now
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              className={BUTTON}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <p className="text-rd-ink-2 flex-1 text-[13px]">
              {n === 0
                ? `Pick up to ${MAX_PICKED} documents to read now.`
                : `${n} picked${full ? " (the most at once)" : ""} · about ${usd(n * COST_PER_DOCUMENT)}`}
            </p>
            {n > 0 && (
              <button
                type="button"
                onClick={() => setPicked(new Map())}
                className={LINK}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={n === 0}
              onClick={() => setAsking(true)}
              className={PRIMARY}
            >
              Read {n === 0 ? "" : `${n} `}now…
            </button>
          </>
        )}
      </div>
    </Panel>
  );
};
