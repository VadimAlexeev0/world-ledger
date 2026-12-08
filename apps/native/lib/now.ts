import { useSyncExternalStore } from "react";

// The same clock as the web (apps/web/src/reading/data/now.ts).

// "2h ago" reads against the reader's clock, which moves on by the minute while a page is open.
const MINUTE_MS = 60_000;

const minute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;

const subscribe = (listener: () => void) => {
  const timer = setInterval(listener, MINUTE_MS);
  return () => clearInterval(timer);
};

export const useNow = (): number =>
  useSyncExternalStore(subscribe, minute, minute);
