import type {
  assertion,
  claim,
  claimRelation,
  entity,
  entityAlias,
  event,
  eventEntity,
  feedEntry,
  marker,
  relation,
  relationClaim,
  story,
} from "@world-ledger/db/schema/ledger";
import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import type { FileSubmission } from "@world-ledger/domain/contracts/reader";
import { isProperSurface, splitName } from "@world-ledger/domain/entity-names";
import { newId } from "@world-ledger/domain/ids";
import { identityKey, nameKey } from "@world-ledger/domain/keys";
import { recognisedName } from "@world-ledger/domain/places";
import { SPLITTER_VERSION } from "@world-ledger/domain/sentences";
import { impacts, relationTypes } from "@world-ledger/domain/vocabulary";
import type { Impact, SubjectKind } from "@world-ledger/domain/vocabulary";

import { probesOf } from "../events";
import type { OccurrenceProbe } from "../events";
import { contentWords } from "../text";
import { filedName } from "./types";
import type { Filing, Touched } from "./types";
import { relationKey } from "./view";
import type { KnownEntity, LedgerView } from "./view";

// The pure half of filing: a reader's result and the ledger as it is become the rows to write.
// Entities resolve at write time (a QID or an exact name and type already in the ledger is reused),
// so two documents read side by side still meet on one entity. Nothing here touches the database.

type Insert<T extends { $inferInsert: unknown }> = T["$inferInsert"];

export interface SearchRow {
  kind: "entity" | "story" | "event" | "claim";
  id: string;
  text: string;
}

export interface FilingRows {
  entities: Insert<typeof entity>[];
  aliases: Insert<typeof entityAlias>[];
  stories: Insert<typeof story>[];
  events: Insert<typeof event>[];
  participants: Insert<typeof eventEntity>[];
  claims: Insert<typeof claim>[];
  assertions: Insert<typeof assertion>[];
  claimRelations: Insert<typeof claimRelation>[];
  relations: Insert<typeof relation>[];
  relationClaims: Insert<typeof relationClaim>[];
  feed: Insert<typeof feedEntry>[];
  markers: Insert<typeof marker>[];
  search: SearchRow[];
}

export interface FilingPlan {
  rows: FilingRows;
  // Ledger entities that learn their Wikidata ID from this filing.
  qids: { id: string; qid: string }[];
  // Stories with a material update: their last material change moves to now.
  material: string[];
  ids: Record<string, string>;
  touched: Touched;
  impact: Record<string, Impact>;
  // Occurrences that open events, with their entities' ledger IDs, for the freshness check.
  probes: OccurrenceProbe[];
  notes: string[];
}

export type PlanResult =
  | { ok: true; plan: FilingPlan }
  | { ok: false; errors: string[]; gone: string[] };

type ReadEntity = ResolvedRead["entities"][number];
type Occurrence = ResolvedRead["occurrences"][number];
type OccurrenceDecision = FileSubmission["occurrences"][number];
type NewClaimDecision = Extract<
  FileSubmission["claims"][number],
  { decision: "new" }
>;

const KEY_KINDS: Record<string, SubjectKind> = {
  e: "entity",
  o: "event",
  c: "claim",
};
const PREFIX_KINDS: Record<string, SubjectKind> = {
  ent: "entity",
  ev: "event",
  st: "story",
  cl: "claim",
  rel: "relation",
  as: "assertion",
  tp: "topic",
};

const LISTED_TYPES = new Set<string>(relationTypes);
const PROPOSED = "proposed by the reader";
const AMBIGUOUS_PRIORITY = 2;

const higher = (a: Impact | undefined, b: Impact): Impact =>
  a && impacts.indexOf(a) >= impacts.indexOf(b) ? a : b;

/** The names a mention teaches its entity: its name, its proper surface, and both halves of "X (Y)". */
const namesOf = (e: ReadEntity): string[] => {
  const { name, aka } = splitName(e.name);
  const all = [name, aka, isProperSurface(e.surface) ? e.surface : null];
  return [
    ...new Set(all.filter((n): n is string => Boolean(n?.trim()))),
  ].filter((n) => identityKey(n));
};

const unique = (ids: Iterable<string>): string[] => [...new Set(ids)];

