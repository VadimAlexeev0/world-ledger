import { createCitationChecker } from "../citations";
import type { CitedSpan } from "../citations";
import { timesApart } from "../claim-time";
import { misdescribed } from "../entity-kinds";
import { textNames } from "../entity-names";
import type { DocumentSentence } from "../sentences";
import { familyOf, isOccurrenceType } from "../taxonomy";
import type { Family } from "../taxonomy";
import { relationTypes } from "../vocabulary";
import type { TimePrecision } from "../vocabulary";
import type { ReadSubmission, When } from "./reader";

// Ties only a party can have: on the first night live a reader put Israel at war with the Gaza
// Strip, a place (findings.md §10).
// A tie's start and end are partial dates, as the ledger stores them (architecture.md §6).
const PARTIAL_DATE =
  /^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/u;

const PARTIES_ONLY: ReadonlySet<string> = new Set([
  "at_war_with",
  "allied_with",
  "negotiates_with",
]);

// Code's half of the read phase: every key, ID, type, time and citation is checked, and what
// passes is resolved to verbatim spans and real times. Errors name the item and say what to fix.

export interface ReadContext {
  // False while parts of the read are still to come: checks that need the whole read wait.
  final?: boolean;
  body: string;
  sentences: DocumentSentence[];
  // Entity IDs offered in the roster.
  roster: ReadonlySet<string>;
  // What the ledger calls each roster entity, by ID: its name and the aliases found in the document.
  rosterNames?: ReadonlyMap<string, readonly string[]>;
  // When the document was published or found: the latest a non-scheduled happening can be.
  publishedAt: Date;
  // The outlet's name: what its own voice is filed under.
  outlet?: string;
}

// Stand-ins for the document's own voice. A reporter's byline speaks as the outlet (rule 26), and
// a stand-in filed as it is would count as one speaker across every outlet that uses it: the first
// dry run filed 38 assertions under "the author".
const OWN_VOICE =
  /^(?:the|this|our)\s+(?:author|reporter|writer|article|newspaper|paper|correspondent|outlet|piece|story)$/iu;

// A time relative to the day a document was written: in a headline the page shows when, and "last
// week" is wrong a week later (writing.md §3; dry-4 filed "MSCI repeats Türkiye status warning last
// week").
export const RELATIVE_TIME =
  /\b(?:yesterday|today|tonight|tomorrow|(?:last|this|next) (?:week|weekend|month|year)|earlier this (?:week|month|year)|recently)\b/iu;

// Epoch milliseconds, so resolved submissions survive a JSON round trip between steps.
export interface ResolvedTime {
  start: number;
  precision: TimePrecision;
}

type Occurrence = ReadSubmission["occurrences"][number];
type Claim = ReadSubmission["claims"][number];
type Assertion = Claim["assertions"][number];
type ReadEntity = ReadSubmission["entities"][number];
type Relation = ReadSubmission["relations"][number];

export type ResolvedOccurrence = Occurrence & {
  time: ResolvedTime;
  family: Family;
};
export type ResolvedClaim = Omit<Claim, "assertions"> & {
  time: ResolvedTime | null;
  assertions: (Assertion & { span: CitedSpan })[];
};

export type ResolvedRead = Omit<ReadSubmission, "occurrences" | "claims"> & {
  occurrences: ResolvedOccurrence[];
  claims: ResolvedClaim[];
  // Occurrences folded into another by part_of: key → the occurrence it now is.
  merged: Record<string, string>;
};

export type ReadVerdict =
  | { ok: true; read: ResolvedRead }
  | { ok: false; errors: string[] };

const DATE =
  /^(?<year>\d{4})(?:-(?<month>\d{2})(?:-(?<day>\d{2})(?:T(?<time>[\d:.]+)Z?)?)?)?$/u;
const EARLIEST_YEAR = 1900;
// Plans and forecasts can name dates years ahead; nothing reported reaches further.
const LATEST_YEARS_AHEAD = 30;
const HH_MM = 5;

const PRECISION_PARTS: Record<TimePrecision, number> = {
  year: 1,
  month: 2,
  week: 3,
  day: 3,
  hour: 4,
  minute: 4,
};

