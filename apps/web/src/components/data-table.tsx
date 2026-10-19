import {
  FlexRender,
  createColumnHelper,
  createExpandedRowModel,
  createSortedRowModel,
  metaHelper,
  rowExpandingFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type {
  Header,
  ReactTable,
  Row,
  RowData,
  TableOptions,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from "lucide-react";
import { Fragment } from "react";
import type { ReactNode } from "react";

/** How a column lays out: numbers align right in a fixed-width face, and say why on hover. */
interface DataColumnMeta {
  numeric?: boolean;
  // The heading's tooltip, for a short or symbolic label.
  title?: string;
  className?: string;
  headClassName?: string;
}

// One registry for every console table: sorting, detail rows, row selection.
export const dataFeatures = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
    datetime: sortFn_datetime,
    text: sortFn_text,
  },
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
  rowSelectionFeature,
  columnMeta: metaHelper<DataColumnMeta>(),
});

export type DataFeatures = typeof dataFeatures;
export type DataTableInstance<TData extends RowData> = ReactTable<
  DataFeatures,
  TData
>;
export type DataRow<TData extends RowData> = Row<DataFeatures, TData>;

export const dataColumns = <TData extends RowData>() =>
  createColumnHelper<DataFeatures, TData>();

/** A console table over loaded rows; columns and data must be stable between changes. */
export const useDataTable = <TData extends RowData>(
  options: Omit<TableOptions<DataFeatures, TData>, "features">
): DataTableInstance<TData> =>
  useTable({
    features: dataFeatures,
    // Text sorts A first and numbers high first; a second click reverses, never unsorts.
    enableSortingRemoval: false,
    // An open detail row stays open when its data refreshes.
    autoResetExpanded: false,
    ...options,
  });

const ariaSort = <TData extends RowData>(
  header: Header<DataFeatures, TData>
) => {
  const sorted = header.column.getIsSorted();
  if (sorted === "asc") {
    return "ascending";
  }
  return sorted === "desc" ? "descending" : undefined;
};

const HeadCell = <TData extends RowData>({
  header,
}: {
  header: Header<DataFeatures, TData>;
}) => {
  const { meta } = header.column.columnDef;
  const sorted = header.column.getIsSorted();
  const SortIcon = sorted === "asc" ? ArrowUpIcon : ArrowDownIcon;
  const label = header.isPlaceholder ? null : <FlexRender header={header} />;
  return (
    <TableHead
      colSpan={header.colSpan}
      aria-sort={ariaSort(header)}
      title={meta?.title}
      className={cn(meta?.numeric && "text-right", meta?.headClassName)}
    >
      {header.column.getCanSort() ? (
        <button
          type="button"
          onClick={header.column.getToggleSortingHandler()}
          className={cn(
            // Buttons reset text-transform; the heading's small caps should carry through.
            "inline-flex items-center gap-0.5 [letter-spacing:inherit] [text-transform:inherit] hover:underline",
            sorted && "text-foreground"
          )}
        >
          {label}
          {sorted ? <SortIcon aria-hidden="true" className="size-3" /> : null}
        </button>
      ) : (
        label
      )}
    </TableHead>
  );
};

/** Opens a row's detail panel. */
export const ExpandButton = <TData extends RowData>({
  row,
  label,
}: {
  row: DataRow<TData>;
  label: string;
}) => (
  <button
    type="button"
    aria-expanded={row.getIsExpanded()}
    aria-label={label}
    onClick={row.getToggleExpandedHandler()}
    className="text-muted-foreground hover:text-foreground inline-flex size-5 items-center justify-center"
  >
    <ChevronRightIcon
      aria-hidden="true"
      className={cn(
        "size-3.5 transition-transform",
        row.getIsExpanded() && "rotate-90"
      )}
    />
  </button>
);

/** The ledger's table markup over a TanStack table: sortable headings, detail rows, footer totals. */
export const DataTable = <TData extends RowData>({
  table,
  renderDetail,
  rowClassName,
  footer = false,
  className,
}: {
  table: DataTableInstance<TData>;
  // Shown under an expanded row, across the whole width.
  renderDetail?: (row: DataRow<TData>) => ReactNode;
  rowClassName?: (row: DataRow<TData>) => string | undefined;
  // Render each column's `footer`, for totals.
  footer?: boolean;
  className?: string;
}) => {
  const width = table.getAllLeafColumns().length;
  return (
    <Table className={className}>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => (
              <HeadCell key={header.id} header={header} />
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <Fragment key={row.id}>
            <TableRow
              data-state={row.getIsSelected() ? "selected" : undefined}
              className={rowClassName?.(row)}
            >
              {row.getAllCells().map((cell) => {
                const { meta } = cell.column.columnDef;
                return (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      meta?.numeric &&
                        "text-right font-mono whitespace-nowrap tabular-nums",
                      meta?.className
                    )}
                  >
                    <FlexRender cell={cell} />
                  </TableCell>
                );
              })}
            </TableRow>
            {renderDetail && row.getIsExpanded() ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={width} className="bg-muted/30 p-0">
                  {renderDetail(row)}
                </TableCell>
              </TableRow>
            ) : null}
          </Fragment>
        ))}
      </TableBody>
      {footer ? (
        <TableFooter>
          {table.getFooterGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const { meta } = header.column.columnDef;
                return (
                  <TableCell
                    key={header.id}
                    colSpan={header.colSpan}
                    className={cn(
                      meta?.numeric &&
                        "text-right font-mono whitespace-nowrap tabular-nums",
                      meta?.className
                    )}
                  >
                    {header.isPlaceholder ? null : (
                      <FlexRender footer={header} />
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableFooter>
      ) : null}
    </Table>
  );
};
