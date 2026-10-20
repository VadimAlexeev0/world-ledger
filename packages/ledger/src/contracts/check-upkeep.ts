import { relationTypes } from "../vocabulary";
import type { RelationStance } from "../vocabulary";
import { factEvidence, isQid } from "../wikidata";
import type { WikidataFact } from "../wikidata";
import type { CitableClaim } from "./check-profile";
import { RELATION_DATE } from "./entity-editor";
import type {
  Backing,
  DuplicateProposal,
  EditorMarker,
  NewRelation,
  RelationUpdate,
  UpkeepSubmission,
} from "./entity-editor";

// Code's half of relation upkeep and identity: every relation, claim, entity and Wikidata item the
// editor names must be one it was shown; a date must be in the evidence it cites; a relation keeps
// at least one backing claim; a new relation has the entity at one end. Code merges what it safely
// can (a "new" relation that already exists, an entry that changes nothing) and says so.

export interface UpkeepRelation {
  id: string;
  subjectId: string;
  type: string;
  objectId: string;
  from: string | null;
  to: string | null;
  backing: ReadonlyMap<string, RelationStance>;
}

export interface UpkeepEntity {
  id: string;
  name: string;
}

export interface UpkeepContext {
  entity: UpkeepEntity & { qid: string | null };
  // The entity's live relations.
  relations: ReadonlyMap<string, UpkeepRelation>;
  claims: ReadonlyMap<string, CitableClaim>;
  facts: ReadonlyMap<string, WikidataFact>;
  // Entities it may relate to or name as duplicates: those shown to the editor.
  entities: ReadonlyMap<string, UpkeepEntity>;
  // Wikidata items shown: matches for its name and search answers.
  qids: ReadonlySet<string>;
  // Every ledger ID shown, for markers.
  records: ReadonlySet<string>;
}

export interface ResolvedRelationUpdate {
  relation: string;
  // A date to set, or null to leave it as it is.
  from: string | null;
  to: string | null;
  // What the dates rest on: claim IDs and Wikidata fact IDs.
  datedBy: string[];
  add: Backing[];
  drop: string[];
}

export interface ResolvedNewRelation {
  subject: string;
  type: string;
  object: string;
  from: string | null;
  to: string | null;
  datedBy: string[];
  backing: Backing[];
  // Why a type outside the v1 list was used; set means flagged for the owner's second look.
  reason: string | null;
}

export interface ResolvedUpkeep {
  relations: ResolvedRelationUpdate[];
  newRelations: ResolvedNewRelation[];
  qid: string | null;
  duplicates: DuplicateProposal[];
  markers: EditorMarker[];
}

export type UpkeepCheck =
  | { ok: true; upkeep: ResolvedUpkeep; notes: string[] }
  | { ok: false; errors: string[] };

const LISTED = new Set<string>(relationTypes);
// Relations that hold the same both ways: Egypt allied with Saudi Arabia is Saudi Arabia allied
// with Egypt.
export const SYMMETRIC_TYPES = new Set([
  "allied_with",
  "at_war_with",
  "negotiates_with",
]);

export const relationTriple = (
  subject: string,
  type: string,
  object: string
): string => {
  const [a, b] =
    SYMMETRIC_TYPES.has(type) && object < subject
      ? [object, subject]
      : [subject, object];
  return `${a}|${type}|${b}`;
};

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const validDate = (date: string): boolean => {
  if (!RELATION_DATE.test(date)) {
    return false;
  }
  const [, month, day] = date.split("-").map(Number);
  return !(month && day) || day <= (DAYS_IN_MONTH[month - 1] ?? 0);
};

/** Whether `from` comes after `to`, compared as far as both are dated. */
const reversed = (from: string, to: string): boolean => {
  const n = Math.min(from.length, to.length);
  return from.slice(0, n) > to.slice(0, n);
};

class UpkeepChecker {
  readonly ctx: UpkeepContext;
  readonly errors: string[] = [];
  readonly notes: string[] = [];

  constructor(ctx: UpkeepContext) {
    this.ctx = ctx;
  }

  evidenceOf(cite: string): string | null {
    const claim = this.ctx.claims.get(cite);
    if (claim) {
      return `${claim.proposition} ${claim.time ?? ""}`;
    }
    const fact = this.ctx.facts.get(cite);
    return fact ? factEvidence(fact) : null;
  }

