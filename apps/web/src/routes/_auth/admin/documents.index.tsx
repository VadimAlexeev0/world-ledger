import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { PlayIcon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Field from "@/components/field";
import { TableSkeleton } from "@/components/skeletons";
import StatusMark from "@/components/status-mark";
import type { DocumentStatus } from "@/lib/api-types";
import { formatStamp, formatUsdPrecise, oneOf, plural } from "@/lib/format";
import { documentStatusNames, documentStatusOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const searchSchema = z.object({
  status: z
    .enum(
      Object.keys(documentStatusNames) as [DocumentStatus, ...DocumentStatus[]]
    )
    .optional(),
  sourceId: z.string().optional(),
  q: z.string().optional(),
});

// The pipeline takes at most this many chosen documents a run.
const PROCESS_BATCH = 100;
const DEFAULT_NEWEST = 10;
// While documents in view are being processed, the list follows them.
const FOLLOW_MS = 10_000;

const isProcessable = (doc: { status: DocumentStatus }) =>
  doc.status === "fetched";

const estimate = (count: number, perDocument: number | null | undefined) =>
  perDocument === null || perDocument === undefined
    ? ""
    : ` · about ${formatUsdPrecise(count * perDocument)}`;

const confirmed = (message: string) =>
  // oxlint-disable-next-line no-alert -- spend confirmation
  window.confirm(message);

const spendPrompt = (count: number, perDocument: number | null | undefined) =>
  `Process ${plural(count, "captured document")} now${estimate(count, perDocument)}? Live processing stays as it is.`;

const useProcessed = (onDone?: () => void) => {
  const queryClient = useQueryClient();
  return {
    onSuccess: async (result: { started: number; reason: string | null }) => {
      if (result.started > 0) {
        toast.success(`Processing ${plural(result.started, "document")}`);
      } else {
        toast.error(result.reason ?? "Nothing was started");
      }
      onDone?.();
      await queryClient.invalidateQueries({
        queryKey: orpc.admin.documents.key(),
      });
    },
    onError: (error: Error) => toast.error(error.message),
  };
};

/** The newest captured documents under the filters, without choosing them one by one. */
const ProcessNewest = ({
  sourceId,
  q,
  perDocument,
}: {
  sourceId?: string;
  q?: string;
  perDocument: number | null | undefined;
}) => {
  const id = useId();
  const [count, setCount] = useState(DEFAULT_NEWEST);
  const run = useMutation(
    orpc.admin.documents.processNewest.mutationOptions(useProcessed())
  );
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmed(spendPrompt(count, perDocument))) {
          run.mutate({ count, sourceId, q });
        }
      }}
    >
      <Field label="Newest captured" htmlFor={id}>
        <Input
          id={id}
          type="number"
          min={1}
          max={PROCESS_BATCH}
          value={count}
          onChange={(e) =>
            setCount(
              Math.min(PROCESS_BATCH, Math.max(1, Number(e.target.value) || 1))
            )
          }
          className="w-20"
        />
      </Field>
      <Button type="submit" size="sm" disabled={run.isPending}>
        <PlayIcon />
        Process
      </Button>
    </form>
  );
};

const SelectionBar = ({
  selected,
  perDocument,
  onClear,
}: {
  selected: string[];
  perDocument: number | null | undefined;
  onClear: () => void;
}) => {
  const run = useMutation(
    orpc.admin.documents.process.mutationOptions(useProcessed(onClear))
  );
  return (
    <div className="border-rule bg-background sticky bottom-0 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 border-t-2 py-3">
      <p className="text-sm">
        <span className="font-medium tabular-nums">
          {plural(selected.length, "document")}
        </span>{" "}
        selected
        <span className="text-muted-foreground">
          {estimate(selected.length, perDocument)}
        </span>
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
        <Button
          size="sm"
          disabled={run.isPending}
          onClick={() => {
            if (confirmed(spendPrompt(selected.length, perDocument))) {
              run.mutate({ documentIds: selected });
            }
          }}
        >
          <PlayIcon />
          Process selected
        </Button>
      </div>
    </div>
  );
};

const SearchBox = ({
  value,
  onSearch,
}: {
  value?: string;
  onSearch: (q: string | undefined) => void;
}) => {
  const id = useId();
  const [draft, setDraft] = useState(value ?? "");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim() || undefined);
      }}
    >
      <Field label="Title" htmlFor={id}>
        <Input
          id={id}
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Search titles"
          className="w-56"
        />
      </Field>
    </form>
  );
};

