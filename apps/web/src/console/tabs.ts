// The console's tabs (design.md §13.2), one job each, kept in the address as `?tab=`.

export const CONSOLE_TABS = [
  "overview",
  "queue",
  "sources",
  "models",
  "activity",
  "quality",
  "playground",
  "learning",
  "ledger",
] as const;
export type ConsoleTab = (typeof CONSOLE_TABS)[number];

export const TAB_NAMES: Record<ConsoleTab, string> = {
  overview: "Overview",
  queue: "Read now",
  sources: "Sources",
  models: "Models",
  activity: "Activity",
  quality: "Quality",
  playground: "Playground",
  learning: "Learning",
  ledger: "Ledger",
};

export const isConsoleTab = (value: unknown): value is ConsoleTab =>
  CONSOLE_TABS.some((t) => t === value);
