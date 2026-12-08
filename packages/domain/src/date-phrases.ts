// Dates a sentence gives in words, resolved against the publication date, so code can point out a
// record dated differently. Only phrases that resolve to one day or one month are read; anything
// vaguer is left to the reader.

export interface DatePhrase {
  phrase: string;
  // UTC midnight of the day, or of the month's first day.
  start: number;
  precision: "day" | "month";
  // A weekday named without tense: the same weekday ahead, in case the sentence looks forward.
  ahead?: number;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const COUNTS: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
// Past a month after publication, a bare "on 10 September" is last year's.
const FUTURE_MONTHS = 1;

const WEEKDAY =
  /\b(?:on |last |this |next )?(?<weekday>sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:['’]s)?\b/giu;
const MONTH_DAY =
  /\b(?:(?<dayFirst>\d{1,2})(?:st|nd|rd|th)? (?<monthAfter>january|february|march|april|may|june|july|august|september|october|november|december)|(?<monthFirst>january|february|march|april|may|june|july|august|september|october|november|december) (?<dayAfter>\d{1,2})(?:st|nd|rd|th)?)\b(?:,? (?<year>\d{4}))?/giu;
const MONTH_ONLY =
  /\b(?:in|since|by|during|early|late|mid-?|until) (?:early |late |mid-?)?(?<month>january|february|march|april|may|june|july|august|september|october|november|december)(?: (?<year>\d{4}))?\b(?! \d)/giu;
const RELATIVE =
  /\b(?<count>a|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) (?<unit>day|days|week|weeks) (?<direction>later|earlier|before|after)\b|\bthe (?:next|following|previous) day\b|\bthe day (?:before|after)\b/giu;
const YESTERDAY = /\b(?<word>yesterday|today|tomorrow)\b/giu;

const utcDay = (date: Date) =>
  Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

const monthIndex = (name: string) => MONTHS.indexOf(name.toLowerCase());

/** The year a month and day without one most likely fall in. */
const yearFor = (published: Date, month: number): number => {
  const year = published.getUTCFullYear();
  return month > published.getUTCMonth() + FUTURE_MONTHS ? year - 1 : year;
};

const weekdays = (text: string, published: Date): DatePhrase[] =>
  [...text.matchAll(WEEKDAY)].map((m) => {
    const target = WEEKDAYS.indexOf((m.groups?.weekday ?? "").toLowerCase());
    const today = utcDay(published);
    const back = (published.getUTCDay() - target + 7) % 7;
    const forward = (target - published.getUTCDay() + 7) % 7;
    const word = m[0].toLowerCase();
    if (word.startsWith("next ")) {
      return {
        phrase: m[0],
        start: today + (forward || 7) * DAY_MS,
        precision: "day",
      };
    }
    return {
      phrase: m[0],
      start: today - back * DAY_MS,
      precision: "day",
      ...(word.startsWith("last ") || back === 0
        ? {}
        : { ahead: today + forward * DAY_MS }),
    };
  });

const monthDays = (text: string, published: Date): DatePhrase[] =>
  [...text.matchAll(MONTH_DAY)].map((m) => {
    const g = m.groups ?? {};
    const month = monthIndex(g.monthAfter ?? g.monthFirst ?? "");
    const day = Number(g.dayFirst ?? g.dayAfter);
    const year = g.year ? Number(g.year) : yearFor(published, month);
    return {
      phrase: m[0],
      start: Date.UTC(year, month, day),
      precision: "day",
    };
  });

const months = (text: string, published: Date): DatePhrase[] =>
  [...text.matchAll(MONTH_ONLY)].map((m) => {
    const month = monthIndex(m.groups?.month ?? "");
    const year = m.groups?.year
      ? Number(m.groups.year)
      : yearFor(published, month);
    return {
      phrase: m[0],
      start: Date.UTC(year, month, 1),
      precision: "month",
    };
  });

const nearDays = (text: string, published: Date): DatePhrase[] =>
  [...text.matchAll(YESTERDAY)].map((m) => {
    const shift = { yesterday: -1, today: 0, tomorrow: 1 }[
      (m.groups?.word ?? "").toLowerCase() as "yesterday" | "today" | "tomorrow"
    ];
    return {
      phrase: m[0],
      start: utcDay(published) + shift * DAY_MS,
      precision: "day",
    };
  });

/** Dates the sentence names outright. */
export const absoluteDates = (text: string, published: Date): DatePhrase[] =>
  [
    ...monthDays(text, published),
    ...weekdays(text, published),
    ...months(text, published),
    ...nearDays(text, published),
  ].filter((p) => Number.isFinite(p.start));

/** "Five days later", "the next day": a shift from the date the text gave just before. */
export const relativeDates = (text: string, anchor: number): DatePhrase[] =>
  [...text.matchAll(RELATIVE)].map((m) => {
    const word = m[0].toLowerCase();
    let days = 0;
    const { count, unit, direction } = m.groups ?? {};
    if (count) {
      const n = COUNTS[count.toLowerCase()] ?? Number(count);
      const size = (unit ?? "").startsWith("week") ? 7 : 1;
      days =
        n * size * (direction === "later" || direction === "after" ? 1 : -1);
    } else {
      days = /next|following|after/u.test(word) ? 1 : -1;
    }
    return {
      phrase: m[0],
      start: anchor + days * DAY_MS,
      precision: "day" as const,
    };
  });

/** Words that put what a sentence reports before the news, without dating it. */
export const EARLIER =
  /\b(?:previously|earlier this (?:year|month)|at the time|in the past|last (?:year|month)|years? ago|months? ago)\b/iu;
