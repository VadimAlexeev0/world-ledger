import type {
  Block,
  Editorial,
  EntityEditorial,
  Relation,
  Sentence,
  StoryEditorial,
} from "./contract";
import type {
  AssertionRecord,
  ClaimRecord,
  EntityRecord,
  EventRecord,
  LedgerRecords,
  SourceRecord,
  UpdateRecord,
} from "./records";
import { combineStandings, standingOf } from "./standing";
import type { Standing } from "./standing";
import { parseSegments, plainText } from "./text";
import { coverOf, tilesOf } from "./tiles";
import type {
  BlockView,
  ClaimView,
  EntityChip,
  EntityView,
  EventSection,
  Evidence,
  FeedGroup,
  FeedItem,
  GraphView,
  HomeView,
  Party,
  Peek,
  Ref,
  RelationView,
  SearchHit,
  SentenceView,
  SourceChip,
  StandingStrip,
  StoryCard,
  StoryView,
  TimelineEntry,
  TrackRecord,
  UpcomingItem,
} from "./views";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const FEED_WINDOW_MS = 72 * HOUR_MS;
const TOP_STORIES = 5;
const FEED_ITEMS = 60;
// Updates to one story within this span read as one moment in the feed.
const FEED_MOMENT_MS = 6 * HOUR_MS;
const IMPACT_WEIGHT = { low: 0, medium: 1, high: 2, critical: 3 } as const;
// Parties that make claims get a track record; places and instruments do not.
const CLAIMANT_TYPES = new Set([
  "state",
  "organization",
  "armed_group",
  "person",
]);

const groupBy = <T, K>(items: readonly T[], key: (item: T) => K) => {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) {
      list.push(item);
    } else {
      map.set(k, [item]);
    }
  }
  return map;
};

const unique = <T>(items: readonly T[], key: (item: T) => string): T[] => [
  ...new Map(items.map((item) => [key(item), item])).values(),
];

const emptyCounts = (): Record<Standing, number> => ({
  established: 0,
  disputed: 0,
  uncorroborated: 0,
  doubtful: 0,
});

const compactNumber = (value: number) =>
  new Intl.NumberFormat("en-GB", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);

export const formatQuantity = (q: ClaimRecord["quantity"]): string => {
  if (!q) {
    return "";
  }
  const value = compactNumber(q.value);
  const range = q.upper === null ? value : `${value}–${compactNumber(q.upper)}`;
  switch (q.bound) {
    case "at_least": {
      return `${range}+`;
    }
    case "about": {
      return `~${range}`;
    }
    case "at_most": {
      return `≤${range}`;
    }
    default: {
      return range;
    }
  }
};

const TRUST_PREFIX = /^Now (?<change>corroborated|contested): /u;

// Trust changes arrive as "Now corroborated: <claim>"; the feed shows the change as a mark.
const changeOf = (
  u: UpdateRecord
): { change: FeedItem["change"]; headline: string } => {
  const match = TRUST_PREFIX.exec(u.headline);
  const change = match?.groups?.change;
  if (match && (change === "corroborated" || change === "contested")) {
    return { change, headline: u.headline.slice(match[0].length) };
  }
  if (u.kind === "created") {
    return { change: "new", headline: u.headline };
  }
  if (u.kind === "correction") {
    return { change: "correction", headline: u.headline };
  }
  return { change: "development", headline: u.headline };
};

const chipOf = (source: SourceRecord): SourceChip => ({
  id: source.id,
  name: source.name,
  bloc: source.bloc,
  kind: source.kind,
});

const entityChip = (entity: EntityRecord): EntityChip => ({
  id: entity.id,
  name: entity.name,
  type: entity.type,
  image: entity.image?.url ?? null,
});

const headlineOf = (story: StoryEditorial | undefined, event: EventRecord) =>
  story?.eventHeadlines[event.id] ?? event.headline;

