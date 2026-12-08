import type { StoryLinkType } from "@world-ledger/domain/vocabulary";

import type { ClaimQuantity } from "./records";
import type {
  ClaimView,
  RelationView,
  SourceChip,
  StandingStrip,
  When,
} from "./views/base";
import type { LedgerStatus } from "./views/status";
import type { DayWork } from "./views/story";

// How figures, dates, relations and coverage read on screen, shared by web and native. Dates are
// written as a news report would, in UTC, never finer than the record knows (writing.md §2).
//
// Nothing here goes through Intl: a page drawn on the server must read the same in the browser,
// and their ICU data differ (21 Oct 2026: the server wrote "$5.3bn", Chrome "$5.3B", and React
// threw the server's page away).

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const COMPACT_FROM = 10_000;
// Largest first. A value that rounds up to a whole unit takes it: 999,960 is "1m", not "1,000k".
const UNITS: readonly [number, string][] = [
  [1e12, "tn"],
  [1e9, "bn"],
  [1e6, "m"],
  [1e3, "k"],
];
const ROUNDS_UP = 0.99995;
const THOUSANDS = /\B(?=(?:\d{3})+(?!\d))/gu;

/** A number with grouped thousands and at most one decimal: "1,234.5", "12". */
export const plainNumber = (value: number): string => {
  const [whole = "0", fraction = "0"] = Math.abs(value).toFixed(1).split(".");
  const sign = value < 0 && Math.abs(value) >= 0.05 ? "-" : "";
  return `${sign}${whole.replaceAll(THOUSANDS, ",")}${fraction === "0" ? "" : `.${fraction}`}`;
};

/** "9,500", "12.3k", "2.4m", "5.3bn". */
export const compactNumber = (value: number): string => {
  const size = Math.abs(value);
  if (size < COMPACT_FROM) {
    return plainNumber(value);
  }
  const unit = UNITS.find(([at]) => size >= at * ROUNDS_UP);
  return unit
    ? `${plainNumber(value / unit[0])}${unit[1]}`
    : plainNumber(value);
};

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
  // The fourth dry run gave Tera's 300 billion lira as a bare "300bn+".
  [/^(?:Turkish )?liras?\b/iu, "₺"],
  [/^(?:Nigerian )?nairas?\b/iu, "₦"],
  [/^(?:Israeli )?(?:new )?shekels?\b/iu, "₪"],
  [/^(?:South Korean )?won\b/iu, "₩"],
  [/^(?:Ukrainian )?hryvnias?\b/iu, "₴"],
  [/^(?:Brazilian )?reais\b/iu, "R$"],
  [/^Canadian dollars?\b/iu, "C$"],
  [/^Australian dollars?\b/iu, "A$"],
  [/^Hong Kong dollars?\b/iu, "HK$"],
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
// A quotation inside a sentence that reports it: the words between double marks.
const QUOTATION = /[“"](?<words>[^“”"]+)[”"]/gu;
// Shorter quoted runs are a party's term inside reporting ("a 'witch hunt'"), not its speech.
const MIN_QUOTED_WORDS = 4;

/**
 * The speaker's own words in a sentence that reports them, joined where there are several; the
 * sentence itself where it quotes none (writing.md §3, quotes).
 */
export const spokenWords = (text: string): string => {
  const runs = [...text.matchAll(QUOTATION)]
    .map((m) => (m.groups?.words ?? "").trim())
    .filter((run) => run.split(/\s+/u).length >= MIN_QUOTED_WORDS);
  return runs.length > 0 ? runs.join(" … ") : text;
};

/** A source's words in our quotation marks: its own outer marks dropped, a cut-in start shown. */
export const quoted = (text: string): string => {
  const words = text.trim().replaceAll(QUOTE_EDGES, "");
  return `“${LOWER_START.test(words) ? "…" : ""}${words}”`;
};

/**
 * A quote tile's words: only what the speaker said (writing.md §3, quotes). The evidence beneath a
 * claim keeps the whole cited sentence, since there the reporting around the words is the evidence.
 */
export const quotation = (text: string): string =>
  quoted(spokenWords(text.trim()));

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
// British news style: "Sept", and the rest cut to three letters.
const SHORT_MONTHS = MONTHS.map((m) =>
  m === "September" ? "Sept" : m.slice(0, 3)
);
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const shortMonth = (date: Date) => SHORT_MONTHS[date.getUTCMonth()] ?? "";
const yearOf = (date: Date) => {
  const y = date.getUTCFullYear();
  return y > 0 ? String(y) : `${1 - y} BC`;
};

const year = { format: yearOf };
const day = {
  format: (date: Date) => `${date.getUTCDate()} ${shortMonth(date)}`,
};
const dayYear = {
  format: (date: Date) =>
    `${date.getUTCDate()} ${shortMonth(date)} ${yearOf(date)}`,
};
const month = {
  format: (date: Date) => `${shortMonth(date)} ${yearOf(date)}`,
};
const clock = {
  format: (date: Date) =>
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`,
};
const dayOnly = { format: (date: Date) => String(date.getUTCDate()) };
const monthOnly = { format: shortMonth };
const fullDate = {
  format: (date: Date) =>
    `${WEEKDAYS[date.getUTCDay()] ?? ""} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()] ?? ""}`,
};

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

/**
 * What a reader is told while the ledger is paused, or null while it is live or holds nothing: the
 * day its newest story last moved, or the time if that was today.
 */
export const pausedNote = (
  { live, asOf }: LedgerStatus,
  now: number
): string | null => {
  if (live || asOf === null) {
    return null;
  }
  const today = Math.floor(asOf / DAY_MS) === Math.floor(now / DAY_MS);
  const when = today
    ? formatClock(asOf)
    : formatWhen({ at: asOf, precision: "day" }, now);
  return `The ledger is paused. Showing the record as of ${when}.`;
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

/**
 * A date as reports give it ("2015", "2026-10", "2026-10-17") as the first or last moment it
 * covers, in epoch milliseconds; null when there is no date or it can't be read.
 */
export const dateBound = (
  value: string | null,
  bound: "start" | "end"
): number | null => {
  const groups = value ? PARTIAL_DATE.exec(value.trim())?.groups : undefined;
  if (!groups?.year) {
    return null;
  }
  const y = Number(groups.year);
  const m = groups.month ? Number(groups.month) - 1 : null;
  const d = groups.day ? Number(groups.day) : null;
  if (bound === "start") {
    return Date.UTC(y, m ?? 0, d ?? 1);
  }
  if (d !== null && m !== null) {
    return Date.UTC(y, m, d + 1) - 1;
  }
  if (m !== null) {
    return Date.UTC(y, m + 1, 1) - 1;
  }
  return Date.UTC(y + 1, 0, 1) - 1;
};

type TieDates = Pick<
  RelationView,
  "validFrom" | "validTo" | "lastStated" | "past"
>;

/**
 * A tie's span as its rows give it (design.md §7.3): "since 2015", "2015 to 2019", "until 2019",
 * and for a past tie with no end, "last stated 2008". Null when nothing dates it.
 */
export const relationSpan = (r: TieDates): string | null => {
  const from = r.validFrom ? formatPartialDate(r.validFrom) : null;
  const to = r.validTo ? formatPartialDate(r.validTo) : null;
  if (from && to) {
    return `${from} to ${to}`;
  }
  if (to) {
    return `until ${to}`;
  }
  if (r.past && r.lastStated) {
    return `last stated ${formatPartialDate(r.lastStated)}`;
  }
  return from ? `since ${from}` : null;
};

/** Where a tie no claim states comes from, said in place of a standing; null for a claimed tie. */
export const relationOrigin = (
  r: Pick<RelationView, "basis">
): string | null => {
  if (r.basis === "wikidata") {
    return "From Wikidata";
  }
  return r.basis === "sources" ? "From our source list" : null;
};

/** The Wikidata page a fact ID (`Q…/P…`) points at, on its property. */
export const factUrl = (factId: string): string => {
  const [qid, property] = factId.split("/");
  return `https://www.wikidata.org/wiki/${qid}${property ? `#${property}` : ""}`;
};

