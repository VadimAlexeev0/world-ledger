import { ORPCError } from "@orpc/client";
import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { RotateCwIcon } from "lucide-react";
import type { ReactNode } from "react";

// Loading, empty, error and not-found, as DESIGN.md §8 has them: the layout drawn at once with flat
// blocks where content will land, one plain sentence for what is missing or what failed, a retry
// pill, and always a way back. Nothing shimmers or spins.

/** Text still to come: flat bars at line height. */
export const SkeletonLines = ({
  lines,
  className,
  last = "60%",
}: {
  lines: number;
  className?: string;
  // How far the last line runs.
  last?: string;
}) => (
  <div aria-hidden="true" className={cn("space-y-[0.55em]", className)}>
    {Array.from({ length: lines }, (_, i) => (
      <div
        // oxlint-disable-next-line react/no-array-index-key -- placeholder lines have no identity
        key={i}
        className="bg-rd-inset h-[0.85em] rounded-full"
        style={{ width: i === lines - 1 ? last : "100%" }}
      />
    ))}
  </div>
);

/** A tile still to come: the flat tile surface at its size. */
export const SkeletonTile = ({ className }: { className?: string }) => (
  <div aria-hidden="true" className={cn("rd-tile", className)} />
);

/** Says, for screen readers, that the page is loading; the skeleton draws the rest. */
export const Loading = ({
  what,
  children,
}: {
  what: string;
  children: ReactNode;
}) => (
  <div aria-busy="true">
    <output className="sr-only">Loading {what}</output>
    {children}
  </div>
);

export const RetryButton = ({ onRetry }: { onRetry: () => void }) => (
  <button
    type="button"
    onClick={onRetry}
    className="rd-press rd-focus bg-rd-tile hover:bg-rd-tile-hover rd-callout inline-flex items-center gap-2 rounded-full px-4 py-2 font-medium"
  >
    <RotateCwIcon className="size-3.5" aria-hidden="true" />
    Try again
  </button>
);

/** One sentence saying what failed, and a way to try again. */
export const ErrorState = ({
  what,
  onRetry,
  className,
}: {
  what: string;
  onRetry: () => void;
  className?: string;
}) => (
  <div role="alert" className={cn("py-24", className)}>
    <p className="rd-title-3 text-rd-ink">The {what} could not be loaded.</p>
    <div className="mt-6">
      <RetryButton onRetry={onRetry} />
    </div>
  </div>
);

/** A title, a sentence and a way back. */
export const NotFoundState = ({
  title,
  sentence,
}: {
  title: string;
  sentence: string;
}) => (
  <div className="py-24">
    <h1 className="rd-title-1 text-rd-ink">{title}</h1>
    <p className="rd-body text-rd-ink-2 mt-3 max-w-[32rem]">{sentence}</p>
    <Link
      to="/"
      className="rd-callout text-rd-accent rd-focus mt-6 inline-block rounded hover:underline"
    >
      Back to Today
    </Link>
  </div>
);

/** One plain sentence where a list has nothing in it yet. */
export const EmptyLine = ({ children }: { children: ReactNode }) => (
  <p className="rd-callout text-rd-ink-3 py-5">{children}</p>
);

export const isNotFound = (error: Error) =>
  error instanceof ORPCError && error.code === "NOT_FOUND";

/**
 * A view's query drawn in whichever state it is in: its skeleton while loading, not found, an
 * error with a retry, or the view itself.
 */
export const ViewState = <T,>({
  query,
  what,
  skeleton,
  notFound,
  children,
}: {
  query: UseQueryResult<T>;
  what: string;
  skeleton: ReactNode;
  notFound: { title: string; sentence: string };
  children: (view: T) => ReactNode;
}) => {
  if (query.data !== undefined) {
    return children(query.data);
  }
  if (query.error) {
    return isNotFound(query.error) ? (
      <NotFoundState {...notFound} />
    ) : (
      <ErrorState
        what={what}
        onRetry={() => {
          query.refetch();
        }}
      />
    );
  }
  return <Loading what={what}>{skeleton}</Loading>;
};
