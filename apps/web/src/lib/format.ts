import type { ClaimQuantity, TimePrecision } from "./api-types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const monthFmt = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const yearFmt = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  timeZone: "UTC",
});
const minuteFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});
const hourFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  timeZoneName: "short",
});
const clockFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const stampFmt = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const dayKeyFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayHeadingFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const relativeFmt = new Intl.RelativeTimeFormat("en-GB", {
  numeric: "auto",
  style: "short",
});
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const usdFmt = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const preciseUsdFmt = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
const countFmt = new Intl.NumberFormat("en-GB");
const compactFmt = new Intl.NumberFormat("en-GB", { notation: "compact" });
const percentFmt = new Intl.NumberFormat("en-GB", {
  style: "percent",
  maximumFractionDigits: 1,
});

/** Formats an event time at the precision the ledger knows it to. */
export const formatEventTime = (
  date: Date,
  precision: TimePrecision
): string => {
  switch (precision) {
    case "minute": {
      return minuteFmt.format(date);
    }
    case "hour": {
      return hourFmt.format(date);
    }
    case "day": {
      return dateFmt.format(date);
    }
    case "week": {
      return `Week of ${dateFmt.format(date)}`;
    }
    case "month": {
      return monthFmt.format(date);
    }
    default: {
      return yearFmt.format(date);
    }
  }
};

export const formatDate = (date: Date): string => dateFmt.format(date);
export const formatClock = (date: Date): string => clockFmt.format(date);
export const formatStamp = (date: Date): string => stampFmt.format(date);
export const formatDayHeading = (date: Date): string =>
  dayHeadingFmt.format(date);
export const dayKey = (date: Date): string => date.toDateString();

/** "19 Oct" for a UTC day as the database names it, "2026-10-19"; for chart axes. */
export const formatDayKey = (day: string | number): string =>
  dayKeyFmt.format(new Date(`${String(day)}T00:00:00Z`));
/** An hour's start, in milliseconds, as a clock time ("14:00") and as a stamp ("19 Oct, 14:00"). */
export const formatHourTick = (hour: string | number): string =>
  clockFmt.format(Number(hour));
export const formatHourStamp = (hour: string | number): string =>
  stampFmt.format(Number(hour));

export const formatRelative = (date: Date, now = Date.now()): string => {
  const diff = date.getTime() - now;
  const abs = Math.abs(diff);
  if (abs < HOUR) {
    return relativeFmt.format(Math.round(diff / MINUTE), "minute");
  }
  if (abs < DAY) {
    return relativeFmt.format(Math.round(diff / HOUR), "hour");
  }
  if (abs < WEEK) {
    return relativeFmt.format(Math.round(diff / DAY), "day");
  }
  return dateFmt.format(date);
};

export const countryName = (code: string | null | undefined): string | null => {
  if (!code) {
    return null;
  }
  try {
    return regionNames.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};

export const languageName = (
  code: string | null | undefined
): string | null => {
  if (!code) {
    return null;
  }
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
};

export const formatUsd = (value: number | null | undefined): string =>
  usdFmt.format(value ?? 0);
export const formatUsdPrecise = (value: number | null | undefined): string =>
  preciseUsdFmt.format(value ?? 0);
const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;
const KILO = 1000;

export const formatBytes = (value: number): string => {
  let size = value;
  let unit = 0;
  while (size >= KILO && unit < BYTE_UNITS.length - 1) {
    size /= KILO;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${BYTE_UNITS[unit]}`;
};

export const formatCount = (value: number | null | undefined): string =>
  countFmt.format(value ?? 0);

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;

/** "850 ms", "12.4 s", "3.2 min". */
export const formatDuration = (ms: number): string => {
  if (ms < SECOND_MS) {
    return `${Math.round(ms)} ms`;
  }
  if (ms < MINUTE_MS) {
    return `${(ms / SECOND_MS).toFixed(1)} s`;
  }
  return `${(ms / MINUTE_MS).toFixed(1)} min`;
};

/** "1 origin", "13 origins". */
export const plural = (value: number, noun: string): string =>
  `${formatCount(value)} ${value === 1 ? noun : `${noun}s`}`;

const boundWords: Record<ClaimQuantity["bound"], string> = {
  exact: "",
  about: "about ",
  at_least: "at least ",
  at_most: "up to ",
};

/** "at least 19", "about 1,800", "12–15". */
export const formatQuantity = (q: ClaimQuantity): string => {
  const value =
    q.upper === null
      ? countFmt.format(q.value)
      : `${countFmt.format(q.value)}–${countFmt.format(q.upper)}`;
  return `${boundWords[q.bound]}${value}`;
};

export const formatCompact = (value: number | null | undefined): string =>
  compactFmt.format(value ?? 0);
export const formatPercent = (value: number | null | undefined): string =>
  value === null || value === undefined ? "–" : percentFmt.format(value);

const UNDERSCORE = /_/gu;

/** Turns an enum value such as `retaliation_for` into `retaliation for`. */
export const humanize = (value: string): string =>
  value.replace(UNDERSCORE, " ");

const RATIO_KEY =
  /(?:recall|precision|validity|agreement|accuracy|rate|consolidation|preserved|gap)$/iu;

export const isRatioMetric = (key: string): boolean => RATIO_KEY.test(key);

/** Formats an eval metric: ratios as percentages, counts as integers. */
export const formatMetric = (key: string, value: unknown): string => {
  if (typeof value === "number") {
    return isRatioMetric(key) ? formatPercent(value) : formatCount(value);
  }
  if (value === null || value === undefined) {
    return "–";
  }
  return typeof value === "string" ? value : JSON.stringify(value);
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Narrows a form value to one of the allowed options. */
export const oneOf = <T extends string>(
  options: readonly T[],
  value: string
): T | undefined => options.find((option) => option === value);
