import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { useId, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Field from "@/components/field";
import { ListSkeleton } from "@/components/skeletons";
import TargetLink from "@/components/target-link";
import type { MarkerKind, MarkerRow, MarkerStatus } from "@/lib/api-types";
import { formatStamp, humanize, isRecord, oneOf } from "@/lib/format";
import { markerKindNames, markerKindOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const statuses = [
  "open",
  "resolved",
  "dismissed",
] as const satisfies readonly MarkerStatus[];

const searchSchema = z.object({
  status: z.enum(statuses).optional(),
  kind: z
    .enum(Object.keys(markerKindNames) as [MarkerKind, ...MarkerKind[]])
    .optional(),
});

const MarkerItem = ({ marker }: { marker: MarkerRow }) => {
  const id = useId();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orpc.admin.markers.key() });
  const close = useMutation(
    orpc.admin.markers.close.mutationOptions({
      onSuccess: async (_, input) => {
        toast.success(input.status === "resolved" ? "Resolved" : "Dismissed");
        await refresh();
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const merge = useMutation(
    orpc.admin.corrections.mergeEvents.mutationOptions({
      onSuccess: async () => {
        toast.success("Events merged");
        await Promise.all([
          refresh(),
          queryClient.invalidateQueries({ queryKey: orpc.ledger.key() }),
        ]);
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const move = useMutation(
    orpc.admin.corrections.moveReport.mutationOptions({
      onSuccess: async () => {
        toast.success("Report moved");
        await Promise.all([
          refresh(),
          queryClient.invalidateQueries({ queryKey: orpc.ledger.key() }),
        ]);
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const detail = isRecord(marker.detail) ? marker.detail : {};
  const otherEventId =
    typeof detail.otherEventId === "string" ? detail.otherEventId : null;
  const alternativeEventId =
    typeof detail.alternativeEventId === "string"
      ? detail.alternativeEventId
      : null;
  const busy = close.isPending || merge.isPending || move.isPending;
  const open = marker.status === "open";
  const extra = Object.entries(detail).filter(
    ([key]) => key !== "otherEventId" && key !== "alternativeEventId"
  );

  return (
    <li className="grid gap-x-4 gap-y-2 py-4 md:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="smallcaps text-trust-contested text-[10px]">
            {markerKindNames[marker.kind]}
          </span>
          <TargetLink type={marker.targetType} id={marker.targetId} />
          <time
            dateTime={marker.createdAt.toISOString()}
            className="text-muted-foreground font-mono text-[11px]"
          >
            {formatStamp(marker.createdAt)}
          </time>
        </p>
        <p className="mt-1 text-sm">{marker.message}</p>
        {otherEventId || alternativeEventId ? (
          <p className="text-muted-foreground mt-1 font-mono text-[11px]">
            {otherEventId ? "other " : "alternative "}
            <Link
              to="/events/$id"
              params={{ id: otherEventId ?? alternativeEventId ?? "" }}
              className="text-foreground hover:underline"
            >
              {otherEventId ?? alternativeEventId}
            </Link>
          </p>
        ) : null}
        {extra.length > 0 ? (
          <details className="mt-1 text-[11px]">
            <summary className="text-muted-foreground cursor-pointer font-mono">
              detail
            </summary>
            <pre className="bg-muted mt-1 overflow-x-auto p-2 font-mono text-[10px]">
              {JSON.stringify(Object.fromEntries(extra), null, 2)}
            </pre>
          </details>
        ) : null}
        {marker.resolvedAt ? (
          <p className="text-muted-foreground mt-1 font-mono text-[11px]">
            {marker.status} {formatStamp(marker.resolvedAt)}
          </p>
        ) : null}
      </div>
      {open ? (
        <div className="space-y-2">
          <Field label="Note" htmlFor={`${id}-note`}>
            <Input
              id={`${id}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {otherEventId && marker.targetType === "event" ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  merge.mutate({
                    fromEventId: marker.targetId,
                    intoEventId: otherEventId,
                    note: note.trim() || null,
                  })
                }
              >
                Merge
              </Button>
            ) : null}
            {alternativeEventId && marker.kind === "ambiguous_event_match" ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  move.mutate({
                    markerId: marker.id,
                    note: note.trim() || null,
                  })
                }
              >
                Move to alternative
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                close.mutate({
                  id: marker.id,
                  status: "resolved",
                  note: note.trim() || null,
                })
              }
            >
              Resolve
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                close.mutate({
                  id: marker.id,
                  status: "dismissed",
                  note: note.trim() || null,
                })
              }
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
};

const MarkersPage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const status = search.status ?? "open";
  const markers = useInfiniteQuery(
    orpc.admin.markers.list.infiniteOptions({
      input: (cursor: string | null) => ({ status, kind: search.kind, cursor }),
      initialPageParam: null,
      getNextPageParam: (last) => last.nextCursor,
    })
  );
  const items = markers.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <AdminTitle
        title="Markers"
        actions={
          <>
            <Field label="Status" htmlFor={`${id}-status`}>
              <NativeSelect
                id={`${id}-status`}
                value={status}
                onChange={(e) =>
                  navigate({
                    search: (prev) => ({
                      ...prev,
                      status: oneOf(statuses, e.target.value),
                    }),
                  })
                }
                className="w-32"
              >
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Kind" htmlFor={`${id}-kind`}>
              <NativeSelect
                id={`${id}-kind`}
                value={search.kind ?? ""}
                onChange={(e) =>
                  navigate({
                    search: (prev) => ({
                      ...prev,
                      kind: oneOf(markerKindOrder, e.target.value),
                    }),
                  })
                }
                className="w-52"
              >
                <option value="">All</option>
                {markerKindOrder.map((k) => (
                  <option key={k} value={k}>
                    {markerKindNames[k]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </>
        }
      />
      {markers.isPending ? <ListSkeleton /> : null}
      {markers.isError ? <EmptyState title="Markers unavailable" /> : null}
      {markers.isSuccess && items.length === 0 ? (
        <EmptyState title="Queue clear" />
      ) : null}
      <ol className="divide-y border-t">
        {items.map((marker) => (
          <MarkerItem key={marker.id} marker={marker} />
        ))}
      </ol>
      {markers.hasNextPage ? (
        <div className="mt-6 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => markers.fetchNextPage()}
            disabled={markers.isFetchingNextPage}
          >
            {markers.isFetchingNextPage ? "Loading" : "More"}
          </Button>
        </div>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/markers")({
  validateSearch: searchSchema,
  component: MarkersPage,
});
