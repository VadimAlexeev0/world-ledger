import {
  entity,
  entityAlias,
  entityPair,
  event,
  eventEntity,
  mention,
} from "@world-ledger/db/schema/ledger";
import { sameFamily } from "@world-ledger/ledger/entity-names";
import { identityKey } from "@world-ledger/ledger/keys";
import { dedupeSchema } from "@world-ledger/ledger/stages";
import type { DedupeDecision } from "@world-ledger/ledger/stages";
import {
  DEDUPE_PROMPT_VERSION,
  DEDUPE_SYSTEM,
  buildDedupePrompt,
} from "@world-ledger/llm/prompts/dedupe";
import type { DedupeEntity } from "@world-ledger/llm/prompts/dedupe";
import { and, asc, count, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { addMarker } from "../markers";
import { EUROPE } from "../placement";
import type { Services } from "../services";
import { isOverBudget } from "./budget";

// One call judges this many pairs; the rest wait for the next run.
const PAIRS_PER_RUN = 12;
const NAMES_SHOWN = 8;
const EVENTS_SHOWN = 4;

const sortedPair = (x: string, y: string) =>
  x < y ? { entityA: x, entityB: y } : { entityA: y, entityB: x };

/** Two entities of one family that some name points to both of become a pair to judge. */
export const collectSharedNames = async ({ db }: Services): Promise<number> => {
  const other = alias(entityAlias, "other_alias");
  const otherEntity = alias(entity, "other_entity");
  const rows = await db
    .selectDistinct({
      a: entityAlias.entityId,
      aType: entity.type,
      b: other.entityId,
      bType: otherEntity.type,
    })
    .from(entityAlias)
    .innerJoin(
      other,
      and(
        eq(other.aliasKey, entityAlias.aliasKey),
        gt(other.entityId, entityAlias.entityId)
      )
    )
    .innerJoin(entity, eq(entity.id, entityAlias.entityId))
    .innerJoin(otherEntity, eq(otherEntity.id, other.entityId))
    .leftJoin(
      entityPair,
      and(
        eq(entityPair.entityA, entityAlias.entityId),
        eq(entityPair.entityB, other.entityId)
      )
    )
    .where(isNull(entityPair.entityA));
  const pairs = rows.filter((r) => sameFamily(r.aType, r.bType));
  for (const { a, b } of pairs) {
    // oxlint-disable-next-line no-await-in-loop -- a handful per run once the backlog is judged
    await db
      .insert(entityPair)
      .values({ entityA: a, entityB: b })
      .onConflictDoNothing();
  }
  return pairs.length;
};

/** A pair the resolver noticed: a mention's name already belongs to another entity of its family. */
export const suspectPair = ({ db }: Services, x: string, y: string) =>
  db.insert(entityPair).values(sortedPair(x, y)).onConflictDoNothing();

interface Profile extends DedupeEntity {
  id: string;
  createdAt: Date;
  aliasKeys: Map<string, string>;
}

const loadProfiles = async (
  { db }: Services,
  ids: string[]
): Promise<Map<string, Profile>> => {
  const [rows, aliases, counts, events] = await Promise.all([
    db.select().from(entity).where(inArray(entity.id, ids)),
    db
      .select({
        entityId: entityAlias.entityId,
        alias: entityAlias.alias,
        aliasKey: entityAlias.aliasKey,
      })
      .from(entityAlias)
      .where(inArray(entityAlias.entityId, ids)),
    db
      .select({ entityId: mention.entityId, mentions: count() })
      .from(mention)
      .where(inArray(mention.entityId, ids))
      .groupBy(mention.entityId),
    Promise.all(
      ids.map((id) =>
        db
          .select({
            entityId: eventEntity.entityId,
            title: event.title,
            role: eventEntity.role,
          })
          .from(eventEntity)
          .innerJoin(event, eq(event.id, eventEntity.eventId))
          .where(eq(eventEntity.entityId, id))
          .orderBy(desc(event.lastMaterialAt))
          .limit(EVENTS_SHOWN)
      )
    ),
  ]);
  const profiles = new Map<string, Profile>();
  for (const row of rows) {
    const own = aliases.filter((a) => a.entityId === row.id);
    profiles.set(row.id, {
      id: row.id,
      name: row.name,
      type: row.type,
      qid: row.qid,
      description: row.description,
      createdAt: row.createdAt,
      otherNames: own
        .filter((a) => a.aliasKey !== row.nameKey)
        .map((a) => a.alias)
        .slice(0, NAMES_SHOWN),
      aliasKeys: new Map(own.map((a) => [a.aliasKey, a.alias])),
      mentions: counts.find((c) => c.entityId === row.id)?.mentions ?? 0,
      events: events
        .flat()
        .filter((e) => e.entityId === row.id)
        .map(({ title, role }) => ({ title, role })),
    });
  }
  return profiles;
};

// The entity tied to Wikidata survives a merge, then the one more reports name, then the elder.
const survivorOf = (a: Profile, b: Profile): [Profile, Profile] => {
  if (Boolean(a.qid) !== Boolean(b.qid)) {
    return a.qid ? [a, b] : [b, a];
  }
  if (a.mentions !== b.mentions) {
    return a.mentions > b.mentions ? [a, b] : [b, a];
  }
  return a.createdAt <= b.createdAt ? [a, b] : [b, a];
};

// Names the model says belong to the other entity, or to no one, come off; an entity's own name never does.
const misattachedNames = (
  decision: DedupeDecision,
  a: Profile,
  b: Profile,
  shared: Set<string>
) =>
  decision.names.flatMap(({ name, belongs_to: owner }) => {
    const key = identityKey(name);
    if (!shared.has(key) || owner === "both") {
      return [];
    }
    const holders = { a: [b], b: [a], neither: [a, b] }[owner];
    return holders
      .filter((p) => identityKey(p.name) !== key)
      .map((p) => ({ entityId: p.id, aliasKey: key }));
  });

const apply = async (
  services: Services,
  decision: DedupeDecision,
  a: Profile,
  b: Profile,
  shared: Set<string>,
  mergedInto: Map<string, string>
) => {
  const { db, env } = services;
  const pairWhere = and(
    eq(entityPair.entityA, a.id),
    eq(entityPair.entityB, b.id)
  );
  const distinctQids = Boolean(a.qid && b.qid && a.qid !== b.qid);
  if (decision.same && !distinctQids && decision.confidence === "high") {
    const [keep, fold] = survivorOf(a, b);
    // The pair row goes with the merged entity.
    await env.ENTITY_REGISTRY.getByName("ledger", EUROPE).merge({
      entityId: fold.id,
      intoId: keep.id,
      note: `Dedupe: ${decision.reason}`,
      authorId: null,
    });
    mergedInto.set(fold.id, keep.id);
    return "merged" as const;
  }
  if (decision.same && !distinctQids) {
    await db
      .update(entityPair)
      .set({ verdict: "unsure", reason: decision.reason, judgedAt: new Date() })
      .where(pairWhere);
    await addMarker(db, {
      kind: "duplicate_suspected",
      targetType: "entity",
      targetId: a.id,
      message: `"${a.name}" and "${b.name}" may be the same ${a.type}`,
      detail: { entityIds: [a.id, b.id], reason: decision.reason },
    });
    return "unsure" as const;
  }
  const removals = misattachedNames(decision, a, b, shared);
  await db.batch([
    db
      .update(entityPair)
      .set({
        verdict: "different",
        reason: decision.reason,
        judgedAt: new Date(),
      })
      .where(pairWhere),
    ...removals.map((r) =>
      db
        .delete(entityAlias)
        .where(
          and(
            eq(entityAlias.entityId, r.entityId),
            eq(entityAlias.aliasKey, r.aliasKey)
          )
        )
    ),
  ]);
  return "different" as const;
};

/**
 * Judges pending pairs of entities that may be one thing (§6.4): a confident "same" merges them
 * through the entity registry, which reassesses the claims whose speakers changed; a "different"
 * strips the names that pointed to the wrong one; anything less than sure is left to an editor.
 */
export const runDedupe = async (services: Services) => {
  const { db, llm } = services;
  if (await isOverBudget(services)) {
    return { collected: 0, judged: 0, merged: 0, unsure: 0, different: 0 };
  }
  const collected = await collectSharedNames(services);
  const pending = await db
    .select({ a: entityPair.entityA, b: entityPair.entityB })
    .from(entityPair)
    .where(eq(entityPair.verdict, "pending"))
    .orderBy(asc(entityPair.createdAt))
    .limit(PAIRS_PER_RUN);
  const tally = { collected, judged: 0, merged: 0, unsure: 0, different: 0 };
  if (pending.length === 0) {
    return tally;
  }
  const profiles = await loadProfiles(services, [
    ...new Set(pending.flatMap((p) => [p.a, p.b])),
  ]);
  const pairs = pending.flatMap((p, index) => {
    const a = profiles.get(p.a);
    const b = profiles.get(p.b);
    if (!(a && b)) {
      return [];
    }
    const shared = new Set(
      [...a.aliasKeys.keys()].filter((key) => b.aliasKeys.has(key))
    );
    return [{ key: `p${index + 1}`, a, b, shared }];
  });
  const output = await llm.run({
    stage: "dedupe",
    promptVersion: DEDUPE_PROMPT_VERSION,
    system: DEDUPE_SYSTEM,
    prompt: buildDedupePrompt(
      pairs.map(({ key, a, b, shared }) => ({
        key,
        a,
        b,
        sharedNames: [...shared].map((k) => a.aliasKeys.get(k) ?? k),
      }))
    ),
    schema: dedupeSchema,
  });
  const byKey = new Map(output.decisions.map((d) => [d.pair, d]));
  const mergedInto = new Map<string, string>();
  for (const { key, a, b, shared } of pairs) {
    const decision = byKey.get(key);
    // A pair whose entity was just merged away is judged again under the survivor.
    if (!decision || mergedInto.has(a.id) || mergedInto.has(b.id)) {
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- merges run one at a time in the registry
    const outcome = await apply(services, decision, a, b, shared, mergedInto);
    tally.judged += 1;
    tally[outcome] += 1;
  }
  return tally;
};
