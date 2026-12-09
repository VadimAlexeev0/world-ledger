import type { EntityType, RelationType } from "./vocabulary";
import { factId } from "./wikidata";
import type { WikidataItem } from "./wikidata";

// Ties the graph draws from reference data rather than from a news claim (owner, 8 Dec 2026: "the
// graph holds only what an article states" left Hezbollah, in 11 events, and the US State Department,
// in 45 claims, with no tie at all). Code derives them from the Wikidata facts an entity's profile
// already holds and from the source list; nothing is stored, they back no claim and no claim's
// standing counts them (architecture.md §6).

export type ReferenceBasis = "wikidata" | "sources";

export interface ReferenceTie {
  subjectId: string;
  type: RelationType;
  objectId: string;
  // Dates as Wikidata gives them: "2015", "2026-10", "2026-10-17".
  validFrom: string | null;
  validTo: string | null;
  basis: ReferenceBasis;
  // `Q…/P…`, for a tie from Wikidata.
  factId: string | null;
}

/** One value of a fact that names an item, as an entity's profile keeps it. */
export interface TieValue {
  qid: string | null;
  start: string | null;
  end: string | null;
}

/** A fact as a tie needs it: its property and the items it names. */
export interface TieFact {
  property: string;
  values: readonly TieValue[];
}

export interface TieEntity {
  id: string;
  type: string;
  name: string;
  qid: string | null;
  country: string | null;
  facts: readonly TieFact[];
  // A person's date of death, which ends every tie Wikidata leaves open.
  died?: string | null;
}

export interface TieSource {
  name: string;
  kind: string;
  country: string | null;
}

interface Rule {
  type: RelationType;
  // The fact runs from the tie's object to its subject: a state's "head of state" is the person
  // who holds office in it.
  reversed: boolean;
  subjects: readonly EntityType[];
  objects: readonly EntityType[];
  // A value makes a tie only once Wikidata dates its end.
  endedOnly?: boolean;
  // Holders of these kinds tie only on a dated value. An undated job, membership or office read as
  // current: "member of UFC", "employer American Express" (owner, 9 Dec 2026).
  datedFor?: readonly EntityType[];
}

// Seats held for a fixed term, which Wikidata often leaves open: the tie ends when the term does.
// Rwanda's 2013 Security Council seat read as current; the five permanent members hold theirs with
// no end (owner, 9 Dec 2026).
const FIXED_TERMS: Readonly<
  Record<string, { years: number; permanent: ReadonlySet<string> }>
> = {
  Q37470: {
    years: 2,
    permanent: new Set(["Q30", "Q142", "Q145", "Q148", "Q159"]),
  },
};

/** When a fixed-term seat begun at `start` ends: the last day of its final year. */
const termEnd = (holderQid: string, value: TieValue): string | null => {
  const term = value.qid ? FIXED_TERMS[value.qid] : undefined;
  const year = value.start ? Number(value.start.slice(0, 4)) : Number.NaN;
  if (
    !term ||
    value.end ||
    term.permanent.has(holderQid) ||
    Number.isNaN(year)
  ) {
    return null;
  }
  return `${year + term.years - 1}-12-31`;
};

const BODY: readonly EntityType[] = ["organization", "armed_group"];

// Each property with the ends a tie of its kind may join: Wikidata files APEC as a "member of"
// Canada, which the ends turn away.
export const TIE_RULES: Readonly<Record<string, Rule>> = {
  P102: {
    type: "member_of",
    reversed: false,
    subjects: ["person"],
    objects: ["organization"],
  },
  P463: {
    type: "member_of",
    reversed: false,
    subjects: ["person", "state", ...BODY],
    objects: BODY,
    datedFor: ["person"],
  },
  // A military branch names where a person once served, mostly with no end: undated, the Israel
  // Defense Forces' page drew Netanyahu, Bennett, Smotrich, Rabin and his assassin as its members
  // (9 Dec 2026). Only a dated end makes a tie; a serving officer's office (P39) ties them.
  P241: {
    type: "member_of",
    reversed: false,
    subjects: ["person"],
    objects: BODY,
    endedOnly: true,
  },
  P108: {
    type: "member_of",
    reversed: false,
    subjects: ["person"],
    objects: ["organization"],
    datedFor: ["person"],
  },
  P39: {
    type: "holds_office",
    reversed: false,
    subjects: ["person"],
    objects: ["organization", "state"],
    datedFor: ["person"],
  },
  P35: {
    type: "holds_office",
    reversed: true,
    subjects: ["person"],
    objects: ["state", "organization"],
  },
  P6: {
    type: "holds_office",
    reversed: true,
    subjects: ["person"],
    objects: ["state", "organization"],
  },
  P488: { type: "leads", reversed: true, subjects: ["person"], objects: BODY },
  P749: {
    type: "part_of",
    reversed: false,
    subjects: BODY,
    objects: ["organization", "state", "armed_group"],
  },
  // A place's location is left out: "Brooklyn in New York City" says nothing a reader of the
  // relations needs, it made every state a hub (49 ties to the United States two steps from the
  // State Department), and Wikidata's country of a contested place is not our wording
  // (writing.md §2). An organization or armed group keeps its seat and country.
  P131: {
    type: "located_in",
    reversed: false,
    subjects: BODY,
    objects: ["place", "state"],
  },
  P159: {
    type: "located_in",
    reversed: false,
    subjects: BODY,
    objects: ["place", "state"],
  },
  // A country is kept for armed groups, and for an organization only when nothing else ties it
  // (below).
  P17: {
    type: "located_in",
    reversed: false,
    subjects: ["armed_group"],
    objects: ["state"],
  },
  P127: {
    type: "owns",
    reversed: true,
    subjects: ["state", "organization", "person"],
    objects: ["organization"],
  },
};

