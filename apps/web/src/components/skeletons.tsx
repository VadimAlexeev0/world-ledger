import { Skeleton } from "@world-ledger/ui/components/skeleton";

import { Page } from "./page";

const ROWS = ["a", "b", "c", "d", "e", "f"] as const;

export const ListSkeleton = ({ rows = 5 }: { rows?: number }) => (
  <ul className="divide-y" aria-busy="true" aria-label="Loading">
    {ROWS.slice(0, rows).map((key) => (
      <li key={key} className="flex gap-4 py-4">
        <Skeleton className="h-3 w-12 shrink-0" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-3 w-3/5" />
        </div>
      </li>
    ))}
  </ul>
);

export const TableSkeleton = ({ rows = 6 }: { rows?: number }) => (
  <div className="space-y-2" aria-busy="true" aria-label="Loading">
    <Skeleton className="h-6 w-full" />
    {ROWS.slice(0, rows).map((key) => (
      <Skeleton key={key} className="h-5 w-full opacity-70" />
    ))}
  </div>
);

export const ArticleSkeleton = ({
  width = "default",
}: {
  width?: "narrow" | "default" | "wide";
}) => (
  <Page width={width}>
    <div aria-busy="true" aria-label="Loading">
      <div className="border-rule mb-6 space-y-3 border-b-2 pb-4">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-4/5" />
          <div className="pt-6">
            <ListSkeleton rows={3} />
          </div>
        </div>
        <div className="hidden space-y-3 lg:block">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
    </div>
  </Page>
);
