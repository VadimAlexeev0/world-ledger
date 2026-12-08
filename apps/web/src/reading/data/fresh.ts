import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { onLedgerChange } from "@/lib/use-feed";
import { orpc } from "@/utils/orpc";

// Freshness on the read path (UI milestone 10). A ping from the ledger says which stories a write
// touched; a page that may be affected asks the server how many updates have landed in its part of
// the ledger since it was drawn, and offers them in a pill rather than redrawing under the reader.

/** The part of the ledger a page shows: everything (home), one topic, or one story. */
export interface FeedScope {
  topicId?: string;
  storyId?: string;
}

/** Updates in the scope since `since` (the server's time when the page was drawn); 0 until a ping. */
export const useNewUpdates = (scope: FeedScope, since: number): number => {
  // The page draw a ping arrived for: a fresh draw has a new `since` and starts at nothing new.
  const [pingedFor, setPingedFor] = useState<number | null>(null);
  const pinged = pingedFor === since;
  const query = useQuery({
    ...orpc.reader.updates.queryOptions({ input: { ...scope, since } }),
    enabled: pinged,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const { storyId } = scope;
  const { refetch } = query;
  useEffect(
    () =>
      onLedgerChange((stories) => {
        // A story's page cares only about pings that name it; a ping with no list could be anything.
        if (storyId && stories && !stories.includes(storyId)) {
          return;
        }
        if (pinged) {
          refetch();
        } else {
          setPingedFor(since);
        }
      }),
    [storyId, since, pinged, refetch]
  );
  return pinged ? (query.data?.count ?? 0) : 0;
};
