import { formatAgo } from "@world-ledger/reader/format";

import { useNow } from "./data/now";

/**
 * "9h ago" against the reader's clock. A page drawn on the server reaches the browser a moment
 * later, sometimes in the next minute, so this one text may differ when the page hydrates: React
 * is told to expect it, and the time catches up as soon as the page has hydrated.
 */
export const Ago = ({ at, className }: { at: number; className?: string }) => {
  const now = useNow();
  return (
    <time
      dateTime={new Date(at).toISOString()}
      className={className}
      suppressHydrationWarning
    >
      {formatAgo(at, now)}
    </time>
  );
};
