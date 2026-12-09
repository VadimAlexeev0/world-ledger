import type { JudgedDimensions } from "../trust";
import type {
  ClaimRelationKind,
  EntityRole,
  EntityType,
  HighImpactKind,
  Impact,
  Modality,
  QuantityBound,
  RelationStance,
  Stance,
  StoryLinkType,
  StoryStatus,
  StoryTemplate,
  TimePrecision,
  TrustLabel,
} from "../vocabulary";
import type { ResolvedJudgement } from "./check-judge";

// The story as its editor sees it (architecture.md §6): every live record of the story, the source
// behind each assertion, the last edition, and what surrounds it. The store loads it once per
// session and the session keeps it, so every check runs against what the model was shown. Code
// gives each record a short key (ev3, cl12), so the model never copies a long ID.

export interface StoryTime {
  // Epoch milliseconds.
  start: number;
  precision: TimePrecision;
}

export interface StorySource {
  id: string;
  name: string;
  kind: string;
  bloc: string;
  originGroup: string;
  country: string;
}

export interface StoryAssertion {
  id: string;
  claimId: string;
  documentId: string;
  sourceId: string;
  stance: Stance;
  actorEntityId: string | null;
  actorLabel: string;
  // Who relayed it between the actor and the outlet, nearest the actor first.
  via: string[];
  text: string;
  textEnglish: string | null;
  quoted: boolean;
  publishedAt: number | null;
}

export interface StoryQuantity {
  value: number;
  upper: number | null;
  bound: QuantityBound;
  measure: string;
}

export interface StoryClaim {
  id: string;
  eventId: string;
  proposition: string;
  modality: Modality;
  central: boolean;
  selfAttested: boolean;
  highImpact: HighImpactKind | null;
  quantity: StoryQuantity | null;
  time: StoryTime | null;
  label: TrustLabel | null;
  // The evidence key its last judgement saw.
  judgedKey: string | null;
  // Its last judgement, which stands until the evidence changes.
  judged: JudgedDimensions | null;
  // That judgement's reasons, kept when code derives its label again under newer rules.
  judgedWhy?: {
    rationale: string;
    incentives: ResolvedJudgement["incentives"];
  } | null;
  createdAt: number;
  // Claim relations, either way round; the other claim may sit in another story.
  rivals: { claimId: string; kind: ClaimRelationKind }[];
}

export interface StoryEvent {
  id: string;
  headline: string;
  type: string;
  time: StoryTime;
  placeLabel: string | null;
  placeEntityId: string | null;
  country: string | null;
  impact: Impact;
  scheduled: boolean;
  background: boolean;
  createdAt: number;
  participants: { entityId: string; role: EntityRole }[];
}

export interface StoryEntity {
  id: string;
  name: string;
  type: EntityType;
  description: string | null;
  country: string | null;
  // Whether a map can place it.
  hasCoords: boolean;
}

export interface StoryRelation {
  id: string;
  subjectId: string;
  type: string;
  objectId: string;
  label: TrustLabel | null;
  validFrom: string | null;
  validTo: string | null;
  // Every claim that backs or disputes it, in this story or not, with its label.
  claims: {
    claimId: string;
    stance: RelationStance;
    label: TrustLabel | null;
  }[];
}

// A claim of another story that a claim of this one rivals.
export interface OutsideClaim {
  id: string;
  proposition: string;
  label: TrustLabel | null;
  storyId: string;
}

export interface RelatedEvent {
  id: string;
  headline: string;
  type: string;
  time: StoryTime;
  placeLabel: string | null;
  background: boolean;
  scheduled: boolean;
  createdAt: number;
  claims: number;
  // For code's duplicate check, not shown: its participants and its central claims' words.
  participants: string[];
  gist: string;
}

// A story sharing entities with this one: a duplicate to merge while young, or one to link.
export interface RelatedStory {
  id: string;
  title: string;
  status: StoryStatus;
  revision: number;
  createdAt: number;
  // When its current edition was written; null before the first.
  editedAt: number | null;
  // Its events, newest first, as many as the view holds; total counts them all.
  events: RelatedEvent[];
  total: number;
  // The entities it shares with this story, by name.
  shared: string[];
}

export interface TopicEntry {
  id: string;
  slug: string;
  name: string;
  stories: number;
}

export interface StoryLinkEntry {
  toStoryId: string;
  type: StoryLinkType;
  rationale: string;
}

// The body of a story's edition as the ledger stores it: the reader's contract
// (packages/views/src/contract.ts, storyEditionSchema), the story's ID living on the row.
// As the reader's contract has it: a revised sentence always says why and what it said before.
// confirmed and revised come from the editor's own review before publishing; corrected is a
// change after publishing, by the auditor or the owner, dated (design.md §3).
export type EditionCheck =
  | { status: "confirmed" }
  | { status: "revised"; reason: string; before: string }
  | { status: "corrected"; reason: string; before: string; at: number };

export interface EditionSentence {
  // Plain prose; a name links inline as [label](id).
  text: string;
  // The claims it rests on.
  cites: string[];
  check: EditionCheck;
}

export type TileSize = "S" | "M" | "L" | "W" | "XL";

