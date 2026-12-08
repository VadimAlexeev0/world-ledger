import { slugify } from "@world-ledger/domain/keys";
import {
  claimRelationKinds,
  entityRoles,
  eventLinkTypes,
  impacts,
  quantityBounds,
  stances,
  timePrecisions,
  trustLabels,
} from "@world-ledger/domain/vocabulary";
import type {
  EventLinkType,
  RelationStance,
  StoryLinkType,
  UpdateKind,
} from "@world-ledger/domain/vocabulary";
import { z } from "zod";

import type {
  Editorial,
  EntityEditorial,
  StoryEditorial,
} from "../src/contract";
import type {
  ClaimQuantity,
  LedgerRecords,
  RelationRecord,
  StoryLinkRecord,
  UpdateRecord,
} from "../src/records";

// The fixtures were captured from a test deployment before the ledger's present schema: updates
// without stories, relations kept with the editorial, no story links. This reads them, checked,
// into the records the ledger tables hold today, so the fixtures and a seeded local D1 show the
// same ledger.

const quantity = z.object({
  value: z.number(),
  upper: z.number().nullable(),
  bound: z.enum(quantityBounds),
  measure: z.string(),
});

const fixtureSchema = z.object({
  capturedAt: z.number(),
  topics: z.array(z.object({ id: z.string(), name: z.string() })),
  stories: z.array(z.object({ id: z.string(), topicIds: z.array(z.string()) })),
  events: z.array(
    z.object({
      id: z.string(),
      storyId: z.string(),
      headline: z.string(),
      type: z.string(),
      family: z.string(),
      place: z.string().nullable(),
      country: z.string().nullable(),
      timeStart: z.number(),
      timePrecision: z.enum(timePrecisions),
      impact: z.enum(impacts),
      scheduled: z.boolean(),
      background: z.boolean(),
      createdAt: z.number(),
    })
  ),
  claims: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      proposition: z.string(),
      modality: z.string(),
      highImpact: z.string().nullable(),
      selfAttested: z.boolean(),
      central: z.boolean(),
      quantity: quantity.nullable(),
      timeStart: z.number().nullable(),
      timePrecision: z.enum(timePrecisions).nullable(),
      label: z.enum(trustLabels).nullable(),
      createdAt: z.number(),
    })
  ),
  assertions: z.array(
    z.object({
      id: z.string(),
      claimId: z.string(),
      documentId: z.string(),
      sourceId: z.string(),
      actorEntityId: z.string().nullable(),
      actorLabel: z.string(),
      relayChain: z.array(
        z.object({ label: z.string(), entityId: z.string().nullable() })
      ),
      stance: z.enum(stances),
      span: z.string(),
      spanEnglish: z.string().nullable(),
    })
  ),
  claimRelations: z.array(
    z.object({
      claimId: z.string(),
      otherClaimId: z.string(),
      kind: z.enum(claimRelationKinds),
    })
  ),
  sources: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.string(),
      bloc: z.string(),
      originGroup: z.string(),
    })
  ),
  documents: z.array(
    z.object({
      id: z.string(),
      sourceId: z.string(),
      url: z.string(),
      title: z.string().nullable(),
      publishedAt: z.number().nullable(),
    })
  ),
  entities: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      qid: z.string().nullable(),
      description: z.string().nullable(),
      wikidataDescription: z.string().nullable(),
      country: z.string().nullable(),
      image: z.object({ url: z.string(), file: z.string() }).nullable(),
      coords: z.tuple([z.number(), z.number()]).nullable(),
    })
  ),
  roles: z.array(
    z.object({
      eventId: z.string(),
      entityId: z.string(),
      role: z.enum(entityRoles),
    })
  ),
  eventLinks: z.array(
    z.object({
      fromEventId: z.string(),
      toEventId: z.string(),
      type: z.enum(eventLinkTypes),
    })
  ),
  updates: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      kind: z.string(),
      headline: z.string(),
      claimIds: z.array(z.string()),
      at: z.number(),
    })
  ),
});

export interface FixtureRelation {
  id: string;
  subjectId: string;
  type: string;
  objectId: string;
  validFrom: string | null;
  validTo: string | null;
  claims: { claimId: string; stance: RelationStance }[];
  proposedType: { reason: string } | null;
}

export interface FixtureEditorial {
  stories: StoryEditorial[];
  entities: EntityEditorial[];
  relations: FixtureRelation[];
}

const TRUST_CHANGE = /^Now (?<change>corroborated|contested): /u;

