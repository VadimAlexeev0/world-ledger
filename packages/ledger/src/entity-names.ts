import { identityKey } from "./keys";
import { entityTypes } from "./vocabulary";
import type { EntityType } from "./vocabulary";

// Extractions type one body as an organization in one report and an armed group in the next
// (a military coalition, a navy of a guard corps), so identity is matched across that pair. People,
// states, places and instruments never match across types: a state and its capital differ.
const families: Record<EntityType, string> = {
  person: "person",
  organization: "body",
  armed_group: "body",
  state: "state",
  place: "place",
  instrument: "instrument",
};

/** The types an entity of this type can be the same thing as. */
export const familyTypes = (type: EntityType): EntityType[] =>
  entityTypes.filter((t) => families[t] === families[type]);

export const sameFamily = (a: EntityType, b: EntityType): boolean =>
  families[a] === families[b];

const PARENTHETICAL = /^(?<name>[^()]+?)\s*\((?<aka>[^()]+)\)$/u;

/** "Houthis (Ansar Allah)" is the Houthis, also known as Ansar Allah. */
export const splitName = (
  raw: string
): { name: string; aka: string | null } => {
  const trimmed = raw.trim();
  const groups = PARENTHETICAL.exec(trimmed)?.groups;
  const name = groups?.name?.trim();
  const aka = groups?.aka?.trim();
  return name && aka ? { name, aka } : { name: trimmed, aka: null };
};

const LEADING_ARTICLE = /^the\s+/iu;

/**
 * Whether a surface form names something rather than describing it: "the government" or
 * "officials" name no one entity, so they never become aliases. Scripts without letter case
 * carry no such signal and count as names.
 */
export const isProperSurface = (surface: string): boolean => {
  const first = surface.trim().replace(LEADING_ARTICLE, "").at(0) ?? "";
  return first !== "" && first.toUpperCase() === first;
};

const MIN_WORD_CHARS = 3;
// Words many names share, which say nothing about which thing a name is.
const GENERIC_WORDS = new Set([
  "act",
  "agency",
  "agreement",
  "air",
  "armed",
  "army",
  "authority",
  "bank",
  "city",
  "commission",
  "committee",
  "council",
  "court",
  "defence",
  "defense",
  "democratic",
  "department",
  "district",
  "east",
  "force",
  "forces",
  "foreign",
  "front",
  "government",
  "group",
  "international",
  "law",
  "military",
  "ministry",
  "movement",
  "national",
  "news",
  "north",
  "office",
  "party",
  "people",
  "police",
  "president",
  "prime",
  "minister",
  "province",
  "region",
  "republic",
  "royal",
  "service",
  "south",
  "state",
  "states",
  "treaty",
  "union",
  "united",
  "west",
]);

export const distinctiveWords = (names: string[]): Set<string> =>
  new Set(
    names
      .flatMap((n) => identityKey(n).split(" "))
      .filter((w) => w.length >= MIN_WORD_CHARS && !GENERIC_WORDS.has(w))
  );

// Two names are near when they share more than half of the shorter one's distinctive words:
// "Abdel Fatteh El Sisi" and "Abdel Fatah al-Sisi" share two of three, while "Sergey Shoigu" and
// "Sergey Galuzin", or two bodies that share only "defense", share one of two.
const NEAR_SHARE = 0.5;

export const namesAreNear = (a: Set<string>, b: Set<string>): boolean => {
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared > 0 && shared > Math.min(a.size, b.size) * NEAR_SHARE;
};

const MIN_STEM_CHARS = 4;
// The letters a demonym or plural adds to a name's word: "Yemen" in "Yemeni", "Ukraine" in
// "Ukrainian", "Houthi" in "Houthis".
const STEM_SLACK = 2;

const sameStem = (a: string, b: string): boolean => {
  if (a === b) {
    return true;
  }
  let shared = 0;
  while (shared < Math.min(a.length, b.length) && a[shared] === b[shared]) {
    shared += 1;
  }
  return (
    shared >= MIN_STEM_CHARS &&
    shared >= Math.min(a.length, b.length) - STEM_SLACK
  );
};

/**
 * Whether a text names an entity by any of its names: by one distinctive word of a name
 * ("Sanchez" for "Orlando Sanchez Jr."), or, for a name made only of common words ("the
 * government forces"), by all of them. Lenient by design: it answers whether the text could be
 * about the entity at all, never whether it says something particular about it.
 */
export const textNames = (text: string, names: readonly string[]): boolean => {
  const words = identityKey(text).split(" ");
  const has = (word: string) => words.some((w) => sameStem(w, word));
  return names.some((name) => {
    const own = identityKey(name).split(" ").filter(Boolean);
    const distinctive = own.filter(
      (w) => w.length >= MIN_WORD_CHARS && !GENERIC_WORDS.has(w)
    );
    return distinctive.length > 0
      ? distinctive.some(has)
      : own.length > 0 && own.every(has);
  });
};
