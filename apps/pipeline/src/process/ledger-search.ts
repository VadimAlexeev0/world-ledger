import {
  assertion,
  claim,
  entity,
  entityAlias,
  event,
  eventDocument,
  eventEntity,
} from "@world-ledger/db/schema/ledger";
import type { EntityType } from "@world-ledger/db/schema/ledger";
import { nameKey } from "@world-ledger/ledger/keys";
import { defineTool } from "@world-ledger/llm/tools";
import type { LlmTool } from "@world-ledger/llm/tools";
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { AnyColumn, SQL } from "drizzle-orm";
import { z } from "zod";

import type { Services } from "../services";

// A quoted phrase, or a run of other characters.
const TERM = /"(?<phrase>[^"]+)"|(?<word>[^\s"]+)/gu;
const LIKE_SPECIAL = /[%_\\]/gu;
const MIN_TERM_CHARS = 2;
const MAX_TERMS = 6;
const ENTITY_RESULTS = 12;
const EVENT_RESULTS = 10;
const CLAIM_RESULTS = 15;
const NAMES_SHOWN = 6;
const EVENTS_SHOWN = 3;
const SUMMARY_CHARS = 240;
const DAY_MS = 86_400_000;
const ISO_DATE_CHARS = "yyyy-mm-dd".length;

export const searchInput = z.object({
  kind: z
    .enum(["entities", "events", "claims"])
    .describe(
      "entities: people, organizations, states, groups, places and instruments; events: happenings the ledger records; claims: propositions reports made about events"
    ),
  query: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'A few distinctive words: names, places, acts. One or two words must all appear; of more, at least half, and results holding the most come first. Matching ignores case and finds parts of words ("lithuan" finds Lithuania and Lithuanian); a phrase in double quotes counts as one word and must appear whole'
    ),
  country: z
    .string()
    .nullish()
    .describe(
      "ISO 3166-1 alpha-2 code to keep events and claims to one country, or null"
    ),
  from: z
    .string()
    .nullish()
    .describe("ISO date: only events and claims on or after it, or null"),
  to: z
    .string()
    .nullish()
    .describe("ISO date: only events and claims on or before it, or null"),
});

type SearchInput = z.infer<typeof searchInput>;

export interface FoundEntity {
  id: string;
  name: string;
  type: EntityType;
  description: string | null;
}

export interface SearchOptions {
  // Trials replay a placed document: what only it backs stays out of view.
  excludeDocument?: string;
  // Every entity a search returned, which a decision may then name.
  found?: Map<string, FoundEntity>;
}

const termsOf = (query: string) =>
  [...query.matchAll(TERM)]
    .map((m) => (m.groups?.phrase ?? m.groups?.word ?? "").trim())
    .filter((term) => term.length >= MIN_TERM_CHARS)
    .slice(0, MAX_TERMS);

const contains = (term: string) => `%${term.replaceAll(LIKE_SPECIAL, "\\$&")}%`;

const like = (column: SQL | AnyColumn, term: string) =>
  sql`${column} like ${contains(term)} escape '\\'`;

// One or two words must all appear; of more, at least half, so a query worded as a sentence
// still finds what holds its names. Results holding the most words come first.
const ALL_WORDS_UP_TO = 2;

const matching = (tests: SQL[]) => {
  const score = sql<number>`(${sql.join(
    tests.map((test) => sql`(case when ${test} then 1 else 0 end)`),
    sql` + `
  )})`;
  const needed =
    tests.length <= ALL_WORDS_UP_TO
      ? tests.length
      : Math.ceil(tests.length / 2);
  return { score, enough: sql`${score} >= ${needed}` };
};

// An alias key is lowercase without accents or punctuation, so each word of a term is looked for
// in one of the entity's names: "Erdoğan" finds "erdogan", "defence ministry" finds both orders.
const aliasHas = (entityId: SQL | AnyColumn, term: string) => {
  const words = nameKey(term).split(" ").filter(Boolean);
  if (words.length === 0) {
    return sql`0`;
  }
  return sql`exists (select 1 from ${entityAlias} where ${entityAlias.entityId} = ${entityId} and ${and(
    ...words.map((word) => like(sql`${entityAlias.aliasKey}`, word))
  )})`;
};

