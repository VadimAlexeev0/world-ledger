// The console's tabs (design.md §13.2), one job each, kept in the address as `?tab=`.

export const CONSOLE_TABS = [
  "overview",
  "queue",
  "sources",
  "activity",
  "quality",
  "playground",
  "learning",
] as const;
export type ConsoleTab = (typeof CONSOLE_TABS)[number];

export const TAB_NAMES: Record<ConsoleTab, string> = {
  overview: "Overview",
  queue: "Read now",
  sources: "Sources",
  activity: "Activity",
  quality: "Quality",
  playground: "Playground",
  learning: "Learning",
};

export const isConsoleTab = (value: unknown): value is ConsoleTab =>
  CONSOLE_TABS.some((t) => t === value);