/** "2026-10-17" with precision day → the start of that day, UTC; or why it fails. */
export const parseWhen = (
  when: When
): { ok: true; time: ResolvedTime } | { ok: false; error: string } => {
  const groups = DATE.exec(when.date.trim())?.groups;
  if (!groups?.year) {
    return {
      ok: false,
      error: `date "${when.date}" is not YYYY, YYYY-MM, YYYY-MM-DD or YYYY-MM-DDTHH:MMZ`,
    };
  }
  const parts = [groups.year, groups.month, groups.day, groups.time].filter(
    Boolean
  ).length;
  if (parts < PRECISION_PARTS[when.precision]) {
    return {
      ok: false,
      error: `date "${when.date}" is too coarse for precision ${when.precision}`,
    };
  }
  const year = Number(groups.year);
  if (
    year < EARLIEST_YEAR ||
    year > new Date().getUTCFullYear() + LATEST_YEARS_AHEAD
  ) {
    return { ok: false, error: `year ${year} is out of range` };
  }
  const time = groups.time ?? "00:00";
  const seconds = time.length === HH_MM ? ":00" : "";
  const start = new Date(
    `${groups.year}-${groups.month ?? "01"}-${groups.day ?? "01"}T${time}${seconds}Z`
  );
  if (Number.isNaN(start.getTime())) {
    return { ok: false, error: `date "${when.date}" is not a real date` };
  }
  return {
    ok: true,
    time: { start: start.getTime(), precision: when.precision },
  };
};

const DAY_MS = 86_400_000;
// Reports date things by their local day; a day of slack covers time zones and late filing.
const FUTURE_SLACK_MS = DAY_MS;

/** The checks share one list of errors and the submission's keys. */
class ReadChecker {
  readonly errors: string[] = [];
  readonly read: ReadSubmission;
  readonly ctx: ReadContext;
  readonly entityKeys: Set<string>;
  readonly occurrenceKeys: Set<string>;
  readonly claimKeys: Set<string>;
  readonly entityByKey: Map<string, ReadEntity>;
  readonly propositions: Map<string, string>;
  readonly checkCitation: ReturnType<typeof createCitationChecker>;

  constructor(read: ReadSubmission, ctx: ReadContext) {
    this.read = read;
    this.ctx = ctx;
    this.entityKeys = new Set(read.entities.map((e) => e.key));
    this.occurrenceKeys = new Set(read.occurrences.map((o) => o.key));
    this.claimKeys = new Set(read.claims.map((c) => c.key));
    this.entityByKey = new Map(read.entities.map((e) => [e.key, e]));
    this.propositions = new Map(read.claims.map((c) => [c.key, c.proposition]));
    this.checkCitation = createCitationChecker(ctx.body, ctx.sentences);
  }

  fail(error: string) {
    this.errors.push(error);
  }

  entity(key: string | null | undefined, where: string) {
    if (key && !this.entityKeys.has(key)) {
      this.fail(
        `${where}: ${key} is not one of your entities; add it to entities or remove it`
      );
    }
  }

  keys() {
    const lists = [
      ["entities", this.read.entities.map((e) => e.key)],
      ["occurrences", this.read.occurrences.map((o) => o.key)],
      ["claims", this.read.claims.map((c) => c.key)],
    ] as const;
    for (const [list, keys] of lists) {
      const twice = new Set(keys.filter((k, i) => keys.indexOf(k) !== i));
      for (const key of twice) {
        this.fail(`${list}: key ${key} is used twice; give each its own key`);
      }
    }
  }

  entities() {
    const slipped: string[] = [];
    for (const entity of this.read.entities) {
      if (entity.ref && !this.ctx.roster.has(entity.ref)) {
        this.fail(
          `${entity.key}: ref ${entity.ref} is not in the roster; use a roster ID or null for an entity the roster lacks`
        );
      }
      const kind = entity.ref
        ? null
        : misdescribed(entity.type, entity.description);
      if (kind) {
        slipped.push(
          `${entity.key} "${entity.name}" [${entity.type}] is described as "${entity.description}", which names ${kind}`
        );
      }
    }
    // One message for all, since the usual cause is a list of descriptions one place off.
    if (slipped.length > 0) {
      this.fail(
        `entities: ${slipped.join("; ")}. Give each entity the description of what it names; check that no description has slipped onto the next name`
      );
    }
  }

  occurrence(o: Occurrence): ResolvedOccurrence | null {
    if (!isOccurrenceType(o.type)) {
      this.fail(
        `${o.key}: type ${o.type} is not in the taxonomy; pick the nearest listed type`
      );
    }
    const relative = RELATIVE_TIME.exec(o.headline)?.[0];
    if (relative) {
      this.fail(
        `${o.key}.headline: "${relative}" is relative to the day the document was written; the page shows when, so leave the time out`
      );
    }
    this.entity(o.place, `${o.key}.place`);
    for (const p of o.participants) {
      this.entity(p.entity, `${o.key}.participants`);
    }
    const when = parseWhen(o.when);
    if (!when.ok) {
      this.fail(`${o.key}.when: ${when.error}`);
      return null;
    }
    const future =
      when.time.start > this.ctx.publishedAt.getTime() + FUTURE_SLACK_MS;
    if (future && !o.scheduled) {
      this.fail(
        `${o.key}: dated after the document was published but not scheduled; mark it scheduled or fix the date`
      );
    }
    return { ...o, time: when.time, family: familyOf(o.type) };
  }

