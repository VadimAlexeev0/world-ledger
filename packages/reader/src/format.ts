import type { StoryLinkType } from "@world-ledger/ledger/vocabulary";

import type { ClaimQuantity } from "./records";
import type { ClaimView, SourceChip, StandingStrip, When } from "./views/base";

// How figures, dates, relations and coverage read on screen, shared by web and native. Dates are
// written as a news report would, in UTC, never finer than the record knows (WRITING.md §2).

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const COMPACT_FROM = 10_000;

const compactNumber = (value: number) =>
  new Intl.NumberFormat("en-GB", {
    notation: value >= COMPACT_FROM ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);

/** A figure with its bound as a sign: "~12", "40+", "≤3", "12–15". */
export const formatQuantity = (q: ClaimQuantity | null): string => {
  if (!q) {
    return "";
  }
  const value = compactNumber(q.value);
  const range = q.upper === null ? value : `${value}–${compactNumber(q.upper)}`;
  switch (q.bound) {
    case "at_least": {
      return `${range}+`;
    }
    case "about": {
      return `~${range}`;
    }
    case "at_most": {
      return `≤${range}`;
    }
    default: {
      return range;
    }
  }
};

// The reader names a figure's unit in the words of its measure ("percent annual inflation rate",
// "British pounds borrowed"), so the headline number takes its sign from them. In the second dry
// run, inflation of 3.5% and borrowing of £24.5 billion showed as a bare "3.5" and "24.5B".
const CURRENCIES: [RegExp, string][] = [
  [/^(?:US )?dollars?\b/iu, "$"],
  [/^euros?\b/iu, "€"],
  [/^(?:British )?(?:pounds?(?: sterling)?|sterling)\b/iu, "£"],
  [/^(?:Japanese )?yen\b/iu, "¥"],
  [/^(?:Chinese )?(?:yuan|renminbi)\b/iu, "CN¥"],
  [/^(?:Indian )?rupees?\b/iu, "₹"],
  [/^(?:Russian )?(?:roubles?|rubles?)\b/iu, "₽"],
];
const PERCENT = /^(?:percent|per cent|%)(?!age)/iu;
const BOUND_SIGN = /^(?<sign>[~≤]?)/u;

const currencyOf = (measure: string): string =>
  CURRENCIES.find(([pattern]) => pattern.test(measure.trim()))?.[1] ?? "";

/** A claim's figure as a headline number: currency first, percent after, bound as a sign. */
export const figureText = (claim: Pick<ClaimView, "quantity">): string => {
  const q = claim.quantity;
  if (!q) {
    return "—";
  }
  const text = formatQuantity(q);
  const currency = currencyOf(q.measure);
  // The bound sign leads the currency: ~$11B, not $~11B.
  const sign = BOUND_SIGN.exec(text)?.groups?.sign ?? "";
  const body = `${sign}${currency}${text.slice(sign.length)}`;
  if (!PERCENT.test(q.measure.trim())) {
    return body;
  }
  // The percent sits on the number, before an at-least sign: 40%+, 3–4%.
  return body.endsWith("+") ? `${body.slice(0, -1)}%+` : `${body}%`;
};

const QUOTE_EDGES = /^["“”]+|["“”]+$/gu;
const LOWER_START = /^\p{Ll}/u;

/** A source's words in our quotation marks: its own outer marks dropped, a cut-in start shown. */
export const quoted = (text: string): string => {
  const words = text.trim().replaceAll(QUOTE_EDGES, "");
  return `“${LOWER_START.test(words) ? "…" : ""}${words}”`;
};

const utc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });

const day = utc({ day: "numeric", month: "short" });
const dayYear = utc({ day: "numeric", month: "short", year: "numeric" });
const month = utc({ month: "short", year: "numeric" });
const year = utc({ year: "numeric" });
const clock = utc({ hour: "2-digit", minute: "2-digit" });
const dayOnly = utc({ day: "numeric" });
const monthOnly = utc({ month: "short" });
const fullDate = utc({ weekday: "long", day: "numeric", month: "long" });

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

