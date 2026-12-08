import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ftsQuery } from "@world-ledger/views/search";
import type { PeekTarget } from "@world-ledger/views/views/peek";
import { useCallback } from "react";

import { orpc } from "@/utils/orpc";

// One hook per view (design.md §11.3), over oRPC and TanStack Query. Views are assembled on the
// server; the client caches each by its input, and a ledger ping marks them all stale without
// refetching them, so the next visit loads fresh.

// A peek is small and read many times while scanning; it stays fresh for a few minutes.
const PEEK_STALE_MS = 5 * 60_000;

// Pages that offer new updates in a pill redraw only when the reader asks, not on returning to the
// window: nothing moves under the reader (design.md §4.4).
const ASKED_ONLY = { refetchOnWindowFocus: false } as const;

export const useHomeView = () =>
  useQuery({ ...orpc.reader.home.queryOptions(), ...ASKED_ONLY });

/** Whether the ledger is being added to (the home page says when it is not). */
export const useLedgerStatus = () =>
  useQuery({ ...orpc.reader.status.queryOptions(), ...ASKED_ONLY });

export const useStoryView = (id: string) =>
  useQuery({
    ...orpc.reader.story.queryOptions({ input: { id } }),
    ...ASKED_ONLY,
  });

export const useEntityView = (id: string) =>
  useQuery(orpc.reader.entity.queryOptions({ input: { id } }));

export const useTopicView = (id: string) =>
  useQuery({
    ...orpc.reader.topic.queryOptions({ input: { id } }),
    ...ASKED_ONLY,
  });

export const useGraphView = (center: string | undefined, depth: number) =>
  useQuery({
    ...orpc.reader.graph.queryOptions({ input: { center, depth } }),
    // Changing the reach keeps the web on screen until the new one arrives.
    placeholderData: keepPreviousData,
  });

const peekOptions = (target: PeekTarget) =>
  orpc.reader.peek.queryOptions({
    input: target,
    staleTime: PEEK_STALE_MS,
  });

export const usePeekView = (target: PeekTarget) =>
  useQuery(peekOptions(target));

/** Starts loading a peek as soon as the pointer comes to rest, before the card opens. */
export const usePrefetchPeek = () => {
  const client = useQueryClient();
  return useCallback(
    (target: PeekTarget) => client.prefetchQuery(peekOptions(target)),
    [client]
  );
};

export const useSearchView = (q: string, full: boolean) =>
  useQuery({
    ...orpc.reader.search.queryOptions({ input: { q, full } }),
    enabled: ftsQuery(q) !== null,
    // Typing on keeps the last results in place until the next ones arrive.
    placeholderData: keepPreviousData,
  });