  /** Each occurrence's root: a part, reaction or follow-up folds into what it belongs to. */
  roots(): (key: string) => string {
    const parent = new Map(
      this.read.occurrences.flatMap((o) =>
        o.part_of ? [[o.key, o.part_of] as const] : []
      )
    );
    const rootOf = (key: string): string => {
      const seen = new Set<string>();
      let current = key;
      while (parent.has(current) && !seen.has(current)) {
        seen.add(current);
        current = parent.get(current) ?? current;
      }
      return current;
    };
    for (const [child, target] of parent) {
      if (!this.occurrenceKeys.has(target)) {
        this.fail(`${child}.part_of: ${target} is not one of your occurrences`);
      } else if (rootOf(child) === child) {
        this.fail(
          `${child}.part_of: occurrences cannot be parts of each other in a loop`
        );
      }
    }
    return rootOf;
  }

  claimed() {
    if (this.ctx.final === false) {
      return;
    }
    const withClaims = new Set(this.read.claims.map((c) => c.occurrence));
    for (const o of this.read.occurrences) {
      if (!withClaims.has(o.key)) {
        this.fail(
          `${o.key}: has no claims; every occurrence needs at least the claim that it happened`
        );
      }
    }
  }

  claimTime(c: Claim): ResolvedTime | null {
    if (!c.when) {
      return null;
    }
    const when = parseWhen(c.when);
    if (!when.ok) {
      this.fail(`${c.key}.when: ${when.error}`);
      return null;
    }
    return when.time;
  }

  claim(c: Claim): ResolvedClaim {
    if (!this.occurrenceKeys.has(c.occurrence)) {
      this.fail(
        `${c.key}.occurrence: ${c.occurrence} is not one of your occurrences`
      );
    }
    const upper = c.quantity?.upper;
    if (c.quantity && typeof upper === "number" && upper < c.quantity.value) {
      this.fail(`${c.key}.quantity: upper is below value`);
    }
    const assertions: ResolvedClaim["assertions"] = [];
    for (const [i, a] of c.assertions.entries()) {
      this.entity(a.actor, `${c.key}.assertions[${i}].actor`);
      const cited = this.checkCitation(a.cite);
      const ownVoice =
        !a.actor && a.via.length === 0 && OWN_VOICE.test(a.actor_label.trim());
      const actorLabel =
        ownVoice && this.ctx.outlet ? this.ctx.outlet : a.actor_label;
      if (cited.ok) {
        assertions.push({ ...a, actor_label: actorLabel, span: cited.span });
      } else {
        this.fail(`${c.key}.assertions[${i}].cite: ${cited.error}`);
      }
    }
    return { ...c, time: this.claimTime(c), assertions };
  }

  links(claims: ResolvedClaim[]) {
    const times = new Map(claims.map((c) => [c.key, c.time]));
    for (const link of this.read.claim_links) {
      for (const key of [link.claim, link.other]) {
        if (!this.claimKeys.has(key)) {
          this.fail(`claim_links: ${key} is not one of your claims`);
        }
      }
      if (link.claim === link.other) {
        this.fail(`claim_links: ${link.claim} cannot be linked to itself`);
      }
      const a = times.get(link.claim);
      const b = times.get(link.other);
      const apart =
        a &&
        b &&
        timesApart(
          { timeStart: new Date(a.start), timePrecision: a.precision },
          { timeStart: new Date(b.start), timePrecision: b.precision }
        );
      if (link.kind !== "refines" && apart) {
        this.fail(
          `claim_links: ${link.claim} and ${link.other} are a day or more apart; claims about different times are developments, not rival accounts`
        );
      }
    }
  }

