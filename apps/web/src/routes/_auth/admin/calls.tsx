import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { useId, useMemo } from "react";
import { z } from "zod";

import AdminTitle from "@/components/admin-title";
import EmptyState, { ErrorState } from "@/components/empty-state";
import Field from "@/components/field";
import { CallTable } from "@/components/llm-calls";
import { TableSkeleton } from "@/components/skeletons";
import type { CallOutcome } from "@/lib/api-types";
import { oneOf } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const outcomes: Record<CallOutcome, string> = {
  all: "All",
  failed: "Failed",
  retried: "Retried",
};
const outcomeKeys = Object.keys(outcomes) as CallOutcome[];

const searchSchema = z.object({
  stage: z.string().optional(),
  outcome: z.enum(["all", "failed", "retried"]).optional(),
});

/** Every model call, newest first, with what AI Gateway logged of each request. */
const CallsPage = () => {
  const id = useId();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const stages = useQuery(orpc.admin.calls.stages.queryOptions());
  const calls = useInfiniteQuery(
    orpc.admin.calls.list.infiniteOptions({
      input: (cursor: string | null) => ({
        stage: search.stage,
        outcome: search.outcome,
        cursor,
      }),
      initialPageParam: null,
      getNextPageParam: (last) => last.nextCursor,
    })
  );
  const items = useMemo(
    () => calls.data?.pages.flatMap((page) => page.items) ?? [],
    [calls.data]
  );
  const setSearch = (next: Partial<z.infer<typeof searchSchema>>) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });

  return (
    <>
      <AdminTitle
        title="Calls"
        actions={
          <>
            <Field label="Stage" htmlFor={`${id}-stage`}>
              <NativeSelect
                id={`${id}-stage`}
                value={search.stage ?? ""}
                onChange={(e) =>
                  setSearch({ stage: e.target.value || undefined })
                }
                className="w-36"
              >
                <option value="">All</option>
                {stages.data?.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Outcome" htmlFor={`${id}-outcome`}>
              <NativeSelect
                id={`${id}-outcome`}
                value={search.outcome ?? "all"}
                onChange={(e) =>
                  setSearch({ outcome: oneOf(outcomeKeys, e.target.value) })
                }
                className="w-32"
              >
                {outcomeKeys.map((key) => (
                  <option key={key} value={key}>
                    {outcomes[key]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </>
        }
      />
      <p className="text-muted-foreground mb-4 text-sm">
        Open a call to see each HTTP request it made, and what AI Gateway logged
        of it: status, timing, the prompt and the response.
      </p>
      {calls.isPending ? <TableSkeleton /> : null}
      {calls.isError ? <ErrorState error={calls.error} name="Calls" /> : null}
      {calls.isSuccess && items.length === 0 ? (
        <EmptyState title="No calls" />
      ) : null}
      {items.length > 0 ? <CallTable calls={items} /> : null}
      {calls.hasNextPage ? (
        <div className="mt-6 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => calls.fetchNextPage()}
            disabled={calls.isFetchingNextPage}
          >
            {calls.isFetchingNextPage ? "Loading" : "More"}
          </Button>
        </div>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/calls")({
  validateSearch: searchSchema,
  component: CallsPage,
});
