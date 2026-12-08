import type { ToolAnswer } from "@world-ledger/agents/reader/ports";
import type { Database } from "@world-ledger/db";
import type { TimePrecision } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { loadStories } from "./candidates";
import { inList } from "./statements";
import { formatTime, ftsQuery } from "./text";

// The search_ledger tool: full-text search over entities, stories, events and claims, every word
// required first and any word after, with results grouped by kind and each ID shown with a little
// context. Every ID shown is reported, so the filing may use it.

const LIMITS = { entity: 6, story: 6, event: 8, claim: 10 } as const;
type Kind = keyof typeof LIMITS;
const SEARCH_HITS = 120;

interface Hit {
  kind: string;
  id: string;
}

const hitsFor = (db: Database, query: string): Promise<Hit[]> =>
  db.all<Hit>(sql`
    select kind, id from search where search match ${query}
    order by rank limit ${SEARCH_HITS}`);

const byKind = (hits: Hit[]): Record<Kind, string[]> => {
  const grouped: Record<Kind, string[]> = {
    entity: [],
    story: [],
    event: [],
    claim: [],
  };
  for (const hit of hits) {
    if (hit.kind in grouped) {
      const list = grouped[hit.kind as Kind];
      if (!list.includes(hit.id)) {
        list.push(hit.id);
      }
    }
  }
  return grouped;
};

interface EntityRow {
  id: string;
  name: string;
  type: string;
  description: string | null;
  qid: string | null;
}

interface EventRow {
  id: string;
  headline: string;
  start: number;
  precision: TimePrecision;
  storyId: string;
  storyTitle: string;
}

interface ClaimRow {
  id: string;
  proposition: string;
  label: string | null;
  central: number;
  eventId: string;
}

const LIVE = sql.raw("merged_into is null and visibility != 'deleted'");

const ordered = <T extends { id: string }>(ids: string[], rows: T[]): T[] => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
};

const loadEntities = async (db: Database, ids: string[]) =>
  ids.length === 0
    ? []
    : ordered(
        ids,
        await db.all<EntityRow>(sql`
          select id, name, type, description, qid from entity
          where id in ${inList(ids)} and ${LIVE}`)
      );

export const loadEventLines = async (
  db: Database,
  ids: string[]
): Promise<EventRow[]> =>
  ids.length === 0
    ? []
    : ordered(
        ids,
        await db.all<EventRow>(sql`
          select e.id, e.headline, e.time_start as start, e.time_precision as precision,
            e.story_id as storyId, s.title as storyTitle
          from event e join story s on s.id = e.story_id
          where e.id in ${inList(ids)} and e.merged_into is null and e.visibility != 'deleted'`)
      );

const loadClaims = async (db: Database, ids: string[]) =>
  ids.length === 0
    ? []
    : ordered(
        ids,
        await db.all<ClaimRow>(sql`
          select id, proposition, label, central, event_id as eventId from claim
          where id in ${inList(ids)} and ${LIVE}`)
      );

export const eventLine = (e: EventRow): string =>
  `${e.id}: "${e.headline}" — ${formatTime(e.start, e.precision)} ${e.precision} · story ${e.storyId} "${e.storyTitle}"`;

const section = (title: string, lines: string[]): string[] =>
  lines.length > 0 ? [`${title}:`, ...lines.map((l) => `  ${l}`)] : [];

const answer = async (
  db: Database,
  hits: Hit[]
): Promise<ToolAnswer | null> => {
  const ids = byKind(hits);
  const [entities, stories, events, claims] = await Promise.all([
    loadEntities(db, ids.entity.slice(0, LIMITS.entity)),
    loadStories(db, ids.story.slice(0, LIMITS.story)),
    loadEventLines(db, ids.event.slice(0, LIMITS.event)),
    loadClaims(db, ids.claim.slice(0, LIMITS.claim)),
  ]);
  if (entities.length + stories.length + events.length + claims.length === 0) {
    return null;
  }
  const claimEvents = await loadEventLines(db, [
    ...new Set(claims.map((c) => c.eventId)),
  ]);
  const eventOf = new Map(claimEvents.map((e) => [e.id, e]));
  const text = [
    ...section(
      "Entities",
      entities.map(
        (e) =>
          `${e.id}: ${e.name} [${e.type}]${e.description ? ` — ${e.description}` : ""}${e.qid ? ` (${e.qid})` : ""}`
      )
    ),
    ...section(
      "Stories",
      stories.map(
        (s) =>
          `${s.id}: "${s.title}" — ${s.events} events, last change ${s.lastChange}`
      )
    ),
    ...section("Events", events.map(eventLine)),
    ...section(
      "Claims",
      claims.map((c) => {
        const e = eventOf.get(c.eventId);
        const tags = [c.central ? "central" : null, c.label ?? "unjudged"]
          .filter(Boolean)
          .join(", ");
        return `${c.id} [${tags}] ${c.proposition} — event ${c.eventId}${e ? ` "${e.headline}" (${formatTime(e.start, e.precision)})` : ""}`;
      })
    ),
  ].join("\n");
  const shownEvents = [...events, ...claimEvents].filter(
    (e, i, all) => all.findIndex((x) => x.id === e.id) === i
  );
  return {
    text,
    ids: [
      ...new Set([
        ...entities.map((e) => e.id),
        ...stories.map((s) => s.id),
        ...shownEvents.flatMap((e) => [e.id, e.storyId]),
        ...claims.map((c) => c.id),
      ]),
    ],
    events: shownEvents.map((e) => ({
      id: e.id,
      start: e.start,
      precision: e.precision,
      claims: null,
    })),
  };
};

/** Every word first; if nothing has them all, any of them. */
export const searchLedger = async (
  db: Database,
  query: string
): Promise<ToolAnswer> => {
  const all = ftsQuery(query, "all");
  if (!all) {
    return {
      text: `"${query}" has no words to search by; use one to three distinctive words.`,
      ids: [],
    };
  }
  const exact = await answer(db, await hitsFor(db, all));
  if (exact) {
    return exact;
  }
  const any = ftsQuery(query, "any");
  const loose =
    any && any !== all ? await answer(db, await hitsFor(db, any)) : null;
  return loose
    ? {
        ...loose,
        text: `Nothing has every word of "${query}"; these have some of them:\n${loose.text}`,
      }
    : { text: `Nothing in the ledger matches "${query}".`, ids: [] };
};
