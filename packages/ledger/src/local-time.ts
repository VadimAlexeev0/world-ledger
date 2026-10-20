// Everything is stored and computed in UTC (owner, 20 Oct 2026). The one exception is reading a
// document's own words: "today" and "on Tuesday" mean the publisher's calendar, so a document is
// dated by its source country's local time (the capital's zone where a country has several).

const ZONES: Record<string, string> = {
  AE: "Asia/Dubai",
  AU: "Australia/Sydney",
  BE: "Europe/Brussels",
  BR: "America/Sao_Paulo",
  CA: "America/Toronto",
  CG: "Africa/Brazzaville",
  CH: "Europe/Zurich",
  CN: "Asia/Shanghai",
  CO: "America/Bogota",
  DE: "Europe/Berlin",
  EG: "Africa/Cairo",
  ES: "Europe/Madrid",
  FR: "Europe/Paris",
  GB: "Europe/London",
  HK: "Asia/Hong_Kong",
  ID: "Asia/Jakarta",
  IL: "Asia/Jerusalem",
  IN: "Asia/Kolkata",
  IQ: "Asia/Baghdad",
  IR: "Asia/Tehran",
  IT: "Europe/Rome",
  JO: "Asia/Amman",
  JP: "Asia/Tokyo",
  KE: "Africa/Nairobi",
  KP: "Asia/Pyongyang",
  KR: "Asia/Seoul",
  LB: "Asia/Beirut",
  LV: "Europe/Riga",
  LY: "Africa/Tripoli",
  MX: "America/Mexico_City",
  NG: "Africa/Lagos",
  NL: "Europe/Amsterdam",
  PH: "Asia/Manila",
  PK: "Asia/Karachi",
  PL: "Europe/Warsaw",
  PS: "Asia/Gaza",
  QA: "Asia/Qatar",
  RU: "Europe/Moscow",
  SA: "Asia/Riyadh",
  SD: "Africa/Khartoum",
  SG: "Asia/Singapore",
  SY: "Asia/Damascus",
  TH: "Asia/Bangkok",
  TR: "Europe/Istanbul",
  TW: "Asia/Taipei",
  UA: "Europe/Kyiv",
  US: "America/New_York",
  VE: "America/Caracas",
  VN: "Asia/Ho_Chi_Minh",
  YE: "Asia/Aden",
  ZA: "Africa/Johannesburg",
};

export const zoneOf = (country: string | null | undefined): string =>
  (country && ZONES[country.toUpperCase()]) || "UTC";

export interface LocalTime {
  // YYYY-MM-DD on the publisher's calendar.
  date: string;
  weekday: string;
  // HH:MM on the publisher's clock.
  time: string;
  zone: string;
}

export const localTime = (at: Date, zone: string): LocalTime => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday ?? "",
    time: `${parts.hour}:${parts.minute}`,
    zone,
  };
};

/** The publisher's calendar day, as UTC midnight: what "today" in the document means. */
export const publicationDay = (at: Date, zone: string): Date =>
  new Date(`${localTime(at, zone).date}T00:00:00Z`);
