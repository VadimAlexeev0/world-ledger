import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { notify } from "@/lib/toast";
import { orpc } from "@/utils/orpc";

// The Playground tab's data (DESIGN.md §14): runs, a run with its columns and sessions (live while
// one runs), each column's outputs and each session's transcript when opened, and the prompts.

// A running column moves turn by turn; the run refetches this often while one runs.
const LIVE_MS = 5000;
const RETRY = 1;

export const usePlaygroundRuns = (page: number, size: number) =>
  useQuery({
    ...orpc.owner.playground.runs.queryOptions({ input: { page, size } }),
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.rows.some(
        (r) => r.status === "running" || r.status === "waiting"
      )
        ? LIVE_MS
        : false,
    retry: RETRY,
  });

export const usePlaygroundRun = (id: string) =>
  useQuery({
    ...orpc.owner.playground.run.queryOptions({ input: { id } }),
    refetchInterval: (query) =>
      query.state.data?.columns.some(
        (c) => c.status === "running" || c.status === "waiting"
      )
        ? LIVE_MS
        : false,
    retry: RETRY,
  });

export const useColumnOutputs = (columnId: string, ready: boolean) =>
  useQuery({
    ...orpc.owner.playground.outputs.queryOptions({ input: { columnId } }),
    enabled: ready,
    staleTime: Number.POSITIVE_INFINITY,
    retry: RETRY,
  });

export const useTranscript = (sessionId: string, open: boolean) =>
  useQuery({
    ...orpc.owner.playground.transcript.queryOptions({ input: { sessionId } }),
    enabled: open,
    staleTime: Number.POSITIVE_INFINITY,
    retry: RETRY,
  });

export const useAdvisors = (runId: string) =>
  useQuery({
    ...orpc.owner.playground.advisors.queryOptions({ input: { runId } }),
    refetchInterval: (query) =>
      query.state.data?.some(
        (a) => a.status === "running" || a.status === "waiting"
      )
        ? LIVE_MS
        : false,
    retry: RETRY,
  });

export const useAdvisorTranscript = (
  advisorId: string,
  sessionId: string,
  open: boolean
) =>
  useQuery({
    ...orpc.owner.playground.advisorTranscript.queryOptions({
      input: { advisorId, sessionId },
    }),
    enabled: open,
    staleTime: Number.POSITIVE_INFINITY,
    retry: RETRY,
  });

export const useAdvise = () => {
  const client = useQueryClient();
  return useMutation(
    orpc.owner.playground.advise.mutationOptions({
      onSuccess: (outcome) => {
        if ("refused" in outcome) {
          notify.error(outcome.refused);
          return;
        }
        notify.success(
          "The advisor started. Its rounds appear here as they run."
        );
        client.invalidateQueries({ queryKey: orpc.owner.playground.key() });
      },
      onError: (error) => {
        notify.error(`Could not start the advisor: ${error.message}`);
      },
    })
  );
};

export const useStopAdvisor = () => {
  const client = useQueryClient();
  return useMutation(
    orpc.owner.playground.stopAdvisor.mutationOptions({
      onSuccess: () => {
        notify.success("The advisor stops after what it is doing.");
        client.invalidateQueries({
          queryKey: orpc.owner.playground.advisors.key(),
        });
      },
      onError: (error) => {
        notify.error(`Could not stop the advisor: ${error.message}`);
      },
    })
  );
};

export const usePrompts = () =>
  useQuery({ ...orpc.owner.playground.prompts.queryOptions(), retry: RETRY });

export const useSubjects = (kind: "story" | "entity", q: string) =>
  useQuery({
    ...orpc.owner.playground.subjects.queryOptions({ input: { kind, q } }),
    enabled: q.trim().length > 1,
    placeholderData: keepPreviousData,
    retry: RETRY,
  });

export const useStartRun = () => {
  const client = useQueryClient();
  return useMutation(
    orpc.owner.playground.start.mutationOptions({
      onSuccess: (outcome) => {
        if ("refused" in outcome) {
          notify.error(outcome.refused);
          return;
        }
        notify.success(
          `Started ${outcome.columns.length === 1 ? "1 column" : `${outcome.columns.length} columns`}. Each runs on its own copy of the ledger.`
        );
        client.invalidateQueries({ queryKey: orpc.owner.playground.key() });
      },
      onError: (error) => {
        notify.error(`Could not start the run: ${error.message}`);
      },
    })
  );
};

export const useSavePrompt = () => {
  const client = useQueryClient();
  return useMutation(
    orpc.owner.playground.savePrompt.mutationOptions({
      onSuccess: () => {
        notify.success("Prompt version saved. It never goes live by itself.");
        client.invalidateQueries({
          queryKey: orpc.owner.playground.prompts.key(),
        });
      },
      onError: (error) => {
        notify.error(`Could not save the version: ${error.message}`);
      },
    })
  );
};

export type RunPage = NonNullable<ReturnType<typeof usePlaygroundRuns>["data"]>;
export type RunRow = RunPage["rows"][number];
export type RunView = NonNullable<ReturnType<typeof usePlaygroundRun>["data"]>;
export type ColumnView = RunView["columns"][number];
export type SessionView = ColumnView["sessions"][number];
export type ColumnConfig = ColumnView["config"];
export type Prompts = NonNullable<ReturnType<typeof usePrompts>["data"]>;
export type Outputs = NonNullable<ReturnType<typeof useColumnOutputs>["data"]>;
export type Transcript = NonNullable<ReturnType<typeof useTranscript>["data"]>;
export type Advisor = NonNullable<
  ReturnType<typeof useAdvisors>["data"]
>[number];
export type AdvisorRound = Advisor["rounds"][number];