const COUNTRY = "P17";

// Several periods of one tie (Trump joined the Republicans three times) make one: the current
// period when there is one, else the one that ended last.
const better = (a: TieValue, b: TieValue): TieValue => {
  if (Boolean(a.end) !== Boolean(b.end)) {
    return a.end ? b : a;
  }
  const key = (v: TieValue) => v.end ?? v.start ?? "";
  return key(b) > key(a) ? b : a;
};

const fits = (
  type: string | undefined,
  allowed: readonly EntityType[]
): boolean =>
  type !== undefined && (allowed as readonly string[]).includes(type);

/** Whether a rule turns this value away before its ends are looked at. */
const turnedAway = (rule: Rule, holder: TieEntity, value: TieValue): boolean =>
  (rule.endedOnly === true && value.end === null) ||
  (value.start === null &&
    value.end === null &&
    fits(holder.type, rule.datedFor ?? []));

/** The ties an entity's Wikidata facts state with other entities of the ledger. */
export const wikidataTies = (
  entities: readonly TieEntity[]
): ReferenceTie[] => {
  const byQid = new Map(
    entities.flatMap((e) => (e.qid ? [[e.qid, e] as const] : []))
  );
  const ties = new Map<string, { tie: ReferenceTie; value: TieValue }>();
  const tied = new Set<string>();
  const add = (
    holder: TieEntity,
    property: string,
    rule: Rule,
    value: TieValue
  ) => {
    const other = value.qid ? byQid.get(value.qid) : undefined;
    if (
      !(other && other.id !== holder.id && holder.qid) ||
      turnedAway(rule, holder, value)
    ) {
      return;
    }
    const [subject, object] = rule.reversed ? [other, holder] : [holder, other];
    if (
      !(fits(subject.type, rule.subjects) && fits(object.type, rule.objects))
    ) {
      return;
    }
    const key = `${subject.id}|${rule.type}|${object.id}`;
    const held = ties.get(key);
    const kept = held ? better(held.value, value) : value;
    if (held && kept === held.value) {
      return;
    }
    tied.add(subject.id);
    ties.set(key, {
      value: kept,
      tie: {
        subjectId: subject.id,
        type: rule.type,
        objectId: object.id,
        validFrom: kept.start,
        validTo:
          kept.end ??
          termEnd(holder.qid, kept) ??
          subject.died ??
          object.died ??
          null,
        basis: "wikidata",
        factId: factId(holder.qid, property),
      },
    });
  };
  for (const entity of entities) {
    for (const fact of entity.facts) {
      const rule = TIE_RULES[fact.property];
      for (const value of rule ? fact.values : []) {
        if (rule) {
          add(entity, fact.property, rule, value);
        }
      }
    }
  }
  // An organization nothing else ties hangs from its country.
  const country = { ...TIE_RULES[COUNTRY], subjects: ["organization"] } as Rule;
  for (const entity of entities) {
    if (entity.type !== "organization" || tied.has(entity.id)) {
      continue;
    }
    const fact = entity.facts.find((f) => f.property === COUNTRY);
    for (const value of fact?.values ?? []) {
      add(entity, COUNTRY, country, value);
    }
  }
  return [...ties.values()].map((t) => t.tie);
};

const key = (name: string): string => name.trim().toLowerCase();

// What a source's kind says about the body that speaks through it.
const SOURCE_TIES: Readonly<
  Record<string, { type: RelationType; stateFirst: boolean }>
> = {
  // A state owns its state media: Russia owns RT.
  state_media: { type: "owns", stateFirst: true },
  // A ministry or agency is part of its state.
  official: { type: "part_of", stateFirst: false },
};

/** The ties the source list states: each state outlet and official body to its state. */
export const sourceTies = (
  sources: readonly TieSource[],
  entities: readonly TieEntity[]
): ReferenceTie[] => {
  const bodies = new Map(
    entities
      .filter((e) => e.type === "organization")
      .map((e) => [key(e.name), e] as const)
  );
  const states = new Map(
    entities.flatMap((e) =>
      e.type === "state" && e.country ? [[e.country, e] as const] : []
    )
  );
  return sources.flatMap((s) => {
    const rule = SOURCE_TIES[s.kind];
    const body = bodies.get(key(s.name));
    const state = s.country ? states.get(s.country) : undefined;
    if (!(rule && body && state)) {
      return [];
    }
    const [subject, object] = rule.stateFirst ? [state, body] : [body, state];
    return [
      {
        subjectId: subject.id,
        type: rule.type,
        objectId: object.id,
        validFrom: null,
        validTo: null,
        basis: "sources" as const,
        factId: null,
      },
    ];
  });
};

/** The facts of a profile's Wikidata item that may tie the entity to another. */
/** The date of death an entity's profile holds ("1995-11-04"), or null. */
export const diedOf = (item: WikidataItem | null | undefined): string | null =>
  item?.facts.find((f) => f.property === "P570")?.values[0]?.text ?? null;

export const tieFacts = (item: WikidataItem | null | undefined): TieFact[] =>
  (item?.facts ?? []).flatMap((f) => {
    const values = f.values.flatMap((v) =>
      v.qid ? [{ qid: v.qid, start: v.start, end: v.end }] : []
    );
    return TIE_RULES[f.property] && values.length > 0
      ? [{ property: f.property, values }]
      : [];
  });
