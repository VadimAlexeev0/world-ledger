import { entity, entityAlias } from "@world-ledger/db/schema/ledger";
import { familyTypes } from "@world-ledger/ledger/entity-names";
import { newId } from "@world-ledger/ledger/ids";
import { identityKey } from "@world-ledger/ledger/keys";
import { resolutionSchema } from "@world-ledger/ledger/stages";
import {
  RESOLVE_PROMPT_VERSION,
  RESOLVE_SYSTEM,
  buildResolvePrompt,
} from "@world-ledger/llm/prompts/resolve";
import { DurableObject } from "cloudflare:workers";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";

import { mergeEntity } from "../corrections";
import { keyOfObjectName, ledgerEnv } from "../ledger-env";
import { createServices } from "../services";
import type { Services } from "../services";
import type {
  EnsureEntityRequest,
  EnsureEntityResult,
  EntityMergeRequest,
  EntityRegistryRpc,
} from "./rpc";
import { createSerializer } from "./serial";

interface Known {
  id: string;
  type: EnsureEntityRequest["type"];
  qid: string | null;
  nameKey: string;
}

// Same type first, then one already tied to Wikidata, then one filed under this very name.
const rank = (request: EnsureEntityRequest, key: string) => (k: Known) =>
  (k.type === request.type ? 4 : 0) +
  (k.qid ? 2 : 0) +
  (k.nameKey === key ? 1 : 0);

// Reports processed in parallel resolve within seconds of each other, before either's new entity
// reaches the vector index: only the registry sees both.
const RACE_WINDOW_MS = 10 * 60 * 1000;
const MIN_WORD_CHARS = 3;
// Words many names share, which say nothing about which thing a name is.
const GENERIC_WORDS = new Set([
  "act",
  "agency",
  "agreement",
  "air",
  "armed",
  "army",
  "authority",
  "bank",
  "city",
  "commission",
  "committee",
  "council",
  "court",
  "democratic",
  "department",
  "district",
  "east",
  "force",
  "forces",
  "foreign",
  "front",
  "government",
  "group",
  "international",
  "law",
  "military",
  "ministry",
  "movement",
  "national",
  "news",
  "north",
  "office",
  "party",
  "people",
  "police",
  "president",
  "prime",
  "minister",
  "province",
  "region",
  "republic",
  "royal",
  "service",
  "south",
  "state",
  "states",
  "treaty",
  "union",
  "united",
  "west",
]);

const distinctiveWords = (names: string[]): Set<string> =>
  new Set(
    names
      .flatMap((n) => identityKey(n).split(" "))
      .filter((w) => w.length >= MIN_WORD_CHARS && !GENERIC_WORDS.has(w))
  );

/**
 * An entity of the family created moments ago that the model confirms is the request's thing:
 * "Abdel Fatteh El Sisi" filed seconds before "Abdel Fatah al-Sisi" by a report processed in
 * parallel. Only names sharing a distinctive word are put to the model, so most creations make
 * no call; a failed call creates the entity, which the dedupe sweep can still catch.
 */
const sameAsRecent = async (
  { db, llm }: Services,
  request: EnsureEntityRequest
) => {
  const words = distinctiveWords([request.name, ...request.aka]);
  if (words.size === 0) {
    return null;
  }
  const recent = await db
    .select({
      id: entity.id,
      name: entity.name,
      type: entity.type,
      description: entity.description,
      qid: entity.qid,
    })
    .from(entity)
    .where(
      and(
        gt(entity.createdAt, new Date(Date.now() - RACE_WINDOW_MS)),
        inArray(entity.type, familyTypes(request.type))
      )
    );
  const rivals = recent.filter(
    (r) => !(request.qid && r.qid && r.qid !== request.qid)
  );
  if (rivals.length === 0) {
    return null;
  }
  const aliases = await db
    .select({ entityId: entityAlias.entityId, alias: entityAlias.alias })
    .from(entityAlias)
    .where(
      inArray(
        entityAlias.entityId,
        rivals.map((r) => r.id)
      )
    );
  const namesOf = (id: string) =>
    aliases.filter((a) => a.entityId === id).map((a) => a.alias);
  const near = rivals.filter((r) =>
    [...distinctiveWords([r.name, ...namesOf(r.id)])].some((w) => words.has(w))
  );
  if (near.length === 0) {
    return null;
  }
  try {
    const output = await llm.run({
      stage: "resolve",
      promptVersion: RESOLVE_PROMPT_VERSION,
      system: RESOLVE_SYSTEM,
      prompt: buildResolvePrompt({
        documentTitle: request.context.documentTitle,
        sourceName: request.context.sourceName,
        mentions: [
          {
            key: "m1",
            surface: request.context.surface,
            name: request.name,
            type: request.type,
            description: request.description ?? "",
            candidates: near.map((r) => ({
              id: r.id,
              name: r.name,
              type: r.type,
              description: r.description,
              otherNames: namesOf(r.id).filter((n) => n !== r.name),
            })),
          },
        ],
      }),
      schema: resolutionSchema,
      refId: request.context.documentId,
    });
    const [decision] = output.decisions;
    const match = near.find((r) => r.id === decision?.choice);
    return match && decision?.confidence !== "low" ? match : null;
  } catch (error) {
    console.error("registry race check failed", request.name, error);
    return null;
  }
};