/** Whether a name shares a content word with any of an entity's names. */
const sharesWord = (name: string, names: string[]): boolean => {
  const words = new Set(names.flatMap((n) => contentWords(n)));
  return contentWords(name).some((w) => words.has(w));
};

/** 1 for an occurrence joining another's new story, which is placed after the one opening it. */
const joinsAnother = (d: OccurrenceDecision | undefined): number =>
  d?.decision === "new_story" && d.with ? 1 : 0;

const emptyRows = (): FilingRows => ({
  entities: [],
  aliases: [],
  stories: [],
  events: [],
  participants: [],
  claims: [],
  assertions: [],
  claimRelations: [],
  relations: [],
  relationClaims: [],
  feed: [],
  markers: [],
  search: [],
});

/**
 * The reader's entities with places under their internationally recognised names and Wikidata IDs
 * (packages/domain/src/places.ts): "Judea and Samaria" is filed as the West Bank, and keeps its
 * name as the place's alias. Claims and quotes keep the source's words.
 */
const recognised = (
  read: ResolvedRead,
  file: FileSubmission
): { read: ResolvedRead; file: FileSubmission } => {
  const chosen = new Map(
    file.entities.flatMap((d) =>
      d.decision === "new" ? [[d.key, d.qid] as const] : []
    )
  );
  const qids = new Map<string, string | null>();
  const entities = read.entities.map((e) => {
    if (e.type !== "place" || e.ref) {
      return e;
    }
    const { name, qid } = recognisedName(e.name, chosen.get(e.key) ?? null);
    qids.set(e.key, qid);
    return name === e.name ? e : { ...e, name };
  });
  return {
    read: { ...read, entities },
    file: {
      ...file,
      entities: file.entities.map((d) =>
        d.decision === "new" && qids.has(d.key)
          ? { ...d, qid: qids.get(d.key) ?? null }
          : d
      ),
    },
  };
};

class FilingPlanner {
  readonly filing: Filing;
  readonly view: LedgerView;
  readonly read: ResolvedRead;
  readonly file: FileSubmission;
  readonly idOf: (prefix: string) => string;
  readonly errors: string[] = [];
  readonly gone = new Set<string>();
  readonly notes: string[] = [];
  readonly rows = emptyRows();
  readonly qids: { id: string; qid: string }[] = [];
  readonly ids: Record<string, string> = {};
  // Entity key → ledger ID.
  readonly entityOf = new Map<string, string>();
  // Occurrence key → ledger story, and the impact each story gets.
  readonly storyOf = new Map<string, string>();
  readonly impact: Record<string, Impact> = {};
  readonly material = new Set<string>();
  readonly touchedClaims = new Set<string>();
  readonly touchedRelations = new Set<string>();
  // Entities this filing creates or names a QID for, so two mentions meet on one.
  readonly byQid = new Map<string, KnownEntity>();
  readonly byKey = new Map<string, KnownEntity[]>();
  // Ledger entities that learn a QID from this filing, and those already flagged as ambiguous.
  readonly learned = new Map<string, string>();
  readonly flagged = new Set<string>();
  readonly opened = new Set<string>();

  constructor(filing: Filing, view: LedgerView, idOf: (p: string) => string) {
    this.filing = filing;
    this.view = view;
    ({ read: this.read, file: this.file } = recognised(
      filing.result.read,
      filing.result.file
    ));
    this.idOf = idOf;
  }

  fail(error: string) {
    this.errors.push(error);
  }

  /** A ledger ID the filing names, as it is now; a gone one is an error. */
  live(id: string, where: string): string | null {
    const live = this.view.live.get(id);
    if (!live) {
      this.fail(`${where}: ${id} is no longer in the ledger`);
      this.gone.add(id);
      return null;
    }
    return live;
  }

  // Entities ------------------------------------------------------------------------------------