const DocumentsPage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const sources = useQuery(orpc.admin.sources.options.queryOptions());
  const quote = useQuery(orpc.admin.documents.quote.queryOptions());
  const documents = useInfiniteQuery({
    ...orpc.admin.documents.list.infiniteOptions({
      input: (cursor: string | null) => ({
        status: search.status,
        sourceId: search.sourceId,
        q: search.q,
        cursor,
      }),
      initialPageParam: null,
      getNextPageParam: (last) => last.nextCursor,
    }),
    refetchInterval: (query) =>
      query.state.data?.pages.some((page) =>
        page.items.some((doc) => doc.status === "processing")
      )
        ? FOLLOW_MS
        : false,
  });
  const items = documents.data?.pages.flatMap((p) => p.items) ?? [];
  const processable = items.filter(isProcessable);
  const chosen = processable.filter((doc) => selected.has(doc.id));
  const allChosen =
    processable.length > 0 && chosen.length === processable.length;
  const perDocument = quote.data?.perDocument;

  const toggle = (documentId: string) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(documentId)) {
        next.delete(documentId);
      } else if (next.size < PROCESS_BATCH) {
        next.add(documentId);
      }
      return next;
    });
  const toggleAll = () =>
    setSelected(
      allChosen
        ? new Set()
        : new Set(processable.slice(0, PROCESS_BATCH).map((doc) => doc.id))
    );
  const setFilter = (patch: Partial<z.infer<typeof searchSchema>>) => {
    setSelected(new Set());
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  };

  return (
    <>
      <AdminTitle
        title="Documents"
        actions={
          <>
            <SearchBox value={search.q} onSearch={(q) => setFilter({ q })} />
            <Field label="Status" htmlFor={`${id}-status`}>
              <NativeSelect
                id={`${id}-status`}
                value={search.status ?? ""}
                onChange={(e) =>
                  setFilter({
                    status: oneOf(documentStatusOrder, e.target.value),
                  })
                }
                className="w-36"
              >
                <option value="">All</option>
                {documentStatusOrder.map((s) => (
                  <option key={s} value={s}>
                    {documentStatusNames[s]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Source" htmlFor={`${id}-source`}>
              <NativeSelect
                id={`${id}-source`}
                value={search.sourceId ?? ""}
                onChange={(e) =>
                  setFilter({ sourceId: e.target.value || undefined })
                }
                className="w-48"
              >
                <option value="">All</option>
                {sources.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <ProcessNewest
              sourceId={search.sourceId}
              q={search.q}
              perDocument={perDocument}
            />
          </>
        }
      />
      <p className="text-muted-foreground mb-4 text-sm">
        Choose captured documents to run them through the model now, also while
        live processing is off
        {perDocument === null || perDocument === undefined
          ? "."
          : `: about ${formatUsdPrecise(perDocument)} each, measured over the last ${quote.data?.measuredOver ?? 0} processed.`}
      </p>
      {documents.isPending ? <TableSkeleton /> : null}
      {documents.isError ? <EmptyState title="Documents unavailable" /> : null}
      {documents.isSuccess && items.length === 0 ? (
        <EmptyState title="No documents" />
      ) : null}
      {items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <input
                  type="checkbox"
                  aria-label="Choose every captured document shown"
                  className="accent-foreground size-4 align-middle"
                  checked={allChosen}
                  disabled={processable.length === 0}
                  onChange={toggleAll}
                />
              </TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Lang</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Discovered</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((doc) => (
              <TableRow
                key={doc.id}
                data-state={selected.has(doc.id) ? "selected" : undefined}
              >
                <TableCell>
                  {isProcessable(doc) ? (
                    <input
                      type="checkbox"
                      aria-label={`Choose ${doc.title ?? doc.url}`}
                      className="accent-foreground size-4 align-middle"
                      checked={selected.has(doc.id)}
                      onChange={() => toggle(doc.id)}
                    />
                  ) : null}
                </TableCell>
                <TableCell className="max-w-xl">
                  <Link
                    to="/admin/documents/$id"
                    params={{ id: doc.id }}
                    className="font-display text-sm hover:underline"
                  >
                    {doc.title ?? doc.url}
                  </Link>
                  {doc.failureReason ? (
                    <div
                      className="text-trust-doubtful truncate font-mono text-[10px]"
                      title={doc.failureReason}
                    >
                      {doc.failureReason}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {doc.sourceName}
                </TableCell>
                <TableCell className="font-mono">
                  {doc.language ?? "–"}
                </TableCell>
                <TableCell>
                  <StatusMark status={doc.status} />
                </TableCell>
                <TableCell className="text-muted-foreground font-mono text-[11px] whitespace-nowrap">
                  {formatStamp(doc.discoveredAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {documents.hasNextPage ? (
        <div className="mt-6 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => documents.fetchNextPage()}
            disabled={documents.isFetchingNextPage}
          >
            {documents.isFetchingNextPage ? "Loading" : "More"}
          </Button>
        </div>
      ) : null}
      {chosen.length > 0 ? (
        <SelectionBar
          selected={chosen.map((doc) => doc.id)}
          perDocument={perDocument}
          onClear={() => setSelected(new Set())}
        />
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/documents/")({
  validateSearch: searchSchema,
  component: DocumentsPage,
});
