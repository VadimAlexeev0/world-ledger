import { chunk } from "@world-ledger/db/limits";
import { entity, entityAlias, mention } from "@world-ledger/db/schema/ledger";
import type { EntityType } from "@world-ledger/db/schema/ledger";
import {
  familyTypes,
  isProperSurface,
  sameFamily,
  splitName,
} from "@world-ledger/ledger/entity-names";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { identityKey } from "@world-ledger/ledger/keys";
import { resolutionSchema } from "@world-ledger/ledger/stages";
import {
  RESOLVE_PROMPT_VERSION,
  RESOLVE_SYSTEM,
  buildResolvePrompt,
} from "@world-ledger/llm/prompts/resolve";
import type {
  ResolveCandidate,
  ResolveMention,
} from "@world-ledger/llm/prompts/resolve";
import { eq, inArray } from "drizzle-orm";

import { addMarker } from "../markers";
import { EUROPE } from "../placement";
import type { Services } from "../services";
import { suspectPair } from "../tasks/dedupe";
import { queryVectors, upsertVectors } from "../vectors";
import type { LoadedDocument } from "./document";
import { searchLedgerTool } from "./ledger-search";
import type { FoundEntity } from "./ledger-search";
import { searchWikidata } from "./wikidata";
import type { WikidataItem } from "./wikidata";

const VECTOR_CANDIDATES = 5;
// Entities found by the mention's surface or by one word of its name.
const NAME_CANDIDATES = 6;
const CENTRAL_ROLES = new Set(["actor", "target"]);
// A search and its answer, then perhaps a second look before deciding.
const RESOLVE_TOOL_ROUNDS = 2;

// A mention's name as the ledger files it, with any other name it gave in parentheses.
type Mention = VerifiedExtraction["mentions"][number] & { aka: string | null };

const withCleanName = (m: VerifiedExtraction["mentions"][number]): Mention => {
  const { name, aka } = splitName(m.name);
  return { ...m, name, aka };
};

const nameKeys = (m: Mention) =>
  [m.name, m.aka].filter((n): n is string => Boolean(n)).map(identityKey);

const MIN_TOKEN_CHARS = 3;
const NAME_PARTICLES = new Set(["al", "el", "bin", "ibn", "abu", "and", "for"]);

// Each distinctive word of a name is looked up as a name of its own: a report's "Abdel Fatteh
// El Sisi" finds the entity filed as "Sisi" in D1 at once, where a vector neighbour can lag
// minutes behind a report processed in parallel. Such matches are candidates, never identity.
const tokenKeys = (m: Mention) => [
  ...new Set(
    [m.name, m.aka, m.surface]
      .filter((n): n is string => Boolean(n))
      .flatMap((n) => identityKey(n).split(" "))
      .filter(
        (token) => token.length >= MIN_TOKEN_CHARS && !NAME_PARTICLES.has(token)
      )
  ),
];

export type MentionResolution = Record<string, string>;

export const entityText = (
  name: string,
  type: string,
  description: string | null
) => `${name} (${type})${description ? `: ${description}` : ""}`;

interface ExistingEntity {
  id: string;
  name: string;
  type: EntityType;
  description: string | null;
  qid: string | null;
}

const findByAliases = async (
  { db }: Services,
  mentions: Mention[]
): Promise<Map<string, ExistingEntity[]>> => {
  const keys = [
    ...new Set(
      mentions.flatMap((m) => [
        ...nameKeys(m),
        identityKey(m.surface),
        ...tokenKeys(m),
      ])
    ),
  ].filter(Boolean);
  const byKey = new Map<string, ExistingEntity[]>();
  if (keys.length === 0) {
    return byKey;
  }
  const batches = await Promise.all(
    chunk(keys).map((part) =>
      db
        .select({
          aliasKey: entityAlias.aliasKey,
          id: entity.id,
          name: entity.name,
          type: entity.type,
          description: entity.description,
          qid: entity.qid,
        })
        .from(entityAlias)
        .innerJoin(entity, eq(entity.id, entityAlias.entityId))
        .where(inArray(entityAlias.aliasKey, part))
    )
  );
  const rows = batches.flat();
  for (const { aliasKey, ...row } of rows) {
    byKey.set(aliasKey, [...(byKey.get(aliasKey) ?? []), row]);
  }
  return byKey;
};

// Code checks every ID the extractor gave: it must exist, and be of the mention's family.
const findLinked = async (
  { db }: Services,
  mentions: Mention[]
): Promise<Map<string, ExistingEntity>> => {
  const ids = [
    ...new Set(mentions.map((m) => m.entity).filter((id) => id !== null)),
  ];
  const batches = await Promise.all(
    chunk(ids).map((part) =>
      db
        .select({
          id: entity.id,
          name: entity.name,
          type: entity.type,
          description: entity.description,
          qid: entity.qid,
        })
        .from(entity)
        .where(inArray(entity.id, part))
    )
  );
  return new Map(batches.flat().map((e) => [e.id, e]));
};

