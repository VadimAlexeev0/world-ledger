import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";

import EmptyState from "@/components/empty-state";
import { Mono, Page, PageHeader } from "@/components/page";
import { ListSkeleton } from "@/components/skeletons";
import { TrustBadge } from "@/components/trust-badge";
import { formatRelative, plural } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const ThesesPage = () => {
  const theses = useInfiniteQuery(
    orpc.ledger.theses.infiniteOptions({
      input: (cursor: string | null) => ({ cursor }),
      initialPageParam: null,
      getNextPageParam: (last) => last.nextCursor,
    })
  );
  const items = theses.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Page width="narrow">
      <PageHeader
        title="Theses"
        meta={
          <p className="text-muted-foreground max-w-prose text-sm">
            Lasting propositions about the world that span events. Each gathers
            the claims that support or challenge it over time, and carries its
            own label.
          </p>
        }
      />
      {theses.isPending ? <ListSkeleton /> : null}
      {theses.isError ? <EmptyState title="Theses unavailable" /> : null}
      {theses.isSuccess && items.length === 0 ? (
        <EmptyState title="No theses yet" />
      ) : null}
      <ol className="divide-y">
        {items.map((thesis) => (
          <li
            key={thesis.id}
            className="flex flex-col gap-2 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
          >
            <Link
              to="/theses/$id"
              params={{ id: thesis.id }}
              className="font-display text-lg leading-snug text-pretty underline-offset-[3px] hover:underline"
            >
              {thesis.proposition}
            </Link>
            <div className="flex shrink-0 items-center gap-3">
              <Mono>
                {plural(thesis.claimCount, "claim")}
                {thesis.lastEvidenceAt
                  ? ` · ${formatRelative(thesis.lastEvidenceAt)}`
                  : ""}
              </Mono>
              <TrustBadge label={thesis.trustLabel} />
            </div>
          </li>
        ))}
      </ol>
      {theses.hasNextPage ? (
        <div className="mt-6 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => theses.fetchNextPage()}
            disabled={theses.isFetchingNextPage}
          >
            {theses.isFetchingNextPage ? "Loading" : "More"}
          </Button>
        </div>
      ) : null}
    </Page>
  );
};

export const Route = createFileRoute("/_auth/theses/")({
  component: ThesesPage,
});
