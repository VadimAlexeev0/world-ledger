import type { Outlet } from "./views/blocks";
import { sortBlocs } from "./vocabulary";

/** Outlets grouped by bloc, the bloc with most outlets first, ties in the blocs' reading order. */
export const outletsByBloc = (
  outlets: readonly Outlet[]
): [string, Outlet[]][] => {
  const groups = new Map<string, Outlet[]>();
  for (const o of outlets) {
    const list = groups.get(o.source.bloc);
    if (list) {
      list.push(o);
    } else {
      groups.set(o.source.bloc, [o]);
    }
  }
  const order = sortBlocs([...groups.keys()]);
  return [...groups].toSorted(
    (a, b) =>
      b[1].length - a[1].length || order.indexOf(a[0]) - order.indexOf(b[0])
  );
};