  /** A ledger entity the new one already is: by QID, else by exact name and type. */
  known(e: ReadEntity, qid: string | null): KnownEntity | null {
    const byQid = qid
      ? (this.view.byQid.get(qid) ?? this.byQid.get(qid))
      : undefined;
    if (byQid) {
      return byQid;
    }
    const key = identityKey(filedName(e.name));
    // The reader was shown these for this mention and filed it as new: each is another thing,
    // however the names match (architecture.md §4).
    const declined = this.filing.result.declined?.[e.key];
    // An entity with another QID, held or learned in this filing, is another thing of that name.
    const fits = (k: KnownEntity) => {
      const held = this.qidOf(k);
      return (
        k.type === e.type &&
        !(qid && held && held !== qid) &&
        !declined?.includes(k.id)
      );
    };
    const keyed = [
      ...(this.view.byKey.get(key) ?? []),
      ...(this.byKey.get(key) ?? []),
    ].filter(fits);
    // A key drops words such as "party", so it can join two things: "Congress Party" (India's)
    // and "Congress" (the US). The one carrying the very name filed comes first (9 Dec 2026).
    const plain = nameKey(filedName(e.name));
    const exact = keyed.filter((k) => k.names?.includes(plain));
    const matches = exact.length > 0 ? exact : keyed;
    const [first] = matches;
    if (first && matches.length > 1 && !this.flagged.has(first.id)) {
      this.flagged.add(first.id);
      this.rows.markers.push({
        id: this.idOf("mk"),
        subjectKind: "entity",
        subjectId: first.id,
        kind: "ambiguous_entity",
        origin: "rule",
        reason: `${e.key} "${e.name}" [${e.type}] matched ${matches.length} ledger entities by name; filed under the oldest`,
        evidence: {
          document: this.filing.doc.id,
          matches: matches.map((m) => m.id),
        },
        priority: AMBIGUOUS_PRIORITY,
      });
    }
    return first ?? null;
  }

  create(e: ReadEntity, qid: string | null): string {
    const id = this.idOf("ent");
    const name = filedName(e.name);
    this.rows.entities.push({
      id,
      type: e.type,
      name,
      nameKey: identityKey(name),
      qid,
      description: e.description ?? null,
    });
    for (const text of namesOf(e)) {
      this.rows.search.push({ kind: "entity", id, text });
    }
    const key = identityKey(name);
    this.byKey.set(key, [
      ...(this.byKey.get(key) ?? []),
      { id, type: e.type, qid },
    ]);
    return id;
  }

  newEntity(e: ReadEntity, qid: string | null): string {
    const found = this.known(e, qid);
    if (!found) {
      const id = this.create(e, qid);
      if (qid) {
        this.byQid.set(qid, { id, type: e.type, qid });
      }
      return id;
    }
    if (qid && !this.qidOf(found) && !this.byQid.has(qid)) {
      this.qids.push({ id: found.id, qid });
      this.learned.set(found.id, qid);
      this.byQid.set(qid, { ...found, qid });
    }
    return found.id;
  }

  qidOf(k: KnownEntity): string | null {
    return k.qid ?? this.learned.get(k.id) ?? null;
  }

  entities() {
    const decisions = new Map(this.file.entities.map((d) => [d.key, d]));
    for (const e of this.read.entities) {
      const d = decisions.get(e.key);
      let id: string | null = null;
      let referred = true;
      if (e.ref) {
        id = this.live(e.ref, e.key);
      } else if (d?.decision === "existing") {
        id = this.live(d.ref, e.key);
      } else {
        referred = false;
        id = this.newEntity(e, d?.decision === "new" ? d.qid : null);
      }
      if (!id) {
        continue;
      }
      this.entityOf.set(e.key, id);
      this.ids[e.key] = id;
      // A reference by ID can be wrong, or a metonym ("Washington" for the US government): its
      // wording becomes an alias only when it shares a word with a name the entity already has,
      // or the roster would offer the entity for every later mention of that word.
      const known = referred ? this.view.names.get(id) : undefined;
      const aliases = known
        ? namesOf(e).filter((n) => sharesWord(n, known))
        : namesOf(e);
      for (const alias of aliases) {
        this.rows.aliases.push({
          aliasKey: identityKey(alias),
          entityId: id,
          alias,
          language: this.filing.doc.language,
        });
      }
    }
  }

  // Stories and events --------------------------------------------------------------------------

  openStory(key: string, title: string): string {
    const id = this.idOf("st");
    this.rows.stories.push({ id, title });
    this.rows.search.push({ kind: "story", id, text: title });
    this.opened.add(key);
    return id;
  }

