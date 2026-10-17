import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { useId } from "react";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Field from "@/components/field";
import { TableSkeleton } from "@/components/skeletons";
import StatusMark from "@/components/status-mark";
import type { DocumentStatus } from "@/lib/api-types";
import { formatStamp } from "@/lib/format";
import { documentStatusNames, documentStatusOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const searchSchema = z.object({
  status: z
    .enum(
      Object.keys(documentStatusNames) as [DocumentStatus, ...DocumentStatus[]]
    )
    .optional(),
  sourceId: z.string().optional(),
});

const DocumentsPage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const sources = useQuery(orpc.admin.sources.queryOptions());
  const documents = useInfiniteQuery(
    orpc.admin.documents.list.infiniteOptions({
      input: (cursor: string | null) => ({
        status: search.status,
        sourceId: search.sourceId,
        cursor,
      }),
      initialPageParam: null,
      getNextPageParam: (last) => last.nextCursor,
    })
  );
  const items = documents.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <AdminTitle
        title="Documents"
        actions={
          <>
            <Field label="Status" htmlFor={`${id}-status`}>
              <NativeSelect
                id={`${id}-status`}
                value={search.status ?? ""}
                onChange={(e) =>
                  navigate({
                    search: (prev) => ({
                      ...prev,
                      status: (e.target.value || undefined) as
                        | DocumentStatus
                        | undefined,
                    }),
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
                  navigate({
                    search: (prev) => ({
                      ...prev,
                      sourceId: e.target.value || undefined,
                    }),
                  })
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
          </>
        }
      />
      {documents.isPending ? <TableSkeleton /> : null}
      {documents.isError ? <EmptyState title="Documents unavailable" /> : null}
      {documents.isSuccess && items.length === 0 ? (
        <EmptyState title="No documents" />
      ) : null}
      {items.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Lang</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Discovered</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((doc) => (
              <TableRow key={doc.id}>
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
            More
          </Button>
        </div>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/documents/")({
  validateSearch: searchSchema,
  component: DocumentsPage,
});
