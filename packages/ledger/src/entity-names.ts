import { entityTypes } from "@world-ledger/db/schema/ledger";
import type { EntityType } from "@world-ledger/db/schema/ledger";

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