const proseOf = (story: StoryEditorial): Sentence[] => [
  ...story.standfirst,
  ...story.blocks.flatMap((b) =>
    b.kind === "facts" || b.kind === "analysis" ? b.sentences : []
  ),
];

// Newest first; a story's updates within a few hours of each other form one moment.
const feedGroups = (items: readonly FeedItem[]): FeedGroup[] => {
  const groups: FeedGroup[] = [];
  const open = new Map<string, FeedGroup>();
  for (const item of items) {
    const group = open.get(item.storyId);
    const last = group?.items.at(-1)?.at ?? group?.at ?? 0;
    if (group && last - item.at < FEED_MOMENT_MS) {
      if (item.change === "corroborated") {
        group.corroborated += 1;
      } else {
        group.items.push(item);
      }
      continue;
    }
    const fresh: FeedGroup = {
      id: item.id,
      storyId: item.storyId,
      storyTitle: item.storyTitle,
      at: item.at,
      items: item.change === "corroborated" ? [] : [item],
      corroborated: item.change === "corroborated" ? 1 : 0,
    };
    open.set(item.storyId, fresh);
    groups.push(fresh);
  }
  // A moment of corroborations alone still says something happened; lead with one of them.
  return groups.map((g) => {
    if (g.items.length > 0) {
      return g;
    }
    const lead = items.find((i) => i.id === g.id);
    return lead ? { ...g, items: [lead], corroborated: g.corroborated - 1 } : g;
  });
};

