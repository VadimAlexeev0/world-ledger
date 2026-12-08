import { useEffect, useSyncExternalStore } from "react";

// Where the reader has been, so a dive into the web can be retraced. Kept per tab.
export interface Crumb {
  href: string;
  title: string;
}

const KEY = "rd-trail";
const MAX = 7;
const listeners = new Set<() => void>();
let cache: Crumb[] | null = null;

const read = (): Crumb[] => {
  if (cache) {
    return cache;
  }
  try {
    cache = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as Crumb[];
  } catch {
    cache = [];
  }
  return cache;
};

const write = (trail: Crumb[]) => {
  cache = trail;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // Storage can be unavailable; the trail then lasts for this page only.
  }
  for (const listener of listeners) {
    listener();
  }
};

const EMPTY: Crumb[] = [];

export const useTrail = (): Crumb[] =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => EMPTY
  );

const SITE = "World Ledger";

/**
 * Records a visit: stepping back to a page on the trail cuts the trail there. The page's title
 * names the tab too.
 */
export const useVisit = (href: string, title: string) => {
  useEffect(() => {
    document.title = href === "/" ? SITE : `${title} · ${SITE}`;
  }, [href, title]);
  useEffect(() => {
    const trail = read();
    const at = trail.findIndex((c) => c.href === href);
    const next =
      at === -1
        ? [...trail, { href, title }].slice(-MAX)
        : [...trail.slice(0, at), { href, title }];
    write(next);
  }, [href, title]);
};
