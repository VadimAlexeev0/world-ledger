import { chunk } from "@world-ledger/db/limits";
import { entity, entityAlias, mention } from "@world-ledger/db/schema/ledger";
import type { EntityType } from "@world-ledger/db/schema/ledger";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { newId } from "@world-ledger/ledger/ids";
import { nameKey } from "@world-ledger/ledger/keys";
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
import { and, eq, inArray, isNull } from "drizzle-orm";

import { addMarker } from "../markers";
import type { Services } from "../services";
import { queryVectors, upsertVectors } from "../vectors";
import type { LoadedDocument } from "./document";
import { searchWikidata } from "./wikidata";
import type { WikidataItem } from "./wikidata";

const VECTOR_CANDIDATES = 5;
const CENTRAL_ROLES = new Set(["actor", "target"]);

type Mention = VerifiedExtraction["mentions"][number];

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
    ...new Set(mentions.flatMap((m) => [nameKey(m.name), nameKey(m.surface)])),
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

const exactMatches = (
  m: Mention,
  byKey: Map<string, ExistingEntity[]>
): ExistingEntity[] => {
  const found = new Map<string, ExistingEntity>();
  for (const key of [nameKey(m.name), nameKey(m.surface)]) {
    for (const candidate of byKey.get(key) ?? []) {
      if (candidate.type === m.type) {
        found.set(candidate.id, candidate);
      }
    }
  }
  return [...found.values()];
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
        filter: { kind: m.type },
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
      })),
      ...[...wikidata.values()].map((w) => ({
        id: w.id,
        name: w.label,
        type: null,
        description: w.description,
      })),
    ],
    wikidata,
  };
};

const createEntity = async (
  services: Services,
  m: Mention,
  item: WikidataItem | null
): Promise<{ id: string; created: boolean }> => {
  const { db } = services;
  if (item) {
    const [byQid] = await db
      .select({ id: entity.id })
      .from(entity)
      .where(eq(entity.qid, item.id))
      .limit(1);
    if (byQid) {
      return { id: byQid.id, created: false };
    }
  }
  const key = nameKey(m.name);
  const id = newId("ent");
  const inserted = await db
    .insert(entity)
    .values({
      id,
      type: m.type,
      name: m.name,
      nameKey: key,
      qid: item?.id ?? null,
      description: item?.description ?? m.description,
    })
    .onConflictDoNothing()
    .returning({ id: entity.id });
  if (inserted.length > 0) {
    return { id, created: true };
  }
  // Identity is enforced by unique keys: another writer created it first.
  const [existing] = await db
    .select({ id: entity.id })
    .from(entity)
    .where(
      item
        ? eq(entity.qid, item.id)
        : and(
            eq(entity.type, m.type),
            eq(entity.nameKey, key),
            isNull(entity.qid)
          )
    )
    .limit(1);
  if (!existing) {
    throw new Error(`Entity ${m.name} could not be created or found`);
  }
  return { id: existing.id, created: false };
};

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
  { llm }: Services,
  doc: LoadedDocument,
  withCandidates: PendingMention[]
) => {
  if (withCandidates.length === 0) {
    return [];
  }
  const output = await llm.run({
    stage: "resolve",
    promptVersion: RESOLVE_PROMPT_VERSION,
    system: RESOLVE_SYSTEM,
    prompt: buildResolvePrompt({
      documentTitle: doc.title,
      sourceName: doc.sourceName,
      mentions: withCandidates.map((p): ResolveMention => ({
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
  });
  return output.decisions;
};

const persistMentions = async (
  { db }: Services,
  doc: LoadedDocument,
  mentions: Mention[],
  resolution: MentionResolution,
  confidence: Record<string, "low" | "medium" | "high">
) => {
  const aliasRows = mentions.flatMap((m) => {
    const entityId = resolution[m.key];
    if (!entityId) {
      return [];
    }
    return [m.name, m.surface].map((alias) => ({
      entityId,
      alias,
      aliasKey: nameKey(alias),
      language: alias === m.surface ? doc.language : "en",
    }));
  });
  for (const row of aliasRows.filter((r) => r.aliasKey)) {
    // oxlint-disable-next-line no-await-in-loop -- D1 caps bound parameters per statement
    await db.insert(entityAlias).values(row).onConflictDoNothing();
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

/** Links each mention to a canonical entity: aliases first, then Vectorize and Wikidata via the model. */
export const resolveMentions = async (
  services: Services,
  doc: LoadedDocument,
  extraction: VerifiedExtraction
): Promise<MentionResolution> => {
  const { db, env } = services;
  const resolution: MentionResolution = {};
  const confidence: Record<string, "low" | "medium" | "high"> = {};
  const { mentions } = extraction;
  if (mentions.length === 0) {
    return resolution;
  }

  const byKey = await findByAliases(services, mentions);
  const pending: PendingMention[] = [];
  for (const m of mentions) {
    const exact = exactMatches(m, byKey);
    const [only] = exact;
    if (exact.length === 1 && only) {
      resolution[m.key] = only.id;
      confidence[m.key] = "high";
    } else {
      pending.push({ mention: m, candidates: [], wikidata: new Map() });
    }
  }

  await Promise.all(
    pending.map(async (entry) => {
      const gathered = await gatherCandidates(
        services,
        entry.mention,
        exactMatches(entry.mention, byKey)
      );
      entry.candidates = gathered.candidates;
      entry.wikidata = gathered.wikidata;
    })
  );

  const created: { id: string; m: Mention; description: string | null }[] = [];
  const withCandidates = pending.filter((p) => p.candidates.length > 0);
  const decisions = await decideMentions(services, doc, withCandidates);
  const decisionByKey = new Map(decisions.map((d) => [d.mention, d]));

  for (const entry of pending) {
    const { mention: m } = entry;
    const decision = decisionByKey.get(m.key);
    const allowed = new Set(entry.candidates.map((c) => c.id));
    // Code rejects any choice that was not offered.
    const choice =
      decision && allowed.has(decision.choice) ? decision.choice : "new";
    confidence[m.key] = decision?.confidence ?? "medium";
    if (choice.startsWith("ent_")) {
      resolution[m.key] = choice;
    } else {
      // oxlint-disable-next-line no-await-in-loop -- sequential so one document never races itself on unique keys
      const result = await createEntity(
        services,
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

  await persistMentions(services, doc, mentions, resolution, confidence);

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
