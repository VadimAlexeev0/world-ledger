// What the ledger keeps of an entity's Wikidata item: its label, description and English aliases,
// and the facts a profile may cite. A fact is one property with its values, cited as `Q…/P…`
// (AGENT-LOOP-PLAN.md §2), so code can check a citation and a reader can open what it rests on.

export interface WikidataFactValue {
  // As a reader would read it: an item's English label, a date, a number, a name.
  text: string;
  // The item it names, when it names one.
  qid: string | null;
  // From and until, for a value that held for a time (an office, a membership), as ISO dates cut
  // to their precision: "2014", "2014-06", "2014-06-08".
  start: string | null;
  end: string | null;
}

export interface WikidataFact {
  // `Q…/P…`: the item and the property.
  id: string;
  property: string;
  // The property's English label: "position held".
  label: string;
  values: WikidataFactValue[];
}

export interface WikidataImage {
  // The Commons file name, for attribution and the image URL.
  file: string;
  kind: "image" | "flag" | "logo" | "emblem";
}

export interface WikidataItem {
  qid: string;
  label: string | null;
  description: string | null;
  aliases: string[];
  // ISO 3166-1 alpha-2, when the item belongs to one country.
  country: string | null;
  coordinates: { latitude: number; longitude: number } | null;
  // Every picture it has: code picks the one that fits the entity's type.
  images: WikidataImage[];
  facts: WikidataFact[];
}

const QID = /^Q[1-9]\d*$/u;
const FACT_ID = /^(?<qid>Q[1-9]\d*)\/(?<property>P[1-9]\d*)$/u;

export const isQid = (value: string): boolean => QID.test(value);

export const factId = (qid: string, property: string): string =>
  `${qid}/${property}`;

export const isFactId = (value: string): boolean => FACT_ID.test(value);

const formatValue = (v: WikidataFactValue): string => {
  if (v.start && v.end) {
    return `${v.text} (${v.start} to ${v.end})`;
  }
  if (v.start) {
    return `${v.text} (from ${v.start})`;
  }
  return v.end ? `${v.text} (until ${v.end})` : v.text;
};

/** A fact as one line: "position held: President of Egypt (from 2014-06-08); …". */
export const factText = (fact: WikidataFact): string =>
  `${fact.label}: ${fact.values.map(formatValue).join("; ")}`;

/** Everything a fact says, for checking that a date it is cited for appears in it. */
export const factEvidence = (fact: WikidataFact): string =>
  fact.values.flatMap((v) => [v.text, v.start ?? "", v.end ?? ""]).join(" ");

/** The Commons URL of an image, at a width fit for an avatar. */
export const commonsImageUrl = (file: string, width = 320): string =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replaceAll(" ", "_"))}?width=${width}`;
