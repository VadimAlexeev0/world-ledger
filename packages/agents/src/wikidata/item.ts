import { factId } from "@world-ledger/domain/wikidata";
import type {
  WikidataFact,
  WikidataFactValue,
  WikidataImage,
  WikidataItem,
} from "@world-ledger/domain/wikidata";

// An item from Wikidata's wbgetentities, read into what the ledger keeps (ledger/wikidata.ts): the
// properties a profile may cite, with item values named in English. Pure: the client fetches, this
// reads.

// The properties worth a reader's while, with their English labels, so no request is spent on
// property labels. Long lists (diplomatic relations, subdivisions) are left out.
export const FACT_PROPERTIES: Record<string, string> = {
  P31: "instance of",
  P17: "country",
  P27: "country of citizenship",
  P39: "position held",
  P102: "member of political party",
  P463: "member of",
  P108: "employer",
  P241: "military branch",
  P410: "military rank",
  P569: "date of birth",
  P570: "date of death",
  P571: "inception",
  P576: "dissolved, abolished or demolished",
  P35: "head of state",
  P6: "head of government",
  P36: "capital",
  P159: "headquarters location",
  P488: "chairperson",
  P112: "founded by",
  P749: "parent organization",
  P131: "located in the administrative territorial entity",
  P1142: "political ideology",
  P1082: "population",
};

const IMAGE_PROPERTIES: Record<string, WikidataImage["kind"]> = {
  P41: "flag",
  P154: "logo",
  P94: "emblem",
  P18: "image",
};

const ISO_ALPHA2 = "P297";
const COORDINATES = "P625";
const START = "P580";
const END = "P582";
const POINT_IN_TIME = "P585";
const COUNTRY_PROPERTIES = ["P17", "P27"];
// Values kept per property: the current ones first, then the most recent.
const MAX_VALUES = 6;
const MAX_ALIASES = 12;

interface DataValue {
  type?: string;
  value?: unknown;
}

interface Snak {
  snaktype?: string;
  datavalue?: DataValue;
}

export interface Statement {
  mainsnak?: Snak;
  qualifiers?: Record<string, Snak[]>;
  rank?: "preferred" | "normal" | "deprecated";
}

export interface EntityJson {
  id?: string;
  missing?: string;
  labels?: Record<string, { value: string }>;
  descriptions?: Record<string, { value: string }>;
  aliases?: Record<string, { value: string }[]>;
  claims?: Record<string, Statement[]>;
}

// Wikidata's time precisions: 9 is a year, 10 a month, 11 a day.
const YEAR = 9;
const MONTH = 10;
const TIME = /^(?<sign>[+-])(?<year>\d+)-(?<month>\d{2})-(?<day>\d{2})/u;

/** A Wikidata time cut to its precision: "2014", "2014-06", "2014-06-08". */
export const timeText = (value: unknown): string | null => {
  const { time, precision } = (value ?? {}) as {
    time?: string;
    precision?: number;
  };
  const groups = time ? TIME.exec(time)?.groups : undefined;
  if (!(groups && precision !== undefined && precision >= YEAR)) {
    return null;
  }
  const year = `${groups.sign === "-" ? "-" : ""}${(groups.year ?? "").replace(/^0+(?=\d{4})/u, "")}`;
  if (precision === YEAR) {
    return year;
  }
  return precision === MONTH
    ? `${year}-${groups.month}`
    : `${year}-${groups.month}-${groups.day}`;
};

const itemId = (snak: Snak | undefined): string | null => {
  const value = snak?.datavalue?.value as { id?: string } | undefined;
  return snak?.datavalue?.type === "wikibase-entityid" && value?.id
    ? value.id
    : null;
};

const stringOf = (snak: Snak | undefined): string | null =>
  typeof snak?.datavalue?.value === "string" ? snak.datavalue.value : null;

const qualifierTime = (s: Statement, property: string): string | null =>
  timeText(s.qualifiers?.[property]?.[0]?.datavalue?.value);

const amountText = (value: unknown): string | null => {
  const amount = Number((value as { amount?: string } | undefined)?.amount);
  return Number.isFinite(amount) ? amount.toLocaleString("en-US") : null;
};

/** A statement's value as text, before item IDs are named. */
const rawValue = (
  s: Statement
): Omit<WikidataFactValue, "text"> & {
  text: string | null;
} => {
  const snak = s.mainsnak;
  const qid = itemId(snak);
  const { type, value } = snak?.datavalue ?? {};
  let text: string | null = null;
  if (qid) {
    text = qid;
  } else if (type === "time") {
    text = timeText(value);
  } else if (type === "quantity") {
    const amount = amountText(value);
    const when = qualifierTime(s, POINT_IN_TIME);
    text = amount && when ? `${amount} (${when})` : amount;
  } else if (type === "monolingualtext") {
    text = (value as { text?: string } | undefined)?.text ?? null;
  } else if (type === "string") {
    text = stringOf(snak);
  }
  return {
    text,
    qid,
    start: qualifierTime(s, START),
    end: qualifierTime(s, END),
  };
};