  /** The dates to set, each checked against the evidence cited for it. */
  dates(
    where: string,
    input: { from?: string | null; to?: string | null; dated_by: string[] }
  ): { from: string | null; to: string | null } {
    const from = input.from?.trim() || null;
    const to = input.to?.trim() || null;
    const given = [
      ["from", from],
      ["to", to],
    ].filter((d): d is [string, string] => d[1] !== null);
    if (given.length === 0) {
      return { from, to };
    }
    const evidence: string[] = [];
    for (const cite of input.dated_by) {
      const text = this.evidenceOf(cite);
      if (text === null) {
        this.errors.push(
          `${where}: dated_by cites ${cite}, which is neither a claim nor a Wikidata fact shown to you`
        );
      } else {
        evidence.push(text);
      }
    }
    if (input.dated_by.length === 0) {
      this.errors.push(
        `${where}: a date needs dated_by: the claim or Wikidata fact (Q…/P…) that gives it`
      );
    }
    for (const [field, date] of given) {
      if (!validDate(date)) {
        this.errors.push(
          `${where}: ${field} "${date}" is not a date; write "YYYY", "YYYY-MM" or "YYYY-MM-DD"`
        );
      } else if (
        evidence.length > 0 &&
        !evidence.some((text) => text.includes(date.slice(0, 4)))
      ) {
        this.errors.push(
          `${where}: ${field} ${date} is not in what dated_by cites (${input.dated_by.join(", ")}); date it only as far as a claim or fact gives it`
        );
      }
    }
    if (from && to && validDate(from) && validDate(to) && reversed(from, to)) {
      this.errors.push(`${where}: from ${from} is after to ${to}`);
    }
    return { from, to };
  }

  backing(where: string, list: Backing[]): Backing[] {
    const kept = new Map<string, Backing>();
    for (const b of list) {
      if (this.ctx.claims.has(b.claim)) {
        kept.set(b.claim, b);
      } else {
        this.errors.push(
          `${where}: ${b.claim} is not a claim shown to you; read_record its event to see its claims`
        );
      }
    }
    return [...kept.values()];
  }

  update(input: RelationUpdate, i: number): ResolvedRelationUpdate | null {
    const where = `relations[${i}]`;
    const relation = this.ctx.relations.get(input.relation);
    if (!relation) {
      this.errors.push(
        `${where}: ${input.relation} is not one of ${this.ctx.entity.name}'s relations; add a relation under new_relations`
      );
      return null;
    }
    const dates = this.dates(`${where} (${relation.id})`, input);
    const add = this.backing(where, input.add_backing).filter((b) => {
      const held = relation.backing.get(b.claim);
      return held !== b.stance;
    });
    const drop = [...new Set(input.drop_backing)].filter((id) => {
      if (!relation.backing.has(id)) {
        this.errors.push(
          `${where}: ${id} does not back or dispute ${relation.id}, so there is nothing to drop`
        );
        return false;
      }
      return !add.some((b) => b.claim === id);
    });
    const changed = new Set([...drop, ...add.map((b) => b.claim)]);
    const remaining = [...relation.backing.entries()].filter(
      ([id, stance]) => !changed.has(id) && stance === "backs"
    ).length;
    if (remaining + add.filter((b) => b.stance === "backs").length === 0) {
      this.errors.push(
        `${where}: ${relation.id} would have no claim backing it; to question the relation itself, raise a marker on it`
      );
    }
    const update: ResolvedRelationUpdate = {
      relation: relation.id,
      from: dates.from === relation.from ? null : dates.from,
      to: dates.to === relation.to ? null : dates.to,
      datedBy: input.dated_by,
      add,
      drop,
    };
    const changes =
      update.from !== null ||
      update.to !== null ||
      add.length > 0 ||
      drop.length > 0;
    if (!changes) {
      this.notes.push(`dropped ${where}, which changed nothing`);
      return null;
    }
    return update;
  }

  endName(id: string): UpkeepEntity | null {
    if (id === this.ctx.entity.id) {
      return this.ctx.entity;
    }
    return this.ctx.entities.get(id) ?? null;
  }

  added(input: NewRelation, i: number): ResolvedNewRelation | null {
    const where = `new_relations[${i}]`;
    const subject = this.endName(input.subject);
    const object = this.endName(input.object);
    for (const [end, id] of [
      [subject, input.subject],
      [object, input.object],
    ] as const) {
      if (!end) {
        this.errors.push(`${where}: ${id} is not an entity shown to you`);
      }
    }
    if (!(subject && object)) {
      return null;
    }
    if (subject.id === object.id) {
      this.errors.push(`${where}: a relation joins two different entities`);
      return null;
    }
    if (![subject.id, object.id].includes(this.ctx.entity.id)) {
      this.errors.push(
        `${where}: a new relation has ${this.ctx.entity.name} (${this.ctx.entity.id}) at one end; leave other entities' relations to their own editor`
      );
      return null;
    }
    const reason = input.reason?.trim() || null;
    if (!(LISTED.has(input.type) || reason)) {
      this.errors.push(
        `${where}: ${input.type} is not a listed type; use one of ${relationTypes.join(", ")}, or give the reason none fits`
      );
    }
    const backing = this.backing(where, input.backing);
    if (!backing.some((b) => b.stance === "backs")) {
      this.errors.push(
        `${where}: a new relation needs at least one claim that states it (stance backs)`
      );
    }
    const dates = this.dates(where, input);
    return {
      subject: subject.id,
      type: input.type,
      object: object.id,
      ...dates,
      datedBy: input.dated_by,
      backing,
      reason: LISTED.has(input.type) ? null : reason,
    };
  }