const aliasMatches = (
  keys: string[],
  type: ExistingEntity["type"],
  byKey: Map<string, ExistingEntity[]>
): ExistingEntity[] => {
  const found = new Map<string, ExistingEntity>();
  for (const key of keys) {
    for (const candidate of byKey.get(key) ?? []) {
      if (sameFamily(candidate.type, type)) {
        found.set(candidate.id, candidate);
      }
    }
  }
  return [...found.values()];
};

// Only the mention's own name identifies it outright. A surface form ("Khan", "Moscow") can be
// another entity's name, so it only puts candidates before the model.
const exactMatches = (m: Mention, byKey: Map<string, ExistingEntity[]>) =>
  aliasMatches(nameKeys(m), m.type, byKey);

const surfaceMatches = (m: Mention, byKey: Map<string, ExistingEntity[]>) =>
  aliasMatches([identityKey(m.surface), ...tokenKeys(m)], m.type, byKey);

const OTHER_NAMES_SHOWN = 5;

// How reports have already named each candidate, so the model sees its spellings.
const namesOf = async (
  { db }: Services,
  ids: string[]
): Promise<Map<string, string[]>> => {
  const names = new Map<string, string[]>();
  if (ids.length === 0) {
    return names;
  }
  const rows = await db
    .select({ entityId: entityAlias.entityId, alias: entityAlias.alias })
    .from(entityAlias)
    .where(inArray(entityAlias.entityId, ids));
  for (const { entityId, alias } of rows) {
    const list = names.get(entityId) ?? [];
    if (list.length <= OTHER_NAMES_SHOWN) {
      list.push(alias);
      names.set(entityId, list);
    }
  }
  return names;
};

const gatherCandidates = async (
  services: Services,
  m: Mention,
  exact: ExistingEntity[]
): Promise<{
  candidates: ResolveCandidate[];
  wikidata: Map<string, WikidataItem>;
}> => {
  const { db, env } = services;
  const [vectorMatches, wikidataItems] = await Promise.all([
    queryVectors(
      env.AI,
      env.ENTITY_INDEX,
      entityText(m.name, m.type, m.description),
      {
        topK: VECTOR_CANDIDATES,
        filter: { kind: { $in: familyTypes(m.type) } },
      }
    ),
    searchWikidata(db, m.name),
  ]);
  const vectorIds = vectorMatches
    .map((v) => v.id)
    .filter((id) => !exact.some((e) => e.id === id));
  const vectorEntities =
    vectorIds.length > 0
      ? await db
          .select({
            id: entity.id,
            name: entity.name,
            type: entity.type,
            description: entity.description,
            qid: entity.qid,
          })
          .from(entity)
          .where(inArray(entity.id, vectorIds))
      : [];
  const ledger = [...exact, ...vectorEntities];
  const otherNames = await namesOf(
    services,
    ledger.map((e) => e.id)
  );
  const knownQids = new Set(ledger.map((e) => e.qid).filter(Boolean));
  const wikidata = new Map(
    wikidataItems.filter((w) => !knownQids.has(w.id)).map((w) => [w.id, w])
  );
  return {
    candidates: [
      ...ledger.map((e) => ({
        id: e.id,
        name: e.name,
        type: e.type,
        description: e.description,
        otherNames: (otherNames.get(e.id) ?? []).filter((n) => n !== e.name),
      })),
      ...[...wikidata.values()].map((w) => ({
        id: w.id,
        name: w.label,
        type: null,
        description: w.description,
        otherNames: [],
      })),
    ],
    wikidata,
  };
};

// Every new entity goes through the one registry, which rechecks names and Wikidata IDs (§6.4).
const createEntity = (
  { env }: Services,
  doc: LoadedDocument,
  m: Mention,
  item: WikidataItem | null
) =>
  env.ENTITY_REGISTRY.getByName("ledger", EUROPE).ensure({
    name: m.name,
    type: m.type,
    description: item?.description ?? m.description,
    qid: item?.id ?? null,
    aka: [m.aka, item?.label].filter(
      (n): n is string =>
        Boolean(n) && identityKey(n ?? "") !== identityKey(m.name)
    ),
    context: {
      surface: m.surface,
      documentId: doc.id,
      documentTitle: doc.title,
      sourceName: doc.sourceName,
    },
  });

const centralMentionKeys = (extraction: VerifiedExtraction): Set<string> =>
  new Set(
    extraction.occurrences.flatMap((o) =>
      o.participants
        .filter((p) => CENTRAL_ROLES.has(p.role))
        .map((p) => p.mention)
    )
  );