  openEvent(o: Occurrence, storyId: string): string {
    const id = this.idOf("ev");
    const place = o.place
      ? this.read.entities.find((e) => e.key === o.place)
      : undefined;
    this.rows.events.push({
      id,
      storyId,
      headline: o.headline,
      type: o.type,
      family: o.family,
      placeEntityId: o.place ? (this.entityOf.get(o.place) ?? null) : null,
      placeLabel: place ? filedName(place.name) : null,
      country: o.country ?? null,
      timeStart: new Date(o.time.start),
      timePrecision: o.time.precision,
      impact: o.impact,
      scheduled: o.scheduled,
      background: o.background,
    });
    this.rows.search.push({ kind: "event", id, text: o.headline });
    return id;
  }

  /** The event and story an occurrence is filed under, or null when its decision cannot hold. */
  place(
    o: Occurrence,
    d: OccurrenceDecision
  ): { eventId: string; storyId: string } | null {
    if (d.decision === "attach") {
      const eventId = this.live(d.event, o.key);
      const storyId = eventId ? this.view.storyOfEvent.get(eventId) : null;
      if (eventId && !storyId) {
        this.fail(
          `${o.key}: the story of ${d.event} is no longer in the ledger`
        );
        this.gone.add(d.event);
      }
      return eventId && storyId ? { eventId, storyId } : null;
    }
    if (d.decision === "new_event") {
      const storyId = this.live(d.story, o.key);
      return storyId ? { eventId: this.openEvent(o, storyId), storyId } : null;
    }
    if (d.with) {
      const storyId = this.opened.has(d.with) ? this.storyOf.get(d.with) : null;
      if (!storyId) {
        this.fail(`${o.key}.with: ${d.with} does not open a new story`);
        return null;
      }
      return { eventId: this.openEvent(o, storyId), storyId };
    }
    if (!d.story_title) {
      this.fail(`${o.key}: a new story needs a title`);
      return null;
    }
    const storyId = this.openStory(o.key, d.story_title);
    return { eventId: this.openEvent(o, storyId), storyId };
  }

  participants(o: Occurrence, eventId: string) {
    const all = [
      ...o.participants,
      ...(o.place ? [{ entity: o.place, role: "location" as const }] : []),
    ];
    const seen = new Set<string>();
    for (const p of all) {
      const entityId = this.entityOf.get(p.entity);
      const key = `${entityId} ${p.role}`;
      if (entityId && !seen.has(key)) {
        seen.add(key);
        this.rows.participants.push({ eventId, entityId, role: p.role });
      }
    }
  }

  occurrences() {
    const decisions = new Map(this.file.occurrences.map((d) => [d.key, d]));
    // Occurrences joining another's new story go after the one that opens it.
    const ordered = this.read.occurrences.toSorted(
      (a, b) =>
        joinsAnother(decisions.get(a.key)) - joinsAnother(decisions.get(b.key))
    );
    for (const o of ordered) {
      const d = decisions.get(o.key);
      if (!d) {
        this.fail(`${o.key}: the filing has no decision for it`);
        continue;
      }
      const placed = this.place(o, d);
      if (!placed) {
        continue;
      }
      this.ids[o.key] = placed.eventId;
      this.storyOf.set(o.key, placed.storyId);
      this.impact[placed.storyId] = higher(
        this.impact[placed.storyId],
        o.background ? "low" : o.impact
      );
      this.participants(o, placed.eventId);
    }
    for (const [merged, root] of Object.entries(this.read.merged)) {
      const id = this.ids[root];
      if (id) {
        this.ids[merged] = id;
      }
    }
  }

  // Claims --------------------------------------------------------------------------------------

  /** The outlet's entity, for an assertion with no actor made in the outlet's own name. */
  outletOf(label: string): string | null {
    const { outlet } = this.view;
    return outlet && identityKey(label) === outlet.key ? outlet.id : null;
  }

  /** The ledger entity a relay is, when the document names it as one of its entities. */
  relayEntity(label: string): string | null {
    const key = identityKey(label);
    const e = this.read.entities.find(
      (x) => identityKey(x.name) === key || identityKey(x.surface) === key
    );
    return e ? (this.entityOf.get(e.key) ?? null) : null;
  }