  relations() {
    const listed = new Set<string>(relationTypes);
    for (const [i, r] of this.read.relations.entries()) {
      this.entity(r.subject, `relations[${i}].subject`);
      this.entity(r.object, `relations[${i}].object`);
      if (!this.claimKeys.has(r.claim)) {
        this.fail(
          `relations[${i}].claim: ${r.claim} is not one of your claims`
        );
      }
      if (r.subject === r.object) {
        this.fail(`relations[${i}]: subject and object are the same entity`);
      }
      if (!(listed.has(r.type) || r.reason)) {
        this.fail(
          `relations[${i}]: type ${r.type} is not in the list; use a listed type, or give a reason why none fits`
        );
      }
      for (const key of [r.subject, r.object]) {
        const type = this.entityByKey.get(key)?.type;
        if (
          PARTIES_ONLY.has(r.type) &&
          (type === "place" || type === "instrument")
        ) {
          this.fail(
            `relations[${i}]: ${key} is a ${type}, and only a party can be ${r.type.replaceAll("_", " ")} another; name the party (the state, government or armed group), or remove the relation`
          );
        }
      }
      for (const [field, value] of [
        ["since", r.since],
        ["until", r.until],
      ] as const) {
        if (value && !PARTIAL_DATE.test(value)) {
          this.fail(
            `relations[${i}].${field}: "${value}" is not a date; give YYYY, YYYY-MM or YYYY-MM-DD, or leave it out`
          );
        }
      }
      if (r.since && r.until && r.until < r.since.slice(0, r.until.length)) {
        this.fail(
          `relations[${i}]: until ${r.until} is before since ${r.since}; give the dates the document gives the tie's start and end`
        );
      }
      const unnamed = this.unnamedEnds(r);
      if (unnamed.length > 0) {
        this.fail(
          `relations[${i}].claim: ${r.claim} does not name ${unnamed.join(" or ")}, so it cannot state that ${r.subject} ${r.type} ${r.object}; cite the claim that states it (record that claim first if the document states the tie, even in passing), or remove the relation`
        );
      }
    }
  }

  /** What an entity of the read is called: as the document writes it, in full, and as the ledger records it. */
  namesOf(key: string): string[] {
    const entity = this.entityByKey.get(key);
    if (!entity) {
      return [];
    }
    const recorded = entity.ref
      ? (this.ctx.rosterNames?.get(entity.ref) ?? [])
      : [];
    return [entity.surface, entity.name, ...recorded];
  }

  /**
   * The ends of a relation its claim does not name: code can't tell whether a claim states a tie,
   * but one that leaves out an end can't. Production tied al-Nuzayli to the Yemeni government
   * forces on "The operations involved fighter jets, drones, field artillery, rocket launchers and
   * sniper units" (findings.md §9, 22 Oct 2026), and on the first night live Tim Walz to Minnesota
   * on "Tim Walz said law enforcement should 'enforce state and local laws'" (findings.md §10).
   */
  unnamedEnds(r: Relation): string[] {
    const proposition = this.propositions.get(r.claim);
    if (proposition === undefined) {
      return [];
    }
    return [r.subject, r.object].filter((key) => {
      const names = this.namesOf(key);
      return names.length > 0 && !textNames(proposition, names);
    });
  }
}

/** Folds parts into their roots, merging their participants. */
const fold = (
  occurrences: ResolvedOccurrence[],
  rootOf: (key: string) => string
): ResolvedOccurrence[] =>
  occurrences
    .filter((o) => rootOf(o.key) === o.key)
    .map((o) => {
      const all = [
        ...o.participants,
        ...occurrences
          .filter((p) => p.key !== o.key && rootOf(p.key) === o.key)
          .flatMap((p) => p.participants),
      ];
      const participants = all.filter(
        (p, i) =>
          all.findIndex((q) => q.entity === p.entity && q.role === p.role) === i
      );
      return { ...o, participants, part_of: null };
    });

export const checkRead = (
  read: ReadSubmission,
  ctx: ReadContext
): ReadVerdict => {
  const check = new ReadChecker(read, ctx);
  check.keys();
  check.entities();
  const occurrences = read.occurrences.flatMap((o) => {
    const resolved = check.occurrence(o);
    return resolved ? [resolved] : [];
  });
  const rootOf = check.roots();
  check.claimed();
  const claims = read.claims.map((c) => check.claim(c));
  check.links(claims);
  check.relations();
  if (check.errors.length > 0) {
    return { ok: false, errors: check.errors };
  }
  return {
    ok: true,
    read: {
      ...read,
      occurrences: fold(occurrences, rootOf),
      claims: claims.map((c) => ({ ...c, occurrence: rootOf(c.occurrence) })),
      merged: Object.fromEntries(
        read.occurrences.flatMap((o) =>
          rootOf(o.key) === o.key ? [] : [[o.key, rootOf(o.key)]]
        )
      ),
    },
  };
};

// A sentence this short is a byline, a dateline or a caption, not reporting.
const SUBSTANTIVE_CHARS = 40;

/** Sentences no claim cites, other than bylines and the like: what the read may have missed. */
export const uncitedSentences = (
  read: ResolvedRead,
  sentences: DocumentSentence[]
): DocumentSentence[] => {
  const cited = new Set(
    read.claims.flatMap((c) => c.assertions.flatMap((a) => a.span.sentences))
  );
  return sentences.filter(
    (s) => !cited.has(s.n) && s.text.length >= SUBSTANTIVE_CHARS
  );
};
