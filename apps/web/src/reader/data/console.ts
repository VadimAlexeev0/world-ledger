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

/**
 * What the owner's story or entity page keeps that readers no longer see (DESIGN.md §8); nothing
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

export const usePauseSource = () => {
  const refresh = useRefresh();
  return useMutation(
    orpc.owner.console.pauseSource.mutationOptions({ onSuccess: refresh })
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
