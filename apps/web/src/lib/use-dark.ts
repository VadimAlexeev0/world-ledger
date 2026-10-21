import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

// The theme lives in the browser, so a page drawn on the server cannot know it. Until the page has
// hydrated, the theme reads as the server drew it (light); then as the reader chose. The icons
// switch by CSS before that, so only the button's label waits.

// Nothing to listen to: the snapshot changes once, when React hydrates.
const unsubscribe = (): void => {
  // nothing was subscribed
};
const never = () => unsubscribe;

/** Whether the page has hydrated: false on the server and while hydrating, true after. */
const useHydrated = (): boolean =>
  useSyncExternalStore(
    never,
    () => true,
    () => false
  );

/** Whether the reader is in dark mode, and the setter, safe to read while hydrating. */
export const useDark = (): [boolean, (dark: boolean) => void] => {
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useHydrated();
  return [
    hydrated && resolvedTheme === "dark",
    (dark) => setTheme(dark ? "dark" : "light"),
  ];
};