export type EditionBlock =
  | {
      kind: "key_figures";
      caption: string;
      items: { claimId: string; label: string }[];
    }
  | {
      kind: "figures_over_time";
      caption: string;
      size?: TileSize;
      measure: string;
      series: { name: string; partyId: string | null; claimIds: string[] }[];
    }
  | { kind: "timeline"; caption: string; size?: TileSize; eventIds: string[] }
  | {
      kind: "whats_next";
      caption: string;
      size?: TileSize;
      items: {
        at: string;
        precision: "day" | "week" | "month";
        label: string;
        cites: string[];
      }[];
    }
  | {
      kind: "rival_accounts";
      caption: string;
      size?: TileSize;
      disputes: {
        question: string;
        accounts: { claimId: string; party: string }[];
      }[];
    }
  | { kind: "quotes"; caption: string; size?: TileSize; assertionIds: string[] }
  | {
      kind: "map";
      caption: string;
      size?: TileSize;
      places: { entityId: string; label: string; eventIds: string[] }[];
    }
  | {
      kind: "actors";
      caption: string;
      size?: TileSize;
      entityIds: string[];
      relationIds: string[];
    }
  | { kind: "facts"; title: string; sentences: EditionSentence[] }
  | { kind: "analysis"; sentences: EditionSentence[] }
  | { kind: "sources" };

export interface Edition {
  title: string;
  template: StoryTemplate;
  status: StoryStatus;
  significance: number;
  standfirst: EditionSentence[];
  blocks: EditionBlock[];
  eventHeadlines: Record<string, string>;
}

export interface StoryView {
  story: {
    id: string;
    title: string;
    status: StoryStatus;
    significance: number;
    revision: number;
    createdAt: number;
    lastMaterialAt: number | null;
  };
  // The current edition and when it was written; null before the first.
  edition: Edition | null;
  editedAt: number | null;
  // The ledger clock and the wall time when the story was loaded.
  clock: number;
  loadedAt: number;
  events: StoryEvent[];
  claims: StoryClaim[];
  assertions: StoryAssertion[];
  sources: StorySource[];
  entities: StoryEntity[];
  relations: StoryRelation[];
  outside: OutsideClaim[];
  related: RelatedStory[];
  topics: TopicEntry[];
  // The story's topics and outgoing links as they stand.
  storyTopics: string[];
  storyLinks: StoryLinkEntry[];
}

// Keys --------------------------------------------------------------------------------------------

export const keyPrefixes = {
  event: "ev",
  claim: "cl",
  assertion: "as",
  entity: "en",
  relation: "rel",
  story: "st",
  topic: "tp",
} as const;

export type KeyKind = keyof typeof keyPrefixes;

const KIND_OF_PREFIX = new Map<string, KeyKind>(
  Object.entries(keyPrefixes).map(([kind, prefix]) => [prefix, kind as KeyKind])
);

const KEY = /^(?<prefix>[a-z]+)(?<n>\d+)$/u;

/** The kind of record a key names, or null when it is not a key. */
export const kindOfKey = (key: string): KeyKind | null => {
  const prefix = KEY.exec(key)?.groups?.prefix ?? "";
  return KIND_OF_PREFIX.get(prefix) ?? null;
};

export interface StoryKeys {
  // Key → ledger ID, and back.
  id: Map<string, string>;
  key: Map<string, string>;
}

const byTime = (a: StoryEvent, b: StoryEvent) =>
  a.time.start - b.time.start || a.createdAt - b.createdAt;

/**
 * Short keys for every record of the view, in reading order: events oldest first (this story's,
 * then related stories'), claims by event with central ones first, assertions by claim. The story
 * itself is st1. Pure, so a session that reloads its view gives every record the same key.
 */
export const keyStory = (view: StoryView): StoryKeys => {
  const id = new Map<string, string>();
  const key = new Map<string, string>();
  const add = (kind: KeyKind, ids: Iterable<string>) => {
    let n = 0;
    for (const recordId of ids) {
      if (!key.has(recordId)) {
        n += 1;
        const k = `${keyPrefixes[kind]}${n}`;
        id.set(k, recordId);
        key.set(recordId, k);
      }
    }
  };
  const events = view.events.toSorted(byTime);
  const eventOrder = new Map(events.map((e, i) => [e.id, i]));
  const claims = view.claims.toSorted(
    (a, b) =>
      (eventOrder.get(a.eventId) ?? 0) - (eventOrder.get(b.eventId) ?? 0) ||
      Number(b.central) - Number(a.central) ||
      a.createdAt - b.createdAt ||
      a.id.localeCompare(b.id)
  );
  const claimOrder = new Map(claims.map((c, i) => [c.id, i]));
  add("event", [
    ...events.map((e) => e.id),
    ...view.related.flatMap((s) => s.events.map((e) => e.id)),
  ]);
  add(
    "claim",
    claims.map((c) => c.id)
  );
  add(
    "assertion",
    view.assertions
      .toSorted(
        (a, b) =>
          (claimOrder.get(a.claimId) ?? 0) - (claimOrder.get(b.claimId) ?? 0) ||
          a.id.localeCompare(b.id)
      )
      .map((a) => a.id)
  );
  add(
    "entity",
    view.entities.map((e) => e.id)
  );
  add(
    "relation",
    view.relations.map((r) => r.id)
  );
  add("story", [view.story.id, ...view.related.map((s) => s.id)]);
  add(
    "topic",
    view.topics.map((t) => t.id)
  );
  return { id, key };
};