// The fixture's update kinds, read as the feed's kinds of change.
const updateOf = (
  u: z.infer<typeof fixtureSchema>["updates"][number],
  storyId: string
): UpdateRecord => {
  const match = TRUST_CHANGE.exec(u.headline);
  const change = match?.groups?.change;
  let kind: UpdateKind = "development";
  let { headline } = u;
  if (match && (change === "corroborated" || change === "contested")) {
    kind = change;
    headline = u.headline.slice(match[0].length);
  } else if (u.kind === "created") {
    kind = "new";
  } else if (u.kind === "correction") {
    kind = "correction";
  }
  return {
    id: u.id,
    storyId,
    eventId: u.eventId,
    kind,
    headline,
    claimIds: u.claimIds,
    at: u.at,
  };
};

// Links between events in different stories, read as links between the stories. The most specific
// type wins over "related".
const STORY_LINK: Record<EventLinkType, StoryLinkType> = {
  follows: "follows",
  caused_by: "caused_by",
  retaliation_for: "response_to",
  escalation_of: "follows",
  de_escalation_of: "follows",
  response_to: "response_to",
  part_of: "part_of",
  contradicts: "related",
  supersedes: "follows",
  related: "related",
};

const storyLinksOf = (
  links: z.infer<typeof fixtureSchema>["eventLinks"],
  storyOf: (eventId: string) => string | undefined
): StoryLinkRecord[] => {
  const byPair = new Map<string, StoryLinkRecord>();
  for (const link of links) {
    const from = storyOf(link.fromEventId);
    const to = storyOf(link.toEventId);
    if (!(from && to) || from === to) {
      continue;
    }
    const key = `${from}>${to}`;
    const type = STORY_LINK[link.type];
    const known = byPair.get(key);
    if (!known || known.type === "related") {
      byPair.set(key, { fromStoryId: from, toStoryId: to, type });
    }
  }
  return [...byPair.values()];
};

/** The captured fixtures as today's ledger records and editions. */
export const fromFixture = (
  raw: unknown,
  editorial: FixtureEditorial,
  quantities: Record<string, ClaimQuantity>
): { records: LedgerRecords; editorial: Editorial } => {
  const data = fixtureSchema.parse(raw);
  const stories = new Map(editorial.stories.map((s) => [s.id, s]));
  const storyOf = new Map(data.events.map((e) => [e.id, e.storyId]));
  const latest = new Map<string, number>();
  for (const e of data.events) {
    if (!(e.background || e.scheduled)) {
      latest.set(e.storyId, Math.max(latest.get(e.storyId) ?? 0, e.createdAt));
    }
  }
  const relations: RelationRecord[] = editorial.relations.map((r) => ({
    id: r.id,
    subjectId: r.subjectId,
    type: r.type,
    objectId: r.objectId,
    validFrom: r.validFrom,
    validTo: r.validTo,
    proposedReason: r.proposedType?.reason ?? null,
  }));
  return {
    records: {
      capturedAt: data.capturedAt,
      topics: data.topics.map((t) => ({ ...t, slug: slugify(t.name) })),
      stories: data.stories.map((s) => ({
        id: s.id,
        title: stories.get(s.id)?.title ?? s.id,
        status: stories.get(s.id)?.status ?? "developing",
        significance: stories.get(s.id)?.significance ?? 2,
        topicIds: s.topicIds,
        lastMaterialAt: latest.get(s.id) ?? null,
        edited: stories.has(s.id),
        eventHeadlines: stories.get(s.id)?.eventHeadlines ?? {},
      })),
      storyLinks: storyLinksOf(data.eventLinks, (id) => storyOf.get(id)),
      events: data.events.map((e) => ({ ...e, placeEntityId: null })),
      claims: data.claims.map((c) => ({
        ...c,
        quantity: c.quantity ?? quantities[c.id] ?? null,
      })),
      assertions: data.assertions.map((a) => ({ ...a, language: null })),
      claimRelations: data.claimRelations,
      sources: data.sources,
      documents: data.documents,
      entities: data.entities,
      roles: data.roles,
      eventLinks: data.eventLinks,
      relations,
      relationClaims: editorial.relations.flatMap((r) =>
        r.claims.map((c) => ({ relationId: r.id, ...c }))
      ),
      updates: data.updates.flatMap((u) => {
        const storyId = storyOf.get(u.eventId);
        return storyId ? [updateOf(u, storyId)] : [];
      }),
    },
    editorial: {
      stories: editorial.stories,
      entities: editorial.entities,
      topics: [],
    },
  };
};