  sameAs(c: ResolvedRead["claims"][number], target: string, eventId: string) {
    const claimId = this.live(target, c.key);
    if (!claimId) {
      return null;
    }
    const of = this.view.eventOfClaim.get(claimId);
    if (of !== eventId) {
      this.fail(
        `${c.key}: ${target} is a claim of ${of ?? "an event no longer in the ledger"}, not of ${eventId}, where ${c.occurrence} is filed`
      );
      return null;
    }
    return claimId;
  }

  openClaim(c: ResolvedRead["claims"][number], eventId: string): string {
    const id = this.idOf("cl");
    this.rows.claims.push({
      id,
      eventId,
      proposition: c.proposition,
      modality: c.modality,
      central: c.central,
      selfAttested: c.self_attested,
      highImpact: c.high_impact ?? null,
      quantity: c.quantity
        ? {
            value: c.quantity.value,
            upper: c.quantity.upper ?? null,
            bound: c.quantity.bound,
            measure: c.quantity.measure,
          }
        : null,
      timeStart: c.time ? new Date(c.time.start) : null,
      timePrecision: c.time?.precision ?? null,
    });
    this.rows.search.push({ kind: "claim", id, text: c.proposition });
    return id;
  }

  rivals(claimId: string, rivals: NewClaimDecision["rivals"]) {
    for (const rival of rivals) {
      const other = this.view.live.get(rival.claim);
      if (!other) {
        this.notes.push(
          `dropped the rival ${rival.claim}, which is no longer in the ledger`
        );
      } else if (other !== claimId) {
        this.rows.claimRelations.push({
          claimId,
          otherClaimId: other,
          kind: rival.kind,
        });
        this.touchedClaims.add(other);
      }
    }
  }

  claims() {
    const decisions = new Map(this.file.claims.map((d) => [d.key, d]));
    const { doc } = this.filing;
    for (const c of this.read.claims) {
      const eventId = this.ids[c.occurrence];
      if (!eventId) {
        continue;
      }
      const d = decisions.get(c.key);
      const claimId =
        d?.decision === "same_as"
          ? this.sameAs(c, d.claim, eventId)
          : this.openClaim(c, eventId);
      if (!claimId) {
        continue;
      }
      this.ids[c.key] = claimId;
      this.touchedClaims.add(claimId);
      if (d?.decision === "new") {
        this.rivals(claimId, d.rivals);
      }
      for (const a of c.assertions) {
        this.rows.assertions.push({
          id: this.idOf("as"),
          claimId,
          documentId: doc.id,
          sourceId: doc.sourceId,
          actorEntityId: a.actor
            ? (this.entityOf.get(a.actor) ?? null)
            : this.outletOf(a.actor_label),
          actorLabel: a.actor_label,
          relayChain: a.via.map((label) => ({
            label,
            entityId: this.relayEntity(label),
          })),
          stance: a.stance,
          sentences: a.span.sentences,
          splitter: SPLITTER_VERSION,
          text: a.span.text,
          textEnglish: a.english ?? null,
          language: doc.language,
          start: a.span.start,
          end: a.span.end,
          quoted: a.span.quoted,
        });
      }
    }
    for (const link of this.read.claim_links) {
      const claimId = this.ids[link.claim];
      const otherClaimId = this.ids[link.other];
      if (claimId && otherClaimId && claimId !== otherClaimId) {
        this.rows.claimRelations.push({
          claimId,
          otherClaimId,
          kind: link.kind,
        });
      }
    }
  }

  // Relations -----------------------------------------------------------------------------------

  relations() {
    const decisions = new Map(this.file.relations.map((d) => [d.index, d]));
    const created = new Map<string, string>();
    for (const [i, r] of this.read.relations.entries()) {
      const d = decisions.get(i);
      const claimId = this.ids[r.claim];
      let relationId: string | null = null;
      if (d?.decision === "existing") {
        relationId = this.live(d.relation, `relations[${i}]`);
      } else {
        const subjectId = this.entityOf.get(r.subject);
        const objectId = this.entityOf.get(r.object);
        if (!(subjectId && objectId) || subjectId === objectId) {
          this.notes.push(
            `skipped relation ${i}: its two ends are ${subjectId === objectId ? "one entity" : "not both in the ledger"}`
          );
          continue;
        }
        const key = relationKey(subjectId, r.type, objectId);
        relationId = this.view.relations.get(key) ?? created.get(key) ?? null;
        if (!relationId) {
          relationId = this.idOf("rel");
          created.set(key, relationId);
          this.rows.relations.push({
            id: relationId,
            subjectId,
            type: r.type,
            objectId,
            validFrom: r.since ?? null,
            validTo: r.until ?? null,
            proposedReason: LISTED_TYPES.has(r.type)
              ? null
              : (r.reason ?? PROPOSED),
          });
        }
      }
      if (!(relationId && claimId)) {
        continue;
      }
      this.ids[`r${i}`] = relationId;
      this.touchedRelations.add(relationId);
      this.rows.relationClaims.push({ relationId, claimId, stance: r.stance });
    }
  }

