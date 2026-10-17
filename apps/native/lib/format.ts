const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** "caused_by" → "caused by". */
export const humanize = (value: string): string => value.replaceAll("_", " ");

const toDate = (value: Date | number | string): Date =>
  value instanceof Date ? value : new Date(value);

export const timeAgo = (value: Date | number | string): string => {
  const date = toDate(value);
  const elapsed = Date.now() - date.getTime();
  if (elapsed < MINUTE) {
    return "now";
  }
  if (elapsed < HOUR) {
    return `${Math.floor(elapsed / MINUTE)}m`;
  }
  if (elapsed < DAY) {
    return `${Math.floor(elapsed / HOUR)}h`;
  }
  if (elapsed < WEEK) {
    return `${Math.floor(elapsed / DAY)}d`;
  }
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

const precisionFormat: Record<string, Intl.DateTimeFormatOptions> = {
  minute: {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  },
  hour: { day: "numeric", month: "short", hour: "2-digit" },
  day: { day: "numeric", month: "short", year: "numeric" },
  week: { day: "numeric", month: "short", year: "numeric" },
  month: { month: "long", year: "numeric" },
  year: { year: "numeric" },
};

/** An event time rendered no finer than its recorded precision. */
export const eventTime = (
  value: Date | number | string,
  precision: string
): string => {
  const options = precisionFormat[precision] ?? precisionFormat.day;
  const text = toDate(value).toLocaleString("en-GB", options);
  return precision === "week" ? `week of ${text}` : text;
};

export const dateTime = (value: Date | number | string): string =>
  toDate(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

export const joinMeta = (parts: (string | null | undefined)[]): string =>
  parts.filter(Boolean).join(" · ");