const dateOf = (
  value: string | null | undefined,
  endOfDay: boolean
): Date | null => {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return endOfDay && value.length <= ISO_DATE_CHARS
    ? new Date(parsed.getTime() + DAY_MS - 1)
    : parsed;
};

const shortDate = (date: Date) => date.toISOString().slice(0, ISO_DATE_CHARS);

const clip = (text: string, chars: number) =>
  text.length > chars ? `${text.slice(0, chars)}…` : text;

const searchEntities = async (
  { db }: Services,
  terms: string[],
  found: Map<string, FoundEntity> | undefined
): Promise<string> => {
  // Spelled out: in a select list drizzle drops the table name, and "id" would be ambiguous.
  const eventCount = sql<number>`(select count(*) from event_entity where event_entity.entity_id = entity.id)`;
  const { score, enough } = matching(
    terms.map(
      (term) =>
        sql`(${like(entity.name, term)} or ${like(sql`coalesce(${entity.description}, '')`, term)} or ${aliasHas(entity.id, term)})`
    )
  );
  const rows = await db
    .select({
      id: entity.id,
      name: entity.name,
      type: entity.type,
      description: entity.description,
      qid: entity.qid,
      events: eventCount,
    })
    .from(entity)
    .where(enough)
    .orderBy(desc(score), desc(eventCount))
    .limit(ENTITY_RESULTS);
  if (rows.length === 0) {
    return "No entities match.";
  }
  const ids = rows.map((r) => r.id);
  const [aliases, recent] = await Promise.all([
    db
      .select({ entityId: entityAlias.entityId, alias: entityAlias.alias })
      .from(entityAlias)
      .where(inArray(entityAlias.entityId, ids)),
    Promise.all(
      ids.map((id) =>
        db
          .select({ title: event.title, timeStart: event.timeStart })
          .from(eventEntity)
          .innerJoin(event, eq(event.id, eventEntity.eventId))
          .where(and(eq(eventEntity.entityId, id), isNull(event.mergedInto)))
          .orderBy(desc(event.timeStart))
          .limit(EVENTS_SHOWN)
      )
    ),
  ]);
  return rows
    .map((row, i) => {
      found?.set(row.id, row);
      const names = [
        ...new Set(
          aliases
            .filter((a) => a.entityId === row.id && a.alias !== row.name)
            .map((a) => a.alias)
        ),
      ].slice(0, NAMES_SHOWN);
      const latest = (recent[i] ?? [])
        .map((e) => `${shortDate(e.timeStart)} "${e.title}"`)
        .join("; ");
      return [
        `${row.id}: ${row.name} [${row.type}]${row.qid ? ` ${row.qid}` : ""}${row.description ? ` — ${row.description}` : ""}`,
        ...(names.length > 0 ? [`  also: ${names.join("; ")}`] : []),
        `  in ${row.events} events${latest ? `, latest: ${latest}` : ""}`,
      ].join("\n");
    })
    .join("\n");
};