/**
 * What a past tie's line adds to its name, so nothing old reads as current (design.md §7.3):
 * "until Sept 2009", "last stated 2008"; null for a current tie.
 */
export const pastNote = (
  r: Pick<RelationView, "validTo" | "lastStated" | "past">
): string | null => {
  if (!r.past) {
    return null;
  }
  if (r.validTo) {
    return `until ${formatPartialDate(r.validTo)}`;
  }
  return r.lastStated
    ? `last stated ${formatPartialDate(r.lastStated)}`
    : "past";
};

// Short words carry no meaning of their own for telling two headlines apart.
const MEANINGFUL = 3;
// Share of the shorter headline's words the longer must hold to say the same thing.
const SAME_SHARE = 0.75;

const wordsOf = (text: string): Set<string> =>
  new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= MEANINGFUL)
  );

/**
 * Whether two headlines say the same thing: a story's first moment often repeats the title it was
 * named from ("…for eight new French nuclear reactors" and "…for eight new nuclear reactors").
 */
export const sameHeadline = (a: string, b: string): boolean => {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const shorter = x.size <= y.size ? x : y;
  const longer = shorter === x ? y : x;
  if (shorter.size === 0) {
    return false;
  }
  const shared = [...shorter].filter((w) => longer.has(w)).length;
  return shared / shorter.size >= SAME_SHARE;
};

const counted = new Intl.NumberFormat("en-GB");

const many = (n: number, one: string, more: string): string =>
  `${counted.format(n)} ${n === 1 ? one : more}`;

/**
 * The ledger's own work in the last day, as a sentence under home's date (design.md §5.2): what
 * sets it apart from a feed is how widely it reads and what it found in dispute. Null on a quiet day.
 */
export const dayWorkLine = (work: DayWork | null): string | null => {
  if (!work || work.articles === 0) {
    return null;
  }
  const read = `In the last day the ledger read ${many(work.articles, "article", "articles")} from ${many(work.outlets, "outlet", "outlets")} in ${many(work.regions, "region", "regions")}`;
  if (work.claims === 0) {
    return `${read}.`;
  }
  const filed = `${read} and filed ${many(work.claims, "claim", "claims")}`;
  return work.disputed > 0
    ? `${filed}, ${counted.format(work.disputed)} of them disputed.`
    : `${filed}.`;
};
