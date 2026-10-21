import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/toast";
import { orpc } from "@/utils/orpc";

// The owner's console and record tools (UI milestone 7, DESIGN.md §6 owner controls).

/** Whether the signed-in reader is the owner, who sees the console and the "⋯" record menus. */
export const useIsOwner = (): boolean => {
  const { data } = authClient.useSession();
  return data?.user.role === "admin";
};

export const useConsoleView = () =>
  useQuery(orpc.owner.console.view.queryOptions());

/** After an owner action: the console, and every reader view it may change, load again. */
const useRefresh = () => {
  const client = useQueryClient();
  return () => {
    client.invalidateQueries({ queryKey: orpc.owner.console.key() });
    client.invalidateQueries({ queryKey: orpc.reader.key() });
  };
};

export const useSetLive = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.setLive.mutationOptions({ onSuccess: refresh })
  );
};

export const usePauseSource = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.pauseSource.mutationOptions({ onSuccess: refresh })
  );
};

const DONE: Record<"hide" | "delete" | "undo", string> = {
  hide: "Hidden. The console can undo it.",
  delete: "Deleted. The console can undo it.",
  undo: "Undone.",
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

/** The console as the server draws it. */
export type ConsoleData = NonNullable<
  ReturnType<typeof useConsoleView>["data"]
>;
