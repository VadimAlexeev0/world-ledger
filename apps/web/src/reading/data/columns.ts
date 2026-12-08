import { breakpoints } from "@world-ledger/ui/tokens/scale";
import { useSyncExternalStore } from "react";

// The glance grid packs for the columns the screen has: four from tablet width, two on a phone
// (design.md §5.1). The packer is pure, so the grid re-packs when the width crosses the line.
const WIDE = `(min-width: ${breakpoints.tablet})`;
const PHONE_COLUMNS = 2;
const WIDE_COLUMNS = 4;

const subscribe = (listener: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

const columns = () =>
  window.matchMedia(WIDE).matches ? WIDE_COLUMNS : PHONE_COLUMNS;

export const useColumns = (): number =>
  useSyncExternalStore(subscribe, columns, () => WIDE_COLUMNS);

/** Whether the screen is a phone's: under 720px wide. */
export const usePhone = (): boolean => useColumns() === PHONE_COLUMNS;
