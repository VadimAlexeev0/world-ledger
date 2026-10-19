import type { ClaimQuantity } from "@/lib/types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** "caused_by" → "caused by". */
export const humanize = (value: string): string => value.replaceAll("_", " ");

/** "armed_group" → "Armed group". */
export const sentence = (value: string): string => {
  const text = humanize(value);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

export const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

const countFormat = new Intl.NumberFormat("en-GB");

const boundWords: Record<ClaimQuantity["bound"], string> = {
  exact: "",
  about: "about ",
  at_least: "at least ",
  at_most: "up to ",
};

/** "at least 19", "about 1,800", "12–15". */
export const formatQuantity = (quantity: ClaimQuantity): string => {
  const value =
    quantity.upper === null
      ? countFormat.format(quantity.value)
      : `${countFormat.format(quantity.value)}–${countFormat.format(quantity.upper)}`;
  return `${boundWords[quantity.bound]}${value}`;
};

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

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", else the date. */
export const since = (value: Date | number | string): string => {
  const date = toDate(value);
  const elapsed = Date.now() - date.getTime();
  if (elapsed < MINUTE) {
    return "just now";
  }
  if (elapsed < HOUR) {
    return `${plural(Math.floor(elapsed / MINUTE), "minute")} ago`;
  }
  if (elapsed < DAY) {
    return `${plural(Math.floor(elapsed / HOUR), "hour")} ago`;
  }
  if (elapsed < WEEK) {
    return `${plural(Math.floor(elapsed / DAY), "day")} ago`;
  }
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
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

export const shortDate = (value: Date | number | string): string =>
  toDate(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const clock = (value: Date | number | string): string =>
  toDate(value).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });

export const dayKey = (value: Date | number | string): string =>
  toDate(value).toDateString();

/** "Today", "Yesterday", else "Saturday 17 October". */
export const dayHeading = (value: Date | number | string): string => {
  const date = toDate(value);
  const key = date.toDateString();
  if (key === new Date().toDateString()) {
    return "Today";
  }
  if (key === new Date(Date.now() - DAY).toDateString()) {
    return "Yesterday";
  }
  return date.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
};

export const monthKey = (value: Date | number | string): string => {
  const date = toDate(value);
  return `${date.getFullYear()}-${date.getMonth()}`;
};

export const monthHeading = (value: Date | number | string): string =>
  toDate(value).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });

// Hermes may lack Intl.DisplayNames; the ISO code is the fallback.
const regionNames =
  typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;

export const countryName = (code: string | null): string | null => {
  if (!code) {
    return null;
  }
  try {
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};

/** "Riyadh, Saudi Arabia", whichever parts are known, the country once. */
export const placeOf = (place: {
  placeName: string | null;
  country: string | null;
}): string | null => {
  const country = countryName(place.country);
  const parts =
    place.placeName?.toLowerCase() === country?.toLowerCase()
      ? [country]
      : [place.placeName, country];
  return parts.filter(Boolean).join(", ") || null;
};

export const joinMeta = (parts: (string | null | undefined)[]): string =>
  parts.filter(Boolean).join(" · ");

/** "A, B and C". */
export const listOf = (items: readonly string[]): string =>
  items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const languageNames =
  typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "language" })
    : null;

export const languageName = (code: string): string => {
  try {
    return languageNames?.of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
};
