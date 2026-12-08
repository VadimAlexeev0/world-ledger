import type { ArcStory, TimelineEntry } from "./views/blocks";

// What timelines and the arc show of their entries at a size.

const MIN_FOREGROUND = 3;

/**
 * The latest steps of a story, padded with background events when little has happened yet
 * (design.md §7.4). Oldest first.
 */
export const latestSteps = (
  entries: readonly TimelineEntry[],
  count: number
): TimelineEntry[] => {
  const fresh = entries.filter((e) => !e.background);
  const pool = fresh.length >= MIN_FOREGROUND ? fresh : entries;
  return pool.slice(-count);
};

export interface ArcBar {
  story: ArcStory;
  // Where the span starts and how wide it is, as fractions of the arc's width.
  start: number;
  width: number;
}

const MIN_BAR = 0.012;

/** Each story's span as a bar on one shared time axis, from the earliest start to `end`. */
export const arcBars = (
  stories: readonly ArcStory[],
  end: number
): { bars: ArcBar[]; from: number; to: number } => {
  const from = Math.min(...stories.map((s) => s.start));
  const to = Math.max(end, ...stories.map((s) => s.end));
  const span = Math.max(1, to - from);
  return {
    from,
    to,
    bars: stories.map((story) => {
      const start = (story.start - from) / span;
      const width = Math.max(MIN_BAR, (story.end - story.start) / span);
      return { story, start: Math.min(start, 1 - width), width };
    }),
  };
};
