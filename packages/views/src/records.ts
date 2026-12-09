import type {
  ReferenceBasis,
  TieFact,
} from "@world-ledger/domain/reference-ties";
import type {
  ClaimRelationKind,
  EntityRole,
  EventLinkType,
  Impact,
  QuantityBound,
  RelationStance,
  Stance,
  StoryLinkType,
  StoryStatus,
  TimePrecision,
  TrustLabel,
  UpdateKind,
} from "@world-ledger/domain/vocabulary";

// The ledger records the reader assembles views from, in the shape of the D1 ledger tables
// (packages/db/src/schema/ledger.ts). The server loads the records one view needs; the fixtures
// hold a whole small ledger. Either way the same assembler reads them.

export type {
  Impact,
  Stance,
  StoryStatus,
  TimePrecision,
  TrustLabel,
  UpdateKind,
} from "@world-ledger/domain/vocabulary";

export interface TopicRecord {
  id: string;
  slug: string;
  name: string;
}

export interface StoryRecord {
  id: string;
  // The editor's title once there is an edition; the working title before.
  title: string;
  status: StoryStatus;
  // Weight among top stories, 1 (minor) to 5 (defining): the editor's, or the writer's default.
  significance: number;
  topicIds: string[];
  lastMaterialAt: number | null;
  // Whether the editor has written its first edition: only then does the story have a page.
  edited: boolean;
  // The editor's shorter headline per event, from the current edition.
  eventHeadlines: Record<string, string>;
}

export interface StoryLinkRecord {
  fromStoryId: string;
  toStoryId: string;
  type: StoryLinkType;
}

export interface EventRecord {
  id: string;
  storyId: string;
  headline: string;
  type: string;
  family: string;
  placeEntityId: string | null;
  place: string | null;
  country: string | null;
  timeStart: number;
  timePrecision: TimePrecision;
  impact: Impact;
  scheduled: boolean;
  background: boolean;
  createdAt: number;
}

export interface ClaimQuantity {
  value: number;
  upper: number | null;
  bound: QuantityBound;
  measure: string;
}

export interface ClaimRecord {
  id: string;
  eventId: string;
  proposition: string;
  modality: string;
  highImpact: string | null;
  selfAttested: boolean;
  central: boolean;
  quantity: ClaimQuantity | null;
  timeStart: number | null;
  timePrecision: TimePrecision | null;
  label: TrustLabel | null;
  createdAt: number;
}

export interface AssertionRecord {
  id: string;
  claimId: string;
  documentId: string;
  sourceId: string;
  actorEntityId: string | null;
  actorLabel: string;
  relayChain: { label: string; entityId: string | null }[];
  stance: Stance;
  // The source's own words, verbatim, and their English translation when they are not English.
  span: string;
  spanEnglish: string | null;
  language: string | null;
}

export interface ClaimRelationRecord {
  claimId: string;
  otherClaimId: string;
  kind: ClaimRelationKind;
}

export interface SourceRecord {
  id: string;
  name: string;
  kind: string;
  bloc: string;
  originGroup: string;
  // ISO 3166-1 alpha-2, for a source that speaks for or from one country.
  country?: string | null;
}

export interface DocumentRecord {
  id: string;
  sourceId: string;
  url: string;
  title: string | null;
  publishedAt: number | null;
}

export interface EntityRecord {
  id: string;
  name: string;
  type: string;
  qid: string | null;
  description: string | null;
  wikidataDescription: string | null;
  // The owner set its line, which then shows whatever its kind.
  lineByOwner?: boolean;
  country: string | null;
  image: { url: string; file: string } | null;
  // Longitude, latitude.
  coords: [number, number] | null;
  // The profile's Wikidata facts that may tie it to another entity (reference-ties.ts).
  facts?: TieFact[];
  // A person's date of death, which ends the ties Wikidata leaves open.
  died?: string | null;
}

export interface RoleRecord {
  eventId: string;
  entityId: string;
  role: EntityRole;
}

export interface EventLinkRecord {
  fromEventId: string;
  toEventId: string;
  type: EventLinkType;
}

export interface RelationRecord {
  id: string;
  subjectId: string;
  // A listed relation type, or one an editor proposed.
  type: string;
  objectId: string;
  // Dates as reports give them: "2015", "2026-10", "2026-10-17".
  validFrom: string | null;
  validTo: string | null;
  // Why a type outside the list was used; set means flagged for the owner's second look.
  proposedReason: string | null;
  // Set for a tie drawn from reference data, never from a claim (architecture.md §6).
  reference?: { basis: ReferenceBasis; factId: string | null };
  // The Wikidata fact that gave a claimed tie its end, when the claims give none.
  endedBy?: string | null;
}

export interface RelationClaimRecord {
  relationId: string;
  claimId: string;
  stance: RelationStance;
}

export interface UpdateRecord {
  id: string;
  storyId: string;
  // A relation update belongs to no one event.
  eventId: string | null;
  kind: UpdateKind;
  headline: string;
  claimIds: string[];
  at: number;
}

export interface LedgerRecords {
  // The moment the records were read: the reader's "now".
  capturedAt: number;
  topics: TopicRecord[];
  stories: StoryRecord[];
  storyLinks: StoryLinkRecord[];
  events: EventRecord[];
  claims: ClaimRecord[];
  assertions: AssertionRecord[];
  claimRelations: ClaimRelationRecord[];
  sources: SourceRecord[];
  documents: DocumentRecord[];
  entities: EntityRecord[];
  roles: RoleRecord[];
  eventLinks: EventLinkRecord[];
  relations: RelationRecord[];
  relationClaims: RelationClaimRecord[];
  updates: UpdateRecord[];
}

/** A ledger with nothing in it, to build a view's records from. */
export const emptyRecords = (capturedAt: number): LedgerRecords => ({
  capturedAt,
  topics: [],
  stories: [],
  storyLinks: [],
  events: [],
  claims: [],
  assertions: [],
  claimRelations: [],
  sources: [],
  documents: [],
  entities: [],
  roles: [],
  eventLinks: [],
  relations: [],
  relationClaims: [],
  updates: [],
});