const searchEvents = async (
  { db }: Services,
  terms: string[],
  input: SearchInput,
  exclude: string | undefined
): Promise<string> => {
  const from = dateOf(input.from, false);
  const to = dateOf(input.to, true);
  const { score, enough } = matching(
    terms.map(
      (term) =>
        sql`(${like(event.title, term)} or ${like(event.summary, term)} or ${like(sql`coalesce(${event.placeName}, '')`, term)} or exists (select 1 from ${eventEntity} where ${eventEntity.eventId} = ${event.id} and ${aliasHas(eventEntity.entityId, term)}))`
    )
  );
  const rows = await db
    .select({
      id: event.id,
      title: event.title,
      summary: event.summary,
      place: event.placeName,
      country: event.country,
      timeStart: event.timeStart,
      timePrecision: event.timePrecision,
      documents: event.documentCount,
    })
    .from(event)
    .where(
      and(
        isNull(event.mergedInto),
        input.country
          ? eq(event.country, input.country.toUpperCase())
          : undefined,
        from ? gte(event.timeStart, from) : undefined,
        to ? lte(event.timeStart, to) : undefined,
        exclude
          ? sql`exists (select 1 from ${eventDocument} where ${eventDocument.eventId} = ${event.id} and ${eventDocument.documentId} != ${exclude})`
          : undefined,
        enough
      )
    )
    .orderBy(desc(score), desc(event.timeStart))
    .limit(EVENT_RESULTS);
  if (rows.length === 0) {
    return "No events match.";
  }
  return rows
    .map(
      (row) =>
        `${row.id} [${shortDate(row.timeStart)}, ${row.timePrecision}] ${row.title} — ${[row.place, row.country].filter(Boolean).join(", ") || "place unknown"}, ${row.documents} documents\n  ${clip(row.summary, SUMMARY_CHARS)}`
    )
    .join("\n");
};

const searchClaims = async (
  { db }: Services,
  terms: string[],
  input: SearchInput,
  exclude: string | undefined
): Promise<string> => {
  const from = dateOf(input.from, false);
  const to = dateOf(input.to, true);
  const when = sql`coalesce(${claim.timeStart}, ${event.timeStart})`;
  const { score, enough } = matching(
    terms.map((term) => like(claim.proposition, term))
  );
  const rows = await db
    .select({
      id: claim.id,
      proposition: claim.proposition,
      eventId: event.id,
      title: event.title,
      when: sql<number>`${when}`,
    })
    .from(claim)
    .innerJoin(event, eq(event.id, claim.eventId))
    .where(
      and(
        isNull(event.mergedInto),
        isNull(claim.supersededBy),
        input.country
          ? eq(event.country, input.country.toUpperCase())
          : undefined,
        from ? sql`${when} >= ${from.getTime()}` : undefined,
        to ? sql`${when} <= ${to.getTime()}` : undefined,
        exclude
          ? sql`exists (select 1 from ${assertion} where ${assertion.claimId} = ${claim.id} and ${assertion.documentId} != ${exclude})`
          : undefined,
        enough
      )
    )
    .orderBy(desc(score), desc(claim.assertionCount), desc(when))
    .limit(CLAIM_RESULTS);
  if (rows.length === 0) {
    return "No claims match.";
  }
  return rows
    .map(
      (row) =>
        `${row.id} [${shortDate(new Date(row.when))}] on ${row.eventId} "${row.title}": ${row.proposition}`
    )
    .join("\n");
};

/**
 * Searches the ledger the way ripgrep searches files: words that must all appear, in entity
 * names and descriptions, event titles and summaries, or claim propositions. Lets a stage find
 * what retrieval by vectors and exact names missed before it decides an identity.
 */
export const searchLedgerTool = (
  services: Services,
  { excludeDocument, found }: SearchOptions = {}
): LlmTool =>
  defineTool({
    name: "search_ledger",
    description:
      "Search World Ledger's records the way ripgrep searches files. kind entities looks in entity names, every name reports have given them, and descriptions; kind events in event titles, summaries, places and participants' names; kind claims in claim propositions. Events and claims are written in English; entity names include other languages. Results give IDs; those holding the most query words come first, then the newest or most reported. Several searches can be made at once.",
    schema: searchInput,
    run: async (input) => {
      const terms = termsOf(input.query);
      if (terms.length === 0) {
        return "The query has no word of two or more characters.";
      }
      if (input.kind === "entities") {
        return await searchEntities(services, terms, found);
      }
      if (input.kind === "events") {
        return await searchEvents(services, terms, input, excludeDocument);
      }
      return await searchClaims(services, terms, input, excludeDocument);
    },
  });
