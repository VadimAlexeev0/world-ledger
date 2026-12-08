import { splitName } from "./entity-names";
import { identityKey } from "./keys";

// In the ledger's own voice a place takes its internationally recognised name (owner, 21 Oct 2026;
// writing.md §2): "We use internationally recognised terms like occupied Palestinian territories
// and the West Bank. Judea and Samaria is a term used to remove Palestinian links to their land so
// it can be occupied." A party's own designation is kept where it belongs, in that party's claims
// and quotes, verbatim; as an entity it resolves to the recognised place and becomes its alias, so
// a search or a later mention by that name still finds it.
//
// Only places: "Judea and Samaria Division" is an army unit's name and "Yesha Council" an
// organisation's, and both keep them. A new case follows the same principle; tell the owner.

export interface RecognisedPlace {
  qid: string;
  name: string;
  // Wikidata items for a party's own designation of the place.
  insteadOfQids: readonly string[];
  // A party's own names for it.
  insteadOfNames: readonly string[];
}

export const RECOGNISED_PLACES: readonly RecognisedPlace[] = [
  {
    qid: "Q36678",
    name: "West Bank",
    // Israel's administrative division of the occupied West Bank.
    insteadOfQids: ["Q513200"],
    insteadOfNames: [
      "Judea and Samaria",
      "Judea and Samaria Area",
      "Judea and Samaria region",
      "Judaea and Samaria",
      "Judea & Samaria",
      "Yehuda and Shomron",
      "Yehuda ve-Shomron",
    ],
  },
  {
    qid: "Q407199",
    name: "Occupied Palestinian territories",
    insteadOfQids: [],
    insteadOfNames: [
      "Occupied Palestinian Territory",
      "Palestinian territories",
      "Judea, Samaria and Gaza",
      "disputed territories",
    ],
  },
  {
    qid: "Q12630",
    name: "Gulf of Mexico",
    // The United States' renaming of 2025, which other states and the IHO have not taken up.
    insteadOfQids: [],
    insteadOfNames: ["Gulf of America"],
  },
];

/** The recognised place an entity is, by its Wikidata ID or its name; null for any other. */
export const recognisedPlace = (
  name: string,
  qid: string | null
): RecognisedPlace | null => {
  const key = identityKey(splitName(name).name);
  return (
    RECOGNISED_PLACES.find(
      (p) =>
        (qid !== null && (qid === p.qid || p.insteadOfQids.includes(qid))) ||
        identityKey(p.name) === key ||
        p.insteadOfNames.some((n) => identityKey(n) === key)
    ) ?? null
  );
};

/**
 * A place's name and Wikidata ID as the ledger files them: the recognised name, with a party's
 * own name for it kept in brackets, which filing turns into an alias ("West Bank (Judea and
 * Samaria)"). Any other entity is returned as it came.
 */
export const recognisedName = (
  name: string,
  qid: string | null
): { name: string; qid: string | null } => {
  const place = recognisedPlace(name, qid);
  if (!place) {
    return { name, qid };
  }
  const filed = splitName(name).name;
  return {
    name:
      identityKey(filed) === identityKey(place.name)
        ? place.name
        : `${place.name} (${filed})`,
    qid: place.qid,
  };
};
