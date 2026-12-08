import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/toast";
import { orpc } from "@/utils/orpc";

// The owner's console and record tools (UI milestone 7, design.md §6 owner controls).

/** Whether the signed-in reader is the owner, who sees the console and the "⋯" record menus. */
export const useIsOwner = (): boolean => {
  const { data } = authClient.useSession();
  return data?.user.role === "admin";
};

// The header, the Overview and Activity's first page are live: they refetch every half minute while
// the console is in view, and a refetch keeps the frame (design.md §13.2).
const LIVE_MS = 30_000;
// A console query that fails is tried once more, not three times: each try holds the database.
const RETRY = 1;

export const useConsoleStatus = () =>
  useQuery({
    ...orpc.owner.console.status.queryOptions(),
    refetchInterval: LIVE_MS,
    retry: RETRY,
  });

export const useConsoleOverview = () =>
  useQuery({
    ...orpc.owner.console.overview.queryOptions(),
    refetchInterval: LIVE_MS,
    retry: RETRY,
  });

export interface QueueFilter {
  page: number;
  size: number;
  source?: string;
  bloc?: string;
  q?: string;
}

export const useReadQueue = (filter: QueueFilter) =>
  useQuery({
    ...orpc.owner.console.queue.queryOptions({ input: filter }),
    placeholderData: keepPreviousData,
    retry: RETRY,
  });

export const useSourceTable = () =>
  useQuery({ ...orpc.owner.console.sources.queryOptions(), retry: RETRY });

export interface ActivityFilter {
  page: number;
  size: number;
  agent?: "reader" | "story_editor" | "entity_editor" | "auditor";
  status?: "running" | "done" | "skipped" | "failed";
}

export const useActivity = (filter: ActivityFilter) =>
  useQuery({
    ...orpc.owner.console.activity.queryOptions({ input: filter }),
    placeholderData: keepPreviousData,
    refetchInterval: filter.page === 0 ? LIVE_MS : false,
    retry: RETRY,
  });

export interface QualityPages {
  markers: { page: number; size: number };
  corrections: { page: number; size: number };
}

export const useQuality = (pages: QualityPages) =>
  useQuery({
    ...orpc.owner.console.quality.queryOptions({ input: pages }),
    placeholderData: keepPreviousData,
    retry: RETRY,
  });

/**
 * What the owner's story or entity page keeps that readers no longer see (design.md §8); nothing
 * is asked for anyone else.
 */
export const useHiddenOnPage = (kind: "story" | "entity", id: string) => {
  const owner = useIsOwner();
  return useQuery({
    ...orpc.owner.hidden.queryOptions({ input: { kind, id } }),
    enabled: owner,
  });
};

/** What a page keeps out of readers' view, as the server draws it. */
export type HiddenOnPage = NonNullable<
  ReturnType<typeof useHiddenOnPage>["data"]
>;

/** After an owner action: the console, what pages keep hidden, and every reader view load again. */
const useRefresh = () => {
  const client = useQueryClient();
  return () => {
    client.invalidateQueries({ queryKey: orpc.owner.key() });
    client.invalidateQueries({ queryKey: orpc.reader.key() });
  };
};

export const useSetLive = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.setLive.mutationOptions({ onSuccess: refresh })
  );
};

/** A top-up bought at Anthropic, which has no API for the balance (playground.md §7). */
export const useAddTopUp = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.addTopUp.mutationOptions({
      onSuccess: () => {
        notify.success("Top-up added. The balance counts it from now on.");
        refresh();
      },
      onError: (error) => {
        notify.error(`Could not add the top-up: ${error.message}`);
      },
    })
  );
};

export const usePauseSource = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.pauseSource.mutationOptions({ onSuccess: refresh })
  );
};

/** Pauses or resumes several sources at once, with one reason (design.md §13.3). */
export const usePauseSources = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.pauseSources.mutationOptions({
      onSuccess: ({ ids, paused }) => {
        const n = ids.length === 1 ? "1 source" : `${ids.length} sources`;
        notify.success(`${paused ? "Paused" : "Resumed"} ${n}.`);
        refresh();
      },
    })
  );
};

/** Every job and the model it runs on, with its last week (design.md §13.6). */
export const useModels = () =>
  useQuery({ ...orpc.owner.console.models.queryOptions(), retry: RETRY });

/** Moves a job to another model, or back to its default; the pipeline checks it first. */
export const useChooseModel = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.chooseModel.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(
          input.choice
            ? "Saved. The job's next session runs on it."
            : "Back on the default. The job's next session runs on it."
        );
        refresh();
      },
    })
  );
};

// While a ledger action runs, its progress is read every five seconds (design.md §13.7).
const LEDGER_JOB_MS = 5000;
const RUNNING_STAGES = new Set(["saving", "emptying", "restoring"]);

/** The saved ledgers, the current one's counts and the last ledger action. */
export const useLedgers = () =>
  useQuery({
    ...orpc.owner.console.ledgers.queryOptions(),
    refetchInterval: (query) => {
      const stage = query.state.data?.job?.stage;
      return stage && RUNNING_STAGES.has(stage) ? LEDGER_JOB_MS : LIVE_MS;
    },
    retry: RETRY,
  });

