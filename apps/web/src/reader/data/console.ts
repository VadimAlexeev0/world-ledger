import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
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
        toast.success(DONE[input.action]);
        refresh();
      },
      onError: (error) => {
        toast.error(`Could not correct it: ${error.message}`);
      },
    })
  );
};

/** The console as the server draws it. */
export type ConsoleData = NonNullable<
  ReturnType<typeof useConsoleView>["data"]
>;
