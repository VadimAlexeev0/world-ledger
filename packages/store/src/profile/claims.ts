import type {
  ClaimTie,
  DossierClaim,
} from "@world-ledger/agents/entity-editor/ports";
import type { Database } from "@world-ledger/db";
import { distinctiveWords } from "@world-ledger/domain/entity-names";
import { identityKey, nameKey } from "@world-ledger/domain/keys";
import type {
  EntityType,
  TimePrecision,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { inList } from "../statements";
import { formatTime } from "../text";

// The claims an entity editor sees: those about the entity, ranked by how closely they concern it.
// A claim it asserts, one that names it, and one backing its relations come first; then the central
// claims of events where it acts or is acted on. Claims of its events that are about something else
// (one long article can give an event a hundred claims) stay out.

export interface ClaimRow {
  id: string;
  eventId: string;
  proposition: string;
  modality: string;
  label: TrustLabel | null;
  central: number;
  start: number | null;
  precision: TimePrecision | null;
  eventStart: number;
  eventPrecision: TimePrecision;
  role: string | null;
}

// The claims shown in the dossier; more are a read_record away.
export const MAX_DOSSIER_CLAIMS = 60;
// Claims read per entity before ranking: a cap on a very busy entity's events.
const MAX_CANDIDATE_CLAIMS = 1500;
const ACTIVE_ROLES = new Set(["actor", "target"]);

const SCORES: Record<ClaimTie, number> = {
  asserts: 4,
  backs_relation: 4,
  named: 3,
  acts: 2,
  event: 0,
};

/** Live claims by ID, with their event's time, for the dossier or a tool's answer. */
export const loadClaimRows = (
  db: Database,
  ids: readonly string[]
): Promise<ClaimRow[]> =>
  ids.length === 0
    ? Promise.resolve([])
    : db.all<ClaimRow>(sql`
        select c.id, c.event_id as eventId, c.proposition, c.modality, c.label, c.central,
          c.time_start as start, c.time_precision as precision,
          e.time_start as eventStart, e.time_precision as eventPrecision, null as role
        from claim c join event e on e.id = c.event_id
        where c.id in ${inList(ids)} and c.merged_into is null and c.visibility != 'deleted'`);

/** Live claims of the events an entity takes part in, with its part in each. */
export const claimsOfEvents = (
  db: Database,
  entityId: string
): Promise<ClaimRow[]> =>
  db.all<ClaimRow>(sql`
    with roles as (
      select event_id, min(case role when 'actor' then 0 when 'target' then 1 else 2 end) as rank
      from (
        select event_id, role from event_entity where entity_id = ${entityId}
        union all select id, 'location' from event where place_entity_id = ${entityId}
      ) group by event_id
    )
    select c.id, c.event_id as eventId, c.proposition, c.modality, c.label, c.central,
      c.time_start as start, c.time_precision as precision,
      e.time_start as eventStart, e.time_precision as eventPrecision,
      case r.rank when 0 then 'actor' when 1 then 'target' else 'other' end as role
    from roles r
    join event e on e.id = r.event_id
    join claim c on c.event_id = e.id
    where e.merged_into is null and e.visibility != 'deleted'
      and c.merged_into is null and c.visibility != 'deleted'
    order by e.time_start desc, c.central desc, c.created_at
    limit ${MAX_CANDIDATE_CLAIMS}`);

/** Claims the entity itself asserts. */
export const assertedBy = async (
  db: Database,
  entityId: string
): Promise<Set<string>> => {
  const rows = await db.all<{ id: string }>(sql`
    select distinct claim_id as id from assertion
    where actor_entity_id = ${entityId} and visibility != 'deleted' and stance != 'denies'`);
  return new Set(rows.map((r) => r.id));
};

/** Whether a proposition names the entity: a distinctive word of a name, or a word built on one. */
export const namesEntity = (
  proposition: string,
  words: ReadonlySet<string>
): boolean =>
  identityKey(proposition)
    .split(" ")
    .some(
      (w) =>
        words.has(w) || [...words].some((n) => n.length >= 5 && w.startsWith(n))
    );

/**
 * The words that name it in a claim. A person is named by surname: given names ("Abdel",
 * "Mohammed") are shared by too many people to say who a claim is about.
 */
export const nameWords = (names: string[], type: EntityType): Set<string> =>
  type === "person"
    ? distinctiveWords(names.map((n) => nameKey(n).split(" ").at(-1) ?? ""))
    : distinctiveWords(names);

/** The ties of a claim to the entity, strongest first. */
const tiesOf = (
  row: ClaimRow,
  facts: {
    asserted: ReadonlySet<string>;
    backing: ReadonlySet<string>;
    words: ReadonlySet<string>;
  }
): ClaimTie[] => {
  const ties: ClaimTie[] = [];
  if (facts.asserted.has(row.id)) {
    ties.push("asserts");
  }
  if (facts.backing.has(row.id)) {
    ties.push("backs_relation");
  }
  if (namesEntity(row.proposition, facts.words)) {
    ties.push("named");
  }
  if (row.role && ACTIVE_ROLES.has(row.role)) {
    ties.push("acts");
  }
  return ties.length > 0 ? ties : ["event"];
};

const scoreOf = (row: ClaimRow, ties: ClaimTie[]): number =>
  Math.max(...ties.map((t) => SCORES[t])) + (row.central ? 1 : 0);

/** Whether a claim belongs in the dossier at all. */
const concerns = (row: ClaimRow, ties: ClaimTie[]): boolean =>
  ties.some(
    (t) => t === "asserts" || t === "backs_relation" || t === "named"
  ) ||
  (ties.includes("acts") && row.central === 1);

export const timeOf = (row: ClaimRow): string =>
  row.start === null
    ? formatTime(row.eventStart, row.eventPrecision)
    : formatTime(row.start, row.precision ?? "day");

interface VoiceRow {
  claimId: string;
  actor: string;
  outlet: string;
  stance: string;
}

export interface Voices {
  parties: string[];
  outlets: string[];
  deniers: string[];
}

/**
 * Who stands behind each claim: the outlets that carry it, and the parties that assert or back it.
 * An assertion whose actor is an outlet (its own or another's) is reporting, not a party's word.
 */
export const voicesOf = async (
  db: Database,
  claimIds: string[]
): Promise<Map<string, Voices>> => {
  if (claimIds.length === 0) {
    return new Map();
  }
  const rows = await db.all<VoiceRow>(sql`
    select a.claim_id as claimId, a.actor_label as actor, s.name as outlet, a.stance
    from assertion a join source s on s.id = a.source_id
    where a.claim_id in ${inList(claimIds)} and a.visibility != 'deleted'
    order by a.created_at`);
  const voices = new Map<string, Voices>();
  for (const id of claimIds) {
    const own = rows.filter((r) => r.claimId === id);
    const outlets = [...new Set(own.map((r) => r.outlet))];
    const outletKeys = new Set(outlets.map((o) => nameKey(o)));
    const actors = (deny: boolean) => [
      ...new Set(
        own
          .filter(
            (r) =>
              (r.stance === "denies") === deny &&
              (deny || !outletKeys.has(nameKey(r.actor)))
          )
          .map((r) => r.actor)
      ),
    ];
    voices.set(id, { parties: actors(false), outlets, deniers: actors(true) });
  }
  return voices;
};

export const toDossierClaims = async (
  db: Database,
  rows: ClaimRow[],
  ties: Map<string, ClaimTie[]>
): Promise<DossierClaim[]> => {
  const voices = await voicesOf(
    db,
    rows.map((r) => r.id)
  );
  return rows.map((row) => ({
    id: row.id,
    proposition: row.proposition,
    modality: row.modality,
    label: row.label,
    central: row.central === 1,
    time: timeOf(row),
    eventId: row.eventId,
    ties: ties.get(row.id) ?? [],
    parties: voices.get(row.id)?.parties ?? [],
    outlets: voices.get(row.id)?.outlets ?? [],
    deniers: voices.get(row.id)?.deniers ?? [],
  }));
};

export interface RankedClaims {
  claims: ClaimRow[];
  ties: Map<string, ClaimTie[]>;
  more: number;
}

/**
 * The claims about an entity, most telling first: those it asserts, those backing its relations,
 * those that name it, then central claims of events where it acts. Ties break newest first.
 */
export const rankClaims = (
  rows: ClaimRow[],
  facts: {
    asserted: ReadonlySet<string>;
    backing: ReadonlySet<string>;
    words: ReadonlySet<string>;
  },
  limit = MAX_DOSSIER_CLAIMS
): RankedClaims => {
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  const scored = unique.flatMap((row, i) => {
    const ties = tiesOf(row, facts);
    return concerns(row, ties)
      ? [{ row, ties, i, score: scoreOf(row, ties) }]
      : [];
  });
  const ranked = scored.toSorted(
    (a, b) =>
      b.score - a.score ||
      (b.row.start ?? b.row.eventStart) - (a.row.start ?? a.row.eventStart) ||
      a.i - b.i
  );
  const kept = ranked.slice(0, limit);
  return {
    // Shown newest first, so the dossier reads as a timeline of what concerns it.
    claims: kept
      .toSorted(
        (a, b) =>
          (b.row.start ?? b.row.eventStart) -
            (a.row.start ?? a.row.eventStart) || a.i - b.i
      )
      .map((k) => k.row),
    ties: new Map(kept.map((k) => [k.row.id, k.ties])),
    more: ranked.length - kept.length,
  };
};