  /** A "new" relation the entity already has becomes an update of it. */
  existing(r: ResolvedNewRelation): UpkeepRelation | null {
    const triple = relationTriple(r.subject, r.type, r.object);
    for (const relation of this.ctx.relations.values()) {
      if (
        relationTriple(relation.subjectId, relation.type, relation.objectId) ===
        triple
      ) {
        return relation;
      }
    }
    return null;
  }

  qid(raw: string | null | undefined): string | null {
    const qid = raw?.trim() || null;
    const held = this.ctx.entity.qid;
    if (!qid || qid === held) {
      return null;
    }
    if (held) {
      this.errors.push(
        `qid: ${this.ctx.entity.name} already has Wikidata ID ${held}; if it is wrong, raise a marker on the entity instead`
      );
    } else if (!isQid(qid)) {
      this.errors.push(`qid: "${qid}" is not a Wikidata ID like Q42`);
    } else if (!this.ctx.qids.has(qid)) {
      this.errors.push(
        `qid: ${qid} was not shown to you; search_wikidata for the entity first`
      );
    }
    return qid;
  }

  duplicates(list: DuplicateProposal[]): DuplicateProposal[] {
    const kept = new Map<string, DuplicateProposal>();
    for (const [i, d] of list.entries()) {
      if (d.entity === this.ctx.entity.id) {
        this.errors.push(`duplicates[${i}]: that is the entity itself`);
      } else if (this.ctx.entities.has(d.entity)) {
        kept.set(d.entity, d);
      } else {
        this.errors.push(
          `duplicates[${i}]: ${d.entity} is not an entity shown to you`
        );
      }
    }
    return [...kept.values()];
  }

  markers(list: EditorMarker[]): EditorMarker[] {
    const known = (id: string) =>
      id === this.ctx.entity.id ||
      this.ctx.records.has(id) ||
      this.ctx.relations.has(id) ||
      this.ctx.entities.has(id) ||
      this.ctx.claims.has(id);
    return list.filter((m, i) => {
      if (!known(m.subject)) {
        this.errors.push(
          `markers[${i}]: ${m.subject} is not a ledger ID shown to you`
        );
        return false;
      }
      return true;
    });
  }

  check(input: UpkeepSubmission): UpkeepCheck {
    const updates = new Map<string, ResolvedRelationUpdate>();
    for (const [i, u] of input.relations.entries()) {
      if (updates.has(u.relation)) {
        this.errors.push(
          `relations[${i}]: ${u.relation} appears twice; give one entry per relation`
        );
        continue;
      }
      const update = this.update(u, i);
      if (update) {
        updates.set(update.relation, update);
      }
    }
    const created = new Map<string, ResolvedNewRelation>();
    for (const [i, n] of input.new_relations.entries()) {
      const r = this.added(n, i);
      if (!r) {
        continue;
      }
      const existing = this.existing(r);
      if (existing && !updates.has(existing.id)) {
        const add = r.backing.filter(
          (b) => existing.backing.get(b.claim) !== b.stance
        );
        updates.set(existing.id, {
          relation: existing.id,
          from: r.from && r.from !== existing.from ? r.from : null,
          to: r.to && r.to !== existing.to ? r.to : null,
          datedBy: r.datedBy,
          add,
          drop: [],
        });
        this.notes.push(
          `took new_relations[${i}] as an update of ${existing.id}, which it already is`
        );
      } else if (existing) {
        this.errors.push(
          `new_relations[${i}] is ${existing.id}, which relations already updates; give its backing there`
        );
      } else {
        const triple = relationTriple(r.subject, r.type, r.object);
        const twin = created.get(triple);
        if (twin) {
          twin.backing.push(
            ...r.backing.filter(
              (b) => !twin.backing.some((t) => t.claim === b.claim)
            )
          );
          this.notes.push(`merged new_relations[${i}] into its twin`);
        } else {
          created.set(triple, r);
        }
      }
    }
    const upkeep: ResolvedUpkeep = {
      relations: [...updates.values()],
      newRelations: [...created.values()],
      qid: this.qid(input.qid),
      duplicates: this.duplicates(input.duplicates),
      markers: this.markers(input.markers),
    };
    return this.errors.length > 0
      ? { ok: false, errors: this.errors }
      : { ok: true, upkeep, notes: this.notes };
  }
}

/** Relation upkeep and identity as the editor submitted them, checked and tidied. */
export const checkUpkeep = (
  input: UpkeepSubmission,
  ctx: UpkeepContext
): UpkeepCheck => new UpkeepChecker(ctx).check(input);

export const emptyUpkeep = (): ResolvedUpkeep => ({
  relations: [],
  newRelations: [],
  qid: null,
  duplicates: [],
  markers: [],
});