/** A reader over one set of records and the editors' writing about them. */
export const createReader = (records: LedgerRecords, editorial: Editorial) => {
  const now = records.capturedAt;
  const events = new Map(records.events.map((e) => [e.id, e]));
  const claims = new Map(records.claims.map((c) => [c.id, c]));
  const entities = new Map(records.entities.map((e) => [e.id, e]));
  const sources = new Map(records.sources.map((s) => [s.id, s]));
  const documents = new Map(records.documents.map((d) => [d.id, d]));
  const assertions = new Map(records.assertions.map((a) => [a.id, a]));
  const topics = new Map(records.topics.map((t) => [t.id, t]));
  const storyRecords = new Map(records.stories.map((s) => [s.id, s]));
  const stories = new Map(editorial.stories.map((s) => [s.id, s]));
  const entityEditorial = new Map<string, EntityEditorial>(
    editorial.entities.map((e) => [e.id, e])
  );
  const relations = new Map<string, Relation>(
    editorial.relations.map((r) => [r.id, r])
  );
  const assertionsByClaim = groupBy(records.assertions, (a) => a.claimId);
  const claimsByEvent = groupBy(records.claims, (c) => c.eventId);
  const eventsByStory = groupBy(records.events, (e) => e.storyId);
  const rolesByEntity = groupBy(records.roles, (r) => r.entityId);
  const rolesByEvent = groupBy(records.roles, (r) => r.eventId);
  const rivalsByClaim = new Map<string, { claimId: string; kind: string }[]>();
  for (const r of records.claimRelations) {
    rivalsByClaim.set(r.claimId, [
      ...(rivalsByClaim.get(r.claimId) ?? []),
      { claimId: r.otherClaimId, kind: r.kind },
    ]);
    rivalsByClaim.set(r.otherClaimId, [
      ...(rivalsByClaim.get(r.otherClaimId) ?? []),
      { claimId: r.claimId, kind: r.kind },
    ]);
  }

  const partyOf = (a: AssertionRecord): Party => ({
    label: a.actorEntityId
      ? (entities.get(a.actorEntityId)?.name ?? a.actorLabel)
      : a.actorLabel,
    entityId:
      a.actorEntityId && entities.has(a.actorEntityId) ? a.actorEntityId : null,
  });

  const evidenceOf = (a: AssertionRecord): Evidence | null => {
    const source = sources.get(a.sourceId);
    const document = documents.get(a.documentId);
    if (!(source && document)) {
      return null;
    }
    return {
      assertionId: a.id,
      party: partyOf(a),
      stance: a.stance,
      quote: a.span,
      translation: a.spanEnglish,
      source: chipOf(source),
      url: document.url,
      publishedAt: document.publishedAt,
      relay: a.relayChain.map((r) => r.label),
    };
  };

  const claimStanding = (id: string): Standing =>
    standingOf(claims.get(id)?.label ?? null);

  const claimView = (claim: ClaimRecord): ClaimView => {
    const evidence = (assertionsByClaim.get(claim.id) ?? [])
      .map(evidenceOf)
      .filter((e): e is Evidence => e !== null);
    const parties = (stances: string[]) =>
      unique(
        evidence.filter((e) => stances.includes(e.stance)).map((e) => e.party),
        (p) => p.entityId ?? p.label.toLowerCase()
      );
    return {
      id: claim.id,
      proposition: claim.proposition,
      standing: standingOf(claim.label),
      modality: claim.modality,
      central: claim.central,
      selfAttested: claim.selfAttested,
      when:
        claim.timeStart === null
          ? null
          : { at: claim.timeStart, precision: claim.timePrecision ?? "day" },
      quantity: claim.quantity,
      eventId: claim.eventId,
      storyId: events.get(claim.eventId)?.storyId ?? "",
      evidence,
      asserters: parties(["asserts", "supports"]),
      deniers: parties(["denies"]),
      sources: unique(
        evidence.map((e) => e.source),
        (s) => s.id
      ),
      rivals: rivalsByClaim.get(claim.id) ?? [],
    };
  };

  const claimById = (id: string): ClaimView | null => {
    const claim = claims.get(id);
    return claim ? claimView(claim) : null;
  };

  const sentenceView = (sentence: Sentence): SentenceView => {
    const cited = sentence.cites.filter((id) => claims.has(id));
    const chips = cited.flatMap((id) =>
      (assertionsByClaim.get(id) ?? []).flatMap((a) => {
        const source = sources.get(a.sourceId);
        return source ? [chipOf(source)] : [];
      })
    );
    return {
      segments: parseSegments(sentence.text),
      standing: combineStandings(cited.map(claimStanding)),
      claimIds: cited,
      sources: unique(chips, (s) => s.id),
      check: sentence.check,
    };
  };

  const stripOf = (claimList: readonly ClaimRecord[]): StandingStrip => {
    const counts = emptyCounts();
    for (const c of claimList) {
      counts[standingOf(c.label)] += 1;
    }
    const used = claimList.flatMap((c) => assertionsByClaim.get(c.id) ?? []);
    const sourceIds = new Set(used.map((a) => a.sourceId));
    const blocCounts = new Map<string, number>();
    for (const id of sourceIds) {
      const bloc = sources.get(id)?.bloc ?? "other";
      blocCounts.set(bloc, (blocCounts.get(bloc) ?? 0) + 1);
    }
    return {
      counts,
      blocs: [...blocCounts]
        .map(([bloc, n]) => ({ bloc, sources: n }))
        .toSorted((a, b) => b.sources - a.sources),
      sources: sourceIds.size,
      documents: new Set(used.map((a) => a.documentId)).size,
    };
  };

  const storyClaims = (storyId: string) =>
    (eventsByStory.get(storyId) ?? []).flatMap(
      (e) => claimsByEvent.get(e.id) ?? []
    );

  const timelineEntry = (event: EventRecord): TimelineEntry => {
    const eventClaims = claimsByEvent.get(event.id) ?? [];
    return {
      eventId: event.id,
      when: { at: event.timeStart, precision: event.timePrecision },
      headline: headlineOf(stories.get(event.storyId), event),
      place: event.place,
      background: event.background,
      scheduled: event.scheduled,
      standing: combineStandings(
        eventClaims.filter((c) => c.central).map((c) => standingOf(c.label))
      ),
      sources: stripOf(eventClaims).sources,
    };
  };

  const relationView = (relation: Relation): RelationView | null => {
    const subject = entities.get(relation.subjectId);
    const object = entities.get(relation.objectId);
    if (!(subject && object)) {
      return null;
    }
    const backing = relation.claims.filter(
      (c) => c.stance === "backs" && claims.has(c.claimId)
    );
    const disputing = relation.claims.filter(
      (c) => c.stance === "disputes" && claims.has(c.claimId)
    );
    // Contradicted by a cited claim, the relation is disputed; otherwise its best backing decides.
    const backingStandings = backing.map((c) => claimStanding(c.claimId));
    let standing: Standing = combineStandings(backingStandings);
    if (disputing.length > 0) {
      standing = "disputed";
    } else if (backingStandings.includes("established")) {
      standing = "established";
    }
    return {
      id: relation.id,
      subject: entityChip(subject),
      type: relation.type,
      object: entityChip(object),
      validFrom: relation.validFrom,
      validTo: relation.validTo,
      standing,
      claimIds: backing.map((c) => c.claimId),
      disputedBy: disputing.map((c) => c.claimId),
      proposed: relation.proposedType !== null,
    };
  };

  const relationViews = (filter: (r: Relation) => boolean) =>
    [...relations.values()]
      .filter(filter)
      .map(relationView)
      .filter((r): r is RelationView => r !== null);

  const blockView = (
    block: Block,
    storyId: string | null
  ): BlockView | null => {
    switch (block.kind) {
      case "key_figures": {
        return {
          kind: block.kind,
          caption: block.caption,
          items: block.items.flatMap((item) => {
            const claim = claimById(item.claimId);
            return claim ? [{ label: item.label, claim }] : [];
          }),
        };
      }
      case "figures_over_time": {
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          measure: block.measure,
          series: block.series.map((series) => ({
            name: series.name,
            partyId: series.partyId,
            points: series.claimIds
              .flatMap((id) => {
                const claim = claims.get(id);
                if (!(claim?.quantity && claim.timeStart !== null)) {
                  return [];
                }
                return [
                  {
                    at: claim.timeStart,
                    value: claim.quantity.value,
                    upper: claim.quantity.upper,
                    claimId: id,
                    standing: standingOf(claim.label),
                  },
                ];
              })
              .toSorted((a, b) => a.at - b.at),
          })),
        };
      }
      case "timeline": {
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          entries: block.eventIds
            .flatMap((id) => {
              const event = events.get(id);
              return event ? [timelineEntry(event)] : [];
            })
            .toSorted((a, b) => a.when.at - b.when.at),
        };
      }
      case "whats_next": {
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          items: block.items.map((item) => ({
            at: item.at,
            precision: item.precision,
            label: item.label,
            standing: combineStandings(item.cites.map(claimStanding)),
            claimIds: item.cites,
          })),
        };
      }
      case "rival_accounts": {
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          disputes: block.disputes.map((dispute) => ({
            question: dispute.question,
            accounts: dispute.accounts.flatMap((account) => {
              const claim = claimById(account.claimId);
              return claim ? [{ party: account.party, claim }] : [];
            }),
          })),
        };
      }
      case "quotes": {
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          quotes: block.assertionIds.flatMap((id) => {
            const assertion = assertions.get(id);
            const evidence = assertion ? evidenceOf(assertion) : null;
            if (!(assertion && evidence)) {
              return [];
            }
            return [
              {
                ...evidence,
                claimId: assertion.claimId,
                standing: claimStanding(assertion.claimId),
              },
            ];
          }),
        };
      }
      case "map": {
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          places: block.places.flatMap((place) => {
            const entity = entities.get(place.entityId);
            if (!entity?.coords) {
              return [];
            }
            const placeClaims = place.eventIds.flatMap(
              (id) => claimsByEvent.get(id) ?? []
            );
            return [
              {
                entityId: entity.id,
                label: place.label,
                coords: entity.coords,
                eventIds: place.eventIds,
                standing: combineStandings(
                  placeClaims
                    .filter((c) => c.central)
                    .map((c) => standingOf(c.label))
                ),
              },
            ];
          }),
        };
      }
      case "actors": {
        const ids = new Set(block.entityIds);
        return {
          kind: block.kind,
          caption: block.caption,
          size: block.size ?? null,
          nodes: block.entityIds.flatMap((id) => {
            const entity = entities.get(id);
            return entity ? [entityChip(entity)] : [];
          }),
          edges: relationViews(
            (r) =>
              block.relationIds.includes(r.id) ||
              (ids.has(r.subjectId) && ids.has(r.objectId))
          ),
        };
      }
      case "facts": {
        return {
          kind: block.kind,
          title: block.title,
          sentences: block.sentences.map(sentenceView),
        };
      }
      case "analysis": {
        return {
          kind: block.kind,
          sentences: block.sentences.map(sentenceView),
        };
      }
      case "sources": {
        if (!storyId) {
          return null;
        }
        const used = storyClaims(storyId).flatMap(
          (c) => assertionsByClaim.get(c.id) ?? []
        );
        const bySource = groupBy(used, (a) => a.sourceId);
        const outlets = [...bySource].flatMap(([id, list]) => {
          const source = sources.get(id);
          return source
            ? [
                {
                  source: chipOf(source),
                  documents: new Set(list.map((a) => a.documentId)).size,
                  claims: new Set(list.map((a) => a.claimId)).size,
                },
              ]
            : [];
        });
        const heard = new Set(outlets.map((o) => o.source.bloc));
        return {
          kind: block.kind,
          outlets: outlets.toSorted((a, b) => b.claims - a.claims),
          silentBlocs: [...new Set(records.sources.map((s) => s.bloc))].filter(
            (b) => !heard.has(b)
          ),
        };
      }
      default: {
        return null;
      }
    }
  };

  const eventSection = (event: EventRecord): EventSection => {
    const eventClaims = claimsByEvent.get(event.id) ?? [];
    return {
      id: event.id,
      headline: headlineOf(stories.get(event.storyId), event),
      when: { at: event.timeStart, precision: event.timePrecision },
      place: event.place,
      country: event.country,
      background: event.background,
      scheduled: event.scheduled,
      claims: eventClaims
        .map(claimView)
        .toSorted(
          (a, b) =>
            Number(b.central) - Number(a.central) ||
            b.sources.length - a.sources.length
        ),
      strip: stripOf(eventClaims),
    };
  };

  const latestEvent = (storyId: string): EventRecord | null =>
    (eventsByStory.get(storyId) ?? [])
      .filter((e) => !e.background && !e.scheduled)
      .toSorted((a, b) => b.createdAt - a.createdAt)[0] ?? null;

  const storyWeight = (story: StoryEditorial) => {
    const recent = (eventsByStory.get(story.id) ?? []).filter(
      (e) => !e.background && now - e.createdAt < FEED_WINDOW_MS
    );
    const impact = Math.max(0, ...recent.map((e) => IMPACT_WEIGHT[e.impact]));
    const strip = stripOf(recent.flatMap((e) => claimsByEvent.get(e.id) ?? []));
    const freshest = Math.max(0, ...recent.map((e) => e.createdAt));
    const ageHours = (now - freshest) / HOUR_MS;
    return (
      story.significance * 2 +
      impact * 1.5 +
      Math.log2(1 + strip.sources) -
      Math.min(4, ageHours / 12)
    );
  };

  const blockViews = (story: StoryEditorial): BlockView[] =>
    story.blocks
      .map((b) => blockView(b, story.id))
      .filter((b): b is BlockView => b !== null);

  const storyCard = (story: StoryEditorial): StoryCard => {
    const latest = latestEvent(story.id);
    const [firstSentence] = story.standfirst;
    return {
      id: story.id,
      title: story.title,
      topics: (storyRecords.get(story.id)?.topicIds ?? []).flatMap((id) => {
        const topic = topics.get(id);
        return topic ? [topic] : [];
      }),
      template: story.template,
      status: story.status,
      updatedAt: latest?.createdAt ?? now,
      lead: firstSentence
        ? sentenceView(firstSentence)
        : {
            segments: [],
            standing: "uncorroborated",
            claimIds: [],
            sources: [],
            check: { status: "confirmed" },
          },
      latest: latest
        ? {
            eventId: latest.id,
            headline: headlineOf(story, latest),
            at: latest.createdAt,
          }
        : { eventId: "", headline: "", at: now },
      cover: coverOf(tilesOf(blockViews(story))),
      strip: stripOf(storyClaims(story.id)),
      weight: storyWeight(story),
    };
  };

  const storyView = (id: string): StoryView | null => {
    const story = stories.get(id);
    if (!story) {
      return null;
    }
    const prose = proseOf(story);
    const storyEvents = (eventsByStory.get(id) ?? []).toSorted(
      (a, b) => a.timeStart - b.timeStart
    );
    const linkedStories = new Map<string, string>();
    for (const link of records.eventLinks) {
      const from = events.get(link.fromEventId);
      const to = events.get(link.toEventId);
      if (from?.storyId === id && to && to.storyId !== id) {
        linkedStories.set(to.storyId, link.type);
      }
      if (to?.storyId === id && from && from.storyId !== id) {
        linkedStories.set(from.storyId, link.type);
      }
    }
    const blocks = blockViews(story);
    return {
      ...storyCard(story),
      standfirst: story.standfirst.map(sentenceView),
      blocks,
      glance: tilesOf(blocks),
      events: storyEvents.map(eventSection),
      checks: {
        checked: prose.length,
        revised: prose.flatMap((s) =>
          s.check.status === "revised"
            ? [
                {
                  text: plainText(s.text),
                  before: plainText(s.check.before),
                  reason: s.check.reason,
                },
              ]
            : []
        ),
      },
      related: [...linkedStories].flatMap(([storyId, via]) => {
        const other = stories.get(storyId);
        return other ? [{ id: storyId, title: other.title, via }] : [];
      }),
    };
  };

  const feedItem = (u: UpdateRecord): FeedItem | null => {
    const event = events.get(u.eventId);
    const story = event ? stories.get(event.storyId) : undefined;
    if (!(event && story) || event.background) {
      return null;
    }
    const updateClaims = u.claimIds.flatMap((id) => {
      const claim = claims.get(id);
      return claim ? [claim] : [];
    });
    const figure =
      updateClaims.find((c) => c.quantity && c.central) ??
      updateClaims.find((c) => c.quantity);
    const chips = updateClaims.flatMap((c) =>
      (assertionsByClaim.get(c.id) ?? []).flatMap((a) => {
        const source = sources.get(a.sourceId);
        return source ? [chipOf(source)] : [];
      })
    );
    const { change, headline } = changeOf(u);
    return {
      id: u.id,
      at: u.at,
      storyId: story.id,
      storyTitle: story.title,
      eventId: event.id,
      headline,
      change,
      figure: figure?.quantity
        ? {
            value: formatQuantity(figure.quantity),
            measure: figure.quantity.measure,
          }
        : null,
      standing: combineStandings(
        updateClaims.filter((c) => c.central).map((c) => standingOf(c.label))
      ),
      sources: unique(chips, (s) => s.id),
    };
  };

  const upcoming = (): UpcomingItem[] =>
    [...stories.values()]
      .flatMap((story) =>
        story.blocks.flatMap((b) =>
          b.kind === "whats_next"
            ? b.items.map((item) => ({
                at: item.at,
                precision: item.precision,
                label: item.label,
                standing: combineStandings(item.cites.map(claimStanding)),
                claimIds: item.cites,
                storyId: story.id,
                storyTitle: story.title,
              }))
            : []
        )
      )
      .filter((item) => Date.parse(item.at) >= now - DAY_MS)
      .toSorted((a, b) => a.at.localeCompare(b.at));

  const home = (): HomeView => {
    const cards = [...stories.values()]
      .map(storyCard)
      .toSorted((a, b) => b.weight - a.weight);
    const items = records.updates
      .filter((u) => now - u.at < FEED_WINDOW_MS)
      .map(feedItem)
      .filter((item): item is FeedItem => item !== null)
      .toSorted((a, b) => b.at - a.at)
      .slice(0, FEED_ITEMS);
    return {
      now,
      top: cards.slice(0, TOP_STORIES),
      more: cards.slice(TOP_STORIES),
      feed: feedGroups(items),
      upcoming: upcoming(),
    };
  };

  const trackRecordOf = (entityId: string): TrackRecord | null => {
    const entity = entities.get(entityId);
    if (!(entity && CLAIMANT_TYPES.has(entity.type))) {
      return null;
    }
    const asserted = records.assertions.filter(
      (a) => a.actorEntityId === entityId && a.stance === "asserts"
    );
    const claimIds = [...new Set(asserted.map((a) => a.claimId))];
    if (claimIds.length === 0) {
      return null;
    }
    const counts = emptyCounts();
    const examples: TrackRecord["examples"] = {
      established: [],
      disputed: [],
      uncorroborated: [],
      doubtful: [],
    };
    for (const id of claimIds) {
      const standing = claimStanding(id);
      counts[standing] += 1;
      examples[standing].push(id);
    }
    return { total: claimIds.length, counts, examples };
  };

  const entityView = (id: string): EntityView | null => {
    const entity = entities.get(id);
    if (!entity) {
      return null;
    }
    const roles = rolesByEntity.get(id) ?? [];
    const storyRoles = new Map<string, string>();
    for (const role of roles) {
      const event = events.get(role.eventId);
      if (
        event &&
        stories.has(event.storyId) &&
        !storyRoles.has(event.storyId)
      ) {
        storyRoles.set(event.storyId, role.role);
      }
    }
    const entityRelations = relationViews(
      (r) => r.subjectId === id || r.objectId === id
    );
    const neighbours = unique(
      entityRelations.flatMap((r) => [r.subject, r.object]),
      (e) => e.id
    );
    const own = entityEditorial.get(id);
    return {
      ...entityChip(entity),
      qid: entity.qid,
      description: entity.description,
      wikidataDescription: entity.wikidataDescription,
      coords: entity.coords,
      profile: own?.profile.map(sentenceView) ?? [],
      stories: [...storyRoles]
        .flatMap(([storyId, role]) => {
          const story = stories.get(storyId);
          return story
            ? [
                {
                  id: storyId,
                  title: story.title,
                  role,
                  updatedAt: latestEvent(storyId)?.createdAt ?? now,
                },
              ]
            : [];
        })
        .toSorted((a, b) => b.updatedAt - a.updatedAt),
      relations: entityRelations,
      timeline: unique(roles, (r) => r.eventId)
        .flatMap((role) => {
          const event = events.get(role.eventId);
          const story = event ? stories.get(event.storyId) : undefined;
          return event && story
            ? [
                {
                  ...timelineEntry(event),
                  storyId: story.id,
                  storyTitle: story.title,
                },
              ]
            : [];
        })
        .toSorted((a, b) => b.when.at - a.when.at),
      trackRecord: trackRecordOf(id),
      network: {
        kind: "actors",
        caption: `${entity.name} and its relations`,
        size: null,
        nodes: neighbours.length > 0 ? neighbours : [entityChip(entity)],
        edges: entityRelations,
      },
    };
  };

  const peek = (ref: Ref): Peek | null => {
    switch (ref.type) {
      case "entity": {
        const entity = entities.get(ref.id);
        if (!entity) {
          return null;
        }
        const storyIds = new Set(
          (rolesByEntity.get(ref.id) ?? []).flatMap((r) => {
            const storyId = events.get(r.eventId)?.storyId;
            return storyId && stories.has(storyId) ? [storyId] : [];
          })
        );
        return {
          type: "entity",
          entity: entityChip(entity),
          line: entity.wikidataDescription ?? entity.description,
          stories: storyIds.size,
          relations: relationViews(
            (r) => r.subjectId === ref.id || r.objectId === ref.id
          ).slice(0, 3),
        };
      }
      case "story": {
        const story = stories.get(ref.id);
        return story ? { type: "story", card: storyCard(story) } : null;
      }
      case "event": {
        const event = events.get(ref.id);
        const story = event ? stories.get(event.storyId) : undefined;
        return event
          ? {
              type: "event",
              section: eventSection(event),
              storyTitle: story?.title ?? "",
            }
          : null;
      }
      case "claim": {
        const claim = claimById(ref.id);
        return claim ? { type: "claim", claim } : null;
      }
      default: {
        return null;
      }
    }
  };

  /** The web of relations around an entity, out to `depth` steps. */
  const graph = (center: string, depth = 2): GraphView => {
    const all = relationViews(() => true);
    const reached = new Set([center]);
    let frontier = new Set([center]);
    for (let step = 0; step < depth; step += 1) {
      const next = new Set<string>();
      for (const r of all) {
        if (frontier.has(r.subject.id) && !reached.has(r.object.id)) {
          next.add(r.object.id);
        }
        if (frontier.has(r.object.id) && !reached.has(r.subject.id)) {
          next.add(r.subject.id);
        }
      }
      for (const id of next) {
        reached.add(id);
      }
      frontier = next;
    }
    const edges = all.filter(
      (r) => reached.has(r.subject.id) && reached.has(r.object.id)
    );
    const degree = new Map<string, number>();
    for (const r of edges) {
      degree.set(r.subject.id, (degree.get(r.subject.id) ?? 0) + 1);
      degree.set(r.object.id, (degree.get(r.object.id) ?? 0) + 1);
    }
    return {
      center,
      nodes: [...reached].flatMap((id) => {
        const entity = entities.get(id);
        return entity
          ? [{ ...entityChip(entity), degree: degree.get(id) ?? 0 }]
          : [];
      }),
      edges,
    };
  };

  const search = (query: string, limit = 12): SearchHit[] => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) {
      return [];
    }
    const hits: SearchHit[] = [];
    for (const story of stories.values()) {
      if (story.title.toLowerCase().includes(q)) {
        hits.push({
          ref: { type: "story", id: story.id },
          title: story.title,
          subtitle: "Story",
        });
      }
    }
    for (const entity of entities.values()) {
      if (
        entity.name.toLowerCase().includes(q) &&
        (rolesByEntity.get(entity.id)?.length ?? 0) > 0
      ) {
        hits.push({
          ref: { type: "entity", id: entity.id },
          title: entity.name,
          subtitle: entity.wikidataDescription ?? entity.type,
        });
      }
    }
    for (const claim of claims.values()) {
      if (hits.length >= limit * 2) {
        break;
      }
      if (claim.proposition.toLowerCase().includes(q)) {
        hits.push({
          ref: { type: "claim", id: claim.id },
          title: claim.proposition,
          subtitle: "Claim",
        });
      }
    }
    return hits.slice(0, limit);
  };

  const storyOfEvent = (eventId: string) =>
    events.get(eventId)?.storyId ?? null;

  const roleNames = (eventId: string) => rolesByEvent.get(eventId) ?? [];

  return {
    now,
    home,
    story: storyView,
    entity: entityView,
    claim: claimById,
    peek,
    graph,
    search,
    storyOfEvent,
    roleNames,
    storyIds: () => [...stories.keys()],
    entityName: (id: string) => entities.get(id)?.name ?? null,
    chip: (id: string): EntityChip | null => {
      const entity = entities.get(id);
      return entity ? entityChip(entity) : null;
    },
  };
};

export type Reader = ReturnType<typeof createReader>;