const usable = (s: Statement): boolean =>
  s.rank !== "deprecated" && s.mainsnak?.snaktype === "value";

const newestFirst = (a: Statement, b: Statement): number => {
  const ended = (s: Statement) => (qualifierTime(s, END) ? 1 : 0);
  const start = (s: Statement) =>
    qualifierTime(s, START) ?? qualifierTime(s, POINT_IN_TIME) ?? "";
  const preferred = (s: Statement) => (s.rank === "preferred" ? 0 : 1);
  return (
    preferred(a) - preferred(b) ||
    ended(a) - ended(b) ||
    start(b).localeCompare(start(a))
  );
};

/** The statements kept for each property, best first. */
export const keptStatements = (
  entity: EntityJson
): Record<string, Statement[]> =>
  Object.fromEntries(
    Object.keys(FACT_PROPERTIES).flatMap((property) => {
      const list = (entity.claims?.[property] ?? [])
        .filter(usable)
        .toSorted(newestFirst);
      // A population, a date of birth: only the best one says anything.
      const single =
        property === "P1082" ||
        property === "P569" ||
        property === "P570" ||
        property === "P571";
      const kept = list.slice(0, single ? 1 : MAX_VALUES);
      return kept.length > 0 ? [[property, kept]] : [];
    })
  );

/** Every item the kept statements name, for one request for their labels. */
export const referencedItems = (entity: EntityJson): string[] => [
  ...new Set(
    Object.values(keptStatements(entity))
      .flat()
      .flatMap((s) => {
        const id = itemId(s.mainsnak);
        return id ? [id] : [];
      })
  ),
];

/**
 * The items the entity belongs to as a country, when it is not one itself: each current one,
 * country (P17) before citizenship (P27), newest first.
 */
export const countryItems = (entity: EntityJson): string[] => [
  ...new Set(
    COUNTRY_PROPERTIES.flatMap((property) =>
      (entity.claims?.[property] ?? [])
        .filter(usable)
        .toSorted(newestFirst)
        .filter((s) => !qualifierTime(s, END))
        .flatMap((s) => {
          const id = itemId(s.mainsnak);
          return id ? [id] : [];
        })
    )
  ),
];

// ISO 3166-3's withdrawn codes not given to another country since. Wikidata lists a Russian
// official's Soviet citizenship with no end, so the first country found was the USSR ("SU") for
// Siluanov and Shoigu on the first night live (findings.md §10).
export const WITHDRAWN_CODES: ReadonlySet<string> = new Set([
  "AN",
  "BU",
  "CS",
  "CT",
  "DD",
  "DY",
  "FQ",
  "HV",
  "JT",
  "MI",
  "NH",
  "NQ",
  "NT",
  "PC",
  "PU",
  "PZ",
  "RH",
  "SU",
  "TP",
  "VD",
  "WK",
  "YD",
  "YU",
  "ZR",
]);

export const isoCode = (entity: EntityJson): string | null =>
  stringOf(
    entity.claims?.[ISO_ALPHA2]?.find(usable)?.mainsnak
  )?.toUpperCase() ?? null;

const coordinatesOf = (entity: EntityJson): WikidataItem["coordinates"] => {
  const value = entity.claims?.[COORDINATES]?.find(usable)?.mainsnak?.datavalue
    ?.value as { latitude?: number; longitude?: number } | undefined;
  return typeof value?.latitude === "number" &&
    typeof value.longitude === "number"
    ? { latitude: value.latitude, longitude: value.longitude }
    : null;
};

const imagesOf = (entity: EntityJson): WikidataImage[] =>
  Object.entries(IMAGE_PROPERTIES).flatMap(([property, kind]) => {
    const file = stringOf(entity.claims?.[property]?.find(usable)?.mainsnak);
    return file ? [{ file, kind }] : [];
  });

/**
 * The item as the ledger keeps it. `labels` names the items its values point to; `country` is the
 * ISO code found for it, when it is not a country with a code of its own.
 */
export const readItem = (
  qid: string,
  entity: EntityJson,
  labels: ReadonlyMap<string, string>,
  country: string | null
): WikidataItem => {
  const facts: WikidataFact[] = Object.entries(keptStatements(entity)).flatMap(
    ([property, statements]) => {
      const values = statements.flatMap((s): WikidataFactValue[] => {
        const raw = rawValue(s);
        const text = raw.qid ? (labels.get(raw.qid) ?? raw.qid) : raw.text;
        return text ? [{ ...raw, text }] : [];
      });
      return values.length > 0
        ? [
            {
              id: factId(qid, property),
              property,
              label: FACT_PROPERTIES[property] ?? property,
              values,
            },
          ]
        : [];
    }
  );
  return {
    qid,
    label: entity.labels?.en?.value ?? null,
    description: entity.descriptions?.en?.value ?? null,
    aliases: (entity.aliases?.en ?? [])
      .map((a) => a.value)
      .slice(0, MAX_ALIASES),
    country: isoCode(entity) ?? country,
    coordinates: coordinatesOf(entity),
    images: imagesOf(entity),
    facts,
  };
};
