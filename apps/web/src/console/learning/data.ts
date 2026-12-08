import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { notify } from "@/lib/toast";
import { orpc } from "@/utils/orpc";

// The Learning tab's data (design.md §15.2): its figures, the cases a page at a time, a case and
// the session behind it when opened, and the teacher, run on request.

const RETRY = 1;
// A teacher run moves step by step; the tab looks again this often while one runs.
const LIVE_MS = 15_000;

export const useLearning = () =>
  useQuery({
    ...orpc.owner.learning.overview.queryOptions(),
    refetchInterval: (query) =>
      query.state.data?.runs.some(
        (r) => r.status === "running" || r.status === "replaying"
      )
        ? LIVE_MS
        : false,
    retry: RETRY,
  });

export interface CaseFilter {
  page: number;
  size: number;
  agent?: "reader" | "story_editor" | "entity_editor";
  fault?: Learning["byFault"][number]["fault"];
}

export const useCases = (filter: CaseFilter) =>
  useQuery({
    ...orpc.owner.learning.cases.queryOptions({ input: filter }),
    placeholderData: keepPreviousData,
    retry: RETRY,
  });

export const useCase = (id: string, open: boolean) =>
  useQuery({
    ...orpc.owner.learning.case.queryOptions({ input: { id } }),
    enabled: open,
    retry: RETRY,
  });

export const useSessionTranscript = (sessionId: string, open: boolean) =>
  useQuery({
    ...orpc.owner.learning.transcript.queryOptions({ input: { sessionId } }),
    enabled: open,
    staleTime: Number.POSITIVE_INFINITY,
    retry: RETRY,
  });

export const useTeach = () => {
  const client = useQueryClient();
  return useMutation(
    orpc.owner.learning.teach.mutationOptions({
      onSuccess: () => {
        notify.success(
          "The teacher is at work. Its lessons reach you here once their replays are judged, usually within the hour."
        );
        client.invalidateQueries({ queryKey: orpc.owner.learning.key() });
      },
      onError: (error) => notify.error(error.message),
    })
  );
};

export type Learning = NonNullable<ReturnType<typeof useLearning>["data"]>;
export type CasePage = NonNullable<ReturnType<typeof useCases>["data"]>;
export type CaseRow = CasePage["rows"][number];
export type CaseDetail = NonNullable<ReturnType<typeof useCase>["data"]>;
