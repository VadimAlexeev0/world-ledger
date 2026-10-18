import { entity, entityAlias } from "@world-ledger/db/schema/ledger";
import { familyTypes } from "@world-ledger/ledger/entity-names";
import { newId } from "@world-ledger/ledger/ids";
import { identityKey } from "@world-ledger/ledger/keys";
import { DurableObject } from "cloudflare:workers";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { mergeEntity } from "../corrections";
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

/**
 * Finds the entity a new mention names, or creates it, as the one writer of entity identity
 * (§6.4). A Wikidata ID is identity; otherwise the entity's name or another name for it already
 * held by an entity of the same family is. A match without a Wikidata ID takes the request's,
 * so the same thing reported with and without one stays one entity.
 */
export const ensureEntity = async (
  { db }: Services,
  request: EnsureEntityRequest
): Promise<EnsureEntityResult> => {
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

  ensure(request: EnsureEntityRequest): Promise<EnsureEntityResult> {
    return this.serialize(() =>
      ensureEntity(createServices(this.env), request)
    );
  }

  merge(request: EntityMergeRequest): Promise<{ correctionId: string }> {
    return this.serialize(() => mergeEntity(createServices(this.env), request));
  }
}
