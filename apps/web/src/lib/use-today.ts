import { useSyncExternalStore } from "react";

const TICK_MS = 60_000;

const subscribe = (onChange: () => void) => {
  const timer = setInterval(onChange, TICK_MS);
  return () => clearInterval(timer);
};

const todayKey = () => new Date().toDateString();

/** Today's date, re-rendering when the day rolls over. */
export const useToday = (): Date =>
  new Date(useSyncExternalStore(subscribe, todayKey, todayKey));