/**
 * Finds the entity a new mention names, or creates it, as the one writer of entity identity
 * (§6.4). A Wikidata ID is identity; otherwise the entity's name or another name for it already
 * held by an entity of the same family is, and then an entity created moments ago that the model
 * confirms. A match without a Wikidata ID takes the request's, so the same thing reported with
 * and without one stays one entity.
 */
export const ensureEntity = async (
  services: Services,
  request: EnsureEntityRequest
): Promise<EnsureEntityResult> => {
  const { db } = services;
  if (request.qid) {
    const [byQid] = await db
      .select({ id: entity.id })
      .from(entity)
      .where(eq(entity.qid, request.qid))
      .limit(1);
    if (byQid) {
      return { id: byQid.id, created: false };
    }
  }
  const key = identityKey(request.name);
  const keys = [
    ...new Set([request.name, ...request.aka].map(identityKey).filter(Boolean)),
  ];
  const rows =
    keys.length > 0
      ? await db
          .selectDistinct({
            id: entity.id,
            type: entity.type,
            qid: entity.qid,
            nameKey: entity.nameKey,
          })
          .from(entityAlias)
          .innerJoin(entity, eq(entity.id, entityAlias.entityId))
          .where(
            and(
              inArray(entityAlias.aliasKey, keys),
              inArray(entity.type, familyTypes(request.type))
            )
          )
      : [];
  // Two different Wikidata IDs are two different things, whatever the names.
  const [match] = rows
    .filter((row) => !(request.qid && row.qid && row.qid !== request.qid))
    .toSorted((a, b) => rank(request, key)(b) - rank(request, key)(a));
  if (match) {
    if (request.qid && !match.qid) {
      await db
        .update(entity)
        .set({ qid: request.qid, updatedAt: new Date() })
        .where(and(eq(entity.id, match.id), isNull(entity.qid)));
    }
    return { id: match.id, created: false };
  }

  const parallel = await sameAsRecent(services, request);
  if (parallel) {
    if (request.qid && !parallel.qid) {
      await db
        .update(entity)
        .set({ qid: request.qid, updatedAt: new Date() })
        .where(and(eq(entity.id, parallel.id), isNull(entity.qid)));
    }
    return { id: parallel.id, created: false };
  }

  const id = newId("ent");
  const inserted = await db
    .insert(entity)
    .values({
      id,
      type: request.type,
      name: request.name,
      nameKey: key,
      qid: request.qid,
      description: request.description,
    })
    .onConflictDoNothing()
    .returning({ id: entity.id });
  if (inserted.length === 0) {
    const [existing] = await db
      .select({ id: entity.id })
      .from(entity)
      .where(
        request.qid
          ? eq(entity.qid, request.qid)
          : and(
              eq(entity.type, request.type),
              eq(entity.nameKey, key),
              isNull(entity.qid)
            )
      )
      .limit(1);
    if (!existing) {
      throw new Error(`Entity ${request.name} could not be created or found`);
    }
    return { id: existing.id, created: false };
  }
  // The names are written here, inside the one writer, so the next request already sees them.
  for (const alias of [request.name, ...request.aka]) {
    // oxlint-disable-next-line no-await-in-loop -- a name and at most a few others
    await db
      .insert(entityAlias)
      .values({
        entityId: id,
        alias,
        aliasKey: identityKey(alias),
        language: "en",
      })
      .onConflictDoNothing();
  }
  return { id, created: true };
};

/** One for the whole ledger (D25's pattern for entities): creating and merging entities never race. */
export class EntityRegistry
  extends DurableObject<Env>
  implements EntityRegistryRpc
{
  private readonly serialize = createSerializer();

  // A version's objects are named under its key, so each one works on its own version's ledger.
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, ledgerEnv(env, keyOfObjectName(ctx.id.name)));
  }

  ensure(request: EnsureEntityRequest): Promise<EnsureEntityResult> {
    return this.serialize(() =>
      ensureEntity(createServices(this.env), request)
    );
  }

  merge(request: EntityMergeRequest): Promise<{ correctionId: string }> {
    return this.serialize(() => mergeEntity(createServices(this.env), request));
  }
}
