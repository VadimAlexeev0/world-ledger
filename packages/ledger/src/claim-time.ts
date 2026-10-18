import type { timePrecisions } from "@world-ledger/db/schema/ledger";

type TimePrecision = (typeof timePrecisions)[number];

export interface ClaimTime {
  timeStart: Date | null;
  timePrecision: TimePrecision | null;
}

const DAY_MS = 86_400_000;

// How long a time of each precision can stand for, from its start.
const spanDays: Record<TimePrecision, number> = {
  minute: 1,
  hour: 1,
  day: 1,
  week: 7,
  month: 31,
  year: 366,
};

// Adjacent days are one night to a reader ("late on Saturday", "early on Sunday") and differ
// across time zones, so only a gap of a full day between the two periods sets claims apart.
const GAP_DAYS = 1;

export const claimTimeOf = (
  value: string | null | undefined,
  precision: TimePrecision | null | undefined
): ClaimTime => {
  const at = value ? new Date(value) : null;
  return at && precision && !Number.isNaN(at.getTime())
    ? { timeStart: at, timePrecision: precision }
    : { timeStart: null, timePrecision: null };
};

/**
 * Whether two claims are about different times: their periods are separated by at least a full
 * day. Such claims are never the same proposition and never rival accounts, however alike the
 * wording ("four drones intercepted on Friday" and "three drones on Sunday"). Undated claims are
 * never apart.
 */
export const timesApart = (a: ClaimTime, b: ClaimTime): boolean => {
  if (!(a.timeStart && a.timePrecision && b.timeStart && b.timePrecision)) {
    return false;
  }
  const aStart = a.timeStart.getTime();
  const bStart = b.timeStart.getTime();
  const aEnd = aStart + spanDays[a.timePrecision] * DAY_MS;
  const bEnd = bStart + spanDays[b.timePrecision] * DAY_MS;
  const gap = Math.max(aStart - bEnd, bStart - aEnd);
  return gap >= GAP_DAYS * DAY_MS;
};

/** "2026-10-17", "2026-10", "2026", "week of 2026-10-12", or a datetime to the minute. */
export const formatClaimTime = ({
  timeStart,
  timePrecision,
}: ClaimTime): string => {
  if (!(timeStart && timePrecision)) {
    return "undated";
  }
  const iso = timeStart.toISOString();
  switch (timePrecision) {
    case "minute":
    case "hour": {
      return `${iso.slice(0, 16)}Z`;
    }
    case "day": {
      return iso.slice(0, 10);
    }
    case "week": {
      return `week of ${iso.slice(0, 10)}`;
    }
    case "month": {
      return iso.slice(0, 7);
    }
    default: {
      return iso.slice(0, 4);
    }
  }
};
