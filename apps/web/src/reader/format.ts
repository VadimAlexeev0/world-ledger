import type { When } from "@world-ledger/reader/views";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayYear = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const month = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const year = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  timeZone: "UTC",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** A date as a news report writes it, no finer than what the record knows. */
export const formatWhen = (when: When, now: number): string => {
  const date = new Date(when.at);
  const sameYear = date.getUTCFullYear() === new Date(now).getUTCFullYear();
  switch (when.precision) {
    case "year": {
      return year.format(date);
    }
    case "month": {
      return month.format(date);
    }
    case "week": {
      return `Week of ${sameYear ? day.format(date) : dayYear.format(date)}`;
    }
    default: {
      return sameYear ? day.format(date) : dayYear.format(date);
    }
  }
};

export const formatDay = (at: number) => day.format(new Date(at));

export const formatClock = (at: number) => `${clock.format(new Date(at))} UTC`;

export const formatAgo = (at: number, now: number): string => {
  const ms = Math.max(0, now - at);
  if (ms < HOUR_MS) {
    return `${Math.max(1, Math.round(ms / MINUTE_MS))}m ago`;
  }
  if (ms < DAY_MS) {
    return `${Math.round(ms / HOUR_MS)}h ago`;
  }
  return `${Math.round(ms / DAY_MS)}d ago`;
};

const RELATION_NAMES: Record<string, string> = {
  allied_with: "allied with",
  member_of: "member of",
  leads: "leads",
  holds_office: "holds office in",
  backs: "backs",
  opposes: "opposes",
  at_war_with: "at war with",
  sanctions: "sanctions",
  negotiates_with: "negotiating with",
  owns: "owns",
  part_of: "part of",
  located_in: "in",
  successor_of: "successor of",
};

export const relationName = (type: string): string =>
  RELATION_NAMES[type] ?? type.replaceAll("_", " ");
