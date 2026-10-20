import type {
  CandidateClaim,
  CandidateEvent,
} from "@world-ledger/agent/reader/ports";
import type { Database } from "@world-ledger/db";
import type { ResolvedRead } from "@world-ledger/ledger/contracts/check-read";
import type { TimePrecision } from "@world-ledger/ledger/vocabulary";
import { sql } from "drizzle-orm";

import { windowMs } from "./clock";
import { liveIds } from "./live";
import { inList } from "./statements";
import { apart, contentWords, formatTime, ftsQuery, overlap } from "./text";

// Ledger events an occurrence may be: those sharing its entities within its time window, ranked by
// how many they share and then by closeness in time, plus those whose words match. Each is shown
// with its story and the claims nearest the occurrence's own.

export interface OccurrenceProbe {
  key: string;
  start: number;
  precision: TimePrecision;
  // Ledger IDs of its participants and place.
  entityIds: string[];
  // Content words of its claims, for ranking an event's claims.
  words: string[];
  // Its headline and central claims, for full-text search.
  text: string;
}

/** What to look for, per occurrence, given the ledger ID each entity key has (or none). */
export const probesOf = (
  read: ResolvedRead,
  entityOf: (key: string) => string | null | undefined
): OccurrenceProbe[] =>
  read.occurrences.map((o) => {
    const claims = read.claims.filter((c) => c.occurrence === o.key);
    const keys = [
      ...o.participants.map((p) => p.entity),
      ...(o.place ? [o.place] : []),
    ];
    const entityIds = keys.flatMap((key) => {
      const id = entityOf(key);
      return id ? [id] : [];
    });
    return {
      key: o.key,
      start: o.time.start,
      precision: o.time.precision,
      entityIds: [...new Set(entityIds)],
      words: [...new Set(claims.flatMap((c) => contentWords(c.proposition)))],
      text: [
        o.headline,
        ...claims.filter((c) => c.central).map((c) => c.proposition),
      ].join(" "),
    };
  });

// Why an event was offered: the entities it shares, and whether its words matched.
export interface EventPick {
  id: string;
  shared: string[];
  lexical: boolean;
}

export const MAX_EVENTS = 5;
// Places kept for word matches when entity matches would fill every place.
const LEXICAL_PLACES = 1;
const MAX_SHARING = 20;
const MAX_LEXICAL = 10;
const SEARCH_HITS = 40;
const MAX_CLAIMS = 8;
const MAX_NAMES = 3;

interface SharingRow {
  id: string;
  shared: string;
}

export interface SharingFilter {
  // Only these events.
  among?: readonly string[];
  // Only events created after this time (epoch ms).
  createdAfter?: number;
}

/** Live events sharing the probe's entities within its window, most shared and nearest first. */
export const eventsSharing = async (
  db: Database,
  probe: OccurrenceProbe,
  filter: SharingFilter = {}
): Promise<EventPick[]> => {
  if (probe.entityIds.length === 0 || filter.among?.length === 0) {
    return [];
  }
  const span = windowMs(probe.precision);
  const ids = inList(probe.entityIds);
  const among = filter.among
    ? sql`and e.id in ${inList(filter.among)}`
    : sql.empty();
  const after =
    filter.createdAfter === undefined
      ? sql.empty()
      : sql`and e.created_at > ${filter.createdAfter}`;
  const rows = await db.all<SharingRow>(sql`
    select e.id, json_group_array(distinct x.entity_id) as shared
    from (
      select event_id, entity_id from event_entity where entity_id in ${ids}
      union
      select id, place_entity_id from event where place_entity_id in ${ids}
    ) x
    join event e on e.id = x.event_id
    where e.merged_into is null and e.visibility != 'deleted'
      and e.time_start between ${probe.start - span} and ${probe.start + span}
      ${among} ${after}
    group by e.id
    order by count(distinct x.entity_id) desc, abs(e.time_start - ${probe.start}), e.id
    limit ${MAX_SHARING}`);
  return rows.map((row) => ({
    id: row.id,
    shared: JSON.parse(row.shared) as string[],
    lexical: false,
  }));
};