interface PendingMention {
  mention: Mention;
  candidates: ResolveCandidate[];
  wikidata: Map<string, WikidataItem>;
}

const decideMentions = async (
  services: Services,
  doc: LoadedDocument,
  pending: PendingMention[],
  found: Map<string, FoundEntity>
) => {
  if (pending.length === 0) {
    return [];
  }
  const output = await services.llm.run({
    stage: "resolve",
    promptVersion: RESOLVE_PROMPT_VERSION,
    system: RESOLVE_SYSTEM,
    prompt: buildResolvePrompt({
      documentTitle: doc.title,
      sourceName: doc.sourceName,
      mentions: pending.map((p): ResolveMention => ({
        key: p.mention.key,
        surface: p.mention.surface,
        name: p.mention.name,
        type: p.mention.type,
        description: p.mention.description,
        candidates: p.candidates,
      })),
    }),
    schema: resolutionSchema,
    refId: doc.id,
    tools: [searchLedgerTool(services, { found })],
    toolRounds: RESOLVE_TOOL_ROUNDS,
  });
  return output.decisions;
};

/**
 * The names a resolved mention adds to its entity. Its own name always; a surface form only when
 * it names something ("the government" does not) and no other entity goes by it: "Moscow" for the
 * Russian government stays the city's name, and one name never comes to point at two entities.
 */
const aliasesOf = (
  m: Mention,
  entityId: string,
  byKey: Map<string, ExistingEntity[]>,
  language: string | null
) => {
  const surfaceKey = identityKey(m.surface);
  const surfaceTaken = (byKey.get(surfaceKey) ?? []).some(
    (e) => e.id !== entityId
  );
  const names = [m.name, m.aka].filter((n): n is string => Boolean(n));
  return [
    ...names.map((alias) => ({ alias, language: "en" })),
    ...(isProperSurface(m.surface) && !surfaceTaken
      ? [{ alias: m.surface, language }]
      : []),
  ].map(({ alias, language: lang }) => ({
    entityId,
    alias,
    aliasKey: identityKey(alias),
    language: lang,
  }));
};

// A mention whose own name another entity of its family goes by may be that entity: the
// dedupe sweep judges the pair instead of the name pointing to both.
const suspectedPairs = (
  m: Mention,
  entityId: string,
  byKey: Map<string, ExistingEntity[]>
) =>
  [m.surface, m.name, m.aka]
    .filter((n): n is string => Boolean(n) && isProperSurface(n ?? ""))
    .flatMap((n) => byKey.get(identityKey(n)) ?? [])
    .filter((e) => e.id !== entityId && sameFamily(e.type, m.type))
    .map((e) => e.id);

const persistMentions = async (
  services: Services,
  doc: LoadedDocument,
  mentions: Mention[],
  resolution: MentionResolution,
  confidence: Record<string, "low" | "medium" | "high">,
  byKey: Map<string, ExistingEntity[]>
) => {
  const { db } = services;
  // Only a sure link teaches the ledger a name: as an alias it decides every later mention of that
  // name outright, as "Lithuania" once filed under Russia did and "Russia sanctions" under one US
  // act. A link the model was less sure of files the mention; the next report is judged afresh.
  const aliasRows = mentions.flatMap((m) => {
    const entityId = resolution[m.key];
    return entityId && confidence[m.key] === "high"
      ? aliasesOf(m, entityId, byKey, doc.language)
      : [];
  });
  for (const row of aliasRows.filter((r) => r.aliasKey)) {
    // oxlint-disable-next-line no-await-in-loop -- D1 caps bound parameters per statement
    await db.insert(entityAlias).values(row).onConflictDoNothing();
  }
  const pairs = new Set(
    mentions.flatMap((m) => {
      const entityId = resolution[m.key];
      return entityId
        ? suspectedPairs(m, entityId, byKey).map(
            (other) => `${entityId} ${other}`
          )
        : [];
    })
  );
  for (const pair of pairs) {
    const [x = "", y = ""] = pair.split(" ");
    // oxlint-disable-next-line no-await-in-loop -- rare: most names point to one entity
    await suspectPair(services, x, y);
  }
  for (const m of mentions) {
    // oxlint-disable-next-line no-await-in-loop -- D1 caps bound parameters per statement
    await db
      .insert(mention)
      .values({
        id: `${doc.id}:${m.key}`,
        documentId: doc.id,
        entityId: resolution[m.key] ?? null,
        surface: m.surface,
        type: m.type,
        confidence: confidence[m.key] ?? null,
      })
      .onConflictDoUpdate({
        target: mention.id,
        set: {
          entityId: resolution[m.key] ?? null,
          confidence: confidence[m.key] ?? null,
        },
      });
  }
};