export const formatDay = (at: number): string => day.format(new Date(at));

/** A date as reports give it: "2015", "2026-10" or "2026-10-17". */
export const PARTIAL_DATE =
  /^(?<year>-?\d{1,4})(?:-(?<month>\d{2})(?:-(?<day>\d{2}))?)?$/u;

/**
 * A relation's date at the precision it was reported, always with its year, since relations
 * outlast the news: "2015", "Oct 2026", "17 Oct 2026". Anything unreadable is shown as given.
 */
export const formatPartialDate = (value: string): string => {
  const groups = PARTIAL_DATE.exec(value.trim())?.groups;
  if (!groups?.year) {
    return value;
  }
  const date = new Date(0);
  date.setUTCFullYear(
    Number(groups.year),
    groups.month ? Number(groups.month) - 1 : 0,
    groups.day ? Number(groups.day) : 1
  );
  if (groups.day) {
    return dayYear.format(date);
  }
  return groups.month ? month.format(date) : year.format(date);
};

export const formatToday = (at: number): string =>
  fullDate.format(new Date(at));

export const formatClock = (at: number): string =>
  `${clock.format(new Date(at))} UTC`;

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

/** A date as a calendar leaf: the big part and the small part. */
export const dateLeaf = (
  at: string,
  precision: "day" | "week" | "month"
): [string, string] => {
  const date = new Date(at);
  if (precision === "month") {
    return [monthOnly.format(date), year.format(date)];
  }
  return [
    dayOnly.format(date),
    precision === "week"
      ? `${monthOnly.format(date)} · week`
      : monthOnly.format(date),
  ];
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

/** A relation type as the words between its two parties. */
export const relationName = (type: string): string =>
  RELATION_NAMES[type] ?? type.replaceAll("_", " ");

// How a connected story relates to this one, read from this story's side.
const LINK_PHRASES: Record<StoryLinkType, [string, string]> = {
  follows: ["Follows", "Followed by"],
  caused_by: ["Caused by", "Led to"],
  response_to: ["In response to", "Drew a response in"],
  part_of: ["Part of", "Includes"],
  related: ["Related", "Related"],
};

export const storyLinkPhrase = (
  type: StoryLinkType,
  outgoing: boolean
): string => LINK_PHRASES[type][outgoing ? 0 : 1];

export const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

export const sourceNames = (
  sources: readonly SourceChip[],
  max = 2
): string => {
  const shown = sources.slice(0, max).map((s) => s.name);
  const more = sources.length - shown.length;
  return more > 0
    ? `${shown.join(", ")} and ${more} more`
    : shown.join(" and ");
};

/** Who asserts a claim, without naming as a party an outlet that only reported it. */
export const claimParties = (claim: ClaimView, max = 2): string[] => {
  const outletNames = new Set(claim.sources.map((s) => s.name));
  return claim.asserters
    .map((p) => p.label)
    .filter((label) => !outletNames.has(label))
    .slice(0, max);
};

/** Who asserts a claim and who reports it, without naming an outlet twice. */
export const claimByline = (claim: ClaimView): string => {
  const parties = claimParties(claim);
  const outlets = sourceNames(claim.sources, 2);
  return parties.length > 0 ? `${parties.join(", ")} · ${outlets}` : outlets;
};

/** "10 outlets in 6 regions": the breadth of reporting in words. */
export const coverageLine = (strip: StandingStrip): string =>
  `${plural(strip.sources, "outlet", "outlets")} in ${plural(strip.blocs.length, "region", "regions")}`;

export const disputedLine = (strip: StandingStrip): string | null =>
  strip.counts.disputed > 0
    ? `${plural(strip.counts.disputed, "point", "points")} disputed`
    : null;

/** An entity type as a reader reads it: "armed group", not "armed_group". */
export const typeName = (type: string): string => type.replaceAll("_", " ");
