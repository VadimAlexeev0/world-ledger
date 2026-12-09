import type { EntityType } from "./vocabulary";

// What kind of thing a new entity's description names, read from its head noun, so a description
// that names another kind than the entity's type is caught (architecture.md §6, the reader's read
// phase). On the go-live trial (8 December 2026) the reader wrote every description one place off
// from its name: Tim Walz [person] "US political party", the United States [state] "President of the
// United States", ICE [organization] "Minnesota state senator". Words that name both a person and a
// body are left out: "broadcaster", and "head", since an office is "head of state". Across prod's
// 493 entities only true slips are caught, and none of its 408 Wikidata descriptions.

type Kind = "a person" | "a place" | "a body" | "an instrument";

const HEADS: Record<Kind, readonly string[]> = {
  "a person": [
    "person",
    "man",
    "woman",
    "boy",
    "girl",
    "president",
    "minister",
    "governor",
    "mayor",
    "senator",
    "representative",
    "congressman",
    "congresswoman",
    "chief",
    "chairman",
    "chairwoman",
    "leader",
    "spokesman",
    "spokeswoman",
    "spokesperson",
    "ambassador",
    "commander",
    "secretary",
    "director",
    "official",
    "judge",
    "journalist",
    "activist",
    "lawmaker",
    "deputy",
    "king",
    "queen",
    "emir",
    "prince",
    "politician",
    "footballer",
    "referee",
    "founder",
    "reporter",
    "envoy",
    "diplomat",
    "officer",
    "soldier",
    "lawyer",
    "attorney",
    "candidate",
    "monarch",
    "cleric",
    "imam",
    "rabbi",
    "priest",
    "pope",
    "suspect",
    "detainee",
    "prisoner",
    "defendant",
    "victim",
    "economist",
    "scientist",
    "general",
    "secretary-general",
  ],
  "a place": [
    "country",
    "city",
    "town",
    "village",
    "province",
    "region",
    "county",
    "district",
    "community",
    "capital",
    "island",
    "territory",
    "oblast",
    "governorate",
    "municipality",
    "settlement",
    "neighbourhood",
    "neighborhood",
    "suburb",
    "strait",
    "sea",
    "river",
    "valley",
  ],
  "a body": [
    "party",
    "agency",
    "ministry",
    "department",
    "administration",
    "government",
    "company",
    "corporation",
    "firm",
    "organization",
    "organisation",
    "network",
    "newspaper",
    "outlet",
    "bank",
    "court",
    "council",
    "parliament",
    "assembly",
    "committee",
    "commission",
    "authority",
    "army",
    "militia",
    "movement",
    "coalition",
    "alliance",
    "institute",
    "university",
    "bureau",
    "foundation",
    "association",
    "federation",
    "league",
    "cabinet",
    "embassy",
  ],
  "an instrument": [
    "treaty",
    "agreement",
    "law",
    "act",
    "bill",
    "resolution",
    "pact",
    "deal",
    "accord",
    "programme",
    "program",
    "budget",
    "framework",
    "doctrine",
    "convention",
    "charter",
    "constitution",
    "decree",
    "ceasefire",
  ],
};

const KIND_OF = new Map<string, Kind>(
  (Object.entries(HEADS) as [Kind, readonly string[]][]).flatMap(
    ([kind, words]) => words.map((w) => [w, kind] as const)
  )
);

// The kinds a description of each entity type must not name.
const WRONG: Record<EntityType, readonly Kind[]> = {
  person: ["a place", "a body", "an instrument"],
  organization: ["a person", "an instrument"],
  armed_group: ["a person", "an instrument"],
  state: ["a person", "an instrument"],
  place: ["a person", "an instrument"],
  instrument: ["a person"],
};

// The head noun phrase ends where a preposition, relative or participle starts the rest.
const REST =
  /\b(?:of|in|for|who|that|whose|at|from|with|which|where|over|under|on|to|during|after|since|by|as|described|named|known|based|led|headed|accused|arrested|killed|located|founded|elected|appointed)\b|[,;:(]/u;

/** The kind of thing a description names, from its head noun; null when it cannot tell. */
export const describedKind = (description: string): Kind | null => {
  const head = description
    .toLowerCase()
    .split(REST)[0]
    ?.replaceAll(/[^\p{L}\s'-]/gu, " ")
    .trim()
    .split(/\s+/u)
    .at(-1);
  return head ? (KIND_OF.get(head) ?? null) : null;
};

/** Why a new entity's description names another kind of thing than its type, or null. */
export const misdescribed = (
  type: EntityType,
  description: string | null | undefined
): Kind | null => {
  if (!description) {
    return null;
  }
  const kind = describedKind(description);
  return kind && WRONG[type].includes(kind) ? kind : null;
};

/**
 * The line a page may show under an entity: none when it names another kind of thing. Only an
 * edit writes a new line, and an entity with too few claims for a profile is never edited, so "US
 * political party" stayed under Tim Walz (first night live, findings.md §10). The page falls back
 * to Wikidata's line or the entity's type instead.
 */
// Kinds whose line says their part in the news now. A state's, a place's or an instrument's line is
// what it is, which Wikidata gives without tying it to one report (writing.md §2).
const ACTOR_KINDS: ReadonlySet<string> = new Set<EntityType>([
  "person",
  "organization",
  "armed_group",
]);

/**
 * The line under an entity's name, in the ledger's voice: the ledger's own for an actor, Wikidata's
 * for anything else, each falling back on the other. `description` is already the shown line.
 */
export const entityLine = (entity: {
  // A record's kind as stored, which may be wider than today's kinds.
  type: string;
  description: string | null;
  wikidataDescription: string | null;
  // The owner set the line: it is shown whatever the kind (owner, 9 Dec).
  lineByOwner?: boolean;
}): string | null =>
  ACTOR_KINDS.has(entity.type) || (entity.lineByOwner && entity.description)
    ? (entity.description ?? entity.wikidataDescription)
    : (entity.wikidataDescription ?? entity.description);

export const shownLine = (
  type: EntityType,
  description: string | null | undefined
): string | null =>
  description && !misdescribed(type, description) ? description : null;