const directMatch = (
  m: Mention,
  byKey: Map<string, ExistingEntity[]>,
  linked: Map<string, ExistingEntity>
): ExistingEntity | undefined => {
  // The extractor read the whole report when it filed the mention under a known entity.
  const known = m.entity ? linked.get(m.entity) : undefined;
  if (known && sameFamily(known.type, m.type)) {
    return known;
  }
  const exact = exactMatches(m, byKey);
  return exact.length === 1 ? exact[0] : undefined;
};

// Mentions the extractor filed under a known entity, or whose name only one entity goes by,
// resolve without the model; the rest are pending.
const resolveDirectly = (
  mentions: Mention[],
  byKey: Map<string, ExistingEntity[]>,
  linked: Map<string, ExistingEntity>,
  resolution: MentionResolution,
  confidence: Record<string, "low" | "medium" | "high">
): PendingMention[] => {
  const pending: PendingMention[] = [];
  for (const m of mentions) {
    const direct = directMatch(m, byKey, linked);
    if (direct) {
      resolution[m.key] = direct.id;
      confidence[m.key] = "high";
    } else {
      pending.push({ mention: m, candidates: [], wikidata: new Map() });
    }
  }
  return pending;
};

/** Links each mention to a canonical entity: aliases first, then Vectorize and Wikidata via the model. */
export const resolveMentions = async (
  services: Services,
  doc: LoadedDocument,
  extraction: VerifiedExtraction
): Promise<MentionResolution> => {
  const { db, env } = services;
  const resolution: MentionResolution = {};
  const confidence: Record<string, "low" | "medium" | "high"> = {};
  const mentions = extraction.mentions.map(withCleanName);
  if (mentions.length === 0) {
    return resolution;
  }

  const [byKey, linked] = await Promise.all([
    findByAliases(services, mentions),
    findLinked(services, mentions),
  ]);
  const pending = resolveDirectly(
    mentions,
    byKey,
    linked,
    resolution,
    confidence
  );

  await Promise.all(
    pending.map(async (entry) => {
      const gathered = await gatherCandidates(services, entry.mention, [
        ...new Map(
          [
            ...exactMatches(entry.mention, byKey),
            ...surfaceMatches(entry.mention, byKey).slice(0, NAME_CANDIDATES),
          ].map((e) => [e.id, e])
        ).values(),
      ]);
      entry.candidates = gathered.candidates;
      entry.wikidata = gathered.wikidata;
    })
  );

  const created: { id: string; m: Mention; description: string | null }[] = [];
  // Mentions without candidates go to the model too, which can search the ledger for them.
  const found = new Map<string, FoundEntity>();
  const decisions = await decideMentions(services, doc, pending, found);
  const decisionByKey = new Map(decisions.map((d) => [d.mention, d]));

  for (const entry of pending) {
    const { mention: m } = entry;
    const decision = decisionByKey.get(m.key);
    const allowed = new Set([
      ...entry.candidates.map((c) => c.id),
      ...[...found.values()]
        .filter((e) => sameFamily(e.type, m.type))
        .map((e) => e.id),
    ]);
    // Code rejects any choice that was neither offered nor found, or is of another family.
    const choice =
      decision && allowed.has(decision.choice) ? decision.choice : "new";
    confidence[m.key] = decision?.confidence ?? "medium";
    if (choice.startsWith("ent_")) {
      resolution[m.key] = choice;
    } else {
      // oxlint-disable-next-line no-await-in-loop -- sequential so one document never races itself on unique keys
      const result = await createEntity(
        services,
        doc,
        m,
        entry.wikidata.get(choice) ?? null
      );
      resolution[m.key] = result.id;
      if (result.created) {
        created.push({
          id: result.id,
          m,
          description: entry.wikidata.get(choice)?.description ?? m.description,
        });
      }
    }
    if (
      confidence[m.key] === "low" &&
      centralMentionKeys(extraction).has(m.key)
    ) {
      // oxlint-disable-next-line no-await-in-loop -- rare path
      await addMarker(db, {
        kind: "ambiguous_entity",
        targetType: "entity",
        targetId: resolution[m.key] ?? "",
        message: `"${m.surface}" in ${doc.sourceName} was linked with low confidence`,
        detail: {
          documentId: doc.id,
          alternatives: entry.candidates.map((c) => c.id),
        },
      });
    }
  }

  await persistMentions(services, doc, mentions, resolution, confidence, byKey);

  await upsertVectors(
    env.AI,
    env.ENTITY_INDEX,
    created.map(({ id, m, description }) => ({
      id,
      text: entityText(m.name, m.type, description),
      metadata: { kind: m.type },
    }))
  );
  return resolution;
};
