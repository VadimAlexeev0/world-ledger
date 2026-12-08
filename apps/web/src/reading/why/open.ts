import { useSyncExternalStore } from "react";

// Which claim's "why this label" sheet is open, if any. A sheet opened from a peek outlives the
// peek, so the choice lives outside both, and the shell draws the one sheet.

let open: string | null = null;
const listeners = new Set<() => void>();

const set = (claimId: string | null) => {
  open = claimId;
  for (const listener of listeners) {
    listener();
  }
};

export const openWhy = (claimId: string) => set(claimId);
export const closeWhy = () => set(null);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useOpenWhy = (): string | null =>
  useSyncExternalStore(
    subscribe,
    () => open,
    () => null
  );
