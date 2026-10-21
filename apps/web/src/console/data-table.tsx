import {
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
} from "@tanstack/react-table";
import type { ReactTable } from "@tanstack/react-table";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import type { ReactNode } from "react";

// The console's tables (DESIGN.md §13.4), on TanStack Table: one feature set for all of them,
// sortable heads where a column sorts in the browser (a button in the head, aria-sort on the cell),
// a sticky head, row hover, and the first column held in place when a table scrolls sideways on a
// phone. Tables that page on the server sort there and turn sorting off on their columns.

export interface ConsoleColumnMeta {
  // Numbers sit right, in tabular figures.
  align?: "right";
  // A column's width, as a Tailwind class, where its content should not set it.
  width?: string;
}

export const consoleFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
    text: sortFn_text,
  },
  // A type-only slot for the columns' meta: the value itself is never read.
  columnMeta: {} as ConsoleColumnMeta,
});
export type ConsoleFeatures = typeof consoleFeatures;

const ARIA_SORT = {
  asc: "ascending",
  desc: "descending",
} as const;

type Table<TData extends object> = ReactTable<ConsoleFeatures, TData>;
type Header<TData extends object> = ReturnType<
  Table<TData>["getHeaderGroups"]
>[number]["headers"][number];
type Cell<TData extends object> = ReturnType<
  ReturnType<Table<TData>["getRowModel"]>["rows"][number]["getAllCells"]
>[number];

const renderCell = <TData extends object>(
  table: Table<TData>,
  cell: Cell<TData>
) => <table.FlexRender cell={cell} />;

/** A head's label, as a button that sorts where the column sorts in the browser. */
const HeadContent = <TData extends object>({
  table,
  header,
}: {
  table: Table<TData>;
  header: Header<TData>;
}) => {
  if (!header.column.getCanSort()) {
    return <table.FlexRender header={header} />;
  }
  const sorted = header.column.getIsSorted();
  return (
    <button
      type="button"
      onClick={header.column.getToggleSortingHandler()}
      className={cn(
        "rd-focus hover:text-rd-ink inline-flex items-center gap-1 rounded",
        header.column.columnDef.meta?.align === "right" && "flex-row-reverse",
        sorted && "text-rd-ink"
      )}
    >
      <table.FlexRender header={header} />
      {sorted === "asc" && (
        <ArrowUpIcon className="size-3" aria-hidden="true" />
      )}
      {sorted === "desc" && (
        <ArrowDownIcon className="size-3" aria-hidden="true" />
      )}
    </button>
  );
};

export const DataTable = <TData extends object>({
  table,
  label,
  empty,
  rowClassName,
}: {
  table: Table<TData>;
  // What the table lists, for screen readers.
  label: string;
  empty: ReactNode;
  rowClassName?: (row: TData) => string | undefined;
}) => {
  const { rows } = table.getRowModel();
  // A table wider than its panel scrolls sideways; the keyboard reaches it too (axe
  // scrollable-region-focusable), and it is named for what it lists.
  return (
    <section
      aria-label={label}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must take focus (axe scrollable-region-focusable)
      tabIndex={0}
      className="rd-focus overflow-x-auto rounded-lg"
    >
      <table className="w-full border-collapse text-[14px]">
        <caption className="sr-only">{label}</caption>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="border-rd-hair border-b">
              {group.headers.map((header, i) => {
                const { meta } = header.column.columnDef;
                const sorted = header.column.getIsSorted();
                const right = meta?.align === "right";
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={sorted ? ARIA_SORT[sorted] : undefined}
                    className={cn(
                      "bg-rd-tile text-rd-ink-3 sticky top-0 h-9 px-3 text-[12px] font-medium whitespace-nowrap first:pl-4 last:pr-4",
                      right ? "text-right" : "text-left",
                      i === 0 && "left-0 z-10",
                      meta?.width
                    )}
                  >
                    {header.isPlaceholder ? null : (
                      <HeadContent table={table} header={header} />
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className="divide-rd-hair divide-y">
          {rows.map((row) => (
            <tr
              key={row.id}
              className={cn(
                "hover:bg-rd-tile-hover group",
                rowClassName?.(row.original)
              )}
            >
              {row.getAllCells().map((cell, i) => {
                const { meta } = cell.column.columnDef;
                return (
                  <td
                    key={cell.id}
                    className={cn(
                      "text-rd-ink h-9 px-3 py-1.5 align-middle first:pl-4 last:pr-4",
                      meta?.align === "right" &&
                        "text-right whitespace-nowrap tabular-nums",
                      i === 0 &&
                        "bg-rd-tile group-hover:bg-rd-tile-hover sticky left-0",
                      meta?.width
                    )}
                  >
                    {renderCell(table, cell)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && empty}
    </section>
  );
};