const LEDGER_STARTED: Record<"save" | "fresh" | "restore", string> = {
  save: "Saving a snapshot. Its progress shows on this tab.",
  fresh:
    "Saving a snapshot, then emptying the ledger. Its progress shows on this tab.",
  restore:
    "Saving the current ledger, then restoring. Its progress shows on this tab.",
};

/** Saves the ledger, starts fresh or restores a snapshot; the pipeline runs it as a job. */
export const useLedgerAction = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.ledgerAction.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(LEDGER_STARTED[input.kind]);
        refresh();
      },
    })
  );
};

/** The owner's "Read now": readers start at once; their stories arrive as the editors finish. */
export const useReadNow = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.readNow.mutationOptions({
      onSuccess: ({ started }) => {
        notify.success(
          `Reading ${started.length === 1 ? "1 document" : `${started.length} documents`}. Their stories appear as the editors finish, usually within the hour.`
        );
        refresh();
      },
      onError: (error) => {
        notify.error(`Could not start reading: ${error.message}`);
      },
    })
  );
};

/** The owner's "Edit again": the editor runs now, and the story's page updates when it is done. */
export const useEditAgain = () =>
  useMutation(
    orpc.owner.console.editAgain.mutationOptions({
      onSuccess: ({ started }) => {
        notify.success(
          started.length > 0
            ? "The editor is at work. The page updates when the new edition is in, usually within five minutes."
            : "The editor is busy with this story; it starts again when the current edit ends."
        );
      },
      onError: (error) => {
        notify.error(`Could not start the editor: ${error.message}`);
      },
    })
  );

const DONE: Record<"hide" | "delete" | "undo" | "rename", string> = {
  hide: "Hidden from readers. You still see it, dimmed, with an undo.",
  delete: "Deleted. You still see it, dimmed, with an undo.",
  undo: "Undone.",
  rename: "Renamed. The console can undo it.",
};

/** Hide, delete or undo through the Ledger writer, saying what happened. */
export const useCorrect = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.correct.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(DONE[input.action]);
        refresh();
      },
      onError: (error) => {
        notify.error(`Could not correct it: ${error.message}`);
      },
    })
  );
};

const STARTED: Record<"story" | "since" | "sample", string> = {
  story: "Audit started. Its edits and proposals reach the console as it ends.",
  since:
    "Audit of recent edits started. Its findings reach the console as it ends.",
  sample: "Sample started. Its score reaches the console as it ends.",
};

/** Starts an audit on tier 1; it runs as a Workflow, so only its start is confirmed here. */
export const useStartAudit = () =>
  useMutation(
    orpc.owner.console.audit.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(STARTED[input.mode]);
      },
      onError: (error) => {
        notify.error(`Could not start the audit: ${error.message}`);
      },
    })
  );

const FIXED: Record<string, string> = {
  merge: "Merged. It cannot be undone.",
  move: "Moved. It cannot be undone.",
  relink: "Linked.",
  retype: "Retyped. The console can undo it.",
  prose: "The sentence is corrected, and readers see a correction line.",
  attribution: "The speaker is fixed. The console can undo it.",
  rejudge:
    "Re-judged. Editors keep your label until new reporting changes the claim.",
};

/** A precise correction, written by the Ledger writer at once. */
export const useFix = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.fix.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(FIXED[input.fix.kind] ?? "Done.");
        refresh();
      },
    })
  );
};

/** "Redo with my note": the editor runs again now, with the owner's reason as its instruction. */
export const useRedo = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.redo.mutationOptions({
      onSuccess: ({ started }) => {
        notify.success(
          started
            ? "The editor is at work with your note. The page updates when it is done, usually within five minutes."
            : "The editor is busy here; it starts with your note when the current run ends."
        );
        refresh();
      },
    })
  );
};

/** The owner's verdict on a flag: confirmed, with a correction if it calls for one, or dismissed. */
export const useFlag = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.flag.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(
          input.verdict === "confirm"
            ? `Confirmed${input.correction ? ` and ${input.correction === "hide" ? "hidden" : "deleted"}` : ""}. The flag is resolved.`
            : "Dismissed. The flag is closed with your reason."
        );
        refresh();
      },
    })
  );
};

/** Approves or rejects an auditor's proposal through the Ledger writer. */
export const useDecide = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.decide.mutationOptions({
      onSuccess: (_, input) => {
        notify.success(
          input.decision === "approve" ? "Approved." : "Rejected."
        );
        refresh();
      },
      onError: (error) => {
        notify.error(`Could not decide it: ${error.message}`);
      },
    })
  );
};

/** The console's data as the server draws it, tab by tab. */
export type ConsoleStatus = NonNullable<
  ReturnType<typeof useConsoleStatus>["data"]
>;
export type ConsoleOverview = NonNullable<
  ReturnType<typeof useConsoleOverview>["data"]
>;
export type QueuePage = NonNullable<ReturnType<typeof useReadQueue>["data"]>;
export type SourceRow = NonNullable<
  ReturnType<typeof useSourceTable>["data"]
>[number];
export type ModelsPage = NonNullable<ReturnType<typeof useModels>["data"]>;
export type JobRow = ModelsPage["jobs"][number];
export type LedgersPage = NonNullable<ReturnType<typeof useLedgers>["data"]>;
export type ActivityPage = NonNullable<ReturnType<typeof useActivity>["data"]>;
export type SessionRow = ActivityPage["rows"][number];
export type QualityData = NonNullable<ReturnType<typeof useQuality>["data"]>;