  // The feed and markers ------------------------------------------------------------------------

  feed() {
    const decisions = new Map(this.file.occurrences.map((d) => [d.key, d]));
    const impactOf = new Map(
      this.read.occurrences.map((o) => [o.key, o.impact])
    );
    for (const u of this.file.updates) {
      const eventId = this.ids[u.occurrence];
      const storyId = this.storyOf.get(u.occurrence);
      if (!(eventId && storyId)) {
        continue;
      }
      this.rows.feed.push({
        id: this.idOf("up"),
        storyId,
        eventId,
        kind:
          decisions.get(u.occurrence)?.decision === "new_story"
            ? "new"
            : "development",
        headline: u.headline,
        claimIds: u.claims.flatMap((k) => {
          const id = this.ids[k];
          return id ? [id] : [];
        }),
        impact: impactOf.get(u.occurrence) ?? "low",
        sessionId: this.filing.sessionId,
      });
      this.material.add(storyId);
    }
  }

  subjectOf(subject: string): { kind: SubjectKind; id: string } | null {
    const local = this.ids[subject];
    const keyKind = KEY_KINDS[subject.charAt(0)];
    if (local && keyKind) {
      return { kind: keyKind, id: local };
    }
    const kind = PREFIX_KINDS[subject.split("_")[0] ?? ""];
    return kind ? { kind, id: this.view.live.get(subject) ?? subject } : null;
  }

  markers() {
    for (const m of this.file.markers) {
      const subject = this.subjectOf(m.subject);
      if (!subject) {
        this.notes.push(
          `dropped a marker on ${m.subject}, which is not a record`
        );
        continue;
      }
      this.rows.markers.push({
        id: this.idOf("mk"),
        subjectKind: subject.kind,
        subjectId: subject.id,
        kind: "note",
        origin: "model",
        reason: m.reason,
        evidence: {
          document: this.filing.doc.id,
          session: this.filing.sessionId,
        },
        priority: m.priority,
      });
    }
  }

  // The whole plan ------------------------------------------------------------------------------

  touched(): Touched {
    return {
      story: unique(this.storyOf.values()),
      event: unique(
        this.read.occurrences.flatMap((o) => {
          const id = this.ids[o.key];
          return id ? [id] : [];
        })
      ),
      claim: unique(this.touchedClaims),
      entity: unique(this.entityOf.values()),
      relation: unique(this.touchedRelations),
      document: [this.filing.doc.id],
    };
  }

  probes(): OccurrenceProbe[] {
    const opening = new Set(
      this.file.occurrences
        .filter((d) => d.decision !== "attach")
        .map((d) => d.key)
    );
    return probesOf(this.read, (key) => this.entityOf.get(key)).filter((p) =>
      opening.has(p.key)
    );
  }

  plan(): PlanResult {
    this.entities();
    this.occurrences();
    this.claims();
    this.relations();
    this.feed();
    this.markers();
    if (this.errors.length > 0) {
      return { ok: false, errors: this.errors, gone: [...this.gone] };
    }
    return {
      ok: true,
      plan: {
        rows: this.rows,
        qids: this.qids,
        material: [...this.material],
        ids: this.ids,
        touched: this.touched(),
        impact: this.impact,
        probes: this.probes(),
        notes: this.notes,
      },
    };
  }
}

/** The rows a filing writes, or why its references no longer hold. */
export const planFiling = (
  filing: Filing,
  view: LedgerView,
  idOf: (prefix: string) => string = newId
): PlanResult => new FilingPlanner(filing, view, idOf).plan();