/** Live events in the probe's window whose headline or claims share its words, best first. */
const eventsByWords = async (
  db: Database,
  probe: OccurrenceProbe
): Promise<string[]> => {
  const query = ftsQuery(probe.text, "any");
  if (!query) {
    return [];
  }
  const span = windowMs(probe.precision);
  const rows = await db.all<{ id: string }>(sql`
    with hits as (
      select kind, id, rank from search
      where search match ${query} and kind in ('event', 'claim')
      order by rank limit ${SEARCH_HITS}
    )
    select e.id, min(h.rank) as best
    from hits h
    join event e on e.id = case h.kind
      when 'event' then h.id
      else (select c.event_id from claim c where c.id = h.id) end
    where e.merged_into is null and e.visibility != 'deleted'
      and e.time_start between ${probe.start - span} and ${probe.start + span}
    group by e.id
    order by best
    limit ${MAX_LEXICAL}`);
  return rows.map((row) => row.id);
};

/** At most five events: entity matches first, with a place kept for a word match. */
export const pickEvents = (
  sharing: EventPick[],
  lexical: string[]
): EventPick[] => {
  const words = lexical
    .filter((id) => !sharing.some((s) => s.id === id))
    .map((id) => ({ id, shared: [], lexical: true }));
  const first = sharing.slice(
    0,
    MAX_EVENTS - Math.min(LEXICAL_PLACES, words.length)
  );
  const rest = sharing.slice(first.length);
  return [...first, ...words, ...rest].slice(0, MAX_EVENTS);
};

/** The events to offer for each occurrence. */
export const findEvents = async (
  db: Database,
  probes: OccurrenceProbe[]
): Promise<Map<string, EventPick[]>> => {
  const found = await Promise.all(
    probes.map(async (probe) => {
      const [sharing, lexical] = await Promise.all([
        eventsSharing(db, probe),
        eventsByWords(db, probe),
      ]);
      return [probe.key, pickEvents(sharing, lexical)] as const;
    })
  );
  return new Map(found);
};

interface EventRow {
  id: string;
  storyId: string;
  headline: string;
  type: string;
  start: number;
  precision: TimePrecision;
  place: string | null;
}

interface ClaimRow {
  id: string;
  eventId: string;
  proposition: string;
  label: string | null;
  central: number;
  start: number | null;
  precision: TimePrecision | null;
}

interface AsserterRow {
  claimId: string;
  backers: string;
  deniers: string;
  outlets: number;
}

interface LoadedEvent extends EventRow {
  storyTitle: string;
  claims: ClaimRow[];
}

const loadEvents = async (
  db: Database,
  ids: string[]
): Promise<Map<string, LoadedEvent>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const [events, claims] = await Promise.all([
    db.all<EventRow>(sql`
      select id, story_id as storyId, headline, type, time_start as start,
        time_precision as precision, place_label as place
      from event where id in ${inList(ids)}`),
    db.all<ClaimRow>(sql`
      select id, event_id as eventId, proposition, label, central,
        time_start as start, time_precision as precision
      from claim
      where event_id in ${inList(ids)} and merged_into is null and visibility != 'deleted'
      order by created_at, id`),
  ]);
  const stories = await liveIds(db, "story", [
    ...new Set(events.map((e) => e.storyId)),
  ]);
  const liveStories = [...new Set(stories.values())].filter(
    (id): id is string => id !== null
  );
  const titled =
    liveStories.length > 0
      ? await db.all<{ id: string; title: string }>(
          sql`select id, title from story where id in ${inList(liveStories)}`
        )
      : [];
  const titles = new Map(titled.map((s) => [s.id, s.title]));
  return new Map(
    events.map((e) => {
      const storyId = stories.get(e.storyId) ?? e.storyId;
      return [
        e.id,
        {
          ...e,
          storyId,
          storyTitle: titles.get(storyId) ?? "",
          claims: claims.filter((c) => c.eventId === e.id),
        },
      ];
    })
  );
};

/** A few names from a JSON list, and how many more there are. */
const fewNames = (list: string): string => {
  const all = JSON.parse(list) as string[];
  const more =
    all.length > MAX_NAMES ? ` and ${all.length - MAX_NAMES} more` : "";
  return `${all.slice(0, MAX_NAMES).join(", ")}${more}`;
};

/** Who asserts each claim, briefly: actor labels and how many outlets carry it. */
export const assertersOf = async (
  db: Database,
  claimIds: string[]
): Promise<Map<string, string>> => {
  if (claimIds.length === 0) {
    return new Map();
  }
  const rows = await db.all<AsserterRow>(sql`
    select claim_id as claimId,
      json_group_array(distinct actor_label) filter (where stance != 'denies') as backers,
      json_group_array(distinct actor_label) filter (where stance = 'denies') as deniers,
      count(distinct source_id) as outlets
    from assertion
    where claim_id in ${inList(claimIds)} and visibility != 'deleted'
    group by claim_id`);
  return new Map(
    rows.map((row) => {
      const denied = JSON.parse(row.deniers) as string[];
      const outlets = `${row.outlets} outlet${row.outlets === 1 ? "" : "s"}`;
      return [
        row.claimId,
        `${fewNames(row.backers) || "no one"} (${outlets})${denied.length > 0 ? `; denied by ${fewNames(row.deniers)}` : ""}`,
      ];
    })
  );
};

/** An event's claims, those sharing the most words with the occurrence's claims first. */
const rankClaims = (claims: ClaimRow[], words: string[]): ClaimRow[] => {
  const wanted = new Set(words);
  return claims
    .map((claim, i) => ({
      claim,
      i,
      score: overlap(contentWords(claim.proposition), wanted),
    }))
    .toSorted(
      (a, b) =>
        b.score - a.score || b.claim.central - a.claim.central || a.i - b.i
    )
    .map((ranked) => ranked.claim);
};

/** Words of the event's headline that the occurrence also uses. */
const sharedWords = (event: LoadedEvent, probe: OccurrenceProbe): string[] => {
  const mine = new Set([...probe.words, ...contentWords(probe.text)]);
  return [
    ...new Set(contentWords(event.headline).filter((w) => mine.has(w))),
  ].slice(0, MAX_NAMES);
};

const why = (
  pick: EventPick,
  event: LoadedEvent,
  probe: OccurrenceProbe,
  names: ReadonlyMap<string, string>,
  prefix: string | null
): string => {
  const words = sharedWords(event, probe);
  const reasons = [
    prefix,
    pick.shared.length > 0
      ? `shares ${pick.shared.map((id) => names.get(id) ?? id).join(", ")}`
      : null,
    pick.lexical
      ? `words match${words.length > 0 ? ` (${words.join(", ")})` : ""}`
      : null,
    apart(probe.start, event.start),
  ];
  return reasons.filter(Boolean).join("; ");
};

export interface DescribeOptions {
  // Ledger entity names, for saying which entities an event shares.
  names: ReadonlyMap<string, string>;
  // Said first in every event's reason, e.g. that it was filed while the reader worked.
  prefix?: string;
}

/** The picked events, as the reader is shown them, by occurrence. */
export const describeEvents = async (
  db: Database,
  probes: OccurrenceProbe[],
  picks: ReadonlyMap<string, EventPick[]>,
  options: DescribeOptions
): Promise<Record<string, CandidateEvent[]>> => {
  const ids = [...new Set([...picks.values()].flat().map((p) => p.id))];
  const events = await loadEvents(db, ids);
  const shown = new Map<string, ClaimRow[]>();
  for (const probe of probes) {
    for (const pick of picks.get(probe.key) ?? []) {
      const event = events.get(pick.id);
      if (event) {
        shown.set(
          `${probe.key}:${pick.id}`,
          rankClaims(event.claims, probe.words).slice(0, MAX_CLAIMS)
        );
      }
    }
  }
  const asserters = await assertersOf(db, [
    ...new Set([...shown.values()].flat().map((c) => c.id)),
  ]);
  const claimOf = (c: ClaimRow): CandidateClaim => ({
    id: c.id,
    proposition: c.proposition,
    label: c.label,
    central: c.central === 1,
    asserters: asserters.get(c.id) ?? "no one",
    time: c.start === null ? null : formatTime(c.start, c.precision ?? "day"),
  });
  return Object.fromEntries(
    probes.map((probe) => [
      probe.key,
      (picks.get(probe.key) ?? []).flatMap((pick): CandidateEvent[] => {
        const event = events.get(pick.id);
        const claims = shown.get(`${probe.key}:${pick.id}`) ?? [];
        return event
          ? [
              {
                id: event.id,
                storyId: event.storyId,
                storyTitle: event.storyTitle,
                headline: event.headline,
                type: event.type,
                start: event.start,
                precision: event.precision,
                place: event.place,
                why: why(
                  pick,
                  event,
                  probe,
                  options.names,
                  options.prefix ?? null
                ),
                claims: claims.map(claimOf),
                moreClaims: event.claims.length - claims.length,
              },
            ]
          : [];
      }),
    ])
  );
};

/** Ledger names of entities, by ID. */
export const entityNames = async (
  db: Database,
  ids: string[]
): Promise<Map<string, string>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db.all<{ id: string; name: string }>(
    sql`select id, name from entity where id in ${inList(ids)}`
  );
  return new Map(rows.map((e) => [e.id, e.name]));
};
